import { db, nowIso } from './db.js';
import { HttpError, int, optionalInt, str } from './http.js';
import { parsePriceInput } from './money.js';

const COLS = `p.*, c.slug AS category_slug, c.name AS category_name, c.icon AS category_icon,
  u.name AS seller_name, u.phone AS seller_phone, u.created_at AS seller_since`;
const FROM = 'FROM products p JOIN categories c ON c.id = p.category_id JOIN users u ON u.id = p.seller_id';

export function toProduct(row, { withContact = false } = {}) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    priceMinor: row.price_minor,
    currency: row.currency,
    condition: row.condition,
    stock: row.stock,
    location: row.location,
    imageUrl: row.image_url || null,
    views: row.views,
    status: row.status,
    createdAt: row.created_at,
    category: { slug: row.category_slug, name: row.category_name, icon: row.category_icon },
    seller: {
      id: row.seller_id,
      name: row.seller_name,
      since: row.seller_since,
      ...(withContact ? { phone: row.seller_phone } : {}),
    },
  };
}

const SORTS = {
  new: 'p.created_at DESC',
  price_asc: 'p.price_minor ASC',
  price_desc: 'p.price_minor DESC',
  popular: 'p.views DESC',
};

export function listCategories() {
  return db.prepare(`SELECT c.slug, c.name, c.icon,
      (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.status = 'active') AS count
    FROM categories c ORDER BY c.sort`).all();
}

export function searchProducts(query = {}, { includeHidden = false, sellerId = null } = {}) {
  const where = [includeHidden ? "p.status != 'deleted'" : "p.status = 'active'"];
  const params = [];
  const q = String(query.q ?? '').trim().slice(0, 100);
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    where.push("(p.title LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\')");
    params.push(like, like);
  }
  if (query.category) { where.push('c.slug = ?'); params.push(String(query.category)); }
  const min = query.min !== undefined && query.min !== '' ? parsePriceInput(query.min) : null;
  const max = query.max !== undefined && query.max !== '' ? parsePriceInput(query.max) : null;
  if (min !== null) { where.push('p.price_minor >= ?'); params.push(min); }
  if (max !== null) { where.push('p.price_minor <= ?'); params.push(max); }
  if (query.condition === 'new' || query.condition === 'used') { where.push('p.condition = ?'); params.push(query.condition); }
  if (query.status && includeHidden) { where.push('p.status = ?'); params.push(String(query.status)); }
  if (sellerId) { where.push('p.seller_id = ?'); params.push(sellerId); }

  const pageSize = Math.min(Math.max(optionalInt(query.pageSize) ?? 24, 1), 100);
  const page = Math.max(optionalInt(query.page) ?? 1, 1);
  const w = where.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) AS n ${FROM} WHERE ${w}`).get(...params).n;
  const rows = db.prepare(`SELECT ${COLS} ${FROM} WHERE ${w}
    ORDER BY ${SORTS[query.sort] ?? SORTS.new}, p.id DESC LIMIT ? OFFSET ?`).all(...params, pageSize, (page - 1) * pageSize);
  return { items: rows.map((r) => toProduct(r)), total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

export function getProductRow(id, { includeHidden = false } = {}) {
  const row = db.prepare(`SELECT ${COLS} ${FROM} WHERE p.id = ?`).get(id);
  if (!row || row.status === 'deleted' || (!includeHidden && row.status !== 'active')) return null;
  return row;
}

export function similarProducts(row, limit = 8) {
  return db.prepare(`SELECT ${COLS} ${FROM} WHERE p.category_id = ? AND p.id != ? AND p.status = 'active'
    ORDER BY p.views DESC LIMIT ?`).all(row.category_id, row.id, limit).map((r) => toProduct(r));
}

/** Validates product input. With partial=true only given fields are checked. */
export function validateProductInput(body = {}, { partial = false } = {}) {
  const out = {};
  const has = (k) => body[k] !== undefined;
  if (!partial || has('title')) out.title = str(body.title, 'სათაური', { min: 3, max: 120 });
  if (!partial || has('description')) out.description = str(body.description, 'აღწერა', { max: 4000, required: false });
  if (!partial || has('price')) {
    const minor = parsePriceInput(body.price);
    if (!minor || minor <= 0) throw new HttpError(422, 'ფასი არასწორია (მაგ. 120 ან 99.90)', { field: 'price' });
    out.price_minor = minor;
  }
  if (!partial || has('category')) {
    const cat = db.prepare('SELECT id FROM categories WHERE slug = ?').get(String(body.category ?? ''));
    if (!cat) throw new HttpError(422, 'კატეგორია არასწორია', { field: 'category' });
    out.category_id = cat.id;
  }
  if (!partial || has('condition')) {
    const c = body.condition ?? 'new';
    if (c !== 'new' && c !== 'used') throw new HttpError(422, 'მდგომარეობა უნდა იყოს new ან used', { field: 'condition' });
    out.condition = c;
  }
  if (!partial || has('stock')) out.stock = int(body.stock ?? 1, 'რაოდენობა', { min: 0, max: 100000 });
  if (!partial || has('location')) out.location = str(body.location ?? 'თბილისი', 'მდებარეობა', { min: 2, max: 60 });
  if (!partial || has('imageUrl')) {
    const url = str(body.imageUrl, 'სურათის ბმული', { max: 1000, required: false });
    if (url && !/^https?:\/\//i.test(url)) throw new HttpError(422, 'სურათის ბმული უნდა იწყებოდეს http(s)://', { field: 'imageUrl' });
    out.image_url = url || null;
  }
  if (has('status')) {
    if (!['active', 'hidden'].includes(body.status)) throw new HttpError(422, 'სტატუსი უნდა იყოს active ან hidden', { field: 'status' });
    out.status = body.status;
  }
  return out;
}

export function createProduct(sellerId, body) {
  const v = validateProductInput(body);
  const ts = nowIso();
  const r = db.prepare(`INSERT INTO products
    (seller_id, category_id, title, description, price_minor, condition, stock, location, image_url, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(sellerId, v.category_id, v.title, v.description, v.price_minor, v.condition, v.stock, v.location, v.image_url, v.status ?? 'active', ts, ts);
  return toProduct(getProductRow(Number(r.lastInsertRowid), { includeHidden: true }), { withContact: true });
}

export function updateProduct(id, body) {
  const v = validateProductInput(body, { partial: true });
  const keys = Object.keys(v);
  if (keys.length) {
    db.prepare(`UPDATE products SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ? AND status != 'deleted'`)
      .run(...keys.map((k) => v[k]), nowIso(), id);
  }
  const row = getProductRow(id, { includeHidden: true });
  if (!row) throw new HttpError(404, 'პროდუქტი ვერ მოიძებნა');
  return toProduct(row, { withContact: true });
}

export function deleteProduct(id) {
  const r = db.prepare("UPDATE products SET status = 'deleted', updated_at = ? WHERE id = ? AND status != 'deleted'").run(nowIso(), id);
  if (r.changes === 0) throw new HttpError(404, 'პროდუქტი ვერ მოიძებნა');
}
