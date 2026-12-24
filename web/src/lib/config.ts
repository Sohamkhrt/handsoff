import { Networks } from "@stellar/stellar-sdk";

/** Testnet only: HandsOff has not been tested or audited for mainnet. */
export const RPC_URL = "https://soroban-testnet.stellar.org";
export const HORIZON_URL = "https://horizon-testnet.stellar.org";
export const NETWORK_PASSPHRASE = Networks.TESTNET;
export const EXPLORER_TX = "https://stellar.expert/explorer/testnet/tx/";

/** Most allowances revoked in one transaction, to stay within network limits. */
export const REVOKE_BATCH_SIZE = 10;
