/** A made-up risky transaction, so anyone can try "check before you sign". Never submitted. */
import {
  Account,
  Address,
  Keypair,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";

/** The demo token on testnet. */
const TOKEN = "CAG2FBGNGDP2YCWFJAUGLYLKPGDSDNUH5JNUZHCPZ4YSKDVNP3DCO5A2";

export function exampleTransaction(owner: string, networkPassphrase: string): Transaction {
  const stranger = Keypair.random().publicKey();
  const args = [
    Address.fromString(owner).toScVal(),
    Address.fromString(stranger).toScVal(),
    nativeToScVal(2n ** 100n, { type: "i128" }),
    nativeToScVal(3_000_000, { type: "u32" }),
  ];
  const auth = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: Address.fromString(TOKEN).toScAddress(),
          functionName: "approve",
          args,
        }),
      ),
      subInvocations: [],
    }),
  });
  return new TransactionBuilder(new Account(owner, "0"), { fee: "100", networkPassphrase })
    .addOperation(Operation.invokeContractFunction({ contract: TOKEN, function: "approve", args, auth: [auth] }))
    .setTimeout(0)
    .build();
}
