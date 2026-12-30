// Vocal Doubler's own Worker API: sign-in session reads, Stripe checkout and
// webhook fulfillment, the plan/limits endpoint, the contact form and the
// measurement kit's event intake. Audio never leaves the visitor's browser;
// this file only handles accounts, sales and messages.
import { handleShipsiteAuth } from "../lib/shipsite-auth.mjs";
import { handleShipsiteRelay } from "../lib/shipsite-relay.mjs";

const encoder = new TextEncoder();
const readyDb = new WeakMap();

const TIERS = {
  free: { name: "Free", checkout: "disabled",
    limits: { usage_per_month: 30, max_file_seconds: 180, max_batch_files: 1, saved_presets: 0 } },
  pro: { name: "Pro", price_usd: 12, period: "month", productEnv: "STRIPE_PRODUCT_PRO",
    priceEnv: "STRIPE_PRICE_PRO", promoEnv: "STRIPE_PROMO_FIRST_MONTH", intro_usd: 5,
    limits: { usage_per_month: 500, max_file_seconds: 900, max_batch_files: 5, saved_presets: 20 } },
  "pro-annual": { name: "Pro", price_usd: 120, period: "year", productEnv: "STRIPE_PRODUCT_PRO",
    priceEnv: "STRIPE_PRICE_PRO_ANNUAL",
    limits: { usage_per_month: 500, max_file_seconds: 900, max_batch_files: 5, saved_presets: 20 } },
  studio: { name: "Studio", price_usd: 24, period: "month", productEnv: "STRIPE_PRODUCT_STUDIO",
    priceEnv: "STRIPE_PRICE_STUDIO",
    limits: { usage_per_month: 3000, max_file_seconds: 3600, max_batch_files: 25, saved_presets: 200 } },
  "studio-annual": { name: "Studio", price_usd: 240, period: "year", productEnv: "STRIPE_PRODUCT_STUDIO",
    priceEnv: "STRIPE_PRICE_STUDIO_ANNUAL",
    limits: { usage_per_month: 3000, max_file_seconds: 3600, max_batch_files: 25, saved_presets: 200 } },
};

function json(body, status = 200, headers = {}) {
  const out = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
  for (const [k, v] of Object.entries(headers)) out.set(k, v);
  return new Response(JSON.stringify(body), { status, headers: out });
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function evId() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return "evs_" + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function writeEvent(env, name, path, props) {
  try {
    await ensureTables(env);
    await env.DB.prepare("INSERT INTO shipsite_events (id,name,path,props) VALUES (?,?,?,?)")
      .bind(evId(), name, path || null, props ? JSON.stringify(props) : null).run();
  } catch { /* analytics never breaks a purchase or a page */ }
}

function getCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(/;\s*/)) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq) === name) return part.slice(eq + 1);
  }
  return null;
}

function wantsJson(request) {
  return /application\/json/i.test(request.headers.get("Accept") || "");
}

// A browser navigation — a visitor clicking a link — asks for HTML, not the
// page's own fetch calls, which send Accept: application/json.
function isBrowserNavigation(request) {
  if ((request.headers.get("Sec-Fetch-Mode") || "").toLowerCase() === "navigate") return true;
  return !wantsJson(request) && /text\/html/i.test(request.headers.get("Accept") || "");
}

function isProbe(request) { return Boolean(request.headers.get("x-shipsite-probe")); }

function isCrawler(request) {
  return /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|linkedinbot|whatsapp/i
    .test(request.headers.get("User-Agent") || "");
}

function safeSitePath(value, fallback = "/") {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return fallback;
  if (!/^\/[A-Za-z0-9/_-]*$/.test(value)) return fallback;
  return value;
}

function nextResetIso() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
}

// The Worker picks its keys by the environment it runs in, never by which keys it finds.
// Non-production (preview) environments are test-only: they use PAYMENT_TEST_SECRET_KEY
// and never fall back to the live PAYMENT_SECRET_KEY, so a preview deployment can never
// select a live key even if production vars leak into it.
function stripeKey(env) {
  if (env.SHIPSITE_ENVIRONMENT !== "production") {
    return env.PAYMENT_TEST_SECRET_KEY || "";
  }
  return env.PAYMENT_SECRET_KEY || "";
}

function keysBound(env) { return Boolean(stripeKey(env)); }

