/**
 * Remote MCP endpoint (Streamable HTTP, stateless) at /mcp.
 *
 *  - Anyone:            catalog search, product details, place an order (returns a payment link), order status.
 *  - Admin (Bearer ADMIN_TOKEN): product and order management, payment checks, refunds.
 *
 * Share with others:  claude mcp add --transport http bazroba https://<site>/mcp
 */
import { Router } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { config } from './config.js';
import { db } from './db.js';
import { HttpError } from './http.js';
import { safeEqual } from './security.js';
import {
  createProduct, deleteProduct, getProductRow, listCategories, searchProducts, similarProducts, toProduct, updateProduct,
} from './catalog.js';
import { CITIES, createOrder, orderView } from './orders.js';
import { railStatus } from './payments/rails.js';
import { refreshOrder, refundOrder, startPayment } from './payments/service.js';

const gel = (minor) => `${(minor / 100).toFixed(2)} ₾`;
function withGel(value) {
  if (Array.isArray(value)) return value.map(withGel);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = withGel(v);
      if (/Minor$/.test(k) && typeof v === 'number') out[k.replace(/Minor$/, '')] = gel(v);
    }
    return out;
  }
  return value;
}

const tool = (handler) => async (args) => {
  try {
    const data = await handler(args ?? {});
    return { content: [{ type: 'text', text: JSON.stringify(withGel(data), null, 2) }] };
  } catch (err) {
    if (!(err instanceof HttpError)) console.error('[mcp] tool error', err);
    return { isError: true, content: [{ type: 'text', text: `შეცდომა: ${err instanceof HttpError ? err.message : 'სერვერის შეცდომა'}` }] };
  }
};

const productUrl = (id) => `${config.publicUrl}/product/${id}`;
const orderUrl = (o) => `${config.publicUrl}/orders/${o.id}?t=${encodeURIComponent(o.public_token)}`;
const getOrderRow = (id) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!o) throw new HttpError(404, 'შეკვეთა ვერ მოიძებნა');
  return o;
};

const CATEGORY = z.enum(['electronics', 'home', 'fashion', 'kids', 'sport', 'beauty', 'auto', 'books']);
const searchShape = {
  q: z.string().max(100).optional().describe('ტექსტური ძიება'),
  category: CATEGORY.optional(),
  condition: z.enum(['new', 'used']).optional(),
  min: z.string().optional().describe('მინ. ფასი ლარში'),
  max: z.string().optional().describe('მაქს. ფასი ლარში'),
  sort: z.enum(['new', 'popular', 'price_asc', 'price_desc']).optional(),
  page: z.number().int().min(1).optional(),
  pageSize: z.number().int().min(1).max(50).optional(),
};
const productFields = {
  title: z.string().min(3).max(120),
  description: z.string().max(4000).optional(),
  price: z.string().regex(/^\d{1,9}([.,]\d{1,2})?$/).describe('ფასი ლარში, მაგ. "199.90"'),
  category: CATEGORY,
  condition: z.enum(['new', 'used']).optional(),
  stock: z.number().int().min(0).max(100000).optional(),
  location: z.string().min(2).max(60).optional(),
  imageUrl: z.string().url().optional(),
};

