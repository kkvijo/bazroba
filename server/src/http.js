export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

/** Wrap an async route so rejections reach the error handler. */
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function errorHandler(err, req, res, _next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, details: err.details });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'არასწორი JSON' });
  }
  console.error('[http] unhandled error', err);
  res.status(500).json({ error: 'სერვერის შეცდომა' });
}

// --- small validators -------------------------------------------------------

export function str(value, field, { min = 0, max = 255, required = true } = {}) {
  const s = typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
  if (!s) {
    if (required) throw new HttpError(422, `ველი "${field}" სავალდებულოა`, { field });
    return '';
  }
  if (s.length < min || s.length > max) {
    throw new HttpError(422, `ველი "${field}" უნდა იყოს ${min}-${max} სიმბოლო`, { field });
  }
  return s;
}

export function int(value, field, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const n = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new HttpError(422, `ველი "${field}" უნდა იყოს მთელი რიცხვი ${min}-${max}`, { field });
  }
  return n;
}

export function optionalInt(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number.parseInt(String(value), 10);
  return Number.isInteger(n) ? n : null;
}
