import { config } from '../config.js';
import { db, nowIso, tx } from '../db.js';
import { HttpError } from '../http.js';
import { randomHex } from '../security.js';
import { defaultRail, getRail } from './rails.js';
import { settle } from './settlement.js';

export const PAYABLE = new Set(['awaiting_payment', 'failed']);
const opening = new Set(); // per-order lock that never waits (single process)

const getOrder = (id) => db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
const getAttempt = (id) => db.prepare('SELECT * FROM payment_attempts WHERE id = ?').get(id);

/**
 * Opens a payment session for an order. Never throws at the customer for a rail failure:
 * it answers { available: false } and logs. Returns { available: true, approvalUrl } on success.
 */
export async function startPayment(orderId) {
  if (opening.has(orderId)) return { available: false, reason: 'busy' };
  opening.add(orderId);
  try {
    const order = getOrder(orderId);
    if (!order) throw new HttpError(404, 'შეკვეთა ვერ მოიძებნა');
    if (!PAYABLE.has(order.status)) throw new HttpError(409, 'ეს შეკვეთა უკვე დამუშავებულია');

    const rail = defaultRail();
    if (!rail.enabled()) {
      console.error(`[payments] rail "${rail.name}" unavailable; order ${order.id} stays re-payable`);
      return { available: false, reason: 'rail_unavailable' };
    }

    // Reuse a session that is still open on the same rail for the same amount (no new create).
    const freshAfter = new Date(Date.now() - (config.tbc.expirationMinutes - 3) * 60_000).toISOString();
    const open = db.prepare(`SELECT * FROM payment_attempts WHERE order_id = ? AND rail = ? AND status = 'pending'
      AND approval_url IS NOT NULL AND amount_minor = ? AND created_at > ? ORDER BY id DESC LIMIT 1`)
      .get(order.id, rail.name, order.total_minor, freshAfter);
    if (open) return { available: true, approvalUrl: open.approval_url, attemptId: open.id };

    const ts = nowIso();
    const merchantPaymentId = `BZ${order.id}T${Date.now().toString(36)}${randomHex(3)}`.toUpperCase();
    const ins = db.prepare(`INSERT INTO payment_attempts (order_id, rail, status, amount_minor, currency, merchant_payment_id, created_at, updated_at)
      VALUES (?, ?, 'opening', ?, ?, ?, ?, ?)`).run(order.id, rail.name, order.total_minor, order.currency, merchantPaymentId, ts, ts);
    const attempt = getAttempt(Number(ins.lastInsertRowid));

    let session;
    try {
      session = await rail.createSession(attempt, order);
    } catch (err) {
      const refused = err.reachedRail === false || (err.status >= 400 && err.status < 500);
      const status = refused ? 'failed' : 'unresolved'; // unresolved: the create may exist; never re-sent
      db.prepare(`UPDATE payment_attempts SET status = ?, flag = ?, flag_evidence = ?, updated_at = ? WHERE id = ? AND status = 'opening'`)
        .run(status, refused ? null : 'create_answer_lost', JSON.stringify({ message: err.message, status: err.status, body: err.body }), nowIso(), attempt.id);
      console.error(`[payments] create failed attempt=${attempt.id} order=${order.id} -> ${status}: ${err.message}`);
      return { available: false, reason: 'rail_error' };
    }

    db.prepare(`UPDATE payment_attempts SET status = 'pending', rail_payment_id = ?, approval_url = ?, updated_at = ? WHERE id = ? AND status = 'opening'`)
      .run(session.railPaymentId, session.approvalUrl, nowIso(), attempt.id);

    // Settled by another attempt while we waited on the rail? Withhold the URL.
    if (!PAYABLE.has(getOrder(order.id).status)) {
      db.prepare("UPDATE payment_attempts SET status = 'void', updated_at = ? WHERE id = ? AND status = 'pending'").run(nowIso(), attempt.id);
      return { available: false, reason: 'already_settled' };
    }
    if (!session.approvalUrl) {
      console.error(`[payments] attempt=${attempt.id} created without approval_url`);
      return { available: false, reason: 'no_approval_url' };
    }
    return { available: true, approvalUrl: session.approvalUrl, attemptId: attempt.id };
  } finally {
    opening.delete(orderId);
  }
}

