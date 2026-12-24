import assert from "node:assert/strict";
import { test } from "node:test";
import { withRetry } from "../src/lib/retry.ts";

test("withRetry returns once a request succeeds", async () => {
  let calls = 0;
  const value = await withRetry(async () => {
    if (++calls < 3) throw new Error("429");
    return "ok";
  }, 5, 1);
  assert.equal(value, "ok");
  assert.equal(calls, 3);
});

test("withRetry gives up after the last attempt", async () => {
  let calls = 0;
  await assert.rejects(withRetry(async () => { calls++; throw new Error("down"); }, 3, 1), /down/);
  assert.equal(calls, 3);
});
