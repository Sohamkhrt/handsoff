import { Networks } from "@stellar/stellar-sdk";

export type NetworkId = "testnet" | "mainnet";

export interface Network {
  id: NetworkId;
  rpcUrl: string;
  horizonUrl: string;
  passphrase: string;
  explorerTx: string;
  /** File in `public/` listing (token, spender) pairs seen on this network. */
  knownGrants: string;
  /** Changes are only offered where the app has been tested with real transactions. */
  writable: boolean;
  /** Allowances read at once. Kept low where the public server is strict. */
  concurrency: number;
}

/**
 * Revoking on mainnet stays off until it has been tried with a real wallet.
 * Set VITE_MAINNET_REVOKE=true to switch it on in a test build.
 */
const MAINNET_REVOKE = import.meta.env?.VITE_MAINNET_REVOKE === "true";

export const NETWORKS: Record<NetworkId, Network> = {
  testnet: {
    id: "testnet",
    rpcUrl: "https://soroban-testnet.stellar.org",
    horizonUrl: "https://horizon-testnet.stellar.org",
    passphrase: Networks.TESTNET,
    explorerTx: "https://stellar.expert/explorer/testnet/tx/",
    knownGrants: "known-grants.json",
    writable: true,
    concurrency: 6,
  },
  mainnet: {
    id: "mainnet",
    rpcUrl: "https://mainnet.sorobanrpc.com",
    horizonUrl: "https://horizon.stellar.org",
    passphrase: Networks.PUBLIC,
    explorerTx: "https://stellar.expert/explorer/public/tx/",
    knownGrants: "known-grants.mainnet.json",
    writable: MAINNET_REVOKE,
    concurrency: 2,
  },
};

/** A testnet account set up by `npm run demo`, so anyone can see results without a wallet. */
export const EXAMPLE_ACCOUNT = "GCJVZRQIIJGA4EAAYBXISN4NIHJJJOR2QLFOFJSHNEAQK2HKPI5NAQIA";

/** A testnet smart wallet (OpenZeppelin smart account) with two signers. */
export const EXAMPLE_SMART_WALLET = "CBVUXBMPWTJUKN3TKQPZGZWGFL5RBI6YQ6RG7V2TIFXMOF7PWKAGJMP3";

/** Most allowances revoked in one transaction, to stay within network limits. */
export const REVOKE_BATCH_SIZE = 10;