/** Fetches the receipt from the rail the attempt names and hands it to the settlement. */
export async function refreshAttempt(attemptId) {
  const a = getAttempt(attemptId);
  if (!a?.rail_payment_id) return { outcome: 'no_rail_payment_id' };
  let receipt;
  try {
    receipt = await getRail(a.rail).fetchReceipt(a);
  } catch (err) {
    db.prepare('UPDATE payment_attempts SET last_checked_at = ?, check_count = check_count + 1 WHERE id = ?').run(nowIso(), a.id);
    console.error(`[payments] receipt fetch failed attempt=${a.id}: ${err.message}`);
    return { outcome: 'fetch_failed' };
  }
  return settle(a.id, receipt);
}

/** Refreshes every open attempt of an order (used by the return page). */
export async function refreshOrder(orderId) {
  const open = db.prepare(`SELECT id FROM payment_attempts WHERE order_id = ? AND status IN ('pending','void') AND rail_payment_id IS NOT NULL`).all(orderId);
  const results = [];
  for (const { id } of open) results.push(await refreshAttempt(id));
  return results;
}

/** Full refund of a paid order. A lost answer is recorded as ambiguous and never re-sent. */
export async function refundOrder(orderId) {
  const order = getOrder(orderId);
  if (!order) throw new HttpError(404, 'შეკვეთა ვერ მოიძებნა');
  if (order.status !== 'paid' || !order.paid_attempt_id) throw new HttpError(409, 'დაბრუნება შესაძლებელია მხოლოდ გადახდილ შეკვეთაზე');
  if (db.prepare("SELECT 1 FROM refunds WHERE order_id = ? AND status IN ('succeeded','ambiguous')").get(orderId)) {
    throw new HttpError(409, 'ამ შეკვეთაზე დაბრუნება უკვე მოთხოვნილია');
  }
  const a = getAttempt(order.paid_attempt_id);
  const insRefund = db.prepare('INSERT INTO refunds (order_id, attempt_id, amount_minor, status, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  try {
    await getRail(a.rail).refund(a, a.amount_minor);
  } catch (err) {
    const refused = err.reachedRail === false || (err.status >= 400 && err.status < 500);
    const status = refused ? 'failed' : 'ambiguous';
    insRefund.run(order.id, a.id, a.amount_minor, status, JSON.stringify({ message: err.message, status: err.status, body: err.body }), nowIso());
    console.error(`[payments] refund ${status} order=${order.id}: ${err.message}`);
    return { ok: false, status, message: refused ? 'ბანკმა დაბრუნება უარყო' : 'პასუხი ვერ მივიღეთ — გადაამოწმეთ ბანკის პანელში, ხელახლა არ გაიგზავნება' };
  }
  tx(() => {
    const ts = nowIso();
    insRefund.run(order.id, a.id, a.amount_minor, 'succeeded', null, ts);
    db.prepare("UPDATE orders SET status = 'refunded', updated_at = ? WHERE id = ? AND status = 'paid'").run(ts, order.id);
    const items = db.prepare('SELECT product_id, qty FROM order_items WHERE order_id = ?').all(order.id);
    for (const it of items) db.prepare('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?').run(it.qty, ts, it.product_id);
  });
  await refreshAttempt(a.id).catch(() => {});
  return { ok: true, status: 'succeeded' };
}

/** Re-asks the rail about open attempts whose callback may have been lost. */
export function startSweep() {
  const tick = async () => {
    const cutoff = new Date(Date.now() - config.sweep.stuckAfterSec * 1000).toISOString();
    const rows = db.prepare(`SELECT id FROM payment_attempts
      WHERE status IN ('pending','void') AND rail_payment_id IS NOT NULL AND created_at < ? AND check_count < ?
      ORDER BY COALESCE(last_checked_at, '') ASC LIMIT 25`).all(cutoff, config.sweep.maxChecks);
    for (const { id } of rows) await refreshAttempt(id).catch((e) => console.error('[sweep]', e));
  };
  const timer = setInterval(() => tick().catch((e) => console.error('[sweep]', e)), config.sweep.intervalMs);
  timer.unref();
  return timer;
}
