import { Router } from 'express';
import { config, simulatorAllowed } from './config.js';
import { db, nowIso } from './db.js';
import { HttpError, ah, int, optionalInt } from './http.js';
import { requireAdmin, requireUser } from './auth.js';
import {
  createProduct, deleteProduct, getProductRow, listCategories, searchProducts,
  similarProducts, toProduct, updateProduct,
} from './catalog.js';
import { CITIES, createOrder, loadOrderFor, orderView } from './orders.js';
import { railStatus } from './payments/rails.js';
import { refreshAttempt, refreshOrder, refundOrder, startPayment } from './payments/service.js';
import { listAgentOrders, reviewsFor } from './agentShop.js';

export const api = Router();

// --- catalog ----------------------------------------------------------------

api.get('/categories', (_req, res) => res.json(listCategories()));
api.get('/meta', (_req, res) => res.json({ cities: CITIES, payments: railStatus(), shop: config.shop }));

api.get('/products', (req, res) => res.json(searchProducts(req.query)));

api.get('/products/:id', (req, res) => {
  const row = getProductRow(int(req.params.id, 'id', { min: 1 }));
  if (!row) throw new HttpError(404, 'განცხადება ვერ მოიძებნა');
  db.prepare('UPDATE products SET views = views + 1 WHERE id = ?').run(row.id);
  res.json({ product: toProduct({ ...row, views: row.views + 1 }, { withContact: true }), similar: similarProducts(row), reviews: reviewsFor(row.id) });
});

// Orders placed by AI agents through the MCP create_checkout tool (shown on /orders).
api.get('/agent-orders', (_req, res) => res.json(listAgentOrders()));

// --- seller listings ----------------------------------------------------------

function ownProduct(req) {
  const row = getProductRow(int(req.params.id, 'id', { min: 1 }), { includeHidden: true });
  if (!row || row.seller_id !== req.user.id) throw new HttpError(404, 'განცხადება ვერ მოიძებნა');
  return row;
}

api.post('/products', requireUser, (req, res) => res.status(201).json(createProduct(req.user.id, req.body)));
api.get('/my/products/:id', requireUser, (req, res) => res.json(toProduct(ownProduct(req), { withContact: true })));
api.patch('/products/:id', requireUser, (req, res) => res.json(updateProduct(ownProduct(req).id, req.body)));
api.delete('/products/:id', requireUser, (req, res) => { deleteProduct(ownProduct(req).id); res.json({ ok: true }); });
api.get('/my/products', requireUser, (req, res) => res.json(searchProducts({ ...req.query, pageSize: 100 }, { includeHidden: true, sellerId: req.user.id })));
api.get('/my/orders', requireUser, (req, res) => {
  const rows = db.prepare('SELECT * FROM orders WHERE buyer_user_id = ? ORDER BY id DESC LIMIT 100').all(req.user.id);
  res.json(rows.map((o) => ({ ...orderView(o), publicToken: o.public_token })));
});

// --- orders and payment -------------------------------------------------------

api.post('/orders', (req, res) => {
  const order = createOrder({
    items: req.body?.items,
    customer: req.body?.customer,
    buyerUserId: req.user?.id ?? null,
    expectedTotalMinor: req.body?.expectedTotalMinor ?? null,
  });
  res.status(201).json({ order: orderView(order), token: order.public_token });
});

api.get('/orders/:id', (req, res) => res.json(orderView(loadOrderFor(req, int(req.params.id, 'id', { min: 1 })))));

api.post('/orders/:id/pay', ah(async (req, res) => {
  const order = loadOrderFor(req, int(req.params.id, 'id', { min: 1 }));
  const result = await startPayment(order.id);
  if (!result.available) {
    return res.status(503).json({ error: 'გადახდა დროებით მიუწვდომელია. შეკვეთა შენახულია — სცადეთ მოგვიანებით.', reason: result.reason });
  }
  res.json({ approvalUrl: result.approvalUrl });
}));

api.post('/orders/:id/refresh', ah(async (req, res) => {
  const order = loadOrderFor(req, int(req.params.id, 'id', { min: 1 }));
  await refreshOrder(order.id);
  res.json(orderView(db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id)));
}));

// TBC callback: a wake-up ping. The body only names the payment; status comes from our own fetch.
api.post('/payments/tbc/callback', ah(async (req, res) => {
  const payId = String(req.body?.PaymentId ?? req.body?.paymentId ?? '').trim();
  const attempt = payId && db.prepare("SELECT id FROM payment_attempts WHERE rail = 'tbc' AND rail_payment_id = ?").get(payId);
  if (!attempt) return res.status(404).json({ error: 'unknown payment' });
  await refreshAttempt(attempt.id);
  res.status(200).json({ ok: true });
}));

// --- dev simulator (local fake bank) -----------------------------------------

function simulatorRow(payId) {
  if (!simulatorAllowed()) throw new HttpError(404, 'not found');
  const row = db.prepare(`SELECT s.*, a.id AS attempt_id, a.order_id, o.public_token FROM simulator_payments s
    JOIN payment_attempts a ON a.rail = 'simulator' AND a.rail_payment_id = s.pay_id
    JOIN orders o ON o.id = a.order_id WHERE s.pay_id = ?`).get(payId);
  if (!row) throw new HttpError(404, 'სიმულატორის გადახდა ვერ მოიძებნა');
  return row;
}
const returnUrl = (row) => `/orders/${row.order_id}?t=${encodeURIComponent(row.public_token)}`;

