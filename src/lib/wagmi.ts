import { createConfig, http, type CreateConnectorFn } from "wagmi";
import { injected, walletConnect } from "wagmi/connectors";
import { SUPPORTED_CHAINS } from "./chains";
import { SITE_NAME, SITE_URL } from "./site";

/** WalletConnect needs a free project ID from https://cloud.reown.com — without it only browser wallets show. */
const WC_PROJECT_ID = process.env.NEXT_PUBLIC_WC_PROJECT_ID;

const connectors: CreateConnectorFn[] = [injected()];
if (WC_PROJECT_ID) {
  connectors.push(
    walletConnect({
      projectId: WC_PROJECT_ID,
      showQrModal: true,
      metadata: {
        name: SITE_NAME,
        description: "Swap and bridge across chains by typing what you want.",
        url: SITE_URL,
        icons: [`${SITE_URL}/icon.svg`],
      },
    }),
  );
}

export const wagmiConfig = createConfig({
  chains: SUPPORTED_CHAINS,
  connectors,
  transports: Object.fromEntries(SUPPORTED_CHAINS.map((c) => [c.id, http(c.rpcUrls.default.http[0])])),
  ssr: true,
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