function chargeMode(env) {
  // Preview can never charge live: only a production environment holding a live key reports "live".
  if (env.SHIPSITE_ENVIRONMENT !== "production") return "test";
  return /^sk_live_|^rk_live_/.test(stripeKey(env)) ? "live" : "test";
}

async function ensureTables(env) {
  if (!env.DB) throw new Error("db_missing");
  let ready = readyDb.get(env.DB);
  if (!ready) {
    ready = env.DB.batch([
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS shipsite_sessions (id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, user_sub TEXT NOT NULL, user_email TEXT NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')))`),
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS shipsite_auth_attempts (state_hash TEXT PRIMARY KEY, proof_hash TEXT NOT NULL, return_to TEXT NOT NULL, expires_at_ms INTEGER NOT NULL, used_at_ms INTEGER)`),
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS shipsite_auth_identities (user_sub TEXT NOT NULL, provider TEXT NOT NULL DEFAULT 'google', provider_sub TEXT NOT NULL, email TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (provider, provider_sub))`),
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS shipsite_orders (id TEXT PRIMARY KEY, user_sub TEXT, tier TEXT NOT NULL, period TEXT NOT NULL, amount_usd INTEGER NOT NULL, currency TEXT NOT NULL DEFAULT 'usd', status TEXT NOT NULL DEFAULT 'pending', provider TEXT NOT NULL DEFAULT 'stripe', mode TEXT NOT NULL DEFAULT 'test', project TEXT NOT NULL, stripe_session_id TEXT UNIQUE, stripe_subscription_id TEXT, stripe_customer_id TEXT, return_to TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')))`),
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS shipsite_plans (user_sub TEXT PRIMARY KEY, tier TEXT NOT NULL DEFAULT 'free', status TEXT NOT NULL DEFAULT 'free', period TEXT, runs_used INTEGER NOT NULL DEFAULT 0, runs_reset_at TEXT, updated_at TEXT NOT NULL DEFAULT (datetime('now')))`),
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS shipsite_contact_messages (id TEXT PRIMARY KEY, email TEXT NOT NULL, message TEXT NOT NULL, ip_hash TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))`),
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS shipsite_events (id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT, props TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))`),
      env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_orders_session ON shipsite_orders (stripe_session_id)`),
      env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_orders_sub ON shipsite_orders (stripe_subscription_id)`),
      env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_contact_created ON shipsite_contact_messages (created_at)`),
    ]).then(() => true).catch((error) => { readyDb.delete(env.DB); throw error; });
    readyDb.set(env.DB, ready);
  }
  await ready;
}

async function sessionUser(request, env) {
  if (!env.DB) return null;
  const token = getCookie(request, "shipsite_session");
  if (!token || !/^[A-Za-z0-9_-]{20,}$/.test(token)) return null;
  try {
    await ensureTables(env);
    const row = await env.DB.prepare(
      "SELECT id,user_sub,user_email,expires_at FROM shipsite_sessions WHERE token_hash=? AND expires_at>?"
    ).bind(await sha256Hex(token), new Date().toISOString()).first();
    return row ? { sessionId: row.id, userSub: row.user_sub, email: row.user_email } : null;
  } catch { return null; }
}

async function planForUser(env, userSub) {
  await ensureTables(env);
  const row = await env.DB.prepare(
    "SELECT tier,status,period,runs_used,runs_reset_at FROM shipsite_plans WHERE user_sub=?"
  ).bind(userSub).first();
  if (!row || row.status !== "active" || !TIERS[row.tier] || TIERS[row.tier].checkout === "disabled") {
    return { tier: "free", status: "free", period: null, limits: TIERS.free.limits, runs_used: 0, runs_reset_at: nextResetIso() };
  }
  return { tier: row.tier, status: row.status, period: row.period, limits: TIERS[row.tier].limits, runs_used: Number(row.runs_used) || 0, runs_reset_at: row.runs_reset_at || nextResetIso() };
}

async function stripeCall(env, path, params, method = "POST") {
  const key = stripeKey(env);
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: method === "POST" ? new URLSearchParams(params).toString() : undefined,
  });
  return response.json();
}

// Grant a paid plan from a verified order, atomically and idempotently.
function grantPlanStmt(env, order) {
  return env.DB.prepare(
    `INSERT INTO shipsite_plans (user_sub,tier,status,period,runs_used,runs_reset_at,updated_at)
     VALUES (?,?,?,?,0,?,datetime('now'))
     ON CONFLICT(user_sub) DO UPDATE SET tier=excluded.tier, status=excluded.status,
       period=excluded.period, updated_at=datetime('now')`
  ).bind(order.user_sub, order.tier, "active", order.period, nextResetIso());
}

