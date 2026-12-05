#!/usr/bin/env node
/**
 * Bazroba MCP server (stdio). Manages the shop through its admin API.
 *
 * Env:
 *   SHOP_API_URL      default http://localhost:4610
 *   SHOP_ADMIN_TOKEN  must equal the server's ADMIN_TOKEN
 *
 * stdout carries the MCP protocol: log to stderr only.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const API = (process.env.SHOP_API_URL || 'http://localhost:4610').replace(/\/$/, '');
const TOKEN = (process.env.SHOP_ADMIN_TOKEN || '').trim();

async function call(method, path, body) {
  const res = await fetch(`${API}/api/admin${path}`, {
    method,
    headers: { 'x-admin-token': TOKEN, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok && res.status !== 502) throw new Error(data?.error || `HTTP ${res.status}`);
  return data;
}

const gel = (minor) => (typeof minor === 'number' ? `${(minor / 100).toFixed(2)} ₾` : minor);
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
    return { isError: true, content: [{ type: 'text', text: `შეცდომა: ${err.message}` }] };
  }
};
const query = (o) => {
  const s = new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)])).toString();
  return s ? `?${s}` : '';
};

const CATEGORY = z.enum(['electronics', 'home', 'fashion', 'kids', 'sport', 'beauty', 'auto', 'books']);
const productFields = {
  title: z.string().min(3).max(120).describe('სათაური'),
  description: z.string().max(4000).optional().describe('აღწერა'),
  price: z.string().regex(/^\d{1,9}([.,]\d{1,2})?$/).describe('ფასი ლარში, მაგ. "199.90"'),
  category: CATEGORY.describe('კატეგორიის slug'),
  condition: z.enum(['new', 'used']).optional(),
  stock: z.number().int().min(0).max(100000).optional().describe('მარაგი (ცალი)'),
  location: z.string().min(2).max(60).optional().describe('ქალაქი'),
  imageUrl: z.string().url().optional().describe('სურათის ბმული (http/https)'),
};

const server = new McpServer({ name: 'bazroba-shop', version: '0.1.0' });

server.registerTool('shop_stats', {
  title: 'Shop statistics',
  description: 'Overview: active products, orders by status, paid revenue, flagged payments, and whether payments are on.',
  inputSchema: {},
  annotations: { readOnlyHint: true },
}, tool(() => call('GET', '/stats')));

server.registerTool('list_products', {
  title: 'List products',
  description: 'Search products (including hidden ones). Prices are in tetri (priceMinor) with a GEL copy.',
  inputSchema: {
    q: z.string().optional().describe('ტექსტური ძიება'),
    category: CATEGORY.optional(),
    status: z.enum(['active', 'hidden']).optional(),
    condition: z.enum(['new', 'used']).optional(),
    min: z.string().optional().describe('მინ. ფასი ლარში'),
    max: z.string().optional().describe('მაქს. ფასი ლარში'),
    sort: z.enum(['new', 'popular', 'price_asc', 'price_desc']).optional(),
    page: z.number().int().min(1).optional(),
    pageSize: z.number().int().min(1).max(100).optional(),
  },
  annotations: { readOnlyHint: true },
}, tool((a) => call('GET', `/products${query(a)}`)));

server.registerTool('get_product', {
  title: 'Get product',
  description: 'One product with seller contact.',
  inputSchema: { id: z.number().int().min(1) },
  annotations: { readOnlyHint: true },
}, tool(({ id }) => call('GET', `/products/${id}`)));

server.registerTool('create_product', {
  title: 'Create product',
  description: 'Publish a new product under the shop account (or sellerId).',
  inputSchema: { ...productFields, sellerId: z.number().int().min(1).optional() },
}, tool((a) => call('POST', '/products', a)));

server.registerTool('update_product', {
  title: 'Update product',
  description: 'Change any product fields: price, stock, title, status (active/hidden), etc.',
  inputSchema: {
    id: z.number().int().min(1),
    ...Object.fromEntries(Object.entries(productFields).map(([k, v]) => [k, v.optional()])),
    status: z.enum(['active', 'hidden']).optional(),
  },
  annotations: { idempotentHint: true },
}, tool(({ id, ...patch }) => call('PATCH', `/products/${id}`, patch)));

server.registerTool('delete_product', {
  title: 'Delete product',
  description: 'Remove a product from the shop (soft delete; past orders keep it).',
  inputSchema: { id: z.number().int().min(1) },
  annotations: { destructiveHint: true },
}, tool(({ id }) => call('DELETE', `/products/${id}`)));

server.registerTool('list_orders', {
  title: 'List orders',
  description: 'Recent orders, optionally by status.',
  inputSchema: {
    status: z.enum(['awaiting_payment', 'paid', 'failed', 'cancelled', 'refunded']).optional(),
    limit: z.number().int().min(1).max(200).optional(),
  },
  annotations: { readOnlyHint: true },
}, tool((a) => call('GET', `/orders${query(a)}`)));

server.registerTool('get_order', {
  title: 'Get order',
  description: 'Full order: items, customer, every payment attempt with its last bank receipt and any flag, and refunds.',
  inputSchema: { id: z.number().int().min(1) },
  annotations: { readOnlyHint: true },
}, tool(({ id }) => call('GET', `/orders/${id}`)));

server.registerTool('refresh_payment', {
  title: 'Re-check payment with the bank',
  description: 'Ask the payment provider for the current status of an order\'s open payments and settle it. Safe to repeat.',
  inputSchema: { id: z.number().int().min(1).describe('order id') },
  annotations: { idempotentHint: true },
}, tool(({ id }) => call('POST', `/orders/${id}/refresh`)));

server.registerTool('list_flagged_payments', {
  title: 'Flagged payments',
  description: 'Payment attempts the settlement refused to act on (amount mismatch, unknown status, double payment...). Each needs a human look.',
  inputSchema: {},
  annotations: { readOnlyHint: true },
}, tool(() => call('GET', '/payments/flagged')));

server.registerTool('refund_order', {
  title: 'Refund order (real money)',
  description: 'Full refund of a paid order through the payment provider. MOVES REAL MONEY on the tbc rail. '
    + 'Only call after the user has explicitly confirmed this order and amount. Never retried automatically.',
  inputSchema: {
    id: z.number().int().min(1).describe('order id'),
    confirm: z.literal(true).describe('must be true: the user confirmed the refund'),
  },
  annotations: { destructiveHint: true, idempotentHint: false },
}, tool(({ id, confirm }) => call('POST', `/orders/${id}/refund`, { confirm })));

if (!TOKEN) console.error('[bazroba-mcp] SHOP_ADMIN_TOKEN is not set; every call will be refused');
await server.connect(new StdioServerTransport());
console.error(`[bazroba-mcp] ready, shop API ${API}`);
