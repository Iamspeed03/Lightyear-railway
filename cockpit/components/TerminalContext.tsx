"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useTheme } from "next-themes";
import { useWalletBridge } from "./Providers";
import { ENGINE_URL } from "../lib/engine";
import {
  SOL_MINT,
  TOKENS,
  base64ToUint8Array,
  fromAtomicPlain,
  normalizeSignatureToBase58,
  verifySolanaSwapTx,
} from "../lib/tokens";
import type {
  StatusResponse,
  TradingPreset,
} from "../lib/terminal-types";

const DEFAULT_PRESETS: TradingPreset[] = [
  {
    presetSlot: 1,
    slippageBps: 50,
    maxPriorityLamports: 1_000_000,
    quickAmounts: [0.05, 0.1, 0.25, 0.5],
    mevGuard: true,
  },
  {
    presetSlot: 2,
    slippageBps: 100,
    maxPriorityLamports: 2_000_000,
    quickAmounts: [0.1, 0.5, 1.0, 2.0],
    mevGuard: true,
  },
  {
    presetSlot: 3,
    slippageBps: 300,
    maxPriorityLamports: 5_000_000,
    quickAmounts: [0.25, 1.0, 2.5, 5.0],
    mevGuard: true,
  },
];

export type QuickSwapParams = {
  inputMint: string;
  outputMint: string;
  atomicAmount: string;
  inputSymbol: string;
  outputSymbol: string;
  inputDecimals: number;
  outputDecimals: number;
  slippageBps?: number;
  maxPriorityLamports?: number;
};

export type TerminalToast = {
  id: number;
  kind: "info" | "success" | "error";
  title: string;
  signature?: string;
};

type TerminalContextValue = {
  mounted: boolean;
  isNight: boolean;
  toggleTheme: () => void;
  presets: TradingPreset[];
  activePresetSlot: 1 | 2 | 3;
  activePreset: TradingPreset;
  setActivePresetSlot: (slot: 1 | 2 | 3) => void;
  savePreset: (preset: TradingPreset) => Promise<void>;
  watchlist: string[];
  toggleWatchlist: (mint: string) => Promise<void>;
  isWatched: (mint: string) => boolean;
  status: StatusResponse | null;
  balances: Record<string, string>;
  balancesLoaded: boolean;
  solBalanceUi: number;
  refreshBalances: (extraMint?: string, forceRefresh?: boolean) => Promise<void>;
  executeSignedSwap: (params: QuickSwapParams) => Promise<{
    signature: string;
    outAmount: string;
    routeSummary: string;
  }>;
  toast: TerminalToast | null;
  dismissToast: () => void;
  pushToast: (t: Omit<TerminalToast, "id">) => void;
};

const TerminalContext = createContext<TerminalContextValue | null>(null);

export function useTerminal() {
  const ctx = useContext(TerminalContext);
  if (!ctx) {
    throw new Error("useTerminal must be used inside TerminalProvider");
  }
  return ctx;
}