async function grantPlan(env, order) {
  await ensureTables(env);
  await grantPlanStmt(env, order).run();
}

async function endPlan(env, userSub) {
  await ensureTables(env);
  await env.DB.prepare(
    `INSERT INTO shipsite_plans (user_sub,tier,status,period,runs_used,runs_reset_at,updated_at)
     VALUES (?,'free','free',NULL,0,?,datetime('now'))
     ON CONFLICT(user_sub) DO UPDATE SET tier='free', status='free', updated_at=datetime('now')`
  ).bind(userSub || "unknown", nextResetIso()).run();
}

// Stripe event fulfillment shared by /api/pay/webhook and the owner's relay.
// The event given here is ALREADY signature-verified by the caller.
export async function fulfillStripeEvent(event, env) {
  const type = event?.type || "";
  const object = event?.data?.object || {};
  const metadata = object.metadata || {};
  if (!metadata.shipsite_project_id || metadata.shipsite_project_id !== env.SHIPSITE_PROJECT_ID) {
    return { handled: false, reason: "project_mismatch" };
  }
  const expectedMode = chargeMode(env);
  if (Boolean(event.livemode) !== (expectedMode === "live")) return { handled: false, reason: "mode_mismatch" };

  if (type === "checkout.session.completed") {
    const orderId = metadata.order_id;
    if (!orderId) return { handled: false, reason: "no_order" };
    await ensureTables(env);
    const order = await env.DB.prepare("SELECT * FROM shipsite_orders WHERE id=?").bind(orderId).first();
    if (!order || order.status === "paid" || order.status === "refunded") return { handled: true, already: true };
    const paid = object.payment_status === "paid" || object.status === "complete";
    if (paid) {
      // Verify the provider session against the saved checkout before granting anything.
      if (metadata.shipsite_tier_id && metadata.shipsite_tier_id !== order.tier) return { handled: false, reason: "tier_mismatch" };
      if (typeof object.amount_total === "number" && Number(order.amount_usd) !== Math.round(object.amount_total / 100)) {
        return { handled: false, reason: "amount_mismatch" };
      }
      if (!object.customer) return { handled: false, reason: "no_customer" };
      if (order.stripe_customer_id && order.stripe_customer_id !== object.customer) return { handled: false, reason: "buyer_mismatch" };
      // Commit the receipt and the access grant in one atomic transaction; a failure
      // throws so the receiver answers retryable and Stripe re-delivers the event.
      const stmts = [env.DB.prepare(
        `UPDATE shipsite_orders SET status='paid', stripe_session_id=?, stripe_subscription_id=?, stripe_customer_id=?, updated_at=datetime('now') WHERE id=?`
      ).bind(object.id || null, object.subscription || null, object.customer || null, orderId)];
      if (order.user_sub) stmts.push(grantPlanStmt(env, order));
      await env.DB.batch(stmts);
      try {
        await writeEvent(env, "purchase", "/api/pay/webhook", {
          plan: order.tier, amount_usd: order.amount_usd, order_id: await sha256Hex(orderId), test: !event.livemode,
        });
      } catch { /* analytics only — never hold fulfillment hostage */ }
      return { handled: true, granted: paid && Boolean(order.user_sub) };
    }
    await env.DB.prepare(
      `UPDATE shipsite_orders SET status='pending', stripe_session_id=?, stripe_subscription_id=?, stripe_customer_id=?, updated_at=datetime('now') WHERE id=?`
    ).bind(object.id || null, object.subscription || null, object.customer || null, orderId).run();
    return { handled: true, granted: false };
  }

  if (type === "customer.subscription.deleted" || type === "customer.subscription.canceled") {
    await ensureTables(env);
    const order = await env.DB.prepare(
      "SELECT user_sub,tier FROM shipsite_orders WHERE stripe_subscription_id=? AND status='paid' ORDER BY created_at DESC LIMIT 1"
    ).bind(object.id || "").first();
    if (!order) return { handled: false, reason: "no_order" };
    await endPlan(env, order.user_sub);
    await env.DB.prepare(`UPDATE shipsite_orders SET status='canceled', updated_at=datetime('now') WHERE stripe_subscription_id=? AND status='paid'`)
      .bind(object.id || "").run();
    return { handled: true };
  }

  if (type === "charge.refunded") {
    await ensureTables(env);
    const orderId = metadata.order_id;
    if (orderId) {
      const order = await env.DB.prepare("SELECT user_sub FROM shipsite_orders WHERE id=? AND status='paid'").bind(orderId).first();
      if (order) {
        await endPlan(env, order.user_sub);
        await env.DB.prepare(`UPDATE shipsite_orders SET status='refunded', updated_at=datetime('now') WHERE id=?`).bind(orderId).run();
        await writeEvent(env, "refund", "/api/pay/webhook", { plan: metadata.shipsite_tier_id || null, order_id: await sha256Hex(orderId), test: !event.livemode });
        return { handled: true };
      }
    }
    return { handled: false, reason: "no_order" };
  }

  return { handled: false, reason: "unhandled_type" };
}

