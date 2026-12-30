/** Made-up transactions, so anyone can try "check before you sign". None is ever submitted. */
import {
  Account,
  Address,
  Keypair,
  Operation,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";

/** The demo token on testnet. */
const TOKEN = "CAG2FBGNGDP2YCWFJAUGLYLKPGDSDNUH5JNUZHCPZ4YSKDVNP3DCO5A2";

const stranger = () => Keypair.random().publicKey();

function approveArgs(owner: string, amount: bigint) {
  return [
    Address.fromString(owner).toScVal(),
    Address.fromString(stranger()).toScVal(),
    nativeToScVal(amount, { type: "i128" }),
    nativeToScVal(amount ? 3_000_000 : 0, { type: "u32" }),
  ];
}

function invocation(contract: string, functionName: string, args: xdr.ScVal[], subInvocations: xdr.SorobanAuthorizedInvocation[] = []) {
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({ contractAddress: Address.fromString(contract).toScAddress(), functionName, args }),
    ),
    subInvocations,
  });
}

function build(owner: string, networkPassphrase: string, operations: ReturnType<typeof Operation.setOptions>[]) {
  const builder = new TransactionBuilder(new Account(owner, "0"), { fee: "100", networkPassphrase });
  for (const op of operations) builder.addOperation(op);
  return builder.setTimeout(0).build();
}

function call(owner: string, passphrase: string, contract: string, fn: string, args: xdr.ScVal[], subs: xdr.SorobanAuthorizedInvocation[] = []) {
  const auth = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: invocation(contract, fn, args, subs),
  });
  return build(owner, passphrase, [Operation.invokeContractFunction({ contract, function: fn, args, auth: [auth] })]);
}

/** An approval with no limit. */
export function exampleTransaction(owner: string, networkPassphrase: string): Transaction {
  return call(owner, networkPassphrase, TOKEN, "approve", approveArgs(owner, 2n ** 100n));
}

/** "Claim your reward", with an unlimited approval tucked inside. */
export function airdropScam(owner: string, networkPassphrase: string): Transaction {
  const site = StrKey.encodeContract(new Uint8Array(32).fill(7) as Parameters<typeof StrKey.encodeContract>[0]);
  const hidden = invocation(TOKEN, "approve", approveArgs(owner, 2n ** 100n));
  return call(owner, networkPassphrase, site, "claim_reward", [], [hidden]);
}

/** Hands the account to someone else. */
export function takeoverScam(owner: string, networkPassphrase: string): Transaction {
  return build(owner, networkPassphrase, [
    Operation.setOptions({ signer: { ed25519PublicKey: stranger(), weight: 10 } }),
    Operation.setOptions({ masterWeight: 0 }),
  ]);
}

/** Removing an approval: harmless. */
export function safeExample(owner: string, networkPassphrase: string): Transaction {
  return call(owner, networkPassphrase, TOKEN, "approve", approveArgs(owner, 0n));
}
