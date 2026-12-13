"use client";

import { PrivyProvider, usePrivy } from "@privy-io/react-auth";
import { createSolanaRpc, createSolanaRpcSubscriptions } from "@solana/kit";
import {
  toSolanaWalletConnectors,
  useSignAndSendTransaction,
  useWallets,
} from "@privy-io/react-auth/solana";
import { ThemeProvider, useTheme } from "next-themes";
import { createContext, useContext, useEffect, useState } from "react";

const solanaConnectors = toSolanaWalletConnectors();
const HELIUS_API_KEY = process.env.NEXT_PUBLIC_HELIUS_API_KEY || "";
const heliusUrl = `https://mainnet.helius-rpc.com/?api-key=${HELIUS_API_KEY}`;
const heliusWsUrl = `wss://mainnet.helius-rpc.com/?api-key=${HELIUS_API_KEY}`;
const rpc = createSolanaRpc(heliusUrl);
const rpcSubscriptions = createSolanaRpcSubscriptions(heliusWsUrl);

type SolanaWallet = ReturnType<typeof useWallets>["wallets"][number];
type SignAndSendFn = ReturnType<typeof useSignAndSendTransaction>["signAndSendTransaction"];

type WalletBridgeValue = {
  authenticated: boolean;
  login: () => void | Promise<void>;
  logout: () => Promise<void>;
  user: ReturnType<typeof usePrivy>["user"];
  wallets: SolanaWallet[];
  signAndSendTransaction: SignAndSendFn;
  privyConfigured: boolean;
};

const defaultWalletBridge: WalletBridgeValue = {
  authenticated: false,
  login: () => {},
  logout: async () => {},
  user: null,
  wallets: [],
  signAndSendTransaction: (async () => {
    throw new Error("Wallet provider requires NEXT_PUBLIC_PRIVY_APP_ID to sign transactions.");
  }) as unknown as SignAndSendFn,
  privyConfigured: false,
};

const WalletBridgeContext = createContext<WalletBridgeValue>(defaultWalletBridge);

export function useWalletBridge() {
  return useContext(WalletBridgeContext);
}

function PrivyWalletBridge({ children }: { children: React.ReactNode }) {
  const { authenticated, login, logout, user } = usePrivy();
  const { wallets } = useWallets();
  const { signAndSendTransaction } = useSignAndSendTransaction();

  return (
    <WalletBridgeContext.Provider
      value={{
        authenticated,
        login,
        logout,
        user,
        wallets,
        signAndSendTransaction,
        privyConfigured: true,
      }}
    >
      {children}
    </WalletBridgeContext.Provider>
  );
}

function PrivyConfigProvider({ children }: { children: React.ReactNode }) {
  const appId = process.env.NEXT_PUBLIC_PRIVY_APP_ID || "";
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const privyTheme = mounted && resolvedTheme === "dark" ? "dark" : "light";

  if (!appId) {
    return (
      <WalletBridgeContext.Provider value={defaultWalletBridge}>
        {children}
      </WalletBridgeContext.Provider>
    );
  }

  return (
    <PrivyProvider
      appId={appId}
      config={{
        appearance: {
          theme: privyTheme,
          accentColor: "#ffca1c",
          showWalletLoginFirst: true,
        },
        externalWallets: {
          solana: { connectors: solanaConnectors },
        },
        solana: {
          rpcs: {
            "solana:mainnet": { rpc, rpcSubscriptions },
          },
        },
      }}
    >
      <PrivyWalletBridge>{children}</PrivyWalletBridge>
    </PrivyProvider>
  );
}

export default function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="data-theme" defaultTheme="light" enableSystem={false}>
      <PrivyConfigProvider>{children}</PrivyConfigProvider>
    </ThemeProvider>
  );
}
