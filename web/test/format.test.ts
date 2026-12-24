import assert from "node:assert/strict";
import { test } from "node:test";
import { formatAmount } from "../src/format.ts";

test("formatAmount applies decimals and names unlimited approvals", () => {
  assert.equal(formatAmount(12_345_000_000n, 7), "1,234.5");
  assert.equal(formatAmount(1n, 7), "0.0000001");
  assert.equal(formatAmount(5n, 0), "5");
  assert.equal(formatAmount(2n ** 127n - 1n, 7), "Unlimited");
});
