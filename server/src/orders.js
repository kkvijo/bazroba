import { db, nowIso, tx } from './db.js';
import { HttpError, int, str } from './http.js';
import { randomToken, safeEqual } from './security.js';

export const CITIES = ['თბილისი', 'ბათუმი', 'ქუთაისი', 'რუსთავი', 'გორი', 'ზუგდიდი', 'ფოთი', 'თელავი', 'სხვა'];

export function createOrder({ items, customer = {}, buyerUserId = null, expectedTotalMinor = null }) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 50) throw new HttpError(422, 'კალათა ცარიელია');
  const merged = new Map();
  for (const it of items) {
    const id = int(it?.productId, 'productId', { min: 1 });
    merged.set(id, (merged.get(id) ?? 0) + int(it?.qty, 'რაოდენობა', { min: 1, max: 99 }));
  }
  const c = {
    name: str(customer.name, 'სახელი და გვარი', { min: 2, max: 100 }),
    phone: str(customer.phone, 'ტელეფონი', { min: 5, max: 30 }),
    email: str(customer.email, 'ელფოსტა', { max: 160, required: false }) || null,
    address: str(customer.address, 'მისამართი', { min: 4, max: 300 }),
    city: str(customer.city, 'ქალაქი', { max: 60 }),
  };

  return tx(() => {
    let total = 0;
    const lines = [];
    for (const [productId, qty] of merged) {
      const p = db.prepare("SELECT id, title, price_minor, currency, stock FROM products WHERE id = ? AND status = 'active'").get(productId);
      if (!p) throw new HttpError(409, `პროდუქტი #${productId} აღარ არის ხელმისაწვდომი`);
      if (p.currency !== 'GEL') throw new HttpError(409, 'მხოლოდ ლარში გადახდა არის შესაძლებელი');
      if (qty > p.stock) throw new HttpError(409, `"${p.title}" — მარაგში მხოლოდ ${p.stock} ცალია`);
      total += p.price_minor * qty;
      lines.push({ ...p, qty });
    }
    // The client's displayed total is checked against a server re-quote, never trusted.
    if (expectedTotalMinor != null && Number(expectedTotalMinor) !== total) {
      throw new HttpError(409, 'ფასები შეიცვალა — გთხოვთ, გადაამოწმოთ კალათა', { totalMinor: total });
    }
    const ts = nowIso();
    const r = db.prepare(`INSERT INTO orders (public_token, buyer_user_id, customer_name, customer_phone, customer_email, address, city,
      status, total_minor, currency, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'awaiting_payment', ?, 'GEL', ?, ?)`)
      .run(randomToken(18), buyerUserId, c.name, c.phone, c.email, c.address, c.city, total, ts, ts);
    const orderId = Number(r.lastInsertRowid);
    const insItem = db.prepare('INSERT INTO order_items (order_id, product_id, title, unit_price_minor, qty) VALUES (?, ?, ?, ?, ?)');
    for (const l of lines) insItem.run(orderId, l.id, l.title, l.price_minor, l.qty);
    return db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  });
}

/** Loads an order the requester may see: by its public token or as its signed-in buyer. */
export function loadOrderFor(req, id) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  const token = String(req.query.t ?? req.body?.t ?? '');
  const allowed = order && (safeEqual(token, order.public_token) || (req.user && order.buyer_user_id === req.user.id));
  if (!allowed) throw new HttpError(404, 'შეკვეთა ვერ მოიძებნა');
  return order;
}

/** The card result code from the last bank receipt (TBC "resultCode"), if any. */
function resultCodeOf(attempt) {
  try {
    const code = JSON.parse(attempt.last_receipt ?? 'null')?.resultCode;
    return typeof code === 'string' ? code : null;
  } catch {
    return null;
  }
}

export function orderView(order, { admin = false } = {}) {
  const items = db.prepare(`SELECT oi.*, p.image_url, c.icon FROM order_items oi
    JOIN products p ON p.id = oi.product_id JOIN categories c ON c.id = p.category_id WHERE oi.order_id = ?`).all(order.id);
  const attempts = db.prepare('SELECT * FROM payment_attempts WHERE order_id = ? ORDER BY id DESC').all(order.id);
  const last = attempts[0];
  const view = {
    id: order.id,
    status: order.status,
    totalMinor: order.total_minor,
    currency: order.currency,
    createdAt: order.created_at,
    customer: { name: order.customer_name, phone: order.customer_phone, email: order.customer_email, address: order.address, city: order.city },
    items: items.map((i) => ({ productId: i.product_id, title: i.title, unitPriceMinor: i.unit_price_minor, qty: i.qty, imageUrl: i.image_url, icon: i.icon })),
    payment: last ? { status: last.status, rail: last.rail, resultCode: resultCodeOf(last), updatedAt: last.updated_at } : null,
  };
  if (admin) {
    view.publicToken = order.public_token;
    view.attempts = attempts.map((a) => ({
      id: a.id, rail: a.rail, status: a.status, amountMinor: a.amount_minor, currency: a.currency,
      merchantPaymentId: a.merchant_payment_id, railPaymentId: a.rail_payment_id, flag: a.flag,
      flagEvidence: a.flag_evidence ? JSON.parse(a.flag_evidence) : null,
      lastReceipt: a.last_receipt ? JSON.parse(a.last_receipt) : null,
      checkCount: a.check_count, createdAt: a.created_at, updatedAt: a.updated_at,
    }));
    view.refunds = db.prepare('SELECT id, amount_minor AS amountMinor, status, detail, created_at AS createdAt FROM refunds WHERE order_id = ?').all(order.id);
  }
  return view;
}
