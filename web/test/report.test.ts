import assert from "node:assert/strict";
import { test } from "node:test";
import { compare, reportText } from "../src/lib/report.ts";
import type { Item } from "../src/lib/score.ts";

const app: Item = { id: "a", kind: "app", level: "high", title: "App can spend", reason: "No limit", removable: true };

test("reportText lists each permission and says it may be incomplete", () => {
  const text = reportText("GABC", "testnet", [app], "2026-12-30");
  assert.match(text, /\[HIGH\] App can spend\. No limit\./);
  assert.match(text, /Score 70\/100: DANGER/);
  assert.match(text, /may be missing/);
});

test("compare counts what appeared and disappeared", () => {
  const before = { date: "yesterday", score: 70, ids: ["b"] };
  assert.match(compare(before, [app]), /1 new, 1 gone/);
  assert.match(compare({ ...before, ids: ["a"] }, [app]), /nothing has changed/);
});
