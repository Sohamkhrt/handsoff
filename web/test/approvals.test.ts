import assert from "node:assert/strict";
import { test } from "node:test";
import { confirm, confirmInBatches, cursorLedger, mergeCandidates, recentCandidates, type EventSource } from "../src/lib/approvals.ts";

const cursorAt = (ledger: number) => `${BigInt(ledger) << 32n}-0`;

test("cursorLedger reads the ledger out of an RPC cursor", () => {
  assert.equal(cursorLedger(cursorAt(6296841)), 6296841);
});

test("recentCandidates pages to the tip and keeps the newest event per pair", async () => {
  const source: EventSource = {
    ledgerRange: async () => ({ oldest: 100, latest: 300 }),
    approveEvents: async (_owner, from) =>
      "startLedger" in from
        ? { events: [{ token: "T", from: "me", spender: "S", liveUntil: 1 }], cursor: cursorAt(200) }
        : {
            events: [
              { token: "T", from: "me", spender: "S", liveUntil: 2 },
              { token: "T", from: "someone-else", spender: "X" },
            ],
            cursor: cursorAt(300),
          },
  };
  const result = await recentCandidates(source, "me");
  assert.equal(result.complete, true);
  assert.equal(result.fromLedger, 150);
  assert.deepEqual(result.candidates, [{ token: "T", spender: "S", liveUntil: 2, source: "recent" }]);
});

test("mergeCandidates prefers the earlier list", () => {
  const merged = mergeCandidates(
    [{ token: "T", spender: "S", source: "recent" }],
    [{ token: "T", spender: "S", source: "known" }, { token: "T", spender: "Z", source: "known" }],
  );
  assert.deepEqual(merged.map((c) => c.source), ["recent", "known"]);
});

test("confirm drops zero allowances and reports failures instead of hiding them", async () => {
  const c = (spender: string) => ({ token: "T", spender, source: "known" as const });
  const { approvals, failed } = await confirm([c("live"), c("zero"), c("broken")], async (p) => {
    if (p.spender === "broken") throw new Error("no answer");
    return p.spender === "live" ? 5n : 0n;
  });
  assert.deepEqual(approvals.map((a) => [a.spender, a.amount]), [["live", 5n]]);
  assert.deepEqual(failed.map((f) => f.spender), ["broken"]);
});

test("confirmInBatches falls back to single reads when a group fails", async () => {
  const c = (spender: string) => ({ token: "T", spender, source: "known" as const });
  const { approvals, failed } = await confirmInBatches(
    [c("a"), c("silent"), c("b")],
    async (pairs) => {
      if (pairs.some((p) => p.spender === "b")) throw new Error("too big");
      return pairs.map((p) => (p.spender === "silent" ? null : 3n));
    },
    async () => 9n,
    2,
  );
  assert.deepEqual(approvals.map((a) => [a.spender, a.amount]), [["a", 3n], ["b", 9n]]);
  assert.deepEqual(failed.map((f) => f.spender), ["silent"]);
});
