/** A throwaway testnet wallet made in the browser. Its key is never shown, stored or sent. */
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import type { Chain } from "./lib/chain.ts";
import { NETWORKS } from "./lib/config.ts";

export interface Practice {
  address: string;
  sign: (xdr: string) => Promise<string>;
}

export async function createPracticeWallet(chain: Chain, step: (text: string) => void): Promise<Practice> {
  const key = Keypair.random();
  const address = key.publicKey();
  const sign = async (xdr: string) => {
    // Testnet passphrase on purpose: this key must never sign anything real.
    const tx = TransactionBuilder.fromXDR(xdr, NETWORKS.testnet.passphrase);
    tx.sign(key);
    return tx.toXDR();
  };
  step("Creating a practice wallet with test money…");
  const funded = await fetch(`https://friendbot.stellar.org?addr=${address}`);
  if (!funded.ok) throw new Error("The test money service is busy. Try again in a minute.");
  const stranger = () => Keypair.random().publicKey();
  await chain.setUpPractice(address, [stranger(), stranger()], stranger(), sign, step);
  return { address, sign };
}