api.get('/dev/simulator/:payId', (req, res) => {
  const row = simulatorRow(req.params.payId);
  res.json({ payId: row.pay_id, merchantPaymentId: row.merchant_payment_id, amountMinor: row.amount_minor, currency: row.currency, status: row.status, orderId: row.order_id, returnUrl: returnUrl(row) });
});

api.post('/dev/simulator/:payId', ah(async (req, res) => {
  const row = simulatorRow(req.params.payId);
  if (row.status !== 'Created') throw new HttpError(409, `გადახდა უკვე დასრულებულია (${row.status})`);
  const outcome = String(req.body?.outcome ?? '');
  // Result codes as TBC documents them (/docs/result-code).
  const plan = {
    success: { status: 'Succeeded', code: 'approved', charged: null, callback: true },
    decline: { status: 'Failed', code: 'decline_general', charged: null, callback: true },
    insufficient_funds: { status: 'Failed', code: 'decline_not_sufficient_funds', charged: null, callback: true },
    expired_card: { status: 'Failed', code: 'decline_expired_card', charged: null, callback: true },
    wrong_amount: { status: 'Succeeded', code: 'approved', charged: row.amount_minor - 100, callback: true },
    success_lost_callback: { status: 'Succeeded', code: 'approved', charged: null, callback: false },
  }[outcome];
  if (!plan) throw new HttpError(422, 'უცნობი სატესტო სცენარი');
  db.prepare('UPDATE simulator_payments SET status = ?, result_code = ?, charged_minor = ? WHERE pay_id = ?')
    .run(plan.status, plan.code, plan.charged, row.pay_id);
  // Like a real bank callback: only a ping. The settlement fetches the receipt itself.
  if (plan.callback) await refreshAttempt(row.attempt_id);
  res.json({ returnUrl: returnUrl(row) });
}));

// --- admin (used by the MCP server) ------------------------------------------

export const admin = Router();
admin.use(requireAdmin);

admin.get('/stats', (_req, res) => {
  const one = (sql, ...p) => db.prepare(sql).get(...p);
  res.json({
    products: one("SELECT COUNT(*) AS active, SUM(stock) AS units FROM products WHERE status = 'active'"),
    orders: db.prepare('SELECT status, COUNT(*) AS count, SUM(total_minor) AS totalMinor FROM orders GROUP BY status').all(),
    revenueMinor: one("SELECT COALESCE(SUM(total_minor), 0) AS v FROM orders WHERE status = 'paid'").v,
    flaggedAttempts: one('SELECT COUNT(*) AS v FROM payment_attempts WHERE flag IS NOT NULL').v,
    users: one('SELECT COUNT(*) AS v FROM users').v,
    payments: railStatus(),
    at: nowIso(),
  });
});

admin.get('/products', (req, res) => res.json(searchProducts(req.query, { includeHidden: true })));
admin.get('/products/:id', (req, res) => {
  const row = getProductRow(int(req.params.id, 'id', { min: 1 }), { includeHidden: true });
  if (!row) throw new HttpError(404, 'პროდუქტი ვერ მოიძებნა');
  res.json(toProduct(row, { withContact: true }));
});
admin.post('/products', (req, res) => res.status(201).json(createProduct(optionalInt(req.body?.sellerId) ?? 1, req.body)));
admin.patch('/products/:id', (req, res) => res.json(updateProduct(int(req.params.id, 'id', { min: 1 }), req.body)));
admin.delete('/products/:id', (req, res) => { deleteProduct(int(req.params.id, 'id', { min: 1 })); res.json({ ok: true }); });

admin.get('/orders', (req, res) => {
  const status = req.query.status ? String(req.query.status) : null;
  const limit = Math.min(Math.max(optionalInt(req.query.limit) ?? 50, 1), 200);
  const rows = status
    ? db.prepare('SELECT * FROM orders WHERE status = ? ORDER BY id DESC LIMIT ?').all(status, limit)
    : db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT ?').all(limit);
  res.json(rows.map((o) => orderView(o)));
});
const adminOrder = (req) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(int(req.params.id, 'id', { min: 1 }));
  if (!o) throw new HttpError(404, 'შეკვეთა ვერ მოიძებნა');
  return o;
};
admin.get('/orders/:id', (req, res) => res.json(orderView(adminOrder(req), { admin: true })));
admin.post('/orders/:id/refresh', ah(async (req, res) => {
  const o = adminOrder(req);
  const results = await refreshOrder(o.id);
  res.json({ results, order: orderView(db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id), { admin: true }) });
}));
admin.post('/orders/:id/refund', ah(async (req, res) => {
  if (req.body?.confirm !== true) throw new HttpError(422, 'დაბრუნებისთვის საჭიროა { "confirm": true }');
  const o = adminOrder(req);
  const result = await refundOrder(o.id);
  res.status(result.ok ? 200 : 502).json({ ...result, order: orderView(db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id), { admin: true }) });
}));
admin.get('/payments/flagged', (_req, res) => {
  res.json(db.prepare(`SELECT id, order_id AS orderId, rail, status, amount_minor AS amountMinor, flag, flag_evidence AS flagEvidence, updated_at AS updatedAt
    FROM payment_attempts WHERE flag IS NOT NULL ORDER BY updated_at ASC`).all());
});