export function TerminalProvider({ children }: { children: React.ReactNode }) {
  const { resolvedTheme, setTheme } = useTheme();
  const { authenticated, user, wallets, signAndSendTransaction, login } = useWalletBridge();
  const wallet = wallets[0];

  const [mounted, setMounted] = useState(false);
  const [presets, setPresets] = useState<TradingPreset[]>(DEFAULT_PRESETS);
  const [activePresetSlot, setActivePresetSlot] = useState<1 | 2 | 3>(1);
  const [watchlist, setWatchlist] = useState<string[]>([]);
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [balances, setBalances] = useState<Record<string, string>>({});
  const [balancesLoaded, setBalancesLoaded] = useState(false);
  const [toast, setToast] = useState<TerminalToast | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isNight = !mounted || resolvedTheme === "dark";

  const toggleTheme = useCallback(() => {
    setTheme(isNight ? "light" : "dark");
  }, [isNight, setTheme]);

  const dismissToast = useCallback(() => setToast(null), []);
  const pushToast = useCallback((t: Omit<TerminalToast, "id">) => {
    const id = Date.now();
    setToast({ ...t, id });
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 6500);
  }, []);

  // Poll global status every 15s (pauses while tab is hidden)
  useEffect(() => {
    let active = true;
    const fetchStatus = async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const res = await fetch(`${ENGINE_URL}/api/status`, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as StatusResponse;
        if (active && data) setStatus(data);
      } catch {
        // Preserve previous status cleanly
      }
    };
    void fetchStatus();
    const id = window.setInterval(() => void fetchStatus(), 15_000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  const refreshBalances = useCallback(
    async (extraMint?: string, forceRefresh = false) => {
      if (!wallet?.address) {
        setBalances({});
        setBalancesLoaded(false);
        return;
      }
      try {
        const params = new URLSearchParams({ wallet: wallet.address });
        if (extraMint) params.set("mint", extraMint);
        if (forceRefresh) params.set("refresh", "true");
        const res = await fetch(`${ENGINE_URL}/api/balances?${params.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as { balances?: Record<string, string> };
        if (data?.balances && typeof data.balances === "object") {
          setBalances((prev) => ({ ...prev, ...data.balances }));
          setBalancesLoaded(true);
        }
      } catch {
        // Keep prior balances cleanly
      }
    },
    [wallet?.address]
  );

  // Sync wallet user, balances, presets & watchlist on wallet connection
  useEffect(() => {
    if (!wallet?.address) {
      setPresets(DEFAULT_PRESETS);
      setWatchlist([]);
      setBalances({});
      setBalancesLoaded(false);
      return;
    }

    const walletAddr = wallet.address;
    void refreshBalances();

    const loadUserWorkspace = async () => {
      try {
        const [presetsRes, watchRes] = await Promise.all([
          fetch(`${ENGINE_URL}/api/presets?wallet=${encodeURIComponent(walletAddr)}`, {
            cache: "no-store",
          }),
          fetch(`${ENGINE_URL}/api/watchlist?wallet=${encodeURIComponent(walletAddr)}`, {
            cache: "no-store",
          }),
        ]);
        if (presetsRes.ok) {
          const pj = await presetsRes.json();
          if (Array.isArray(pj?.presets) && pj.presets.length === 3) {
            setPresets(pj.presets);
          }
        }
        if (watchRes.ok) {
          const wj = await watchRes.json();
          if (Array.isArray(wj?.mints)) {
            setWatchlist(wj.mints);
          }
        }
      } catch {
        // Fallback silently to default presets
      }
    };
    void loadUserWorkspace();
  }, [wallet?.address, refreshBalances]);

  const activePreset = useMemo(
    () => presets.find((p) => p.presetSlot === activePresetSlot) ?? DEFAULT_PRESETS[0],
    [presets, activePresetSlot]
  );

  const savePreset = useCallback(
    async (nextPreset: TradingPreset) => {
      setPresets((prev) =>
        prev.map((p) => (p.presetSlot === nextPreset.presetSlot ? nextPreset : p))
      );
      if (!wallet?.address) return;
      try {
        const res = await fetch(`${ENGINE_URL}/api/presets`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userWallet: wallet.address,
            presetSlot: nextPreset.presetSlot,
            slippageBps: nextPreset.slippageBps,
            maxPriorityLamports: nextPreset.maxPriorityLamports,
            quickAmounts: nextPreset.quickAmounts,
            mevGuard: nextPreset.mevGuard,
          }),
        });
        if (res.ok) {
          const json = await res.json();
          if (json?.preset) {
            setPresets((prev) =>
              prev.map((p) =>
                p.presetSlot === json.preset.presetSlot ? json.preset : p
              )
            );
          }
        }
      } catch {
        // Keep optimistic state
      }
    },
    [wallet?.address]
  );

  const toggleWatchlist = useCallback(
    async (mint: string) => {
      if (!authenticated || !wallet?.address) {
        login();
        return;
      }
      const already = watchlist.includes(mint);
      setWatchlist((prev) =>
        already ? prev.filter((m) => m !== mint) : [mint, ...prev]
      );
      try {
        if (already) {
          await fetch(
            `${ENGINE_URL}/api/watchlist/${encodeURIComponent(mint)}?wallet=${encodeURIComponent(
              wallet.address
            )}`,
            { method: "DELETE" }
          );
        } else {
          await fetch(`${ENGINE_URL}/api/watchlist`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userWallet: wallet.address, mint }),
          });
        }
      } catch {
        // Best-effort persistence
      }
    },
    [authenticated, wallet?.address, watchlist, login]
  );

  const isWatched = useCallback(
    (mint: string) => watchlist.includes(mint),
    [watchlist]
  );

  const solBalanceUi = useMemo(() => {
    const raw = balances[SOL_MINT];
    if (!raw) return 0;
    const n = Number(fromAtomicPlain(raw, 9, 4));
    return Number.isFinite(n) ? n : 0;
  }, [balances]);

  const executeSignedSwap = useCallback(
    async (params: QuickSwapParams) => {
      if (!authenticated || !wallet?.address) {
        login();
        throw new Error("Connect your Solana wallet first.");
      }

      const slippageBps = params.slippageBps ?? activePreset.slippageBps;
      const maxPriorityLamports =
        params.maxPriorityLamports ?? activePreset.maxPriorityLamports;

      const quoteRes = await fetch(
        `${ENGINE_URL}/api/quote?inputMint=${encodeURIComponent(
          params.inputMint
        )}&outputMint=${encodeURIComponent(
          params.outputMint
        )}&amount=${encodeURIComponent(params.atomicAmount)}&slippageBps=${slippageBps}`,
        { cache: "no-store" }
      );
      if (!quoteRes.ok) {
        throw new Error(await quoteRes.text());
      }
      const quoteJson = await quoteRes.json();

      if (user?.id) {
        await fetch(`${ENGINE_URL}/api/users`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            privy_id: user.id,
            solana_wallet: wallet.address,
            kyc_verified: false,
          }),
        }).catch(() => {});
      }

      const swapRes = await fetch(`${ENGINE_URL}/api/swap`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userPublicKey: wallet.address,
          quoteResponse: quoteJson.quoteResponse || quoteJson,
          maxPriorityLamports,
        }),
      });
      if (!swapRes.ok) {
        throw new Error(await swapRes.text());
      }
      const swapJson = await swapRes.json();
      if (!swapJson?.swapTransaction) {
        throw new Error("Swap transaction payload missing.");
      }

      const txBytes = base64ToUint8Array(swapJson.swapTransaction);
      verifySolanaSwapTx(txBytes, wallet.address);

      const sent = await signAndSendTransaction({
        transaction: txBytes,
        wallet,
        chain: "solana:mainnet",
      });

      const sig = normalizeSignatureToBase58(sent.signature);
      const inHuman = fromAtomicPlain(
        quoteJson.inAmount || params.atomicAmount,
        params.inputDecimals
      );
      const outHuman = fromAtomicPlain(
        quoteJson.outAmount || "0",
        params.outputDecimals
      );
      const tdsHuman = fromAtomicPlain(
        quoteJson?.tdsEstimate?.tdsDeducted || "0",
        params.outputDecimals
      );
      const routeSummary = Array.isArray(quoteJson?.routePlan)
        ? quoteJson.routePlan
            .slice(0, 3)
            .map(
              (leg: { swapInfo?: { label?: string }; percent?: number }, i: number) =>
                `${leg?.swapInfo?.label || `Venue ${i + 1}`} ${leg?.percent ?? 100}%`
            )
            .join(" + ")
        : "";

      const recRes = await fetch(`${ENGINE_URL}/api/transactions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tx_signature: sig,
          user_wallet: wallet.address,
          input_token:
            TOKENS.find((t) => t.mint === params.inputMint)?.symbol || params.inputSymbol,
          output_token:
            TOKENS.find((t) => t.mint === params.outputMint)?.symbol || params.outputSymbol,
          amount: inHuman,
          out_amount: outHuman,
          route_summary: routeSummary,
          tds_deducted: tdsHuman,
        }),
      });
      if (!recRes.ok) {
        pushToast({
          kind: "info",
          title: `Broadcasted ${params.inputSymbol} → ${params.outputSymbol}`,
          signature: sig,
        });
      } else {
        pushToast({
          kind: "success",
          title: `Swap submitted: ${inHuman} ${params.inputSymbol} → ${outHuman} ${params.outputSymbol}`,
          signature: sig,
        });
      }

      void refreshBalances(
        params.outputMint !== SOL_MINT ? params.outputMint : params.inputMint,
        true
      );

      return { signature: sig, outAmount: outHuman, routeSummary };
    },
    [
      authenticated,
      wallet,
      user?.id,
      activePreset.slippageBps,
      activePreset.maxPriorityLamports,
      login,
      signAndSendTransaction,
      refreshBalances,
      pushToast,
    ]
  );

  return (
    <TerminalContext.Provider
      value={{
        mounted,
        isNight,
        toggleTheme,
        presets,
        activePresetSlot,
        activePreset,
        setActivePresetSlot,
        savePreset,
        watchlist,
        toggleWatchlist,
        isWatched,
        status,
        balances,
        balancesLoaded,
        solBalanceUi,
        refreshBalances,
        executeSignedSwap,
        toast,
        dismissToast,
        pushToast,
      }}
    >
      {children}
    </TerminalContext.Provider>
  );
}
