import { Router } from 'express';
import { db, nowIso } from './db.js';
import { config } from './config.js';
import { HttpError, ah, str } from './http.js';
import { hashPassword, randomToken, safeEqual, sha256, verifyPassword } from './security.js';

const SESSION_DAYS = 30;

function createSession(userId) {
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString();
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), userId, expires);
  return token;
}

const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone });

/** Attaches req.user when a valid bearer token is present. Never rejects. */
export function loadUser(req, _res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (token) {
    const row = db.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ?`).get(sha256(token), nowIso());
    if (row) req.user = row;
  }
  next();
}

export function requireUser(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'გთხოვთ, გაიაროთ ავტორიზაცია'));
  next();
}

export function requireAdmin(req, _res, next) {
  if (!config.adminToken) return next(new HttpError(503, 'ადმინ API გამორთულია (ADMIN_TOKEN არ არის მითითებული)'));
  if (!safeEqual(req.get('x-admin-token') || '', config.adminToken)) return next(new HttpError(401, 'არასწორი ადმინის ტოკენი'));
  next();
}

export const authRouter = Router();

authRouter.post('/register', ah(async (req, res) => {
  const name = str(req.body?.name, 'სახელი', { min: 2, max: 80 });
  const email = str(req.body?.email, 'ელფოსტა', { max: 160 }).toLowerCase();
  const phone = str(req.body?.phone, 'ტელეფონი', { min: 5, max: 30 });
  const password = str(req.body?.password, 'პაროლი', { min: 8, max: 200 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(422, 'ელფოსტა არასწორია', { field: 'email' });
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new HttpError(409, 'ეს ელფოსტა უკვე რეგისტრირებულია');
  const r = db.prepare('INSERT INTO users (name, email, phone, password_hash, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(name, email, phone, hashPassword(password), nowIso());
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid);
  res.status(201).json({ token: createSession(user.id), user: publicUser(user) });
}));

authRouter.post('/login', ah(async (req, res) => {
  const email = str(req.body?.email, 'ელფოსტა', { max: 160 }).toLowerCase();
  const password = str(req.body?.password, 'პაროლი', { max: 200 });
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !verifyPassword(password, user.password_hash)) throw new HttpError(401, 'ელფოსტა ან პაროლი არასწორია');
  res.json({ token: createSession(user.id), user: publicUser(user) });
}));

authRouter.get('/me', requireUser, (req, res) => res.json({ user: publicUser(req.user) }));

authRouter.post('/logout', (req, res) => {
  const header = req.get('authorization') || '';
  if (header.startsWith('Bearer ')) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(header.slice(7).trim()));
  res.json({ ok: true });
});
