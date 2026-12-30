// Offline verification for backend/trial-task.mjs with a mocked D1 binding.
// No network, live calls, uploads or real personal data.
import assert from "node:assert/strict";
import { recordTrialTask, trialTaskEventId } from "../backend/trial-task.mjs";
import { REFUSED_EVENT_NAMES } from "../backend/api.mjs";

function createMockDb() {
  const rows = new Map();
  const calls = [];
  return {
    rows,
    calls,
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async run() {
              calls.push({ sql, params });
              if (!/INSERT OR IGNORE INTO shipsite_events/i.test(sql)) throw new Error("unexpected sql");
              const [id, name, path, props] = params;
              if (rows.has(id)) return { meta: { changes: 0 } };
              rows.set(id, { id, name, path, props: JSON.parse(props) });
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
  };
}

const project = "prj_dd890aba-083";

// Browser intake refuses trial_task.
assert.equal(REFUSED_EVENT_NAMES.has("trial_task"), true);

// Deterministic id format and value.
const id = await trialTaskEventId(project, "job-free-1");
assert.match(id, /^evs_[0-9a-f]{16}$/);
assert.equal(id, await trialTaskEventId(project, "job-free-1"));
assert.notEqual(id, await trialTaskEventId(project, "job-free-2"));

// Free success.
let db = createMockDb();
let env = { DB: db, SHIPSITE_PROJECT_ID: project };
let res = await recordTrialTask(env, {
  stableJobId: "job-free-1",
  access: "free",
  outcome: "ok",
  cost_micros: 0,
  allowance: 30,
  hit: 0,
  covered_from: "2026-12-01T00:00:00Z",
});
assert.equal(res.written, true);
assert.equal(db.rows.size, 1);
assert.deepEqual(db.rows.get(res.id), {
  id: res.id,
  name: "trial_task",
  path: null,
  props: {
    access: "free",
    outcome: "ok",
    cost_micros: 0,
    allowance: 30,
    hit: 0,
    covered_from: "2026-12-01T00:00:00.000Z",
  },
});

// Paid success (entitlement reserved incl. packs).
db = createMockDb();
env = { DB: db, SHIPSITE_PROJECT_ID: project };
res = await recordTrialTask(env, {
  stableJobId: "job-paid-1",
  access: "paid",
  outcome: "ok",
  cost_micros: 12500,
  allowance: 30,
  hit: 0,
  covered_from: null,
});
assert.equal(res.written, true);
assert.equal(db.rows.get(res.id).props.access, "paid");
assert.equal(db.rows.get(res.id).props.cost_micros, 12500);
assert.equal(db.rows.get(res.id).props.covered_from, null);

// Failure is recorded as error, never ok; unknowns stay null.
db = createMockDb();
env = { DB: db, SHIPSITE_PROJECT_ID: project };
res = await recordTrialTask(env, {
  stableJobId: "job-fail-1",
  access: "free",
  outcome: "error",
  cost_micros: null,
  allowance: null,
  hit: null,
  covered_from: null,
});
assert.equal(res.written, true);
assert.deepEqual(db.rows.get(res.id).props, {
  access: "free",
  outcome: "error",
  cost_micros: null,
  allowance: null,
  hit: null,
  covered_from: null,
});

// Replay is idempotent: same logical job writes once.
res = await recordTrialTask(env, {
  stableJobId: "job-fail-1",
  access: "free",
  outcome: "ok",
  cost_micros: 1,
  allowance: 30,
  hit: 1,
  covered_from: "2026-12-02T00:00:00Z",
});
assert.equal(res.written, false);
assert.equal(db.rows.size, 1);
assert.equal(db.rows.get(res.id).props.outcome, "error");

// Excluded populations and non-consent write nothing.
db = createMockDb();
env = { DB: db, SHIPSITE_PROJECT_ID: project };
for (const [flag, value, reason] of [
  ["consent", false, "no_consent"],
  ["optOut", true, "opt_out"],
  ["excluded", true, "excluded"],
  ["owner", true, "owner"],
  ["sample", true, "sample"],
  ["probe", true, "probe"],
  ["test", true, "test"],
]) {
  const skipped = await recordTrialTask(env, { stableJobId: "job-skip", access: "free", outcome: "ok", [flag]: value });
  assert.equal(skipped.written, false, flag);
  assert.equal(skipped.skipped, reason, flag);
}
assert.equal(db.calls.length, 0);

console.log("trial-task verification passed: free, paid, failure, replay, exclusions, browser refusal");
