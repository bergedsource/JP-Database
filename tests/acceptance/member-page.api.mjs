#!/usr/bin/env node
// Acceptance tests for the member page: what "done" means at the HTTP level.
// Written before the port was reviewed. Do not edit these to make a change pass (CLAUDE.md).
// Usage: node tests/acceptance/member-page.api.mjs https://<preview-or-live-host>
// Uses at most ~12 requests so it stays well under the 30/min public rate limit.

const base = (process.argv[2] || "").replace(/\/$/, "");
if (!/^https?:\/\//.test(base)) {
  console.error("Usage: node tests/acceptance/member-page.api.mjs https://host");
  process.exit(1);
}

let failed = 0;
const pass = (name) => console.log(`PASS  ${name}`);
const fail = (name, why) => { failed++; console.error(`FAIL  ${name}: ${why}`); };
async function check(name, fn) {
  try { await fn(); pass(name); } catch (e) { fail(name, e instanceof Error ? e.message : String(e)); }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const get = async (path) => {
  const res = await fetch(base + path, { redirect: "manual", headers: { "user-agent": "jp-acceptance-test" } });
  return res;
};

let members = [];

await check("home page loads with the start screen", async () => {
  const res = await get("/");
  assert(res.status === 200, `status ${res.status}`);
  const html = await res.text();
  assert(html.includes("Look up your JP fines"), "missing the start screen question");
  assert(html.includes("Find my fines"), "missing the Find my fines button");
  assert(!/persona=|Mockup controls/i.test(html), "mockup-only controls are still on the page");
  const csp = res.headers.get("content-security-policy") || "";
  assert(csp.includes("default-src 'self'"), "Content-Security-Policy header missing or changed");
});

await check("/api/members returns active and pledge brothers only", async () => {
  const res = await get("/api/members");
  assert(res.status === 200, `status ${res.status}`);
  members = await res.json();
  assert(Array.isArray(members) && members.length > 0, "not a non-empty array");
  for (const m of members) {
    assert(typeof m.id === "string" && typeof m.name === "string", "member missing id or name");
    assert(m.status === "active" || m.status === "pledge", `unexpected status ${m.status}`);
  }
});

const sample = () => members.slice(0, 4);
const officerNames = new Set();

await check("/api/member-fines never returns notes or review deadlines", async () => {
  for (const m of sample()) {
    const res = await get(`/api/member-fines/${m.id}`);
    assert(res.status === 200, `status ${res.status} for a member`);
    const fines = await res.json();
    assert(Array.isArray(fines), "not an array");
    for (const f of fines) {
      assert(!("notes" in f), "a fine includes notes");
      assert(!("review_deadline" in f), "a fine includes review_deadline");
      if (f.fining_officer) officerNames.add(String(f.fining_officer).trim().toLowerCase());
    }
  }
});

await check("/api/officer-stats rejects a bad id", async () => {
  const res = await get("/api/officer-stats/not-a-uuid");
  assert(res.status === 400, `expected 400, got ${res.status}`);
});

await check("/api/officer-stats returns {stats: null | {active, total}}", async () => {
  const m = members[0];
  const res = await get(`/api/officer-stats/${m.id}`);
  assert(res.status === 200, `status ${res.status}`);
  const body = await res.json();
  assert("stats" in body, "missing stats key");
  const s = body.stats;
  if (s !== null) {
    assert(Number.isInteger(s.active) && Number.isInteger(s.total), "counts are not integers");
    assert(s.active >= 0 && s.active <= s.total && s.total > 0, "counts out of range");
  }
});

await check("an officer seen on a fine gets a non-null count", async () => {
  const officer = members.find((m) => officerNames.has(m.name.trim().toLowerCase()));
  if (!officer) { console.log("      (skipped: no fining officer among the sampled fines)"); return; }
  const res = await get(`/api/officer-stats/${officer.id}`);
  const body = await res.json();
  assert(body.stats && body.stats.total >= 1, "officer count is null or zero");
});

await check("/api/jp-info has nextSession (object or null)", async () => {
  const res = await get("/api/jp-info");
  assert(res.status === 200, `status ${res.status}`);
  const body = await res.json();
  assert("nextSession" in body, "missing nextSession");
});

console.log(failed ? `\n${failed} acceptance check(s) FAILED` : "\nALL ACCEPTANCE CHECKS PASSED");
process.exit(failed ? 1 : 0);