function buildServer({ admin }) {
  const server = new McpServer({ name: 'bazroba', version: '0.2.0' });
  const ro = { readOnlyHint: true, openWorldHint: false };

  // --- public tools -----------------------------------------------------------
  server.registerTool('list_categories', {
    title: 'კატეგორიები', description: 'Shop categories with the number of active products.', inputSchema: {}, annotations: ro,
  }, tool(() => listCategories()));

  server.registerTool('search_products', {
    title: 'პროდუქტების ძიება',
    description: 'Search the Bazroba marketplace (Georgian online shop). Prices in GEL. Each result has a url to open on the site.',
    inputSchema: searchShape, annotations: ro,
  }, tool((a) => {
    const r = searchProducts(a);
    return { ...r, items: r.items.map((p) => ({ ...p, url: productUrl(p.id) })) };
  }));

  server.registerTool('get_product', {
    title: 'პროდუქტი', description: 'One product with description, stock, seller and similar products.',
    inputSchema: { id: z.number().int().min(1) }, annotations: ro,
  }, tool(({ id }) => {
    const row = getProductRow(id);
    if (!row) throw new HttpError(404, 'პროდუქტი ვერ მოიძებნა');
    return { product: { ...toProduct(row, { withContact: true }), url: productUrl(id) }, similar: similarProducts(row, 4) };
  }));

  server.registerTool('place_order', {
    title: 'შეკვეთის გაფორმება',
    description: 'Create an order and get a payment link. Confirm the items, total and delivery details with the user BEFORE calling. '
      + 'The user pays by opening paymentUrl in a browser; nothing is charged by this call.',
    inputSchema: {
      items: z.array(z.object({ productId: z.number().int().min(1), qty: z.number().int().min(1).max(99) })).min(1).max(20),
      customer: z.object({
        name: z.string().min(2).max(100),
        phone: z.string().min(5).max(30),
        email: z.string().email().optional(),
        city: z.enum(CITIES),
        address: z.string().min(4).max(300),
      }),
    },
    annotations: { readOnlyHint: false, idempotentHint: false, openWorldHint: true },
  }, tool(async ({ items, customer }) => {
    const order = createOrder({ items, customer });
    const pay = await startPayment(order.id);
    return {
      orderId: order.id,
      totalMinor: order.total_minor,
      status: order.status,
      paymentUrl: pay.available ? pay.approvalUrl : null,
      paymentNote: pay.available ? 'Open paymentUrl to pay.' : 'Payments are temporarily unavailable; the order is saved, pay later from orderUrl.',
      orderUrl: orderUrl(order),
      orderToken: order.public_token,
      demo: railStatus().rail === 'simulator' ? 'Demo shop: payment goes to a simulator, no real money.' : undefined,
    };
  }));

  server.registerTool('get_order_status', {
    title: 'შეკვეთის სტატუსი',
    description: 'Status of an order placed with place_order (needs its orderToken). Re-checks the payment with the bank.',
    inputSchema: { orderId: z.number().int().min(1), orderToken: z.string().min(10) },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, tool(async ({ orderId, orderToken }) => {
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!o || !safeEqual(orderToken, o.public_token)) throw new HttpError(404, 'შეკვეთა ვერ მოიძებნა');
    await refreshOrder(o.id);
    return { ...orderView(getOrderRow(o.id)), orderUrl: orderUrl(o) };
  }));

  if (!admin) return server;

  // --- admin tools --------------------------------------------------------------
  server.registerTool('shop_stats', {
    title: 'სტატისტიკა', description: 'ADMIN. Products, orders by status, paid revenue, flagged payments, payment mode.', inputSchema: {}, annotations: ro,
  }, tool(() => ({
    products: db.prepare("SELECT COUNT(*) AS active, SUM(stock) AS units FROM products WHERE status = 'active'").get(),
    orders: db.prepare('SELECT status, COUNT(*) AS count, SUM(total_minor) AS totalMinor FROM orders GROUP BY status').all(),
    revenueMinor: db.prepare("SELECT COALESCE(SUM(total_minor), 0) AS v FROM orders WHERE status = 'paid'").get().v,
    flaggedAttempts: db.prepare('SELECT COUNT(*) AS v FROM payment_attempts WHERE flag IS NOT NULL').get().v,
    payments: railStatus(),
  })));

  server.registerTool('admin_list_products', {
    title: 'ყველა პროდუქტი', description: 'ADMIN. Search products including hidden ones.',
    inputSchema: { ...searchShape, status: z.enum(['active', 'hidden']).optional() }, annotations: ro,
  }, tool((a) => searchProducts(a, { includeHidden: true })));

  server.registerTool('create_product', {
    title: 'პროდუქტის დამატება', description: 'ADMIN. Publish a product under the shop account.', inputSchema: productFields,
  }, tool((a) => createProduct(1, a)));

  server.registerTool('update_product', {
    title: 'პროდუქტის შეცვლა', description: 'ADMIN. Change price, stock, title, status (active/hidden) and other fields.',
    inputSchema: {
      id: z.number().int().min(1),
      ...Object.fromEntries(Object.entries(productFields).map(([k, v]) => [k, v.optional()])),
      status: z.enum(['active', 'hidden']).optional(),
    },
    annotations: { idempotentHint: true },
  }, tool(({ id, ...patch }) => updateProduct(id, patch)));

  server.registerTool('delete_product', {
    title: 'პროდუქტის წაშლა', description: 'ADMIN. Remove a product (soft delete).',
    inputSchema: { id: z.number().int().min(1) }, annotations: { destructiveHint: true },
  }, tool(({ id }) => { deleteProduct(id); return { ok: true }; }));

  server.registerTool('list_orders', {
    title: 'შეკვეთები', description: 'ADMIN. Recent orders, optionally by status.',
    inputSchema: {
      status: z.enum(['awaiting_payment', 'paid', 'failed', 'cancelled', 'refunded']).optional(),
      limit: z.number().int().min(1).max(200).optional(),
    },
    annotations: ro,
  }, tool(({ status, limit = 50 }) => (status
    ? db.prepare('SELECT * FROM orders WHERE status = ? ORDER BY id DESC LIMIT ?').all(status, limit)
    : db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT ?').all(limit)).map((o) => orderView(o))));

  server.registerTool('get_order', {
    title: 'შეკვეთის დეტალები', description: 'ADMIN. Order with every payment attempt, last bank receipt, flags and refunds.',
    inputSchema: { id: z.number().int().min(1) }, annotations: ro,
  }, tool(({ id }) => orderView(getOrderRow(id), { admin: true })));

  server.registerTool('refresh_payment', {
    title: 'გადახდის გადამოწმება', description: 'ADMIN. Re-check an order\'s open payments with the provider. Safe to repeat.',
    inputSchema: { id: z.number().int().min(1).describe('order id') }, annotations: { idempotentHint: true },
  }, tool(async ({ id }) => { getOrderRow(id); const results = await refreshOrder(id); return { results, order: orderView(getOrderRow(id), { admin: true }) }; }));

  server.registerTool('list_flagged_payments', {
    title: 'საეჭვო გადახდები', description: 'ADMIN. Payment attempts the settlement refused to act on; each needs a human look.', inputSchema: {}, annotations: ro,
  }, tool(() => db.prepare(`SELECT id, order_id AS orderId, rail, status, amount_minor AS amountMinor, flag, updated_at AS updatedAt
    FROM payment_attempts WHERE flag IS NOT NULL ORDER BY updated_at ASC`).all()));

  server.registerTool('refund_order', {
    title: 'თანხის დაბრუნება (რეალური ფული)',
    description: 'ADMIN. Full refund of a paid order through the payment provider. MOVES REAL MONEY on the tbc rail. '
      + 'Only after the user explicitly confirmed this order and amount. Never retried automatically.',
    inputSchema: { id: z.number().int().min(1), confirm: z.literal(true).describe('must be true: the user confirmed') },
    annotations: { destructiveHint: true, idempotentHint: false },
  }, tool(async ({ id }) => { getOrderRow(id); const r = await refundOrder(id); return { ...r, order: orderView(getOrderRow(id), { admin: true }) }; }));

  return server;
}

function isAdmin(req) {
  const h = req.get('authorization') || '';
  return Boolean(config.adminToken) && h.startsWith('Bearer ') && safeEqual(h.slice(7).trim(), config.adminToken);
}

export const mcpRouter = Router();

mcpRouter.post('/', async (req, res) => {
  const header = req.get('authorization') || '';
  if (header && !isAdmin(req)) {
    // A token that is present but wrong is refused, never silently downgraded to public.
    return res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'invalid token' }, id: null });
  }
  const server = buildServer({ admin: isAdmin(req) });
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on('close', () => { transport.close(); server.close(); });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('[mcp] request failed', err);
    if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'internal error' }, id: null });
  }
});

const notAllowed = (_req, res) => res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
mcpRouter.get('/', notAllowed);
mcpRouter.delete('/', notAllowed);
