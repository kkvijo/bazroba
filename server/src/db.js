import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';
import { seed } from './seed.js';

if (config.dbFile !== ':memory:') fs.mkdirSync(path.dirname(config.dbFile), { recursive: true });

export const db = new DatabaseSync(config.dbFile);
db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
if (config.dbFile !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone TEXT,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  icon TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY,
  seller_id INTEGER NOT NULL REFERENCES users(id),
  category_id INTEGER NOT NULL REFERENCES categories(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_minor INTEGER NOT NULL CHECK (price_minor > 0),
  currency TEXT NOT NULL DEFAULT 'GEL',
  condition TEXT NOT NULL DEFAULT 'new' CHECK (condition IN ('new','used')),
  stock INTEGER NOT NULL DEFAULT 1 CHECK (stock >= 0),
  location TEXT NOT NULL DEFAULT 'თბილისი',
  image_url TEXT,
  views INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','hidden','deleted')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id, status);
CREATE INDEX IF NOT EXISTS idx_products_seller ON products(seller_id);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY,
  public_token TEXT NOT NULL UNIQUE,
  buyer_user_id INTEGER REFERENCES users(id),
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  customer_email TEXT,
  address TEXT NOT NULL,
  city TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'awaiting_payment'
    CHECK (status IN ('awaiting_payment','paid','failed','cancelled','refunded')),
  total_minor INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'GEL',
  paid_attempt_id INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  title TEXT NOT NULL,
  unit_price_minor INTEGER NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0)
);
CREATE TABLE IF NOT EXISTS payment_attempts (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  rail TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('opening','pending','completed','failed','unresolved','void')),
  amount_minor INTEGER NOT NULL,
  currency TEXT NOT NULL,
  merchant_payment_id TEXT NOT NULL UNIQUE,
  rail_payment_id TEXT UNIQUE,
  approval_url TEXT,
  flag TEXT,
  flag_evidence TEXT,
  last_receipt TEXT,
  check_count INTEGER NOT NULL DEFAULT 0,
  last_checked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attempts_order ON payment_attempts(order_id);
CREATE TABLE IF NOT EXISTS refunds (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  attempt_id INTEGER NOT NULL REFERENCES payment_attempts(id),
  amount_minor INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('succeeded','ambiguous','failed')),
  detail TEXT,
  created_at TEXT NOT NULL
);
-- Local stand-in for the bank, used only by the simulator rail.
CREATE TABLE IF NOT EXISTS simulator_payments (
  pay_id TEXT PRIMARY KEY,
  merchant_payment_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL,
  charged_minor INTEGER,
  currency TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  author TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  text TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_reviews_product ON reviews(product_id);
-- Orders created by AI agents through the MCP create_checkout tool.
CREATE TABLE IF NOT EXISTS agent_orders (
  order_id TEXT PRIMARY KEY,
  items_json TEXT NOT NULL,
  subtotal_minor INTEGER NOT NULL,
  shipping_minor INTEGER NOT NULL DEFAULT 0,
  total_minor INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'GEL',
  status TEXT NOT NULL DEFAULT 'AWAITING_PAYMENT',
  payment_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`);

// Additive migrations for databases created before a column existed.
for (const [table, column, type] of [
  ['simulator_payments', 'result_code', 'TEXT'],
  ['products', 'title_en', 'TEXT'],
  ['products', 'subcategory', 'TEXT'],
  ['products', 'rating', 'REAL DEFAULT 4.6'],
]) {
  const has = db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
  if (!has) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}

export const nowIso = () => new Date().toISOString();

/** Run fn inside one write transaction. Never put network calls inside. */
export function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

seed(db, tx, nowIso);
