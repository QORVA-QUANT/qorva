// The chains Bridge touches besides Elysium, and moving the visitor's wallet between them. HyperEVM
// (Hyperliquid's EVM, chain 999) is Elysium's parent chain: the canonical bridge lives there. Other
// chains (Ethereum, Base, ...) are only ever the start of a Relay route; their details come from Relay.

import { elysium } from "@qorva/config";
import { createPublicClient, createWalletClient, custom, defineChain, http, type Address, type Chain } from "viem";

export const hyperEvm = defineChain({
  id: 999,
  name: "HyperEVM",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.hyperliquid.xyz/evm"] } },
  blockExplorers: { default: { name: "HyperEVMScan", url: "https://hyperevmscan.io" } },
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
});

/** Read-only HyperEVM for the browser. Its public RPC is strict, so reads are few and retried slowly. */
export const hyperClient = createPublicClient({
  chain: hyperEvm,
  transport: http(undefined, { retryCount: 3, retryDelay: 800 }),
});

interface Eip1193 {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
}

const eth = () => (window as unknown as { ethereum?: Eip1193 }).ethereum;

/** Puts the wallet on a chain, adding the chain first when the wallet does not know it. */
export async function ensureChain(chain: Chain) {
  const p = eth();
  if (!p) throw new Error("No wallet found in this browser.");
  const hex = `0x${chain.id.toString(16)}`;
  if ((await p.request({ method: "eth_chainId" })) === hex) return;
  try {
    await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
  } catch (e) {
    if ((e as { code?: number }).code !== 4902) throw e;
    await p.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: hex,
          chainName: chain.name,
          nativeCurrency: chain.nativeCurrency,
          rpcUrls: chain.rpcUrls.default.http,
          blockExplorerUrls: chain.blockExplorers ? [chain.blockExplorers.default.url] : undefined,
        },
      ],
    });
  }
}

/** The wallet as a signer on one chain. */
export function walletOn(account: Address, chain: Chain) {
  const p = eth();
  if (!p) throw new Error("No wallet found in this browser.");
  return createWalletClient({ account, chain, transport: custom(p) });
}

/** Reads on whatever chain the wallet is on, through the wallet itself (for chains we hold no RPC for). */
export function readerOn(chain: Chain) {
  const p = eth();
  if (!p) throw new Error("No wallet found in this browser.");
  return createPublicClient({ chain, transport: custom(p) });
}

export { elysium };
