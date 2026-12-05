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
  createProduct, deleteProduct, searchProducts, updateProduct,
} from './catalog.js';
import { orderView } from './orders.js';
import { railStatus } from './payments/rails.js';
import { refreshOrder, refundOrder } from './payments/service.js';
import {
  getShopInfo, agentSearch, agentProduct, createCheckout, getCheckout, confirmPayment,
} from './agentShop.js';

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

// Agent-commerce tools (the shopping-agent spec): exact JSON out, errors as objects, never thrown.
const agentTool = (handler) => async (args) => {
  try {
    return { content: [{ type: 'text', text: JSON.stringify(await handler(args ?? {})) }] };
  } catch (err) {
    console.error('[mcp] agent tool error', err);
    return { content: [{ type: 'text', text: JSON.stringify({ error: 'SERVER_ERROR' }) }] };
  }
};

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

  // --- public agent-commerce tools (no auth) ----------------------------------
  server.registerTool('get_shop_info', {
    title: 'Shop info', description: 'Bazroba shop id, display name, currency (GEL) and shipping cost.',
    inputSchema: {}, annotations: ro,
  }, agentTool(() => getShopInfo()));

  server.registerTool('search_products', {
    title: 'Search products',
    description: 'Search Bazroba products by text (Georgian or English), optional category slug and max price in GEL. Empty query returns all. Prices are plain GEL numbers.',
    inputSchema: {
      query: z.string().max(100).optional().describe('text search; empty = all products'),
      category: z.string().nullable().optional().describe('category slug: electronics, kids, home, fashion, sport, beauty, auto, books'),
      max_price_gel: z.number().nonnegative().nullable().optional(),
    },
    annotations: ro,
  }, agentTool((a) => agentSearch(a)));

  server.registerTool('get_product', {
    title: 'Get product', description: 'Full details and reviews for one product, by its string id.',
    inputSchema: { product_id: z.string() }, annotations: ro,
  }, agentTool(({ product_id }) => agentProduct(product_id)));

  server.registerTool('create_checkout', {
    title: 'Create checkout',
    description: 'Create an order for a product and get the amount and the shop payee to pay. The payee (name and IBAN) is fixed by the shop; this tool takes no account details.',
    inputSchema: { product_id: z.string(), quantity: z.number().int().min(1).max(99).optional() },
    annotations: { readOnlyHint: false, idempotentHint: false, openWorldHint: false },
  }, agentTool(({ product_id, quantity }) => createCheckout(product_id, quantity)));

  server.registerTool('get_order', {
    title: 'Get order', description: 'Current state of an order created with create_checkout, by its order_id.',
    inputSchema: { order_id: z.string() }, annotations: ro,
  }, agentTool(({ order_id }) => getCheckout(order_id)));

  server.registerTool('confirm_payment', {
    title: 'Confirm payment',
    description: 'Record a payment result for an order: status PAID or REFUNDED, with a payment_id. The order status is also shown on the shop website.',
    inputSchema: { order_id: z.string(), payment_id: z.string(), status: z.enum(['PAID', 'REFUNDED']) },
    annotations: { readOnlyHint: false, idempotentHint: true, openWorldHint: false },
  }, agentTool(({ order_id, payment_id, status }) => confirmPayment(order_id, payment_id, status)));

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

  server.registerTool('admin_get_order', {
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
