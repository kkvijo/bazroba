/**
 * Payment rails. Every rail has the same shape:
 *   name, enabled(), createSession(attempt, order) -> { railPaymentId, approvalUrl }
 *   fetchReceipt(attempt) -> Receipt, refund(attempt, amountMinor)
 *
 * Receipt: { railPaymentId, merchantPaymentId|null, rawStatus, amountMinor|null, currency|null, raw }
 *
 * RailError.reachedRail: false = nothing was sent that could create money movement;
 * true with a 4xx status = the rail refused; anything else = outcome unknown.
 */
import { config, simulatorAllowed } from '../config.js';
import { db, nowIso } from '../db.js';
import { fromMinor, toMinor } from '../money.js';
import { randomToken } from '../security.js';

export class RailError extends Error {
  constructor(message, { reachedRail = 'unknown', status = null, body = null } = {}) {
    super(message);
    this.reachedRail = reachedRail;
    this.status = status;
    this.body = body;
  }
}

// --- null rail: payments switched off --------------------------------------

export const nullRail = {
  name: 'none',
  enabled: () => false,
  async createSession() { throw new RailError('payments are switched off (PAYMENT_RAIL unset)', { reachedRail: false }); },
  async fetchReceipt() { throw new RailError('null rail has no receipts', { reachedRail: false }); },
  async refund() { throw new RailError('null rail cannot refund', { reachedRail: false }); },
};

// --- simulator rail: a local fake bank for development ---------------------

export const simulatorRail = {
  name: 'simulator',
  enabled: simulatorAllowed,
  async createSession(attempt) {
    const payId = `sim_${randomToken(9)}`;
    db.prepare(`INSERT INTO simulator_payments (pay_id, merchant_payment_id, amount_minor, currency, status, created_at)
      VALUES (?, ?, ?, ?, 'Created', ?)`).run(payId, attempt.merchant_payment_id, attempt.amount_minor, attempt.currency, nowIso());
    return { railPaymentId: payId, approvalUrl: `${config.publicUrl}/pay/simulator/${payId}` };
  },
  async fetchReceipt(attempt) {
    const row = db.prepare('SELECT * FROM simulator_payments WHERE pay_id = ?').get(attempt.rail_payment_id);
    if (!row) throw new RailError('simulator: unknown payment', { reachedRail: true, status: 404 });
    return {
      railPaymentId: row.pay_id,
      merchantPaymentId: row.merchant_payment_id,
      rawStatus: row.status,
      amountMinor: row.charged_minor ?? row.amount_minor,
      currency: row.currency,
      // Shaped like TBC's GET payment response, so the order page reads both the same way.
      raw: { payId: row.pay_id, status: row.status, amount: (row.charged_minor ?? row.amount_minor) / 100, currency: row.currency, resultCode: row.result_code },
    };
  },
  async refund(attempt) {
    const r = db.prepare("UPDATE simulator_payments SET status = 'Returned' WHERE pay_id = ? AND status = 'Succeeded'").run(attempt.rail_payment_id);
    if (r.changes !== 1) throw new RailError('simulator: payment is not refundable', { reachedRail: true, status: 400 });
    return { ok: true };
  },
};

// --- TBC Checkout (tpay) ----------------------------------------------------
// Docs: https://developers.tbcbank.ge/docs/checkout-api-overview

let cachedToken = null;
const tbcConfigured = () => Boolean(config.tbc.apiKey && config.tbc.clientId && config.tbc.clientSecret);

async function tbcCall(path, { method = 'GET', json, form, token } = {}) {
  const headers = { apikey: config.tbc.apiKey, Accept: 'application/json' };
  let body;
  if (form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(form).toString();
  } else if (json) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(new URL(path, config.tbc.apiBase), { method, headers, body, signal: AbortSignal.timeout(config.tbc.timeoutMs) });
  } catch (err) {
    throw new RailError(`TBC ${method} ${path} failed: ${err.name}`, { reachedRail: 'unknown' });
  }
  const text = await res.text().catch(() => '');
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON body */ }
  if (!res.ok) {
    if (res.status === 401) cachedToken = null;
    throw new RailError(`TBC ${method} ${path} -> HTTP ${res.status}`, { reachedRail: true, status: res.status, body: data ?? text.slice(0, 500) });
  }
  return data;
}

