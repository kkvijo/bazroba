/**
 * The only code that may move a payment's or an order's money status.
 * The callback, the sweep, the return page and the simulator all end here.
 * Safe to call any number of times with the same receipt.
 */
import { db, nowIso, tx } from '../db.js';

const PENDING = new Set(['Created', 'Processing', 'WaitingConfirm', 'PaymentCompletionProcessing']);
const COMPLETED = new Set(['Succeeded']);
const FAILED = new Set(['Failed', 'Expired']);
const RETURNED = new Set(['Returned', 'PartialReturned', 'CancelPaymentProcessing']);
const OPEN = ['pending', 'unresolved', 'void'];
const OPEN_SQL = `('${OPEN.join("','")}')`;

class ClaimLost extends Error {}

function flag(attempt, code, receipt) {
  const evidence = JSON.stringify({ at: nowIso(), code, receipt: receipt?.raw ?? receipt ?? null });
  db.prepare('UPDATE payment_attempts SET flag = ?, flag_evidence = ?, updated_at = ? WHERE id = ?')
    .run(code, evidence, nowIso(), attempt.id);
  console.error(`[payments] FLAG ${code} attempt=${attempt.id} order=${attempt.order_id}`);
  return { outcome: 'flagged', flag: code };
}

export function settle(attemptId, receipt) {
  const a = db.prepare('SELECT * FROM payment_attempts WHERE id = ?').get(attemptId);
  if (!a) throw new Error(`settle: attempt ${attemptId} not found`);
  const ts = nowIso();
  db.prepare('UPDATE payment_attempts SET last_receipt = ?, last_checked_at = ?, check_count = check_count + 1, updated_at = ? WHERE id = ?')
    .run(JSON.stringify(receipt?.raw ?? receipt ?? null), ts, ts, a.id);

  // 1. Identity
  if (!receipt?.railPaymentId || receipt.railPaymentId !== a.rail_payment_id) return flag(a, 'identity_mismatch', receipt);
  if (receipt.merchantPaymentId != null && receipt.merchantPaymentId !== a.merchant_payment_id) return flag(a, 'echo_mismatch', receipt);

  // 2. Vocabulary
  const raw = receipt.rawStatus;
  if (PENDING.has(raw)) {
    if (a.status === 'completed' || a.status === 'failed') return flag(a, 'pending_after_terminal', receipt);
    return { outcome: 'pending' };
  }
  if (RETURNED.has(raw)) {
    const refunded = db.prepare("SELECT 1 FROM refunds WHERE attempt_id = ? AND status IN ('succeeded','ambiguous')").get(a.id);
    if (a.status === 'completed' && refunded) return { outcome: 'refund_confirmed' };
    return flag(a, 'unexpected_return', receipt);
  }
  const mapped = COMPLETED.has(raw) ? 'completed' : FAILED.has(raw) ? 'failed' : null;
  if (!mapped) return flag(a, 'unknown_status', receipt);

  // 4. Money (integers in minor units; unreadable = mismatch)
  const moneyOk = Number.isInteger(receipt.amountMinor) && receipt.currency === a.currency && receipt.amountMinor === a.amount_minor;

  // 3. Terminal records
  if (a.status === 'completed' || a.status === 'failed') {
    if (mapped !== a.status) return flag(a, 'contradicts_terminal', receipt);
    if (mapped === 'completed' && !moneyOk) return flag(a, 'repeat_amount_mismatch', receipt);
    return { outcome: 'noop' };
  }
  if (!OPEN.includes(a.status)) return flag(a, 'unexpected_attempt_state', receipt);

  if (mapped === 'failed') {
    tx(() => {
      db.prepare(`UPDATE payment_attempts SET status = 'failed', updated_at = ? WHERE id = ? AND status IN ${OPEN_SQL}`).run(ts, a.id);
      // The order stays re-payable; it moves to failed only from awaiting payment.
      db.prepare(`UPDATE orders SET status = 'failed', updated_at = ? WHERE id = ? AND status = 'awaiting_payment'
        AND NOT EXISTS (SELECT 1 FROM payment_attempts WHERE order_id = ? AND status = 'pending' AND id != ?)`)
        .run(ts, a.order_id, a.order_id, a.id);
    });
    return { outcome: 'failed' };
  }

  if (!moneyOk) return flag(a, 'amount_mismatch', receipt);

  // 5. The order: one guarded claim only one attempt can win.
  try {
    return tx(() => {
      const claim = db.prepare(`UPDATE orders SET status = 'paid', paid_attempt_id = ?, updated_at = ?
        WHERE id = ? AND status IN ('awaiting_payment','failed') AND paid_attempt_id IS NULL AND total_minor = ? AND currency = ?`)
        .run(a.id, ts, a.order_id, a.amount_minor, a.currency);
      const done = db.prepare(`UPDATE payment_attempts SET status = 'completed', updated_at = ? WHERE id = ? AND status IN ${OPEN_SQL}`)
        .run(ts, a.id);
      if (claim.changes !== 1 || done.changes !== 1) throw new ClaimLost();
      const items = db.prepare('SELECT product_id, qty FROM order_items WHERE order_id = ?').all(a.order_id);
      const dec = db.prepare('UPDATE products SET stock = MAX(stock - ?, 0), updated_at = ? WHERE id = ?');
      for (const it of items) dec.run(it.qty, ts, it.product_id);
      return { outcome: 'completed' };
    });
  } catch (err) {
    if (err instanceof ClaimLost) return flag(a, 'order_already_settled', receipt);
    throw err;
  }
}
