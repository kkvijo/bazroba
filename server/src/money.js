// ISO 4217 minor units for the currencies TBC Checkout accepts.
export const MINOR_UNITS = { GEL: 2, USD: 2, EUR: 2 };

/** Number or numeric string in major units -> integer minor units, or null when unreadable. */
export function toMinor(amount, currency) {
  const exp = MINOR_UNITS[currency];
  if (exp === undefined) return null;
  const n = typeof amount === 'string' && amount.trim() !== '' ? Number(amount) : amount;
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  return Math.round(n * 10 ** exp);
}

export function fromMinor(minor, currency) {
  const exp = MINOR_UNITS[currency] ?? 2;
  return Number((minor / 10 ** exp).toFixed(exp));
}

/** Strict user input: "12", "12.5", "12.50" -> 1250. Rejects more than two decimals. */
export function parsePriceInput(value) {
  const s = String(value ?? '').trim().replace(',', '.');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}