async function verifyStripeSignature(request, bodyText, secret) {
  const header = request.headers.get("Stripe-Signature") || "";
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=").map((s) => s.trim())).filter((p) => p.length === 2 && p[0]));
  const timestamp = parts.t;
  if (!timestamp || !parts.v1 || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${bodyText}`));
  const expected = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return expected === parts.v1;
}

async function handleCheckout(request, env) {
  const url = new URL(request.url);
  const tierId = url.searchParams.get("plan") || "";
  const tier = TIERS[tierId];
  if (!tier || tier.checkout === "disabled") {
    // The page's own fetch calls get the JSON answer; a browser navigation
    // (a visitor clicking a link) must land on a page, never raw JSON.
    if (isCrawler(request)) return new Response("Not found", { status: 404 });
    if (!isBrowserNavigation(request)) return json({ error: "invalid_plan" }, 400);
    return Response.redirect(`${url.origin}/pricing/?checkout=unavailable`, 302);
  }
  if (isCrawler(request)) return new Response("Not found", { status: 404 });
  const backTo = safeSitePath(url.searchParams.get("next"), "/pricing/");
  const origin = url.origin;

  if (!keysBound(env)) {
    // The owner has not added the payment keys yet: nobody can buy, and the
    // browser gets a page answer, not raw JSON.
    if (wantsJson(request)) return json({ error: "payment_not_connected" }, 503);
    return Response.redirect(`${origin}${backTo}${backTo.includes("?") ? "&" : "?"}checkout=unavailable`, 302);
  }

  const funnel = {};
  for (const [param, key, pattern] of [
    ["offer", "offer", /^[a-z0-9][a-z0-9_.-]{0,39}$/],
    ["variant", "variant", /^[a-z0-9][a-z0-9_.-]{0,39}$/],
    ["moment", "moment", /^(wait|result|export|limit)$/],
  ]) {
    const value = url.searchParams.get(param);
    if (value && pattern.test(value)) funnel[key] = value;
  }
  const sfr = url.searchParams.get("sfr");
  if (sfr && /^[0-9a-f]{16}$/.test(sfr)) funnel.sfr = sfr;

  const user = await sessionUser(request, env);
  if (!user) {
    const wanted = `/api/pay/checkout?plan=${encodeURIComponent(tierId)}&next=${encodeURIComponent(backTo)}`;
    if (wantsJson(request)) return json({ error: "sign_in_required", next: wanted }, 401);
    // An unsigned buyer goes straight into sign-in with the checkout as its
    // return, so the sign-in return lands back on /api/pay/checkout and the
    // selected plan reaches Stripe without a second click on the pricing page.
    return Response.redirect(`${origin}/api/auth/google/start?returnTo=${encodeURIComponent(wanted)}`, 302);
  }
  if (!env.DB) return json({ error: "db_missing" }, 503);
  await ensureTables(env);

  const orderId = "ord_" + crypto.randomUUID().replace(/-/g, "");
  const useIntro = tierId === "pro" && funnel.offer !== "none";
  const params = {
    mode: "subscription",
    "line_items[0][price]": env[tier.priceEnv] || "",
    "line_items[0][quantity]": "1",
    client_reference_id: orderId,
    customer_email: user.email,
    success_url: `${origin}/api/pay/return?session_id={CHECKOUT_SESSION_ID}&order=${orderId}`,
    cancel_url: `${origin}${backTo}${backTo.includes("?") ? "&" : "?"}checkout=canceled&plan=${tierId}${funnel.offer ? `&offer=${funnel.offer}` : ""}`,
    "metadata[order_id]": orderId,
    "metadata[shipsite_project_id]": env.SHIPSITE_PROJECT_ID || "",
    "metadata[shipsite_tier_id]": tierId,
    "subscription_data[metadata][order_id]": orderId,
    "subscription_data[metadata][shipsite_project_id]": env.SHIPSITE_PROJECT_ID || "",
    "subscription_data[metadata][shipsite_tier_id]": tierId,
    allow_promotion_codes: "false",
  };
  if (useIntro && env[tier.promoEnv]) params["discounts[0][promotion_code]"] = env[tier.promoEnv];
  if (!env[tier.priceEnv]) {
    await writeEvent(env, "checkout_error", "/api/pay/checkout", { reason: "invalid_plan", probe: isProbe(request) ? 1 : undefined, test: chargeMode(env) === "test" ? true : undefined });
    return json({ error: "price_not_configured" }, 503);
  }
  if (funnel.offer) params["metadata[shipsite_offer]"] = funnel.offer;
  if (funnel.variant) params["metadata[shipsite_variant]"] = funnel.variant;
  if (funnel.moment) params["metadata[shipsite_moment]"] = funnel.moment;
  if (funnel.sfr) params["metadata[shipsite_ref]"] = funnel.sfr;
  if (funnel.plan) params["metadata[shipsite_plan]"] = funnel.plan;

  // Persist the opaque order before the buyer leaves.
  await env.DB.prepare(
    `INSERT INTO shipsite_orders (id,user_sub,tier,period,amount_usd,status,provider,mode,project,return_to)
     VALUES (?,?,?,?,?,'pending','stripe',?,?,?)`
  ).bind(orderId, user.userSub, tierId, tier.period, tier.price_usd, chargeMode(env), env.SHIPSITE_PROJECT_ID || "", backTo).run();

  let session;
  try {
    session = await stripeCall(env, "checkout/sessions", params);
  } catch {
    session = { error: { code: "timeout_or_network" } };
  }
  if (session?.url) {
    if (session.id) {
      await env.DB.prepare(`UPDATE shipsite_orders SET stripe_session_id=?, updated_at=datetime('now') WHERE id=?`)
        .bind(session.id, orderId).run();
    }
    await writeEvent(env, "checkout_started", "/api/pay/checkout", {
      plan_id: tierId, offer_id: funnel.offer, order_id: await sha256Hex(orderId),
      provider: "stripe", probe: isProbe(request) ? 1 : undefined, test: chargeMode(env) === "test" ? true : undefined,
    });
    return Response.redirect(session.url, 303);
  }
  const reason = session?.error?.code === "timeout_or_network" ? "timeout_or_network" : "other";
  await writeEvent(env, "checkout_error", "/api/pay/checkout", { reason, probe: isProbe(request) ? 1 : undefined, test: chargeMode(env) === "test" ? true : undefined });
  return Response.redirect(`${origin}${backTo}${backTo.includes("?") ? "&" : "?"}checkout=error`, 302);
}

async function handleReturn(request, env) {
  const url = new URL(request.url);
  if (!env.DB || !keysBound(env)) return json({ error: "payment_not_connected" }, 503);
  const sessionId = url.searchParams.get("session_id") || "";
  const orderId = url.searchParams.get("order") || "";
  if (!/^cs_(test|live)_?[A-Za-z0-9]+$/.test(sessionId) || !/^ord_[0-9a-f]{32}$/.test(orderId)) {
    return Response.redirect(`${url.origin}/pricing/?checkout=error`, 302);
  }
  await ensureTables(env);
  let order;
  try {
    order = await env.DB.prepare("SELECT * FROM shipsite_orders WHERE id=?").bind(orderId).first();
  } catch {
    // D1 unavailable: treat as pending so the signed webhook remains the grant path.
    if (wantsJson(request)) return json({ status: "pending", plan: null, paid: false });
    return Response.redirect(`${url.origin}/pricing/?checkout=pending`, 302);
  }
  if (!order || order.stripe_session_id && order.stripe_session_id !== sessionId) {
    return Response.redirect(`${url.origin}/pricing/?checkout=error`, 302);
  }
  const session = await stripeCall(env, `checkout/sessions/${sessionId}`, {}, "GET");
  let paid = session && !session.error && (session.payment_status === "paid" || session.status === "complete");
  if (paid) {
    // Verify this session belongs to this project's saved order before granting.
    const meta = session.metadata || {};
    if (meta.order_id !== orderId || meta.shipsite_project_id !== env.SHIPSITE_PROJECT_ID) {
      return Response.redirect(`${url.origin}/pricing/?checkout=error`, 302);
    }
    try {
      // Commit the paid order and the plan grant atomically; on failure the order
      // stays pending and the signed webhook grants instead.
      const update = env.DB.prepare(
        `UPDATE shipsite_orders SET status='paid', stripe_session_id=?, stripe_subscription_id=?, stripe_customer_id=?, updated_at=datetime('now') WHERE id=? AND status='pending'`
      ).bind(sessionId, session.subscription || null, session.customer || null, orderId);
      if (order.user_sub) {
        await env.DB.batch([update, grantPlanStmt(env, order)]);
      } else {
        await update.run();
      }
    } catch {
      // Leave the order pending; the webhook is the retryable path.
      paid = false;
    }
  }
  const backTo = safeSitePath(order.return_to, "/pricing/");
  const flag = paid ? "success" : (session && !session.error ? "pending" : "error");
  const sep = backTo.includes("?") ? "&" : "?";
  if (wantsJson(request)) {
    return json({ status: paid ? "paid" : "pending", plan: paid ? order.tier : null, paid: Boolean(paid) });
  }
  return Response.redirect(`${url.origin}${backTo}${sep}checkout=${flag}&plan=${order.tier}`, 302);
}

async function handleWebhook(request, env) {
  const bodyText = await request.text();
  const candidates = (env.SHIPSITE_ENVIRONMENT === "production"
    ? [env.PAYMENT_WEBHOOK_SECRET, env.PAYMENT_TEST_WEBHOOK_SECRET]
    : [env.PAYMENT_TEST_WEBHOOK_SECRET, env.PAYMENT_WEBHOOK_SECRET]
  ).filter((secret) => typeof secret === "string" && secret.length > 0);
  let verified = false;
  for (const secret of candidates) {
    if (await verifyStripeSignature(request, bodyText, secret)) {
      verified = true;
      break;
    }
  }
  if (!verified) return json({ error: "invalid_signature" }, 400);
  let event;
  try { event = JSON.parse(bodyText); } catch { return json({ error: "invalid_body" }, 400); }
  // Fulfillment must be committed before acknowledging: any failure here answers
  // 500 so the provider re-delivers and the grant is retried (never lost).
  let outcome;
  try {
    outcome = await fulfillStripeEvent(event, env);
  } catch {
    return json({ error: "retryable_fulfillment_failure" }, 500);
  }
  if (outcome && outcome.handled === false) {
    // Verified but conflicting with the saved checkout (project, tier, amount, buyer):
    // acknowledge without side effects and leave the order ungranted.
    return json({ received: true, rejected: outcome.reason || "mismatch" }, 200);
  }
  try {
    if (event?.type === "checkout.session.completed" && event?.data?.object?.metadata?.shipsite_project_id === env.SHIPSITE_PROJECT_ID) {
      // checkout_completed is written once, after verified payment (orders.md).
      const obj = event.data.object;
      await writeEvent(env, "checkout_completed", "/api/pay/webhook", {
        plan: obj.metadata?.shipsite_tier_id || null,
        amount_usd: typeof obj.amount_total === "number" ? Math.round(obj.amount_total / 100) : null,
        test: !event.livemode,
      });
    }
    if (event?.type === "checkout.session.expired") {
      await writeEvent(env, "checkout_expired", "/api/pay/webhook", { order_id: event.data?.object?.metadata?.order_id ? await sha256Hex(event.data.object.metadata.order_id) : null, test: !event.livemode });
    }
    if (event?.type === "checkout.session.async_payment_failed") {
      await writeEvent(env, "payment_failed", "/api/pay/webhook", { order_id: event.data?.object?.metadata?.order_id ? await sha256Hex(event.data.object.metadata.order_id) : null, test: !event.livemode });
    }
  } catch { /* never fail an acknowledged provider notification with side effects */ }
  return json({ received: true }, 200);
}

async function handlePayPlan(request, env) {
  const plans = Object.fromEntries(
    Object.entries(TIERS).map(([id, t]) => [id, { limits: t.limits }])
  );
  try {
    const url = new URL(request.url);
    const sessionId = url.searchParams.get("session_id") || "";
    if (sessionId) {
      if (!env.DB) return json({ status: "pending", plan: null, paid: false, plans });
      await ensureTables(env);
      const order = await env.DB.prepare("SELECT status,tier FROM shipsite_orders WHERE stripe_session_id=?").bind(sessionId).first();
      const status = order ? order.status : "pending";
      const granted = status === "paid" || status === "refunded" || status === "canceled";
      return json({ status: status === "paid" ? "active" : status, plan: granted ? order.tier : null, paid: granted, plans });
    }
    const user = await sessionUser(request, env);
    if (!user) {
      return json({ tier: "free", status: "free", limits: TIERS.free.limits, runs_used: 0, runs_reset_at: nextResetIso(), plans });
    }
    return json({ ...(await planForUser(env, user.userSub)), plans });
  } catch {
    return json({ tier: "free", status: "free", limits: TIERS.free.limits, runs_used: 0, runs_reset_at: nextResetIso(), plans });
  }
}

async function handlePayPortal(request, env) {
  const origin = new URL(request.url).origin;
  const user = await sessionUser(request, env);
  if (!user) {
    if (wantsJson(request)) return json({ error: "sign_in_required" }, 401);
    return Response.redirect(`${origin}/pricing/?checkout=sign_in_required`, 302);
  }
  if (!keysBound(env)) {
    if (wantsJson(request)) return json({ error: "payment_not_connected" }, 503);
    return Response.redirect(`${origin}/pricing/?billing=unavailable`, 302);
  }
  await ensureTables(env);
  const customer = await env.DB.prepare(
    "SELECT stripe_customer_id FROM shipsite_orders WHERE user_sub=? AND stripe_customer_id IS NOT NULL ORDER BY created_at DESC LIMIT 1"
  ).bind(user.userSub).first();
  if (!customer?.stripe_customer_id) {
    if (isBrowserNavigation(request) && !wantsJson(request)) {
      return Response.redirect(`${origin}/pricing/?billing=none`, 302);
    }
    return json({ error: "no_subscription" }, 404);
  }
  const portal = await stripeCall(env, "billing_portal/sessions", {
    customer: customer.stripe_customer_id,
    return_url: `${origin}/pricing/`,
  });
  if (portal?.url) {
    if (isBrowserNavigation(request) && !wantsJson(request)) {
      return Response.redirect(portal.url, 302);
    }
    return json({ url: portal.url });
  }
  if (isBrowserNavigation(request) && !wantsJson(request)) {
    return Response.redirect(`${origin}/pricing/?billing=unavailable`, 302);
  }
  return json({ error: "portal_unavailable" }, 503);
}

async function handlePayStatus(request, env) {
  const products = {};
  for (const [tierId, tier] of Object.entries(TIERS)) {
    if (tier.productEnv && env[tier.productEnv]) products[tierId] = env[tier.productEnv];
  }
  return json({ keysBound: keysBound(env), mode: chargeMode(env), project: env.SHIPSITE_PROJECT_ID || null, products });
}

async function handleAuthMe(request, env) {
  const user = await sessionUser(request, env);
  if (!user) return json({ user: null, plan: { tier: "free", limits: TIERS.free.limits, runs_used: 0, runs_reset_at: nextResetIso() } });
  let plan;
  try { plan = await planForUser(env, user.userSub); } catch { plan = { tier: "free", limits: TIERS.free.limits, runs_used: 0, runs_reset_at: nextResetIso() }; }
  return json({ user: { id: user.userSub, email: user.email }, plan });
}

async function handleLogout(request, env) {
  const token = getCookie(request, "shipsite_session");
  if (env.DB && token) {
    try {
      await ensureTables(env);
      await env.DB.prepare("DELETE FROM shipsite_sessions WHERE token_hash=?").bind(await sha256Hex(token)).run();
    } catch { /* logout still answers */ }
  }
  const origin = new URL(request.url).origin;
  const headers = { "Set-Cookie": `shipsite_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` };
  if (wantsJson(request)) return json({ ok: true }, 200, headers);
  return new Response(null, { status: 302, headers: { ...headers, Location: origin + "/" } });
}

async function handleContact(request, env) {
  if (!env.DB) return json({ error: "db_missing" }, 503);
  await ensureTables(env);
  let body;
  const contentType = request.headers.get("Content-Type") || "";
  try {
    if (contentType.includes("application/json")) body = await request.json();
    else body = Object.fromEntries(await request.formData());
  } catch { return json({ error: "invalid_body" }, 400); }
  const email = String(body.email || "").trim();
  const message = String(body.message || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "invalid_email", message: "Please enter a valid email address." }, 400);
  if (message.length < 2) return json({ error: "empty_message", message: "Please write your question." }, 400);
  if (message.length > 5000) return json({ error: "too_long", message: "Please keep your message under 5000 characters." }, 400);
  const ipHash = await sha256Hex((request.headers.get("CF-Connecting-IP") || "unknown") + (env.SHIPSITE_PROJECT_ID || ""));
  const windowStart = new Date(Date.now() - 60_000).toISOString();
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM shipsite_contact_messages WHERE ip_hash=? AND created_at>?")
    .bind(ipHash, windowStart).first();
  if (Number(recent?.n) >= 5) return json({ error: "rate_limited", message: "Too many messages just now. Please wait a minute and try again." }, 429);
  const id = "msg_" + crypto.randomUUID().replace(/-/g, "");
  await env.DB.prepare("INSERT INTO shipsite_contact_messages (id,email,message,ip_hash) VALUES (?,?,?,?)")
    .bind(id, email.slice(0, 200), message.slice(0, 5000), ipHash).run();
  return json({ ok: true, message: "Message stored. We read every message and usually reply within two business days." });
}

const REFUSED_EVENT_NAMES = new Set(["purchase", "refund", "paid_task", "trial_task", "checkout_started", "checkout_completed", "checkout_expired", "payment_failed"]);

async function handleEvents(request, env) {
  let body;
  try { body = await request.json(); } catch { return json({ error: "invalid_body" }, 400); }
  const name = String(body.name || "");
  if (!name || REFUSED_EVENT_NAMES.has(name)) return json({ error: "invalid_name" }, 400);
  const props = body.props && typeof body.props === "object" ? body.props : null;
  if (props) {
    delete props.sid;
    delete props.attempt_id;
    if (isProbe(request)) props.probe = 1;
  }
  if (env.DB) {
    try {
      await ensureTables(env);
      await env.DB.prepare("INSERT INTO shipsite_events (id,name,path,props) VALUES (?,?,?,?)")
        .bind(evId(), name.slice(0, 60), String(body.path || "").slice(0, 300) || null, props ? JSON.stringify(props).slice(0, 4000) : null).run();
    } catch { /* analytics never answers an error to the page */ }
  }
  return new Response(null, { status: 204 });
}

async function routeApi(request, env, ctx) {
  let pathname = "/";
  try { pathname = new URL(request.url).pathname.replace(/\/+$/, "") || "/"; } catch { return null; }
  if (!pathname.startsWith("/api/")) return null;
  const method = request.method === "HEAD" ? "GET" : request.method;

  // The unified broker owns the sign-in start and callback when its secrets are bound.
  const authResponse = await handleShipsiteAuth(request, env, { projectId: env.SHIPSITE_PROJECT_ID });
  if (authResponse) return authResponse;
  const relayResponse = await handleShipsiteRelay(request, env, { projectId: env.SHIPSITE_PROJECT_ID, fulfill: (event) => fulfillStripeEvent(event, env) });
  if (relayResponse) return relayResponse;

  switch (`${method} ${pathname}`) {
    case "GET /api/auth/config": {
      // The bridge module answered when configured; reaching here means it is not yet.
      return json({ configured: false, provider: "google" });
    }
    case "GET /api/auth/me": return handleAuthMe(request, env);
    case "POST /api/auth/logout": return handleLogout(request, env);
    case "GET /api/pay/checkout": return handleCheckout(request, env);
    case "GET /api/pay/return": return handleReturn(request, env);
    case "POST /api/pay/webhook": return handleWebhook(request, env);
    case "GET /api/pay/plan": return handlePayPlan(request, env);
    case "GET /api/pay/portal":
  case "POST /api/pay/portal": return handlePayPortal(request, env);
    case "GET /api/pay/status": return handlePayStatus(request, env);
    case "POST /api/_site/contact": return handleContact(request, env);
    case "POST /api/_site/events": return handleEvents(request, env);
    default: return json({ error: "not_found" }, 404);
  }
}

export { routeApi, TIERS, REFUSED_EVENT_NAMES };
