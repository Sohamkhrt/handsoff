import assert from "node:assert/strict";
import { test } from "node:test";
import { approvalRisk, assetRisk, expiresIn, summarize } from "../src/lib/risk.ts";

test("approvalRisk ranks unlimited above single accounts above contracts", () => {
  assert.equal(approvalRisk("CAPP", true).level, "high");
  assert.equal(approvalRisk("GPERSON", false).level, "medium");
  assert.equal(approvalRisk("CAPP", false).level, "low");
});

test("assetRisk puts a frozen balance first", () => {
  const power = { code: "X", issuer: "G", balance: "1", canFreeze: true, canClawBack: true, frozen: false };
  assert.equal(assetRisk(power).level, "medium");
  assert.equal(assetRisk({ ...power, frozen: true }).level, "high");
  assert.equal(assetRisk({ ...power, canClawBack: false }).level, "low");
});

test("expiresIn counts five seconds a ledger", () => {
  assert.equal(expiresIn(1000 + 17_280 * 30, 1000), "expires in about 30 days");
  assert.equal(expiresIn(1100, 1000), "expires within a day");
});

test("summarize names keys before approvals", () => {
  assert.match(summarize(["high"], ["high"]).text, /1 other key/);
  assert.match(summarize(["high", "high"], ["medium"]).text, /2 approvals/);
  assert.match(summarize(["low"], []).text, /Nothing urgent/);
  assert.equal(summarize([], []).level, "low");
});
