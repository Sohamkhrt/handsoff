/** Says in plain words what access a transaction would give away, before it is signed. */
import { Asset, type Transaction } from "@stellar/stellar-sdk";
import { formatAmount, isUnlimited, short } from "../format.ts";
import type { Authorization, Invocation } from "./invocation.ts";
import type { Level } from "./risk.ts";

export interface Finding {
  level: Level;
  title: string;
  detail: string;
  /** The same thing as one everyday sentence. */
  plain?: string;
  /** What could walk out of the wallet, for the picture. */
  leaves?: string;
}

type Op = Transaction["operations"][number];

export interface Token {
  symbol: string;
  decimals: number;
}

export type TokenLookup = (contract: string) => Promise<Token | undefined>;

const finding = (level: Level, title: string, detail = "", extra: Partial<Finding> = {}): Finding => ({
  level,
  title,
  detail,
  ...extra,
});

const assetName = (asset: unknown) =>
  asset instanceof Asset ? (asset.isNative() ? "XLM" : asset.getCode()) : "pool shares";

/** One operation other than a contract call, which `describeCalls` handles. */
export function describeOperation(op: Op, source: string): Finding {
  const from = op.source && op.source !== source ? ` (from account ${short(op.source)})` : "";
  const make = (level: Level, title: string, detail = "", extra?: Partial<Finding>) =>
    finding(level, title + from, detail, extra);
  switch (op.type) {
    case "payment":
      return make("medium", `Sends ${op.amount} ${assetName(op.asset)}`, `To ${op.destination}`, {
        plain: `This sends ${op.amount} ${assetName(op.asset)} to someone else.`,
        leaves: `${op.amount} ${assetName(op.asset)}`,
      });
    case "pathPaymentStrictSend":
      return make("medium", `Swaps and sends ${op.sendAmount} ${assetName(op.sendAsset)}`, `To ${op.destination}`);
    case "pathPaymentStrictReceive":
      return make("medium", `Swaps and sends up to ${op.sendMax} ${assetName(op.sendAsset)}`, `To ${op.destination}`);
    case "createAccount":
      return make("medium", `Sends ${op.startingBalance} XLM to open a new account`, `To ${op.destination}`);
    case "accountMerge":
      return make("high", "Closes your account and sends away all its XLM", `To ${op.destination}`, {
        plain: "This takes all your XLM and closes your account.",
        leaves: "All your XLM",
      });
    case "setOptions":
      return describeOptions(op, make);
    case "changeTrust":
      return Number(op.limit) === 0
        ? make("low", `Stops holding ${assetName(op.line)}`)
        : make("low", `Starts accepting ${assetName(op.line)}`, "Its issuer may be able to freeze or take it back.");
    case "manageSellOffer":
      if (Number(op.amount) === 0) return make("low", `Cancels an offer to sell ${assetName(op.selling)}`);
    // falls through
    case "createPassiveSellOffer":
      return make("medium", `Offers to sell ${op.amount} ${assetName(op.selling)}`, `For ${assetName(op.buying)}`);
    case "manageBuyOffer":
      return make("medium", `Offers to buy ${op.buyAmount} ${assetName(op.buying)}`, `Paying ${assetName(op.selling)}`);
    case "createClaimableBalance":
      return make("medium", `Sets aside ${op.amount} ${assetName(op.asset)} for someone else to claim`);
    case "claimClaimableBalance":
    case "manageData":
    case "bumpSequence":
    case "extendFootprintTtl":
    case "restoreFootprint":
    case "endSponsoringFutureReserves":
      return make("low", "Housekeeping that gives no one access", op.type);
    default:
      return make("medium", "HandsOff cannot explain this step", op.type);
  }
}

