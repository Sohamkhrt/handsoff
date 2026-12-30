# HandsOff

**See who can move your money on Stellar, and take that access back.**

Apps ask for token approvals, wallets gain extra signing keys, and some assets
can be frozen or taken back by their issuer. Most people cannot see any of this.
HandsOff shows it on one screen for any mainnet or testnet account, ranks what
to deal with first, and on testnet lets the owner remove approvals and signers.

For anyone who has tried a Stellar app and wants to know what it can still do.

**Live demo:** https://handsoff-weld.vercel.app. Press **Try an example account**, or paste any
address. No wallet is needed to look.

## What it shows

| | Source | Can you remove it? |
|---|---|---|
| Token approvals (SEP-41 allowances) | `approve` events, a list of known apps, and apps you add, each confirmed with `allowance()` | Yes, up to 10 in one transaction |
| Extra signing keys | Horizon account signers | Yes |
| Issuer freeze and clawback powers | Issuer account flags and your trustlines | No, they belong to the asset |

## What else it does

- **Says what to fix first.** Each permission is marked high, medium or low by
  fixed rules in `web/src/lib/risk.ts`: a key that can sign alone or an approval
  with no limit is high. Approvals seen recently also show when they expire.
- **Checks mainnet, read only.** Nothing is signed or sent on mainnet.
- **Shareable results.** The page address holds the network and account, so a
  link opens the same check.

## Seeing the result

- A safety score, gauge and verdict stamp, and the page tinted red, amber or
  green. Your wallet is drawn with everything that can reach it circling round.
- A replay of the worst case, expiry countdowns, filters and sorting.
- **No wallet needed to try revoking:** "make a practice wallet" creates a
  throwaway testnet account in the browser, with approvals and an extra key you
  can remove for real. Its key stays in the tab.
- Fix everything risky in one go, with a list to untick from and a receipt for
  each transaction.
- Take it with you: score card image, clean-wallet badge, copied report, and a
  note of what changed since your last check (kept in your browser only).
- A short tour, plain explanations of the jargon, and a three-question quiz.
  Sounds are off unless you turn them on, and motion follows your system setting.

The score is a fixed set of rules in `web/src/lib/score.ts`, not a security rating.

## Check before you sign

Paste the transaction an app wants you to sign (base64 XDR) and HandsOff says in
plain words what it gives away: spending approvals, including ones nested inside
another call, transfers, new signing keys and account merges. If the transaction
has no permissions attached yet, it asks the network for a trial run first.
Nothing is signed or sent. Try the built-in risky example.

It explains what a transaction asks for. It cannot say whether an app is honest.

## Safety when revoking

A token contract writes its own `approve`, so before the wallet is asked to sign,
`web/src/lib/guard.ts` checks that the signature would authorize nothing but
setting the chosen approvals to zero, at a fee under 2 XLM. Otherwise it stops.

## Mainnet revoke (off by default)

Revoking on mainnet calls the token's own `approve` with zero, one approval per
transaction, so no contract of ours is deployed there. It has been built and run
up to the signature, but never signed with a real wallet, so the public site keeps
it off. To try it, build with `VITE_MAINNET_REVOKE=true`.

## Limits, stated plainly

- **Older approvals can be missed.** Stellar RPC keeps events for about 7 days,
  and an approval can last about 6 months. Older ones are found only if the
  (token, app) pair is in the known list (`web/public/known-grants*.json`), or
  you add it by hand. The mainnet list is still short (about 100 pairs, against
  about 2,400 on testnet).
- **Changes are testnet only** on the public site. Nothing here is audited.
- **Risk levels are simple rules,** not a judgement about whether an app is safe.
- **Classic (`G…`) accounts only.** Smart wallet (`C…`) signers and policies are
  not read yet.

## Deployed contract (testnet)

[`CDSLJXLNKNRIAMFCNV3XAVD52NZKEJCBQVD7NFHQQRQY4NXQLTQAZEET`](https://lab.stellar.org/r/testnet/contract/CDSLJXLNKNRIAMFCNV3XAVD52NZKEJCBQVD7NFHQQRQY4NXQLTQAZEET)

| Step | Transaction |
|---|---|
| Upload wasm (hash `8bd4a8bc…d104`) | [288293be…](https://stellar.expert/explorer/testnet/tx/288293be752a084a41933c258662961d09c6fbd0b29b7a29aa103bf3ec487038) |
| Deploy contract | [01eef46d…](https://stellar.expert/explorer/testnet/tx/01eef46dc5b99bbce0c046e2e470ae1623bcbcd75ab60114aebc26d589f13065) |
| Revoke two approvals in one call | [8ab53b9a…](https://stellar.expert/explorer/testnet/tx/8ab53b9a1b81829d14d516ed0414bf9ee9d813ca0b07da1be9368e1b57d394b5) |
| Remove an extra signing key | [6489a14f…](https://stellar.expert/explorer/testnet/tx/6489a14fc70100eea6baa95213aa520228d9de331bbe15df0f1fd4f6fbeef591) |

## How to run

Needs Node 22.18 or later.

```sh
cd web
npm ci
cp .env.example .env   # already points at the deployed contract
npm run dev
```

Paste any address to look, or connect a testnet wallet to make changes.

No wallet with approvals? Create a demo one, then import the printed secret into
a wallet such as Varial or xBull, set to testnet (testnet keys only):

```sh
npm run demo                # create the wallet
npm run demo -- --revoke    # also revoke everything, from the command line
```

`--revoke` needs `VITE_REVOKE_CONTRACT_ID` exported in the shell. Behind an HTTP
proxy, also set `NODE_USE_ENV_PROXY=1`.

`npm run index` (or `npm run index -- mainnet`) adds newly seen (token, app) pairs to the known list. Run it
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
