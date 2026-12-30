import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import { AlbedoModule } from "@creit.tech/stellar-wallets-kit/modules/albedo";
import { FreighterModule } from "@creit.tech/stellar-wallets-kit/modules/freighter";
import { LobstrModule } from "@creit.tech/stellar-wallets-kit/modules/lobstr";
import { xBullModule } from "@creit.tech/stellar-wallets-kit/modules/xbull";
import { HanaModule } from "@creit.tech/stellar-wallets-kit/modules/hana";
import { RabetModule } from "@creit.tech/stellar-wallets-kit/modules/rabet";
import { Networks } from "@creit.tech/stellar-wallets-kit/types";
import { NETWORKS } from "./lib/config.ts";

StellarWalletsKit.init({
  modules: [new FreighterModule(), new xBullModule(), new AlbedoModule(), new LobstrModule(), new RabetModule(), new HanaModule()],
  network: Networks.TESTNET,
});

export async function connect(): Promise<string> {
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
