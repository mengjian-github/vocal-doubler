// Server-only settlement writer for trial_task measurement rows.
//
// Every logical job settled on the server produces at most one row in the
// existing shipsite_events table: the id is deterministic
// ("evs_" + first 16 lowercase hex chars of SHA-256 over the UTF-8 JSON array
// ["trial_task", projectId, stableJobId]), and the insert uses INSERT OR IGNORE
// so retries and replays never duplicate a job.
//
// This module must only be imported by server-side settlement code. Browser
// event intake (POST /api/_site/events) refuses the name "trial_task".
//
// Fields are recorded only from trustworthy server evidence:
//   access        "free" | "paid" from the entitlement actually reserved (packs
//                 included), or null when unknown
//   outcome       "ok" only for a usable delivery, otherwise "error", or null
//   cost_micros   actual total cost in USD millionths including retries, or null
//   allowance     free limit per 30 days, or null
//   hit           1 once per account that reaches the free limit, else 0,
//                 or null when unknown
//   covered_from  ISO timestamp only when continuous complete measurement was
//                 active under this policy, else null
//
// Never infer any field from a lane, page claim, price or current plan.
// Owners, samples, probes, tests and visitors who declined/opted out are
// excluded. No uploads, personal data, billing, quota, delay or permission
// changes happen here.

const encoder = new TextEncoder();
const MAX_STABLE_JOB_ID = 200;

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function trialTaskEventId(projectId, stableJobId) {
  if (typeof projectId !== "string" || !projectId) throw new Error("project_id_missing");
  if (typeof stableJobId !== "string" || !stableJobId || stableJobId.length > MAX_STABLE_JOB_ID) {
    throw new Error("stable_job_id_invalid");
  }
  const hex = await sha256Hex(JSON.stringify(["trial_task", projectId, stableJobId]));
  return "evs_" + hex.slice(0, 16);
}

function normalizeAccess(value) {
  return value === "free" || value === "paid" ? value : null;
}

function normalizeOutcome(value) {
  return value === "ok" || value === "error" ? value : null;
}

function normalizeCost(value) {
  return Number.isInteger(value) && value >= 0 ? value : null;
}

function normalizeAllowance(value) {
  return Number.isInteger(value) && value >= 0 ? value : null;
}

function normalizeHit(value) {
  return value === 1 || value === 0 ? value : null;
}

function normalizeCoveredFrom(value) {
  if (typeof value !== "string" || !value) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return null;
  return new Date(time).toISOString();
}

/**
 * Settle one logical job. Returns { written, id?, skipped? }.
 * Callers are server-side settlement paths holding trustworthy evidence only.
 */
export async function recordTrialTask(env, input) {
  if (!env || !env.DB) throw new Error("db_missing");
  const projectId = env.SHIPSITE_PROJECT_ID;
  if (typeof projectId !== "string" || !projectId) throw new Error("project_id_missing");
  const facts = input && typeof input === "object" ? input : {};

  // Respect consent, opt-out and the excluded populations.
  if (facts.consent === false) return { written: false, skipped: "no_consent" };
  if (facts.optOut === true) return { written: false, skipped: "opt_out" };
  if (facts.excluded === true) return { written: false, skipped: "excluded" };
  if (facts.owner === true) return { written: false, skipped: "owner" };
  if (facts.sample === true) return { written: false, skipped: "sample" };
  if (facts.probe === true) return { written: false, skipped: "probe" };
  if (facts.test === true) return { written: false, skipped: "test" };

  const id = await trialTaskEventId(projectId, facts.stableJobId);
  const props = {
    access: normalizeAccess(facts.access),
    outcome: normalizeOutcome(facts.outcome),
    cost_micros: normalizeCost(facts.cost_micros),
    allowance: normalizeAllowance(facts.allowance),
    hit: normalizeHit(facts.hit),
    covered_from: normalizeCoveredFrom(facts.covered_from),
  };

  const result = await env.DB
    .prepare("INSERT OR IGNORE INTO shipsite_events (id,name,path,props) VALUES (?,?,?,?)")
    .bind(id, "trial_task", null, JSON.stringify(props))
    .run();

  const changes = Number(result?.meta?.changes ?? result?.changes ?? 0);
  return { written: changes > 0, id };
}