function describeOptions(op: Extract<Op, { type: "setOptions" }>, make: (l: Level, t: string, d?: string, e?: Partial<Finding>) => Finding): Finding {
  const signer = op.signer as { weight?: number; ed25519PublicKey?: string } | undefined;
  if (signer && Number(signer.weight) > 0) {
    return make("high", "Adds another key that can sign for your account", signer.ed25519PublicKey ?? "A hash or pre-signed key", {
      plain: "This lets someone else sign for your account.",
    });
  }
  if (op.masterWeight !== undefined && Number(op.masterWeight) === 0) {
    return make("high", "Turns off your own key", "You could lose control of the account.", {
      plain: "This locks you out of your own account.",
    });
  }
  if ([op.masterWeight, op.lowThreshold, op.medThreshold, op.highThreshold].some((v) => v !== undefined)) {
    return make("high", "Changes how many signatures your account needs");
  }
  if (signer) return make("low", "Removes a signing key");
  return make("low", "Changes account settings", "No new keys.");
}

/** Every contract call that would run with someone's permission, including nested ones. */
export async function describeCalls(auth: Authorization[], token: TokenLookup): Promise<Finding[]> {
  const found: Finding[] = [];
  const walk = async (call: Invocation, by: string, nested: boolean) => {
    found.push(await describeCall(call, by, nested, token));
    for (const sub of call.subs) await walk(sub, by, true);
  };
  for (const { signer, call } of auth) await walk(call, signer ? ` (signed by ${short(signer)})` : "", false);
  return found;
}

async function describeCall(call: Invocation, by: string, nested: boolean, token: TokenLookup): Promise<Finding> {
  const { fn, args, contract } = call;
  const inside = nested ? " This happens inside another call." : "";
  const amountOf = async (value: unknown) => {
    const info = await token(contract);
    if (typeof value !== "bigint") return { text: "an unknown amount", unlimited: false };
    if (!info) return { text: `${value} (smallest units) of an unnamed token`, unlimited: false };
    const unlimited = isUnlimited(value, info.decimals);
    return { text: `${formatAmount(value, info.decimals)} ${info.symbol}`, unlimited };
  };

  if (fn === "approve" && args.length === 4 && typeof args[2] === "bigint") {
    const spender = String(args[1]);
    if (args[2] === 0n) return finding("low", `Removes an approval${by}`, `For ${spender}.${inside}`);
    const amount = await amountOf(args[2]);
    const info = await token(contract);
    const symbol = info?.symbol ?? "of this token";
    return finding("high", `Lets ${short(spender)} spend ${amount.text}${by}`, `${spender} can take it later without asking again.${inside}`, {
      plain: amount.unlimited ? `This lets them take all your ${symbol}.` : `This lets them take up to ${amount.text} from you.`,
      leaves: amount.unlimited ? `All your ${symbol}` : amount.text,
    });
  }
  const moves: Record<string, [number, number]> = { transfer: [1, 2], transfer_from: [2, 3], burn: [-1, 1], burn_from: [-1, 2] };
  const shape = moves[fn];
  if (shape && typeof args[shape[1]] === "bigint") {
    const [to, value] = shape;
    const amount = await amountOf(args[value]);
    const where = to < 0 ? "Destroys the tokens." : `To ${String(args[to])}.`;
    return finding("medium", `${to < 0 ? "Burns" : "Sends"} ${amount.text}${by}`, where + inside, {
      plain: `This ${to < 0 ? "destroys" : "sends away"} ${amount.text} of yours.`,
      leaves: amount.text,
    });
  }
  if (!contract) return finding("medium", `Deploys a contract${by}`, inside.trim());
  return finding("medium", `Uses your permission to run "${fn}"${by}`, `On contract ${contract}.${inside}`);
}

/** Operations of a transaction, with `auth` for its contract call if it has one. */
export async function inspect(
  tx: Transaction,
  auth: Authorization[] | undefined,
  token: TokenLookup,
): Promise<Finding[]> {
  const found: Finding[] = [];
  for (const op of tx.operations) {
    if (op.type !== "invokeHostFunction") {
      found.push(describeOperation(op, tx.source));
    } else if (auth === undefined) {
      found.push(finding("high", "Cannot tell what this contract call does", "The network could not run a trial of it. Do not sign unless you trust the source."));
    } else if (auth.length === 0) {
      found.push(finding("medium", "Calls a contract without asking for your permission", "It gets no approval to spend beyond what is listed here."));
    } else {
      found.push(...(await describeCalls(auth, token)));
    }
  }
  const order: Record<Level, number> = { high: 0, medium: 1, low: 2 };
  return found.sort((a, b) => order[a.level] - order[b.level]);
}
