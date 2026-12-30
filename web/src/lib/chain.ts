/** Everything that talks to the network. */
import {
  Account,
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Horizon,
  Operation,
  StrKey,
  TransactionBuilder,
  type Transaction,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import type { ApproveEvent, EventSource, Pair } from "./approvals.ts";
import type { Network } from "./config.ts";
import { assertOnlyRevokes } from "./guard.ts";
import { decodeAuth, type Authorization } from "./invocation.ts";
import { withRetry } from "./retry.ts";
import type { HorizonAccount, IssuerFlags, Signer } from "./powers.ts";

const approveTopic = xdr.ScVal.scvSymbol("approve").toXDR("base64");

export interface TokenInfo {
  symbol: string;
  decimals: number;
}

export type Sign = (xdrBase64: string) => Promise<string>;

/** `Vec<Grant>`: struct fields must be in alphabetical order. */
export function grantsToScVal(pairs: Pair[]): xdr.ScVal {
  const field = (name: string, address: string) =>
    new xdr.ScMapEntry({ key: nativeToScVal(name, { type: "symbol" }), val: Address.fromString(address).toScVal() });
  return xdr.ScVal.scvVec(
    pairs.map((p) => xdr.ScVal.scvMap([field("spender", p.spender), field("token", p.token)])),
  );
}

/** All reads and writes for one network. */
export function createChain(network: Network) {
  const server = new rpc.Server(network.rpcUrl);
  const horizon = new Horizon.Server(network.horizonUrl);

  const events: EventSource = {
    async ledgerRange() {
      const h = await withRetry(() => server.getHealth());
      return { oldest: h.oldestLedger, latest: h.latestLedger };
    },
    async approveEvents(owner, from) {
      const ownerTopic = Address.fromString(owner).toScVal().toXDR("base64");
      const res = await withRetry(() =>
        server.getEvents({
          ...from,
          filters: [{ type: "contract", topics: [[approveTopic, ownerTopic, "**"]] }],
          limit: 1000,
        }),
      );
      const decoded: ApproveEvent[] = [];
      for (const e of res.events) {
        const [, fromVal, spenderVal] = e.topic;
        if (!e.contractId || !fromVal || !spenderVal) continue;
        // Any contract can emit an "approve" event, so ignore shapes we don't know.
        try {
          const value: unknown = scValToNative(e.value);
          const liveUntil = Array.isArray(value) && typeof value[1] === "number" ? value[1] : undefined;
          decoded.push({
            token: e.contractId.contractId(),
            from: Address.fromScVal(fromVal).toString(),
            spender: Address.fromScVal(spenderVal).toString(),
            liveUntil,
          });
        } catch {
          continue;
        }
      }
      return { events: decoded, cursor: res.cursor };
    },
  };

  /** Calls a read-only contract function by simulating it. */
  async function view(source: string, contractId: string, fn: string, ...args: xdr.ScVal[]): Promise<unknown> {
    const tx = new TransactionBuilder(new Account(source, "0"), {
      fee: BASE_FEE,
      networkPassphrase: network.passphrase,
    })
      .addOperation(new Contract(contractId).call(fn, ...args))
      .setTimeout(30)
      .build();
    const sim = await withRetry(() => server.simulateTransaction(tx));
    if (rpc.Api.isSimulationError(sim) || !sim.result) throw new Error(`${fn} failed on ${contractId}`);
    return scValToNative(sim.result.retval);
  }

  async function readAllowance(owner: string, pair: Pair): Promise<bigint> {
    const amount = await view(
      owner,
      pair.token,
      "allowance",
      Address.fromString(owner).toScVal(),
      Address.fromString(pair.spender).toScVal(),
    );
    if (typeof amount !== "bigint") throw new Error("allowance() did not return an integer");
    return amount;
  }

  /** Reads many allowances in one simulation through the batch-revoke contract. */
  async function readAllowances(contractId: string, owner: string, pairs: Pair[]): Promise<(bigint | null)[]> {
    const amounts = await view(owner, contractId, "allowances", Address.fromString(owner).toScVal(), grantsToScVal(pairs));
    if (!Array.isArray(amounts)) throw new Error("allowances() did not return a list");
    return amounts.map((a) => (typeof a === "bigint" ? a : null));
  }

  const tokens = new Map<string, TokenInfo>();

  async function tokenInfo(owner: string, token: string): Promise<TokenInfo> {
    const cached = tokens.get(token);
    if (cached) return cached;
    const [symbol, decimals] = await Promise.all([view(owner, token, "symbol"), view(owner, token, "decimals")]);
    // Stellar Asset Contracts report "native" for XLM.
    const info = { symbol: symbol === "native" ? "XLM" : String(symbol), decimals: Number(decimals) };
    tokens.set(token, info);
    return info;
  }

  async function loadAccount(address: string): Promise<HorizonAccount> {
    return (await horizon.loadAccount(address)) as unknown as HorizonAccount;
  }

  async function issuerFlags(issuer: string): Promise<IssuerFlags> {
    return (await horizon.loadAccount(issuer)).flags;
  }

  async function submit(
    owner: string,
    operation: xdr.Operation,
    sign: Sign,
    verify?: (tx: Transaction) => void,
  ): Promise<string> {
    const source = await server.getAccount(owner);
    const built = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: network.passphrase })
      .addOperation(operation)
      .setTimeout(120)
      .build();
    // Classic operations need no simulation; contract calls need their footprint and auth.
    const isContractCall = built.operations[0]?.type === "invokeHostFunction";
    const tx = isContractCall ? await server.prepareTransaction(built) : built;
    verify?.(tx);
    const signed = TransactionBuilder.fromXDR(await sign(tx.toXDR()), network.passphrase);
    const sent = await server.sendTransaction(signed);
    if (sent.status === "ERROR") throw new Error("The network rejected the transaction.");
    const done = await server.pollTransaction(sent.hash, { attempts: 30 });
    if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
      throw new Error(`Transaction ${sent.hash} did not succeed (${done.status}).`);
    }
    return sent.hash;
  }

  /** Zeroes approvals: many at once through the batch contract, or one by asking the token itself. */
  function revokeApprovals(contractId: string | undefined, owner: string, pairs: Pair[], sign: Sign): Promise<string> {
    const [first] = pairs;
    if (!first || (!contractId && pairs.length > 1)) throw new Error("Pick one approval at a time on this network.");
    const op = contractId
      ? new Contract(contractId).call("revoke", Address.fromString(owner).toScVal(), grantsToScVal(pairs))
      : new Contract(first.token).call(
          "approve",
          Address.fromString(owner).toScVal(),
          Address.fromString(first.spender).toScVal(),
          nativeToScVal(0n, { type: "i128" }),
          nativeToScVal(0, { type: "u32" }),
        );
    return submit(owner, op, sign, (tx) => {
      const [call] = tx.operations;
      const auth = call?.type === "invokeHostFunction" ? decodeAuth(call.auth ?? []) : [];
      assertOnlyRevokes(auth, { owner, pairs, batchContract: contractId }, BigInt(tx.fee));
    });
  }

  /**
   * Gives a brand new testnet account two approvals of its own XLM and an extra
   * signing key, so that revoking can be tried without installing a wallet.
   */
  async function setUpPractice(owner: string, spenders: string[], helper: string, sign: Sign, step: (text: string) => void) {
    const xlm = Asset.native().contractId(network.passphrase);
    const { sequence } = await withRetry(() => server.getLatestLedger());
    const amounts = [2n ** 126n, 2_500_000_000n];
    for (const [i, spender] of spenders.entries()) {
      step(`Approving test app ${i + 1} of ${spenders.length}…`);
      await submit(
        owner,
        new Contract(xlm).call(
          "approve",
          Address.fromString(owner).toScVal(),
          Address.fromString(spender).toScVal(),
          nativeToScVal(amounts[i] ?? 1n, { type: "i128" }),
          nativeToScVal(sequence + 100_000, { type: "u32" }),
        ),
        sign,
      );
    }
    step("Adding an extra signing key…");
    await submit(owner, Operation.setOptions({ signer: { ed25519PublicKey: helper, weight: 1 } }), sign);
  }

  /** Runs a contract call without submitting it, to see which permissions it would ask for. */
  async function simulateAuth(tx: Transaction): Promise<Authorization[]> {
    const sim = await withRetry(() => server.simulateTransaction(tx));
    if (rpc.Api.isSimulationError(sim)) throw new Error("The trial run failed.");
    return decodeAuth(sim.result?.auth ?? []);
  }

  function removeSigner(owner: string, signer: Signer, sign: Sign): Promise<string> {
    const weight = 0;
    // The three signer kinds are typed separately by the SDK, so build each operation on its own.
    const op =
      signer.type === "sha256_hash"
        ? Operation.setOptions({ signer: { sha256Hash: StrKey.decodeSha256Hash(signer.key), weight } })
        : signer.type === "preauth_tx"
          ? Operation.setOptions({ signer: { preAuthTx: StrKey.decodePreAuthTx(signer.key), weight } })
          : Operation.setOptions({ signer: { ed25519PublicKey: signer.key, weight } });
    return submit(owner, op, sign);
  }

  return {
    server,
    events,
    readAllowance,
    readAllowances,
    tokenInfo,
    loadAccount,
    issuerFlags,
    revokeApprovals,
    removeSigner,
    simulateAuth,
    setUpPractice,
  };
}

export type Chain = ReturnType<typeof createChain>;
