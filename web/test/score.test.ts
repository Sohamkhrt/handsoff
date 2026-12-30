import assert from "node:assert/strict";
import { test } from "node:test";
import { grade, score, worstCase, type Item } from "../src/lib/score.ts";

const item = (kind: Item["kind"], level: Item["level"], extra: Partial<Item> = {}): Item => ({
  id: `${kind}-${level}`, kind, level, title: "", reason: "", removable: kind !== "issuer", ...extra,
});

test("score falls with each permission and never goes below zero", () => {
  assert.equal(score([]), 100);
  assert.equal(score([item("app", "high"), item("key", "high")]), 35);
  assert.equal(score(Array(9).fill(item("key", "high"))), 0);
});

test("any high finding is danger", () => {
  assert.equal(grade([item("app", "high")]), "DANGER");
  assert.equal(grade([item("app", "low")]), "CAREFUL");
  assert.equal(grade([item("issuer", "low")]), "SAFE");
});

test("worstCase names the biggest threat first", () => {
  const app = item("app", "high", { amount: "Unlimited", asset: "USDC" });
  assert.match(worstCase([app]), /all your USDC/);
  assert.match(worstCase([app, item("key", "high")]), /empty the whole account/);
  assert.match(worstCase([]), /Nothing we found/);
});
