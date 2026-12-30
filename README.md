# HandsOff

**See who can move your money on Stellar, and take that access back.**

Apps ask for token approvals, wallets gain extra signing keys, and some assets
can be frozen or taken back by their issuer. Most people cannot see any of this.
HandsOff shows it on one screen, says what to deal with first, and on testnet
lets the owner remove it.

**Live:** https://handsoff-weld.vercel.app · **Demo video:** [docs/demo.mp4](docs/demo.mp4)
No wallet is needed: press **Try an example**, or make a practice wallet in the page and revoke for real.

![A checked account with its safety score](docs/img/result.png)

| | |
|---|---|
| ![Home](docs/img/home.png) | ![Account health](docs/img/health.png) |
| ![The preview shown before signing](docs/img/preview.png) | ![Warning on a scam transaction](docs/img/alarm.png) |

## Find risks

| What | How |
|---|---|
| Token approvals (SEP-41 allowances) | Recent events, the account's own transaction history (including approvals nested in other calls), a list of known apps and manual entry. Each is confirmed with `allowance()` |
| Extra signing keys, thresholds, who can act alone | Horizon account settings |
| Smart wallet (`C…`) rules | OpenZeppelin smart account context rules |
| Issuer freeze and clawback powers, home domain check | Issuer flags and `stellar.toml` |
| Assets imitating well-known ones (mainnet) | Name and issuer comparison |
| Open offers, waiting payments, XLM held in reserves | Horizon |
| Address poisoning | Tiny payments from addresses resembling ones you pay |

A fixed-rule score (`web/src/lib/score.ts`), a plain list of what to do next, the
history of permission changes, and a tab saying what was and was not checked.

## Fix them

On testnet, for the connected wallet: revoke approvals (up to 10 in one
transaction), lower or re-date an approval, remove signing keys, cancel offers
and remove empty trustlines. Each change is shown with its fee before the wallet
is asked. A "wallet at risk" page gives the steps in order.

## Stop it happening

- **Before you sign:** check a transaction, a recipient (look-alikes, memo
  required, brand new account) or a website (imitations, StellarExpert's blocked list).
- **Watchlist:** several wallets, what changed since last time, and notifications
  while the page is open.
- **Calendar reminders** for long-lived approvals.
- **Browser extension** that warns when a page asks Freighter to sign something risky ([extension/](extension/)).

## Use it elsewhere

- API: `GET /api/check?network=testnet&address=G…` (`&full=1` includes the known-app list)
- Widget: `<iframe src="https://handsoff-weld.vercel.app/embed.html?network=testnet&address=G…">`
- Command line: `cd web && npm run check -- G… --network testnet`
- [directory.json](web/public/directory.json): known app contracts (with sources) and official sites. Additions by pull request.

Also: English and Hindi, keyboard and screen reader support, a motion switch,
installable as an app, CSV export and print to PDF.

## Safety when signing

A token contract writes its own `approve`, so before the wallet is asked,
`web/src/lib/guard.ts` checks that the signature would authorize nothing but the
change shown: zero for a revoke, the exact amount and end date otherwise, at a
fee under 2 XLM.

## Mainnet changes (off by default)

Mainnet is read only on the public site. Changing things there has been built and
run up to the signature, but never signed with a real wallet. To try it, build
with `VITE_MAINNET_REVOKE=true`.

## Limits, stated plainly

- An approval can be missed if someone else submitted it for you more than about
  7 days ago and the app is not on the known list. History reading stops after
  1,000 operations and public servers may not keep everything.
- Alerts work only while the watchlist page is open. There is no server watching.
- The extension is not in a store, sees only Freighter requests and cannot block them.
- Phone wallets through WalletConnect need a project id (`VITE_WALLETCONNECT_ID`), not set on the public site.
- Hindi was machine-written and has not been reviewed. Downloaded reports are in English.
- Risk levels are simple rules. Nothing here is audited.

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
