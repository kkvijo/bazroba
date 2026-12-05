import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.SKIP_DOTENV = '1';
process.env.DB_FILE = ':memory:';
process.env.PAYMENT_RAIL = 'simulator';

const { db } = await import('../src/db.js');
const { createOrder } = await import('../src/orders.js');
const { startPayment, refreshAttempt, refundOrder } = await import('../src/payments/service.js');
const { settle } = await import('../src/payments/settlement.js');
const { parsePriceInput, toMinor } = await import('../src/money.js');

const customer = { name: 'ტესტ მყიდველი', phone: '555000000', address: 'რუსთაველის 1', city: 'თბილისი' };
const product = db.prepare("SELECT * FROM products WHERE status = 'active' AND stock >= 3 ORDER BY id LIMIT 1").get();

async function newPaidSession(qty = 1) {
  const order = createOrder({ items: [{ productId: product.id, qty }], customer });
  const r = await startPayment(order.id);
  assert.equal(r.available, true);
  const attempt = db.prepare('SELECT * FROM payment_attempts WHERE id = ?').get(r.attemptId);
  return { order, attempt };
}
const setSim = (payId, status, charged = null) =>
  db.prepare('UPDATE simulator_payments SET status = ?, charged_minor = ? WHERE pay_id = ?').run(status, charged, payId);
const orderStatus = (id) => db.prepare('SELECT status FROM orders WHERE id = ?').get(id).status;

test('production posture: tbc needs real mode and a persistent DB; simulator needs demo mode', async () => {
  const { config } = await import('../src/config.js');
  const { defaultRail } = await import('../src/payments/rails.js');
  const saved = { ...config, tbc: { ...config.tbc } };
  try {
    Object.assign(config, { isProduction: true, paymentRail: 'tbc', demoMode: false, dbFileExplicit: true });
    Object.assign(config.tbc, { apiKey: 'k', clientId: 'c', clientSecret: 's' });
    assert.equal(defaultRail().name, 'tbc');
    config.demoMode = true;
    assert.equal(defaultRail().name, 'none', 'tbc refused while the site claims no real money moves');
    Object.assign(config, { demoMode: false, dbFileExplicit: false });
    assert.equal(defaultRail().name, 'none', 'tbc refused without a persistent DB_FILE');
    Object.assign(config, { paymentRail: 'simulator', demoMode: false });
    assert.equal(defaultRail().name, 'none', 'simulator refused in production without demo mode');
    config.demoMode = true;
    assert.equal(defaultRail().name, 'simulator');
  } finally {
    Object.assign(config, saved);
  }
});

test('money helpers work in integer minor units', () => {
  assert.equal(parsePriceInput('12.5'), 1250);
  assert.equal(parsePriceInput('0,99'), 99);
  assert.equal(parsePriceInput('1.999'), null);
  assert.equal(toMinor('19.99', 'GEL'), 1999);
  assert.equal(toMinor('abc', 'GEL'), null);
  assert.equal(toMinor(10, 'XYZ'), null);
});

test('client total that differs from the server quote is refused', () => {
  assert.throws(() => createOrder({ items: [{ productId: product.id, qty: 1 }], customer, expectedTotalMinor: 1 }), /ფასები შეიცვალა/);
});

test('success settles once; a repeat is a no-op and stock drops once', async () => {
  const stockBefore = db.prepare('SELECT stock FROM products WHERE id = ?').get(product.id).stock;
  const { order, attempt } = await newPaidSession(2);
  setSim(attempt.rail_payment_id, 'Succeeded');
  assert.equal((await refreshAttempt(attempt.id)).outcome, 'completed');
  assert.equal((await refreshAttempt(attempt.id)).outcome, 'noop');
  assert.equal(orderStatus(order.id), 'paid');
  assert.equal(db.prepare('SELECT stock FROM products WHERE id = ?').get(product.id).stock, stockBefore - 2);
});

test('a completion with the wrong amount is flagged and never marks the order paid', async () => {
  const { order, attempt } = await newPaidSession();
  setSim(attempt.rail_payment_id, 'Succeeded', attempt.amount_minor - 1);
  const r = await refreshAttempt(attempt.id);
  assert.deepEqual(r, { outcome: 'flagged', flag: 'amount_mismatch' });
  assert.equal(orderStatus(order.id), 'awaiting_payment');
});

test('an unknown status is flagged, not mapped', async () => {
  const { order, attempt } = await newPaidSession();
  setSim(attempt.rail_payment_id, 'Blocked');
  assert.equal((await refreshAttempt(attempt.id)).flag, 'unknown_status');
  assert.equal(orderStatus(order.id), 'awaiting_payment');
});

test('a receipt for another payment is refused on identity', async () => {
  const { attempt } = await newPaidSession();
  const r = settle(attempt.id, { railPaymentId: 'someone-else', rawStatus: 'Succeeded', amountMinor: attempt.amount_minor, currency: 'GEL' });
  assert.equal(r.flag, 'identity_mismatch');
});

test('a decline leaves the order re-payable; a second attempt can pay it', async () => {
  const { order, attempt } = await newPaidSession();
  setSim(attempt.rail_payment_id, 'Failed');
  assert.equal((await refreshAttempt(attempt.id)).outcome, 'failed');
  assert.equal(orderStatus(order.id), 'failed');
  const again = await startPayment(order.id);
  assert.equal(again.available, true);
  const a2 = db.prepare('SELECT * FROM payment_attempts WHERE id = ?').get(again.attemptId);
  assert.notEqual(a2.id, attempt.id);
  setSim(a2.rail_payment_id, 'Succeeded');
  assert.equal((await refreshAttempt(a2.id)).outcome, 'completed');
  assert.equal(orderStatus(order.id), 'paid');
});

test('two successful attempts: only one claims the order, the other is flagged', async () => {
  const { order, attempt: a1 } = await newPaidSession();
  // Simulate a second open session on the same order (e.g. a second tab before the first settled).
  db.prepare("UPDATE payment_attempts SET approval_url = NULL WHERE id = ?").run(a1.id);
  const r2 = await startPayment(order.id);
  const a2 = db.prepare('SELECT * FROM payment_attempts WHERE id = ?').get(r2.attemptId);
  setSim(a1.rail_payment_id, 'Succeeded');
  setSim(a2.rail_payment_id, 'Succeeded');
  assert.equal((await refreshAttempt(a1.id)).outcome, 'completed');
  assert.deepEqual(await refreshAttempt(a2.id), { outcome: 'flagged', flag: 'order_already_settled' });
  assert.equal(db.prepare('SELECT paid_attempt_id FROM orders WHERE id = ?').get(order.id).paid_attempt_id, a1.id);
});

test('refund of a paid order marks it refunded and the bank return is recognised', async () => {
  const { order, attempt } = await newPaidSession();
  setSim(attempt.rail_payment_id, 'Succeeded');
  await refreshAttempt(attempt.id);
  const r = await refundOrder(order.id);
  assert.equal(r.ok, true);
  assert.equal(orderStatus(order.id), 'refunded');
  assert.equal((await refreshAttempt(attempt.id)).outcome, 'refund_confirmed');
  await assert.rejects(() => refundOrder(order.id), /მხოლოდ გადახდილ/);
});
