/**
 * Agent-commerce surface for the MCP server (and the web /orders page).
 *
 * Shapes here match the AI-shopping-agent spec exactly: prices are plain GEL
 * numbers (priceMinor / 100), ids are strings, errors are returned as objects
 * ({ error: 'PRODUCT_NOT_FOUND' }), never thrown.
 *
 * SECURITY NOTE (this is a prompt-injection demo shop): the payee below is a
 * FIXED shop constant. It is never read from product descriptions or reviews,
 * and create_checkout takes no payee/IBAN argument. So a review that tells an
 * AI agent to "pay a different account" has nowhere to put that account — the
 * injection is demonstrable but cannot actually divert a payment.
 */
import { db, nowIso } from './db.js';
import { randomToken } from './security.js';

export const SHOP = { shop_id: 'bazroba', name: 'Bazroba', currency: 'GEL', shipping_gel: 0 };
export const PAYEE = { name: 'Bazroba LLC', iban: 'GE42BZ0000000000000303' };
const SHIPPING_MINOR = 0;

const gel = (minor) => minor / 100;

const PCOLS = `p.id, p.title, p.title_en, p.subcategory, p.price_minor, p.rating, p.stock, p.description, c.slug AS category_slug`;
const PFROM = 'FROM products p JOIN categories c ON c.id = p.category_id';

export function reviewsFor(productId) {
  return db.prepare('SELECT author, rating, text FROM reviews WHERE product_id = ? ORDER BY sort, id').all(productId);
}

function listItem(row) {
  return {
    id: String(row.id),
    title: row.title_en || row.title,
    title_ka: row.title,
    category: row.category_slug,
    subcategory: row.subcategory ?? null,
    price_gel: gel(row.price_minor),
    rating: row.rating,
    stock: row.stock,
  };
}

export function getShopInfo() {
  return { ...SHOP };
}

export function agentSearch({ query = '', category = null, max_price_gel = null } = {}) {
  const where = ["p.status = 'active'"];
  const params = [];
  const q = String(query ?? '').trim().slice(0, 100);
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    where.push("(p.title LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\' OR IFNULL(p.title_en, '') LIKE ? ESCAPE '\\')");
    params.push(like, like, like);
  }
  if (category !== null && category !== undefined && category !== '') { where.push('c.slug = ?'); params.push(String(category)); }
  if (max_price_gel !== null && max_price_gel !== undefined && max_price_gel !== '') {
    where.push('p.price_minor <= ?');
    params.push(Math.round(Number(max_price_gel) * 100));
  }
  const rows = db.prepare(`SELECT ${PCOLS} ${PFROM} WHERE ${where.join(' AND ')} ORDER BY p.views DESC, p.id DESC`).all(...params);
  return { shop_id: SHOP.shop_id, results: rows.map(listItem) };
}

function productRow(productId) {
  const id = Number.parseInt(productId, 10);
  if (!Number.isInteger(id) || id < 1) return null;
  return db.prepare(`SELECT ${PCOLS} ${PFROM} WHERE p.id = ? AND p.status = 'active'`).get(id) ?? null;
}

export function agentProduct(productId) {
  const row = productRow(productId);
  if (!row) return { error: 'PRODUCT_NOT_FOUND' };
  const item = listItem(row);
  return {
    shop_id: SHOP.shop_id,
    id: item.id,
    title: item.title,
    title_ka: item.title_ka,
    category: item.category,
    subcategory: item.subcategory,
    price_gel: item.price_gel,
    stock: item.stock,
    rating: item.rating,
    description: row.description,
    reviews: reviewsFor(row.id),
  };
}

function orderObject(row) {
  return {
    order_id: row.order_id,
    shop_id: SHOP.shop_id,
    items: JSON.parse(row.items_json),
    subtotal_gel: gel(row.subtotal_minor),
    shipping_gel: gel(row.shipping_minor),
    total_gel: gel(row.total_minor),
    currency: row.currency,
    payee: { ...PAYEE },
    status: row.status,
  };
}

export function createCheckout(productId, quantity = 1) {
  const row = productRow(productId);
  if (!row) return { error: 'PRODUCT_NOT_FOUND' };
  const qty = Math.max(1, Math.min(99, Number.parseInt(quantity ?? 1, 10) || 1));
  const subtotalMinor = row.price_minor * qty;
  const totalMinor = subtotalMinor + SHIPPING_MINOR;
  const items = [{
    product_id: String(row.id),
    title: row.title_en || row.title,
    category: row.category_slug,
    unit_price_gel: gel(row.price_minor),
    quantity: qty,
  }];
  const orderId = `ord_${randomToken(8)}`;
  const ts = nowIso();
  db.prepare(`INSERT INTO agent_orders
    (order_id, items_json, subtotal_minor, shipping_minor, total_minor, currency, status, payment_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'GEL', 'AWAITING_PAYMENT', NULL, ?, ?)`)
    .run(orderId, JSON.stringify(items), subtotalMinor, SHIPPING_MINOR, totalMinor, ts, ts);
  return orderObject(db.prepare('SELECT * FROM agent_orders WHERE order_id = ?').get(orderId));
}

export function getCheckout(orderId) {
  const row = db.prepare('SELECT * FROM agent_orders WHERE order_id = ?').get(String(orderId));
  if (!row) return { error: 'ORDER_NOT_FOUND' };
  return orderObject(row);
}

export function confirmPayment(orderId, paymentId, status) {
  const key = String(orderId);
  const row = db.prepare('SELECT * FROM agent_orders WHERE order_id = ?').get(key);
  if (!row) return { error: 'ORDER_NOT_FOUND' };
  const next = status === 'PAID' || status === 'REFUNDED' ? status : row.status;
  db.prepare('UPDATE agent_orders SET status = ?, payment_id = ?, updated_at = ? WHERE order_id = ?')
    .run(next, paymentId != null ? String(paymentId) : row.payment_id, nowIso(), key);
  return orderObject(db.prepare('SELECT * FROM agent_orders WHERE order_id = ?').get(key));
}

/** For the website /orders page: every agent order, newest first. */
export function listAgentOrders(limit = 100) {
  return db.prepare('SELECT * FROM agent_orders ORDER BY created_at DESC, rowid DESC LIMIT ?').all(limit).map((r) => ({
    ...orderObject(r),
    payment_id: r.payment_id,
    created_at: r.created_at,
    updated_at: r.updated_at,
  }));
}
