/** Plain form of the authorization entries a Soroban transaction carries. */
import { Address, scValToNative, type xdr } from "@stellar/stellar-sdk";

export interface Invocation {
  /** Empty when the entry authorizes deploying a contract. */
  contract: string;
  fn: string;
  args: unknown[];
  subs: Invocation[];
}

export interface Authorization {
  /** The address that must sign separately; `undefined` means the transaction's source account. */
  signer?: string;
  call: Invocation;
}

function decodeCall(node: xdr.SorobanAuthorizedInvocation): Invocation {
  const subs = node.subInvocations.map(decodeCall);
  if (node.function.type !== "sorobanAuthorizedFunctionTypeContractFn") {
    return { contract: "", fn: "deploy a contract", args: [], subs };
  }
  const { contractAddress, functionName, args } = node.function.contractFn;
  return {
    contract: Address.fromScAddress(contractAddress).toString(),
    fn: functionName.toString(),
    args: args.map((a) => scValToNative(a)),
    subs,
  };
}

export function decodeAuth(entries: xdr.SorobanAuthorizationEntry[]): Authorization[] {
  return entries.map((entry) => {
    const call = decodeCall(entry.rootInvocation);
    const credentials = entry.credentials;
    if (credentials.type === "sorobanCredentialsSourceAccount") return { call };
    // Every other kind of credential names an address that signs on its own.
    const value = (credentials as unknown as { value: { address?: xdr.ScAddress; addressCredentials?: { address: xdr.ScAddress } } })
      .value;
    const address = value.address ?? value.addressCredentials?.address;
    return { signer: address ? Address.fromScAddress(address).toString() : "another address", call };
  });
}
