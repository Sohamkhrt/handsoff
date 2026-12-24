/**
 * Last check before a wallet is asked to sign a revoke. A token contract writes
 * its own `approve`, so a hostile one could ask for more than a revoke needs.
 * What the signature authorizes must be nothing but zeroing the chosen approvals.
 */
import type { Pair } from "./approvals.ts";
import type { Authorization, Invocation } from "./invocation.ts";

/** A revoke costs far less than this. Anything above is refused. In stroops: 2 XLM. */
export const MAX_FEE = 20_000_000n;

export interface Revoke {
  owner: string;
  pairs: Pair[];
  /** Set when the revoke goes through the batch contract. */
  batchContract?: string;
}

export function assertOnlyRevokes(auth: Authorization[], revoke: Revoke, fee: bigint): void {
  const refuse = (why: string) => {
    throw new Error(`Stopped before signing: ${why}. Nothing was sent.`);
  };
  if (fee > MAX_FEE) refuse("the network fee is far higher than a revoke should cost");

  const zeroes = (call: Invocation) =>
    call.fn === "approve" &&
    call.args.length === 4 &&
    call.args[0] === revoke.owner &&
    call.args[2] === 0n &&
    call.subs.length === 0 &&
    revoke.pairs.some((p) => p.token === call.contract && p.spender === call.args[1]);

  for (const { signer, call } of auth) {
    if (signer !== undefined) refuse("it asks for a second signature");
    const isBatch = revoke.batchContract !== undefined && call.contract === revoke.batchContract && call.fn === "revoke";
    if (!(isBatch ? call.subs.every(zeroes) : zeroes(call))) {
      refuse("it would authorize more than removing the approvals you picked");
    }
  }
}
