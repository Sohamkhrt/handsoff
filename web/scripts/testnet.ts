/** Helpers for the testnet scripts. Never use these keys for anything real. */
import { Asset, BASE_FEE, Keypair, Operation, TransactionBuilder, rpc, type xdr } from "@stellar/stellar-sdk";
import { createChain } from "../src/lib/chain.ts";
import { NETWORKS } from "../src/lib/config.ts";

export const chain = createChain(NETWORKS.testnet);
const { server } = chain;
const NETWORK_PASSPHRASE = NETWORKS.testnet.passphrase;

export async function fundedKey(): Promise<Keypair> {
  const key = Keypair.random();
  const res = await fetch(`https://friendbot.stellar.org/?addr=${key.publicKey()}`);
  if (!res.ok) throw new Error(`Friendbot refused to fund the account (${res.status}).`);
  return key;
}

export async function send(signer: Keypair, ...operations: xdr.Operation[]): Promise<string> {
  const source = await server.getAccount(signer.publicKey());
  const builder = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: NETWORK_PASSPHRASE });
  for (const op of operations) builder.addOperation(op);
  const built = builder.setTimeout(120).build();
  const tx = built.operations[0]?.type === "invokeHostFunction" ? await server.prepareTransaction(built) : built;
  tx.sign(signer);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error("The network rejected the transaction.");
  const done = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`${sent.hash}: ${done.status}`);
  return sent.hash;
}

/** Creates the Stellar Asset Contract for a new asset and returns its contract id. */
export async function deployAsset(issuer: Keypair, asset: Asset): Promise<string> {
  await send(issuer, Operation.createStellarAssetContract({ asset }));
  return asset.contractId(NETWORK_PASSPHRASE);
}
