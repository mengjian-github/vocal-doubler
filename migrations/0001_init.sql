-- Vocal Doubler: site Worker tables (apply with
--   npx wrangler d1 migrations apply DB --env preview --remote
--   npx wrangler d1 migrations apply DB --env production --remote
-- and again locally with --local for wrangler dev).

-- Google sign-in sessions (written by the platform auth bridge module, read by /api/auth/me).
CREATE TABLE IF NOT EXISTS shipsite_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT UNIQUE NOT NULL,
  user_sub TEXT NOT NULL,
  user_email TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- One-time OAuth state/proof attempts for the unified broker callback.
CREATE TABLE IF NOT EXISTS shipsite_auth_attempts (
  state_hash TEXT PRIMARY KEY,
  proof_hash TEXT NOT NULL,
  return_to TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  used_at_ms INTEGER
);

-- Maps a new Google OAuth client's sub to the site's stable user_sub by verified email.
CREATE TABLE IF NOT EXISTS shipsite_auth_identities (
  user_sub TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'google',
  provider_sub TEXT NOT NULL,
  email TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (provider, provider_sub)
);

-- One row per checkout, persisted before the buyer is redirected (orders.md).
CREATE TABLE IF NOT EXISTS shipsite_orders (
  id TEXT PRIMARY KEY,
  user_sub TEXT,
  tier TEXT NOT NULL,
  period TEXT NOT NULL,
  amount_usd INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'usd',
  status TEXT NOT NULL DEFAULT 'pending',
  provider TEXT NOT NULL DEFAULT 'stripe',
  mode TEXT NOT NULL DEFAULT 'test',
  project TEXT NOT NULL,
  stripe_session_id TEXT UNIQUE,
  stripe_subscription_id TEXT,
  stripe_customer_id TEXT,
  return_to TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- The buyer's current plan and monthly run counter (webhook/return write, /api/pay/plan reads).
CREATE TABLE IF NOT EXISTS shipsite_plans (
  user_sub TEXT PRIMARY KEY,
  tier TEXT NOT NULL DEFAULT 'free',
  status TEXT NOT NULL DEFAULT 'free',
  period TEXT,
  runs_used INTEGER NOT NULL DEFAULT 0,
  runs_reset_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Contact-form messages, read by the owner's Studio inbox.
CREATE TABLE IF NOT EXISTS shipsite_contact_messages (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  message TEXT NOT NULL,
  ip_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Aggregate analytics events (the measurement kit's POST /api/_site/events).
CREATE TABLE IF NOT EXISTS shipsite_events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT,
  props TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_orders_session ON shipsite_orders (stripe_session_id);
CREATE INDEX IF NOT EXISTS idx_orders_sub ON shipsite_orders (stripe_subscription_id);
CREATE INDEX IF NOT EXISTS idx_contact_created ON shipsite_contact_messages (created_at);
