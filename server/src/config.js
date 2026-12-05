import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

if (!process.env.SKIP_DOTENV) {
  try {
    process.loadEnvFile(path.join(serverRoot, '.env'));
  } catch {
    // no .env file: defaults below apply
  }
}

const env = (name, fallback = '') => (process.env[name] ?? fallback).trim();

/** Integer setting with a floor, so a blank or zero value never means "wait for ever". */
function int(name, fallback, min) {
  const n = Number.parseInt(env(name), 10);
  return Math.max(Number.isFinite(n) ? n : fallback, min);
}

const stuckAfterSec = int('PAYMENT_STUCK_AFTER_SEC', 120, 30);
// TBC: default 12 minutes, recommended maximum 12.
const expirationMinutes = Math.min(int('TBC_EXPIRATION_MINUTES', 12, 5), 12);
// The sweep runs twice per stuck window; it keeps asking for the whole session lifetime,
// three times over, before it gives an attempt up to manual review.
const sweepIntervalSec = Math.max(15, Math.floor(stuckAfterSec / 2));
const sweepMaxChecks = Math.ceil((expirationMinutes * 60 + stuckAfterSec) / sweepIntervalSec) * 3;

export const config = {
  // API_PORT wins over PORT, so a PORT meant for the frontend dev server never moves the API.
  port: env('API_PORT') ? int('API_PORT', 4610, 1) : int('PORT', 4610, 1),
  // RENDER_EXTERNAL_URL is set by Render; an explicit PUBLIC_URL / API_PUBLIC_URL wins.
  publicUrl: (env('PUBLIC_URL') || env('RENDER_EXTERNAL_URL') || 'http://localhost:5173').replace(/\/$/, ''),
  apiPublicUrl: (env('API_PUBLIC_URL') || env('RENDER_EXTERNAL_URL') || 'http://localhost:4610').replace(/\/$/, ''),
  dbFile: env('DB_FILE') ? (env('DB_FILE') === ':memory:' ? ':memory:' : path.resolve(serverRoot, env('DB_FILE'))) : path.join(serverRoot, 'data', 'shop.db'),
  // Real payments in production need an explicit DB_FILE (a persistent disk): on an ephemeral
  // filesystem a restart would erase paid orders.
  dbFileExplicit: Boolean(env('DB_FILE')),
  isProduction: env('NODE_ENV') === 'production',
  // A public demo may run the payment simulator in production, but only when this is set
  // explicitly. No real money moves while it is on; never set it on the real shop.
  demoMode: env('DEMO_MODE').toLowerCase() === 'true',
  adminToken: env('ADMIN_TOKEN'),
  paymentRail: env('PAYMENT_RAIL').toLowerCase(),
  tbc: {
    apiBase: env('TBC_API_BASE', 'https://api.tbcbank.ge'),
    apiKey: env('TBC_API_KEY'),
    clientId: env('TBC_CLIENT_ID'),
    clientSecret: env('TBC_CLIENT_SECRET'),
    methods: env('TBC_METHODS', '5').split(',').map((m) => Number.parseInt(m, 10)).filter((m) => Number.isInteger(m) && m > 0),
    expirationMinutes,
    timeoutMs: int('TBC_TIMEOUT_MS', 15000, 1000),
  },
  sweep: {
    stuckAfterSec,
    intervalMs: sweepIntervalSec * 1000,
    maxChecks: sweepMaxChecks,
  },
  webDist: path.resolve(serverRoot, '..', 'web', 'dist'),
  // Seller details shown on the policy and contact pages (TBC go-live requires them).
  shop: {
    name: env('SHOP_NAME', 'ბაზრობა'),
    legalName: env('SHOP_LEGAL_NAME'),
    legalId: env('SHOP_LEGAL_ID'),
    address: env('SHOP_ADDRESS'),
    phone: env('SHOP_PHONE'),
    email: env('SHOP_EMAIL'),
    deliveryDays: env('SHOP_DELIVERY_DAYS', 'თბილისში 1-2, რეგიონებში 2-5 სამუშაო დღე'),
  },
};

/** The simulator rail runs in development, or in production only in explicit demo mode. */
export const simulatorAllowed = () => !config.isProduction || config.demoMode;