async function tbcToken() {
  if (cachedToken && cachedToken.expiresAt - 60_000 > Date.now()) return cachedToken.value;
  const data = await tbcCall('/v1/tpay/access-token', {
    method: 'POST',
    form: { client_id: config.tbc.clientId, client_secret: config.tbc.clientSecret },
  });
  if (!data?.access_token) throw new RailError('TBC token response had no access_token', { reachedRail: true });
  const lifetimeSec = Math.max(Number.parseInt(data.expires_in, 10) || 3600, 120);
  cachedToken = { value: data.access_token, expiresAt: Date.now() + lifetimeSec * 1000 };
  return cachedToken.value;
}

function tbcReceipt(data) {
  return {
    railPaymentId: data?.payId ?? null,
    merchantPaymentId: data?.merchantPaymentId ?? null, // not documented on GET; tolerated when absent
    rawStatus: data?.status ?? null,
    amountMinor: toMinor(data?.amount, data?.currency),
    currency: data?.currency ?? null,
    raw: data,
  };
}

export const tbcRail = {
  name: 'tbc',
  enabled: tbcConfigured,
  async createSession(attempt, order) {
    let token;
    try {
      token = await tbcToken();
    } catch (err) {
      err.reachedRail = false; // the token call creates no payment
      throw err;
    }
    const total = fromMinor(attempt.amount_minor, attempt.currency);
    // Never retried: a re-sent create is how one order becomes two payments at the bank.
    const data = await tbcCall('/v1/tpay/payments', {
      method: 'POST',
      token,
      json: {
        // Field names as in TBC's parameter table ("subtotal"); their sample writes "subTotal".
        amount: { currency: attempt.currency, total, subtotal: total, tax: 0, shipping: 0 },
        returnurl: `${config.publicUrl}/orders/${order.id}?t=${encodeURIComponent(order.public_token)}`,
        callbackUrl: `${config.apiPublicUrl}/api/payments/tbc/callback`,
        expirationMinutes: config.tbc.expirationMinutes,
        ...(config.tbc.methods.length ? { methods: config.tbc.methods } : {}),
        language: 'KA',
        merchantPaymentId: attempt.merchant_payment_id,
        description: `შეკვეთა #${order.id}`.slice(0, 30),
        preAuth: false,
      },
    });
    if (!data?.payId) throw new RailError('TBC create returned no payId', { reachedRail: 'unknown', body: data });
    const approval = Array.isArray(data.links) ? data.links.find((l) => l?.rel === 'approval_url') : null;
    return { railPaymentId: String(data.payId), approvalUrl: approval?.uri ?? null };
  },
  async fetchReceipt(attempt) {
    const path = `/v1/tpay/payments/${encodeURIComponent(attempt.rail_payment_id)}`;
    try {
      return tbcReceipt(await tbcCall(path, { token: await tbcToken() }));
    } catch (err) {
      if (err.status !== 401) throw err;
      return tbcReceipt(await tbcCall(path, { token: await tbcToken() })); // reads are safe to retry once
    }
  },
  async refund(attempt, amountMinor) {
    return tbcCall(`/v1/tpay/payments/${encodeURIComponent(attempt.rail_payment_id)}/cancel`, {
      method: 'POST',
      token: await tbcToken(),
      json: { amount: fromMinor(amountMinor, attempt.currency) },
    });
  },
};

const RAILS = { tbc: tbcRail, simulator: simulatorRail };

/** The rail an existing attempt names. Unknown names resolve to the null rail. */
export const getRail = (name) => RAILS[name] ?? nullRail;

/** The rail a new attempt opens on. */
export function defaultRail() {
  const rail = getRail(config.paymentRail);
  if (rail === simulatorRail && !simulatorAllowed()) {
    console.error('[payments] PAYMENT_RAIL=simulator refused in production (DEMO_MODE is not true); payments are off');
    return nullRail;
  }
  if (rail === tbcRail && config.isProduction) {
    if (config.demoMode) {
      console.error('[payments] PAYMENT_RAIL=tbc refused while DEMO_MODE=true (the site tells buyers no real money moves); payments are off');
      return nullRail;
    }
    if (!config.dbFileExplicit) {
      console.error('[payments] PAYMENT_RAIL=tbc refused: set DB_FILE on a persistent disk first; payments are off');
      return nullRail;
    }
  }
  return rail;
}

export function railStatus() {
  const rail = defaultRail();
  return { rail: rail.name, available: rail.enabled() };
}
