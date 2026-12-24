import assert from "node:assert/strict";
import { test } from "node:test";
import { assetPowers, extraSigners, type HorizonAccount } from "../src/lib/powers.ts";

const account: HorizonAccount = {
  account_id: "ME",
  thresholds: { low_threshold: 1, med_threshold: 2, high_threshold: 3 },
  signers: [
    { key: "ME", weight: 3, type: "ed25519_public_key" },
    { key: "BIG", weight: 2, type: "ed25519_public_key" },
    { key: "SMALL", weight: 1, type: "ed25519_public_key" },
  ],
  balances: [
    { asset_type: "native", balance: "10" },
    { asset_type: "credit_alphanum4", asset_code: "SAFE", asset_issuer: "A", balance: "1" },
    { asset_type: "credit_alphanum4", asset_code: "CTRL", asset_issuer: "B", balance: "2", is_clawback_enabled: true },
  ],
};

test("extraSigners leaves out the master key and flags who can pay alone", () => {
  assert.deepEqual(
    extraSigners(account).map((s) => [s.key, s.canPayAlone]),
    [["BIG", true], ["SMALL", false]],
  );
});

test("assetPowers lists only assets the issuer can act on", async () => {
  const powers = await assetPowers(account, async (issuer) => ({
    auth_revocable: issuer === "B",
    auth_clawback_enabled: issuer === "B",
  }));
  assert.deepEqual(powers.map((p) => [p.code, p.canFreeze, p.canClawBack]), [["CTRL", true, true]]);
});
