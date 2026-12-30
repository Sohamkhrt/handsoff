import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import { AlbedoModule } from "@creit.tech/stellar-wallets-kit/modules/albedo";
import { FreighterModule } from "@creit.tech/stellar-wallets-kit/modules/freighter";
import { LobstrModule } from "@creit.tech/stellar-wallets-kit/modules/lobstr";
import { xBullModule } from "@creit.tech/stellar-wallets-kit/modules/xbull";
import { HanaModule } from "@creit.tech/stellar-wallets-kit/modules/hana";
import { RabetModule } from "@creit.tech/stellar-wallets-kit/modules/rabet";
import { Networks } from "@creit.tech/stellar-wallets-kit/types";
import { NETWORKS } from "./lib/config.ts";

const modules = [new FreighterModule(), new xBullModule(), new AlbedoModule(), new LobstrModule(), new RabetModule(), new HanaModule()];
StellarWalletsKit.init({ modules, network: Networks.TESTNET });

/** WalletConnect reaches phone wallets. It needs a project id from reown.com, set at build time. */
const projectId: string | undefined = import.meta.env.VITE_WALLETCONNECT_ID;
const phoneWallets = projectId
  ? import("@creit.tech/stellar-wallets-kit/modules/wallet-connect").then(({ WalletConnectModule }) => {
      const url = location.origin;
      modules.push(new WalletConnectModule({ projectId, metadata: { name: "HandsOff", description: "Stellar wallet checkup", url, icons: [`${url}/icon-192.png`] } }) as never);
      StellarWalletsKit.init({ modules, network: Networks.TESTNET });
    })
  : Promise.resolve();

export async function connect(): Promise<string> {
  await phoneWallets.catch(() => {});
  return (await StellarWalletsKit.authModal()).address;
}

export async function sign(address: string, xdr: string, networkPassphrase: string): Promise<string> {
  StellarWalletsKit.setNetwork(networkPassphrase === NETWORKS.mainnet.passphrase ? Networks.PUBLIC : Networks.TESTNET);
  const { signedTxXdr } = await StellarWalletsKit.signTransaction(xdr, {
    address,
    networkPassphrase,
  });
  return signedTxXdr;
}
