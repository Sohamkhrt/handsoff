import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair, Networks } from "@stellar/stellar-sdk";
import { nextSteps } from "../src/lib/advice.ts";
import { reminder, toCsv } from "../src/lib/exports.ts";
import { control, reserves, unusedTrustlines, type AccountDetail } from "../src/lib/health.ts";
import { readPast, type HorizonOperation } from "../src/lib/history.ts";
import { assertExactApprove } from "../src/lib/guard.ts";
import { poisoners, recipientNotes, resembles } from "../src/lib/recipient.ts";
import { hostOf, siteNotes } from "../src/lib/sites.ts";
import { readRules } from "../src/lib/smart.ts";
import { imitation } from "../src/lib/tokens.ts";
import { isHostName, parseToml } from "../src/lib/toml.ts";
import { difference } from "../src/lib/watch.ts";
import { translate } from "../src/i18n/translate.ts";
import type { Item } from "../src/lib/score.ts";

const me = Keypair.random().publicKey();
const other = Keypair.random().publicKey();

const account = (extra: Partial<AccountDetail> = {}): AccountDetail => ({
  account_id: me,
  signers: [{ key: me, weight: 1, type: "ed25519_public_key" }],
  thresholds: { low_threshold: 0, med_threshold: 0, high_threshold: 0 },
  balances: [{ asset_type: "native", balance: "10" }],
  subentry_count: 0,
  ...extra,
});

test("another key with enough weight is reported as full control", () => {
  const notes = control(account({ signers: [...account().signers, { key: other, weight: 1, type: "ed25519_public_key" }] }));
  assert.equal(notes.find((n) => n.title === "Another key has full control")?.level, "high");
  assert.ok(!control(account()).some((n) => n.level === "high"));
});

test("reserves count two for the account and one for each entry", () => {
  const held = reserves(
    account({ subentry_count: 1, balances: [{ asset_type: "credit_alphanum4", asset_code: "ABC", asset_issuer: other, balance: "0.0000000" }] }),
    5_000_000,
    0,
  );
  assert.equal(held.locked, 1.5);
  assert.equal(held.freeable, 0.5);
});

test("a trustline with a balance is never offered for removal", () => {
  const line = { asset_type: "credit_alphanum4", asset_code: "ABC", asset_issuer: other, balance: "1.0000000" };
  assert.deepEqual(unusedTrustlines(account({ balances: [line] })), []);
});

test("history reads signer and trustline changes, and skips failed transactions", () => {
  const op = (extra: Partial<HorizonOperation>): HorizonOperation => ({
    id: "1", type: "set_options", created_at: "2026-01-01T00:00:00Z", transaction_hash: "h", source_account: me, ...extra,
  });
  const past = readPast([op({ signer_key: other, signer_weight: 1 }), op({ signer_key: other, signer_weight: 0, transaction_successful: false })], me, Networks.TESTNET, true);
  assert.deepEqual(past.changes.map((c) => c.kind), ["key-added"]);
});

test("look-alike addresses are spotted, and tiny payments from them called out", () => {
  const real = `GABC${"A".repeat(48)}WXYZ`;
  const fake = `GABC${"B".repeat(48)}WXYZ`;
  assert.ok(resembles(real, fake));
  const payments = [
    { date: "", hash: "", direction: "out" as const, other: real, amount: 50, asset: "XLM" },
    { date: "", hash: "", direction: "in" as const, other: fake, amount: 0.0000001, asset: "XLM" },
  ];
  assert.deepEqual(poisoners(payments), [{ fake, real }]);
  assert.equal(recipientNotes({ address: fake, exists: true, memoRequired: false }, payments)[0]?.level, "high");
});

test("sites that imitate a known one are flagged, the real one is not", () => {
  const known = [{ domain: "soroswap.finance", name: "Soroswap" }];
  assert.equal(siteNotes(hostOf("https://soroswap-finance.claim.com/x")!, known, false)[0]?.level, "high");
  assert.equal(siteNotes(hostOf("app.soroswap.finance")!, known, false)[0]?.level, "low");
  assert.equal(siteNotes("app.soroswap.finance", known, true)[0]?.level, "high");
});

test("asset names that imitate known ones are warned about on mainnet only", () => {
  assert.equal(imitation("USDC0", other, "mainnet"), undefined);
  assert.equal(imitation("U5DC", other, "mainnet")?.level, "high");
  assert.equal(imitation("USDC", other, "mainnet")?.level, "medium");
  assert.equal(imitation("XLM", other, "mainnet")?.level, "high");
  assert.equal(imitation("USDC", other, "testnet"), undefined);
});

test("a toml is read, and only host names are fetched", () => {
  const toml = parseToml(`FEDERATION_SERVER="https://x.org/f"\n[[CURRENCIES]]\ncode="ABC"\nissuer="${other}"\n`);
  assert.equal(toml.federationServer, "https://x.org/f");
  assert.deepEqual(toml.currencies, [{ code: "ABC", issuer: other }]);
  assert.ok(isHostName("circle.com"));
  assert.ok(!isHostName("circle.com/path") && !isHostName("127.0.0.1") && !isHostName("localhost"));
});

test("lowering an approval refuses a signature for anything else", () => {
  const change = { owner: me, token: "CT", spender: other, amount: 5n, expiry: 100 };
  const call = (amount: bigint) => [{ call: { contract: "CT", fn: "approve", args: [me, other, amount, 100], subs: [] } }];
  assert.doesNotThrow(() => assertExactApprove(call(5n), change, 100n));
  assert.throws(() => assertExactApprove(call(6n), change, 100n), /Stopped before signing/);
});

test("smart wallet rules step over removed ids", async () => {
  const rules = await readRules(async (fn, id) => {
    if (fn === "get_context_rules_count") return 1;
    if (id !== 2) throw new Error("gone");
    return { name: "main", context_type: ["Default"], signers: [["Delegated", me]], policies: [], valid_until: undefined };
  });
  assert.deepEqual(rules?.map((r) => [r.id, r.covers, r.signers]), [[2, "anything", [me]]]);
});

const item: Item = { id: "a", kind: "app", level: "high", title: '=HYPERLINK("x")', reason: "r", removable: true };

test("spreadsheet export cannot run a token name as a formula", () => {
  assert.ok(toCsv(me, "testnet", [item], "2026-01-01").includes(`"'=HYPERLINK(""x"")"`));
  assert.match(reminder("t", "d", new Date("2026-02-01T00:00:00Z")), /DTSTART:20260201T000000Z/);
});

test("next steps and watchlist changes", () => {
  assert.match(nextSteps([item], false)[0]!, /no spending limit/);
  assert.match(nextSteps([], true)[0]!, /Nothing to do/);
  assert.equal(difference([], [item]).added.length, 1);
});

test("Hindi keeps amounts and names, and leaves unknown lines alone", () => {
  assert.equal(translate("Check"), "जाँचें");
  assert.equal(translate("GBGL…RTWM can spend 250 DEMO"), "GBGL…RTWM 250 DEMO खर्च कर सकता है");
  assert.equal(translate("constructor"), "constructor");
  assert.equal(translate("some new line"), "some new line");
});
