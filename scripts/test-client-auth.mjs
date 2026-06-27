import { SolHarvestClient } from "../src/solharvestClient.js";

let calls = [];
const origFetch = global.fetch;
function mockResp(status, body) {
  return { status, ok: status >= 200 && status < 300, statusText: String(status),
    headers: { get: () => null }, text: async () => JSON.stringify(body) };
}

let pass = 0, fail = 0;
const check = (n, c) => { c ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n}`)); };

// Scenario: first call 401 -> onUnauthorized refreshes -> retry returns 200
let n = 0;
global.fetch = async (url, opts) => {
  calls.push(opts.headers.authorization);
  n++;
  if (n === 1) return mockResp(401, { error: "unauthorized" });
  return mockResp(200, { ok: true, data: 42 });
};

let reauthCalled = 0;
const client = new SolHarvestClient({ token: "OLD", maxRetries: 2 });
client.onUnauthorized = async () => { reauthCalled++; return "NEW"; };

const res = await client.state();
check("request eventually succeeds after 401", res.data === 42);
check("onUnauthorized invoked exactly once", reauthCalled === 1);
check("retry used refreshed token (Bearer NEW)", calls[1] === "Bearer NEW");
check("first attempt used old token (Bearer OLD)", calls[0] === "Bearer OLD");

// Scenario 2: persistent 401, refresh returns null -> should throw, no infinite loop
n = 0; calls = [];
global.fetch = async () => mockResp(401, { error: "nope" });
const c2 = new SolHarvestClient({ token: "OLD", maxRetries: 2 });
let threw = false;
c2.onUnauthorized = async () => null; // cannot refresh
try { await c2.state(); } catch { threw = true; }
check("persistent 401 with no refresh → throws (no hang)", threw);

global.fetch = origFetch;
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
