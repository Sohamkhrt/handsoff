# HandsOff warning (browser extension)

When a website asks the Freighter wallet to sign a transaction, this shows what
it would give away: approvals, transfers, new signing keys, account merges.

## Install

1. Download this repository.
2. Open `chrome://extensions` (or your browser's extensions page) and turn on **Developer mode**.
3. Choose **Load unpacked** and pick this `extension` folder.

## Limits

- It warns. It cannot stop a signature, so read it before approving in your wallet.
- Only Freighter transaction requests from web pages are seen, not other wallets.
- A contract call may be tried on the network first to see what it asks for.
- It has not been reviewed by a browser store.

The code is in `web/extension-src/warn.ts`; rebuild `warn.js` with `npm run build:extension` in `web/`.
