/** Turns what was found into the scored list shared by the page, watchlist, API and command line. */
import { formatAmount, isUnlimited, short } from "../format.ts";
import { pairKey, type Approval } from "./approvals.ts";
import type { TokenInfo } from "./chain.ts";
import type { AssetPower, Signer } from "./powers.ts";
import { approvalRisk, assetRisk, signerRisk } from "./risk.ts";
import type { Item } from "./score.ts";
import { ruleRisk, type Rule } from "./smart.ts";

export function approvalItem(a: Approval, info: TokenInfo | undefined, name?: string): Item {
  const amount = info ? formatAmount(a.amount, info.decimals) : `${a.amount} (smallest units)`;
  const risk = approvalRisk(a.spender, info !== undefined && isUnlimited(a.amount, info.decimals));
  return {
    id: pairKey(a),
    kind: "app",
    level: risk.level,
    title: `${name ?? short(a.spender)} can spend ${amount} ${info?.symbol ?? "of an unnamed token"}`,
    reason: risk.reason,
    removable: true,
    amount,
    asset: info?.symbol ?? "tokens",
  };
}

export function signerItem(signer: Signer): Item {
  const risk = signerRisk(signer);
  return { id: signer.key, kind: "key", level: risk.level, title: `Key ${short(signer.key)} can sign for you`, reason: risk.reason, removable: true };
}

export function ruleItem(rule: Rule): Item {
  const risk = ruleRisk(rule);
  const n = rule.signers.length;
  return {
    id: `rule:${rule.id}`,
    kind: "key",
    level: risk.level,
    title: `Rule “${rule.name}”: ${n} ${n === 1 ? "signer" : "signers"}, covering ${rule.covers}`,
    reason: risk.reason,
    removable: false,
  };
}

export function assetItem(power: AssetPower): Item {
  const risk = assetRisk(power);
  return {
    id: `${power.code}:${power.issuer}`,
    kind: "issuer",
    level: risk.level,
    title: `${power.code}: its issuer has power over your balance`,
    reason: risk.reason,
    removable: false,
    frozen: power.frozen,
  };
}
