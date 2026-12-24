# HandsOff

**See who can move your money on Stellar, and take that access back.**

Apps ask for token approvals, wallets gain extra signing keys, and some assets
can be frozen or taken back by their issuer. Most people cannot see any of this.
HandsOff shows it on one screen for any testnet account, and lets the owner
remove approvals and signers.

For anyone who has tried a Stellar app and wants to know what it can still do.

## What it shows

| | Source | Can you remove it? |
|---|---|---|
| Token approvals (SEP-41 allowances) | `approve` events, a list of known apps, and apps you add, each confirmed with `allowance()` | Yes, up to 10 in one transaction |
| Extra signing keys | Horizon account signers | Yes |
| Issuer freeze and clawback powers | Issuer account flags and your trustlines | No, they belong to the asset |

## Limits, stated plainly

- **Older approvals can be missed.** Stellar RPC keeps events for about 7 days,
  and an approval can last about 6 months. Older ones are found only if the
  (token, app) pair is in `web/public/known-grants.json`, or you add it by hand.
- **Testnet only.** Not tested on mainnet and not audited.
- **Classic (`G…`) accounts only.** Smart wallet (`C…`) signers and policies are
  not read yet.

## How to run

Needs Node 22.18 or later.

```sh
cd web
npm ci
cp .env.example .env   # add the contract id from "Deployed contract"
npm run dev
```

Paste any testnet address to look, or connect a wallet to make changes.

No wallet with approvals? Create a demo one, then import the printed secret into
your wallet (testnet keys only):

```sh
npm run demo
```

`npm run index` adds newly seen (token, app) pairs to the known list. Run it
regularly so that approvals stay findable after the 7 days.

## Contract

`contracts/batch-revoke` holds no funds, stores nothing and has no admin.

- `revoke(owner, grants)` sets each allowance to zero. Requires the owner's
  signature, and either all succeed or none do.
- `allowances(owner, grants)` is read-only. It reads many allowances in one
  request and marks tokens that do not answer.

```sh
cargo test
stellar contract build
stellar keys generate deployer --network testnet --fund
stellar contract deploy --wasm target/wasm32v1-none/release/batch_revoke.wasm \
  --source deployer --network testnet
```

## Tests

```sh
cargo test                        # contract
cd web && npm test && npm run build   # lookup logic, type check and build
```

## Licence

MIT
