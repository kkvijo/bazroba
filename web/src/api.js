export const TOKEN_KEY = 'bz_token';

export async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(data?.error || `შეცდომა (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const qs = (params) => {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();
  return s ? `?${s}` : '';
};

// Guest orders are remembered in this browser so the buyer can find them again.
const ORDERS_KEY = 'bz_orders';
export function rememberOrder(id, token) {
  const list = JSON.parse(localStorage.getItem(ORDERS_KEY) || '[]').filter((o) => o.id !== id);
  list.unshift({ id, token, at: new Date().toISOString() });
  localStorage.setItem(ORDERS_KEY, JSON.stringify(list.slice(0, 30)));
}
export const rememberedOrders = () => JSON.parse(localStorage.getItem(ORDERS_KEY) || '[]');
