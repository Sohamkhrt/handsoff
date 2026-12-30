import assert from "node:assert/strict";
import { test } from "node:test";
import { Account, Asset, Keypair, Networks, Operation, StrKey, TransactionBuilder } from "@stellar/stellar-sdk";
import { airdropScam, exampleTransaction, safeExample, takeoverScam } from "../src/lib/example.ts";
import { assertOnlyRevokes, MAX_FEE } from "../src/lib/guard.ts";
import { inspect } from "../src/lib/inspect.ts";
import { decodeAuth, type Invocation } from "../src/lib/invocation.ts";

const owner = Keypair.random().publicKey();
const spender = Keypair.random().publicKey();
const contract = (n: number) => StrKey.encodeContract(Buffer.alloc(32, n));
const token = async () => ({ symbol: "DEMO", decimals: 7 });

const build = (...ops: ReturnType<typeof Operation.payment>[]) => {
  const b = new TransactionBuilder(new Account(owner, "1"), { fee: "100", networkPassphrase: Networks.TESTNET });
  for (const op of ops) b.addOperation(op);
  return b.setTimeout(0).build();
};

test("the example transaction survives a round trip and is flagged", async () => {
  const built = exampleTransaction(owner, Networks.TESTNET);
  const tx = TransactionBuilder.fromXDR(built.toXDR(), Networks.TESTNET) as typeof built;
  const op = tx.operations[0]!;
  assert.equal(op.type, "invokeHostFunction");
  const auth = decodeAuth(op.type === "invokeHostFunction" ? (op.auth ?? []) : []);
  const [first] = await inspect(tx, auth, token);
  assert.equal(first?.level, "high");
  assert.match(first!.title, /spend Unlimited DEMO/);
});

test("classic operations: new keys are high, payments medium", async () => {
  const tx = build(
    Operation.payment({ destination: spender, asset: Asset.native(), amount: "5" }),
    Operation.setOptions({ signer: { ed25519PublicKey: spender, weight: 1 } }),
  );
  const found = await inspect(tx, undefined, token);
  assert.deepEqual(found.map((f) => f.level), ["high", "medium"]);
  assert.match(found[1]!.title, /Sends 5.0000000 XLM/);
});

test("a transfer hidden inside another call is reported", async () => {
  const hidden: Invocation = { contract: contract(2), fn: "transfer", args: [owner, spender, 10_000_000n], subs: [] };
  const root: Invocation = { contract: contract(1), fn: "claim_reward", args: [], subs: [hidden] };
  const tx = build(Operation.invokeContractFunction({ contract: contract(1), function: "claim_reward", args: [] }));
  const found = await inspect(tx, [{ call: root }], token);
  assert.equal(found.length, 2);
  assert.match(found.find((f) => f.title.startsWith("Sends"))!.detail, /inside another call/);
});

const zero: Invocation = { contract: contract(2), fn: "approve", args: [owner, spender, 0n, 0], subs: [] };
const revoke = { owner, pairs: [{ token: contract(2), spender }] };

test("guard accepts a plain revoke and a batch revoke", () => {
  assertOnlyRevokes([{ call: zero }], revoke, 1000n);
  const batch: Invocation = { contract: contract(9), fn: "revoke", args: [], subs: [zero] };
  assertOnlyRevokes([{ call: batch }], { ...revoke, batchContract: contract(9) }, 1000n);
});

test("guard refuses anything more than the chosen revoke", () => {
  const steal: Invocation = { contract: contract(3), fn: "transfer", args: [owner, spender, 1n], subs: [] };
  const bad: Invocation[] = [
    { ...zero, subs: [steal] },
    { ...zero, args: [owner, spender, 5n, 0] },
    { ...zero, contract: contract(4) },
    steal,
  ];
  for (const call of bad) assert.throws(() => assertOnlyRevokes([{ call }], revoke, 1000n), /Stopped/);
  assert.throws(() => assertOnlyRevokes([{ signer: owner, call: zero }], revoke, 1000n), /second signature/);
  assert.throws(() => assertOnlyRevokes([{ call: zero }], revoke, MAX_FEE + 1n), /fee/);
});

test("the sample scams are flagged and the sample revoke is not", async () => {
  const run = async (build: typeof airdropScam) => {
    const tx = build(owner, Networks.TESTNET);
    const op = tx.operations[0]!;
    return inspect(tx, op.type === "invokeHostFunction" ? decodeAuth(op.auth ?? []) : [], token);
  };
  const scam = await run(airdropScam);
  assert.ok(scam.some((f) => f.level === "high" && /inside another call/.test(f.detail)));
  assert.equal(scam.find((f) => f.plain)?.plain, "This lets them take all your DEMO.");
  assert.equal((await run(takeoverScam))[0]?.level, "high");
  assert.equal((await run(safeExample))[0]?.level, "low");
});
