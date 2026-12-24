/**
 * Creates a fresh testnet wallet with something for HandsOff to find: two token
 * approvals, a second signer and an asset that its issuer can freeze or claw back.
 *
 * With VITE_REVOKE_CONTRACT_ID set and --revoke, it then removes the approvals
 * and the signer through the same code the web app uses.
 */
import { Address, Asset, AuthClawbackEnabledFlag, AuthRevocableFlag, Contract, Keypair, Operation, TransactionBuilder, nativeToScVal } from "@stellar/stellar-sdk";
import { confirm, recentCandidates } from "../src/lib/approvals.ts";
import * as chain from "../src/lib/chain.ts";
import { NETWORK_PASSPHRASE } from "../src/lib/config.ts";
import { extraSigners } from "../src/lib/powers.ts";
import { deployAsset, fundedKey, send } from "./testnet.ts";

const [owner, issuer, app1, app2] = await Promise.all([fundedKey(), fundedKey(), fundedKey(), fundedKey()]);
const helper = Keypair.random();
const asset = new Asset("DEMO", issuer.publicKey());

await send(
  issuer,
  Operation.setOptions({ setFlags: (AuthRevocableFlag | AuthClawbackEnabledFlag) as 10 }),
);
const token = await deployAsset(issuer, asset);
await send(owner, Operation.changeTrust({ asset }));
await send(issuer, Operation.payment({ destination: owner.publicKey(), asset, amount: "1000" }));

const { sequence } = await chain.server.getLatestLedger();
const approve = (spender: string, amount: bigint) =>
  new Contract(token).call(
    "approve",
    Address.fromString(owner.publicKey()).toScVal(),
    Address.fromString(spender).toScVal(),
    nativeToScVal(amount, { type: "i128" }),
    nativeToScVal(sequence + 500_000, { type: "u32" }),
  );
console.log("approval 1:", await send(owner, approve(app1.publicKey(), 250_0000000n)));
console.log("approval 2:", await send(owner, approve(app2.publicKey(), 2n ** 126n)));
console.log("add signer:", await send(owner, Operation.setOptions({ signer: { ed25519PublicKey: helper.publicKey(), weight: 1 } })));

console.log("\nDemo wallet (testnet only)");
console.log("  address:", owner.publicKey());
console.log("  secret: ", owner.secret());

if (process.argv.includes("--revoke")) {
  const contractId = process.env.VITE_REVOKE_CONTRACT_ID;
  if (!contractId) throw new Error("Set VITE_REVOKE_CONTRACT_ID first.");
  const me = owner.publicKey();
  const sign = async (x: string) => {
    const tx = TransactionBuilder.fromXDR(x, NETWORK_PASSPHRASE);
    tx.sign(owner);
    return tx.toXDR();
  };
  const scan = async () => {
    const recent = await recentCandidates(chain.events, me);
    return confirm(recent.candidates, (p) => chain.readAllowance(me, p));
  };

  const before = await scan();
  console.log("\nfound approvals:", before.approvals.length);
  console.log("revoke:", await chain.revokeApprovals(contractId, me, before.approvals, sign));
  console.log("approvals left:", (await scan()).approvals.length);
  for (const signer of extraSigners(await chain.loadAccount(me))) {
    console.log("remove signer:", await chain.removeSigner(me, signer, sign));
  }
  console.log("signers left:", extraSigners(await chain.loadAccount(me)).length);
}
