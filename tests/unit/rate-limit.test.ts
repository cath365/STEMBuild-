import test from "node:test";
import assert from "node:assert/strict";
import { POLICIES, bucketKey, clientIpFrom, hashIp, waitMessage } from "../../src/lib/rate-limit-policy";

const headersOf = (values: Record<string, string>) => (name: string) => values[name] ?? null;

test("client IP comes from the first proxy hop and is sanitised", () => {
  assert.equal(clientIpFrom(headersOf({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" })), "203.0.113.7");
  assert.equal(clientIpFrom(headersOf({ "x-real-ip": "2001:DB8::1" })), "2001:db8::1");
  assert.equal(clientIpFrom(headersOf({})), "unknown");
  assert.equal(clientIpFrom(headersOf({ "x-forwarded-for": "<script>" })), "c");
  assert.equal(clientIpFrom(headersOf({ "x-forwarded-for": "   " , "x-real-ip": "198.51.100.2" })), "198.51.100.2");
});

test("bucket keys and IP hashes never contain the raw subject", () => {
  const key = bucketKey(POLICIES.loginFailuresPerIp, "203.0.113.7");
  assert.match(key, /^login-fail-ip:[0-9a-f]{40}$/);
  assert.ok(!key.includes("203.0.113.7"));
  assert.notEqual(key, bucketKey(POLICIES.joinCodeFailuresPerIp, "203.0.113.7"), "policies do not share counters");
  assert.equal(key, bucketKey(POLICIES.loginFailuresPerIp, "203.0.113.7"), "keys are stable");
  assert.match(hashIp("203.0.113.7"), /^[0-9a-f]{32}$/);
  assert.notEqual(hashIp("203.0.113.7"), hashIp("203.0.113.8"));
});

test("policies leave room for a whole class on one school network", () => {
  assert.ok(POLICIES.loginFailuresPerIp.limit >= 30);
  assert.ok(POLICIES.signupsPerIp.limit >= 60);
  for (const policy of Object.values(POLICIES)) {
    assert.ok(policy.limit > 0 && policy.windowSeconds >= 60, policy.name);
    assert.ok(policy.message.length > 20, policy.name);
  }
});

test("wait message rounds up to whole minutes", () => {
  const now = new Date("2026-12-07T10:00:00Z");
  assert.match(waitMessage(POLICIES.loginFailuresPerIp, new Date("2026-12-07T10:00:20Z"), now), /about 1 minute\)$/);
  assert.match(waitMessage(POLICIES.loginFailuresPerIp, new Date("2026-12-07T10:07:01Z"), now), /about 8 minutes\)$/);
  assert.equal(waitMessage(POLICIES.loginFailuresPerIp, null, now), POLICIES.loginFailuresPerIp.message);
});
