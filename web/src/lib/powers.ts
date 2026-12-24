/** Who else can act on a classic account: extra signers and asset issuers. */

export interface HorizonSigner {
  key: string;
  weight: number;
  type: string;
}

export interface HorizonBalance {
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
  balance: string;
  is_authorized?: boolean;
  is_clawback_enabled?: boolean;
}

export interface HorizonAccount {
  account_id: string;
  signers: HorizonSigner[];
  thresholds: { low_threshold: number; med_threshold: number; high_threshold: number };
  balances: HorizonBalance[];
}

export interface IssuerFlags {
  auth_revocable: boolean;
  auth_clawback_enabled: boolean;
}

export interface Signer {
  key: string;
  type: string;
  weight: number;
  /** True when this key alone meets the threshold for moving funds. */
  canPayAlone: boolean;
}

export interface AssetPower {
  code: string;
  issuer: string;
  balance: string;
  canFreeze: boolean;
  canClawBack: boolean;
  frozen: boolean;
}

export function extraSigners(account: HorizonAccount): Signer[] {
  // Payments need the medium threshold, and any signature needs a weight of at least 1.
  const needed = Math.max(account.thresholds.med_threshold, 1);
  return account.signers
    .filter((s) => s.key !== account.account_id && s.weight > 0)
    .map((s) => ({ key: s.key, type: s.type, weight: s.weight, canPayAlone: s.weight >= needed }));
}

export async function assetPowers(
  account: HorizonAccount,
  issuerFlags: (issuer: string) => Promise<IssuerFlags>,
): Promise<AssetPower[]> {
  const powers = await Promise.all(
    account.balances.map(async (b) => {
      if (!b.asset_issuer || !b.asset_code) return null;
      const flags = await issuerFlags(b.asset_issuer);
      return {
        code: b.asset_code,
        issuer: b.asset_issuer,
        balance: b.balance,
        canFreeze: flags.auth_revocable,
        // Clawback applies per trustline: it is fixed when the trustline is created.
        canClawBack: b.is_clawback_enabled === true,
        frozen: b.is_authorized === false,
      };
    }),
  );
  return powers.filter((p): p is AssetPower => p !== null && (p.canFreeze || p.canClawBack || p.frozen));
}
