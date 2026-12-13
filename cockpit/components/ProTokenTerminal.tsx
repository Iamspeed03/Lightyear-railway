"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
  AlertTriangle,
  ArrowDownUp,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Star,
  X,
} from "lucide-react";
import {
  CandlestickSeries,
  CrosshairMode,
  HistogramSeries,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { useWalletBridge } from "./Providers";
import { useTerminal } from "./TerminalContext";
import { ENGINE_URL } from "../lib/engine";
import {
  SOL_MINT,
  TOKENS,
  USDC_MINT,
  base64ToUint8Array,
  fromAtomicDisplay,
  fromAtomicPlain,
  halfAtomicUnits,
  maxSpendableAmount,
  normalizeSignatureToBase58,
  toAtomicUnits,
  verifySolanaSwapTx,
  type Token,
} from "../lib/tokens";
import {
  fmtAge,
  fmtCompactUsd,
  fmtTokenUsd,
  shortAddr,
  type LimitOrder,
  type OhlcvCandle,
  type OhlcvResponse,
  type PortfolioResponse,
  type TokenAuditResponse,
  type TokenOverview,
  type TradeRow,
} from "../lib/terminal-types";

type RoutePlanLeg = {
  swapInfo?: { label?: string };
  percent?: number;
};

type QuoteResponse = {
  inputMint: string;
  inAmount: string;
  outputMint: string;
  outAmount: string;
  otherAmountThreshold: string;
  slippageBps: number;
  priceImpactPct: string;
  routePlan: RoutePlanLeg[];
  contextSlot?: number;
  tdsEstimate: {
    grossOutput: string;
    tdsDeducted: string;
    netOutput: string;
    taxRate: string;
  };
  quoteResponse: Record<string, unknown>;
};

type ActivityTx = {
  id: number;
  tx_signature: string;
  input_token: string;
  output_token: string;
  amount: string;
  out_amount?: string | null;
  route_summary?: string | null;
  tds_deducted: string;
  status: string;
  created_at: string;
};

const OHLCV_TIMEFRAMES = ["1m", "5m", "15m", "1h", "4h", "1d"] as const;
type TfOption = (typeof OHLCV_TIMEFRAMES)[number];

function prettifyError(raw: string): string {
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed?.error === "string" && parsed.error.trim()) {
      return parsed.error;
    }
  } catch {
    // Plain text error
  }
  return raw || "Request failed.";
}

function TokenPicker({
  value,
  excludeMint,
  options,
  balances,
  onChange,
}: {
  value: Token;
  excludeMint: string;
  options: Token[];
  balances?: Record<string, string>;
  onChange: (token: Token) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const visible = options.filter((t) => t.mint !== excludeMint);

  return (
    <div className={`picker ${open ? "is-open" : ""}`} ref={ref}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`picker-btn ${open ? "is-open" : ""}`}
      >
        <span>{value.symbol}</span>
        <ChevronDown
          size={13}
          strokeWidth={2}
          style={{
            transform: open ? "rotate(180deg)" : "none",
            transition: "transform 150ms ease",
          }}
        />
      </button>

      {open && (
        <ul role="listbox" aria-label="Select token" className="picker-menu">
          {visible.map((token) => {
            const selected = token.mint === value.mint;
            const rawBal = balances?.[token.mint];
            let balText = "";
            if (rawBal) {
              try {
                if (BigInt(rawBal) > 0n) {
                  balText = fromAtomicDisplay(rawBal, token.decimals, 4);
                }
              } catch {
                // Ignore malformed balance strings
              }
            }
            return (
              <li key={token.mint}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className="picker-opt"
                  onClick={() => {
                    onChange(token);
                    setOpen(false);
                  }}
                >
                  <span className="picker-opt-left">
                    <strong>{token.symbol}</strong>
                    <small>{token.name}</small>
                  </span>
                  <span className="picker-opt-right">
                    {balText && <span className="picker-opt-bal mono tabular">{balText}</span>}
                    {selected && <Check size={14} strokeWidth={2.2} className="picker-opt-check" />}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function ProTokenTerminal({ targetMint }: { targetMint: string }) {
  const { authenticated, login, user, wallets, signAndSendTransaction } = useWalletBridge();
  const wallet = wallets[0];

  const {
    isNight,
    presets,
    activePresetSlot,
    activePreset,
    setActivePresetSlot,
    savePreset,
    isWatched,
    toggleWatchlist,
    status,
    balances,
    balancesLoaded,
    refreshBalances,
    executeSignedSwap,
    pushToast,
  } = useTerminal();

  // Analytics & chart state
  const [overview, setOverview] = useState<TokenOverview | null>(null);
  const [audit, setAudit] = useState<TokenAuditResponse | null>(null);
  const [ohlcv, setOhlcv] = useState<OhlcvCandle[]>([]);
  const [ohlcvSupply, setOhlcvSupply] = useState<number>(0);
  const [ohlcvSource, setOhlcvSource] = useState<string>("loading");
  const [ohlcvPairAddress, setOhlcvPairAddress] = useState<string | null>(null);
  const [ohlcvResolvedTf, setOhlcvResolvedTf] = useState<string>("15m");
  const [ohlcvLoaded, setOhlcvLoaded] = useState(false);
  const [ohlcvRefreshing, setOhlcvRefreshing] = useState(false);
  const [chartProvider, setChartProvider] = useState<"native" | "dexscreener">("native");
  const [trades, setTrades] = useState<TradeRow[]>([]);
  const [portfolio, setPortfolio] = useState<PortfolioResponse | null>(null);
  const [orders, setOrders] = useState<LimitOrder[]>([]);
  const [activity, setActivity] = useState<ActivityTx[]>([]);

  const [tf, setTf] = useState<TfOption>("15m");
  const [chartMode, setChartMode] = useState<"PRICE" | "MC">("PRICE");
  const [chartUnit, setChartUnit] = useState<"USD" | "SOL">("USD");
  const [hoverCandle, setHoverCandle] = useState<OhlcvCandle | null>(null);
  const [copiedMint, setCopiedMint] = useState(false);
  const [bottomTab, setBottomTab] = useState<"trades" | "positions" | "orders" | "holders" | "tds">("trades");

  // Execution state
  const [execMode, setExecMode] = useState<"MARKET" | "LIMIT">("MARKET");
  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [amount, setAmount] = useState("100");
  const [limitPriceUsd, setLimitPriceUsd] = useState("");
  const [quoteData, setQuoteData] = useState<QuoteResponse | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [executionLoading, setExecutionLoading] = useState(false);
  const [showReview, setShowReview] = useState(false);
  const [execError, setExecError] = useState("");
  const [execStatus, setExecStatus] = useState("");
  const [presetEditOpen, setPresetEditOpen] = useState(false);
  const [editSlipPct, setEditSlipPct] = useState("0.50");
  const [editPrioSol, setEditPrioSol] = useState("0.001");
  const [signingOrderId, setSigningOrderId] = useState<string | null>(null);

  const knownMatch = useMemo(
    () => TOKENS.find((t) => t.mint === targetMint),
    [targetMint]
  );

  // Active token with exact live RPC decimals (Guardrail #2)
  const activeToken: Token = useMemo(() => {
    const decimals = overview?.decimals ?? knownMatch?.decimals ?? 6;
    const symbol = overview?.symbol || knownMatch?.symbol || shortAddr(targetMint, 4, 4);
    const name = overview?.name || knownMatch?.name || "Solana SPL Token";
    return { mint: targetMint, symbol, name, decimals };
  }, [targetMint, overview?.decimals, overview?.symbol, overview?.name, knownMatch]);

  const defaultCounterToken: Token = useMemo(() => {
    if (targetMint === USDC_MINT) {
      return TOKENS.find((t) => t.mint === SOL_MINT) || TOKENS[1];
    }
    return TOKENS.find((t) => t.mint === USDC_MINT) || TOKENS[0];
  }, [targetMint]);

  const [payToken, setPayToken] = useState<Token>(
    knownMatch && knownMatch.mint === USDC_MINT
      ? TOKENS.find((t) => t.mint === SOL_MINT) || TOKENS[1]
      : TOKENS[0]
  );
  const [receiveToken, setReceiveToken] = useState<Token>(
    knownMatch || { mint: targetMint, symbol: shortAddr(targetMint), name: "Solana Token", decimals: 6 }
  );

  // Keep pair synced when targetMint or its live overview decimals resolve
  useEffect(() => {
    if (side === "BUY") {
      setReceiveToken(activeToken);
      setPayToken((prev) => (prev.mint === activeToken.mint ? defaultCounterToken : prev));
    } else {
      setPayToken(activeToken);
      setReceiveToken((prev) => (prev.mint === activeToken.mint ? defaultCounterToken : prev));
    }
  }, [activeToken, side, defaultCounterToken]);

  const pickerOptions = useMemo(() => {
    if (TOKENS.some((t) => t.mint === activeToken.mint)) return TOKENS;
    return [activeToken, ...TOKENS];
  }, [activeToken]);

  // Chart refs
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const fitKeyRef = useRef("");

  // Load Overview, Audit, and Trades on mint change
  useEffect(() => {
    let active = true;
    setOverview(null);
    setAudit(null);
    setTrades([]);
    setQuoteData(null);
    setExecError("");
    setExecStatus("");

    const loadTokenData = async () => {
      try {
        const [ovRes, auRes, trRes] = await Promise.all([
          fetch(`${ENGINE_URL}/api/tokens/${encodeURIComponent(targetMint)}/overview`, {
            cache: "no-store",
          }),
          fetch(`${ENGINE_URL}/api/tokens/${encodeURIComponent(targetMint)}/audit`, {
            cache: "no-store",
          }),
          fetch(`${ENGINE_URL}/api/tokens/${encodeURIComponent(targetMint)}/trades`, {
            cache: "no-store",
          }),
        ]);
        if (!active) return;
        if (ovRes.ok) {
          const ov = (await ovRes.json()) as TokenOverview;
          setOverview(ov);
          if (ov.priceUsd > 0) {
            setLimitPriceUsd((prev) => prev || ov.priceUsd.toPrecision(5));
          }
        }
        if (auRes.ok) {
          setAudit((await auRes.json()) as TokenAuditResponse);
        }
        if (trRes.ok) {
          const tj = await trRes.json();
          setTrades(Array.isArray(tj?.trades) ? tj.trades : []);
        }
      } catch {
        // Keep clean fallback state
      }
    };

    void loadTokenData();
    if (wallet?.address) {
      void refreshBalances(targetMint);
    }

    return () => {
      active = false;
    };
  }, [targetMint, wallet?.address, refreshBalances]);

  // Reset limit price cleanly when switching mints
  useEffect(() => {
    setLimitPriceUsd("");
  }, [targetMint]);

  const loadOhlcvData = useCallback(
    async (forceRefresh = false) => {
      if (forceRefresh) setOhlcvRefreshing(true);
      try {
        const suffix = forceRefresh ? "&refresh=true" : "";
        const res = await fetch(
          `${ENGINE_URL}/api/tokens/${encodeURIComponent(targetMint)}/ohlcv?tf=${tf}${suffix}`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const json = (await res.json()) as OhlcvResponse;
        setOhlcv(Array.isArray(json?.candles) ? json.candles : []);
        setOhlcvSupply(json?.totalSupply || 0);
        setOhlcvSource(json?.source || "geckoterminal");
        if (json?.pairAddress) setOhlcvPairAddress(json.pairAddress);
        if (json?.resolvedTf) setOhlcvResolvedTf(json.resolvedTf);
        setOhlcvLoaded(true);
      } catch {
        setOhlcvLoaded(true);
      } finally {
        setOhlcvRefreshing(false);
      }
    },
    [targetMint, tf]
  );

  // Fetch OHLCV candles when mint or timeframe changes
  useEffect(() => {
    setOhlcvLoaded(false);
    setChartProvider("native");
    void loadOhlcvData(false);
  }, [loadOhlcvData]);

  // Refresh Trades gently every 12s when visible
  useEffect(() => {
    const id = window.setInterval(async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const res = await fetch(
          `${ENGINE_URL}/api/tokens/${encodeURIComponent(targetMint)}/trades`,
          { cache: "no-store" }
        );
        if (res.ok) {
          const tj = await res.json();
          if (Array.isArray(tj?.trades)) setTrades(tj.trades);
        }
      } catch {
        // Ignore transient errors
      }
    }, 12_000);
    return () => window.clearInterval(id);
  }, [targetMint]);

  const loadWalletTables = useCallback(async () => {
    if (!authenticated || !wallet?.address) {
      setPortfolio(null);
      setOrders([]);
      setActivity([]);
      return;
    }
    try {
      const [portRes, ordRes, txRes] = await Promise.all([
        fetch(
          `${ENGINE_URL}/api/portfolio?wallet=${encodeURIComponent(wallet.address)}`,
          { cache: "no-store" }
        ),
        fetch(`${ENGINE_URL}/api/orders?wallet=${encodeURIComponent(wallet.address)}`, {
          cache: "no-store",
        }),
        fetch(
          `${ENGINE_URL}/api/transactions?wallet=${encodeURIComponent(wallet.address)}`,
          { cache: "no-store" }
        ),
      ]);
      if (portRes.ok) setPortfolio((await portRes.json()) as PortfolioResponse);
      if (ordRes.ok) {
        const oj = await ordRes.json();
        setOrders(Array.isArray(oj?.orders) ? oj.orders : []);
      }
      if (txRes.ok) {
        const tj = await txRes.json();
        setActivity(Array.isArray(tj) ? tj : []);
      }
    } catch {
      // Keep previous tables intact
    }
  }, [authenticated, wallet?.address]);

  useEffect(() => {
    void loadWalletTables();
  }, [loadWalletTables]);

  // Mount / Re-theme lightweight-charts cleanly
  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;

    const bgColor = isNight ? "#000000" : "#eceeeb";
    const textColor = isNight ? "#a3a9ad" : "#4b545b";
    const gridColor = isNight ? "rgba(238,241,243,0.045)" : "rgba(11,12,14,0.06)";
    const borderColor = isNight ? "#1d1f24" : "#cfd3ce";

    const chart = createChart(container, {
      width: container.clientWidth,
      height: container.clientHeight,
      layout: {
        background: { color: bgColor },
        textColor,
        fontFamily: "var(--font-mono), monospace",
        fontSize: 10,
      },
      grid: {
        vertLines: { color: gridColor },
        horzLines: { color: gridColor },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "#2997FF", width: 1, style: 2, labelBackgroundColor: "#0b0c0e" },
        horzLine: { color: "#2997FF", width: 1, style: 2, labelBackgroundColor: "#0b0c0e" },
      },
      rightPriceScale: {
        borderColor,
        scaleMargins: { top: 0.08, bottom: 0.22 },
      },
      timeScale: {
        borderColor,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 4,
        barSpacing: 8,
        minBarSpacing: 2,
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: isNight ? "#22c55e" : "#1e8e5a",
      downColor: isNight ? "#ef4444" : "#d4876f",
      borderUpColor: isNight ? "#22c55e" : "#1e8e5a",
      borderDownColor: isNight ? "#ef4444" : "#d4876f",
      wickUpColor: isNight ? "#22c55e" : "#1e8e5a",
      wickDownColor: isNight ? "#ef4444" : "#d4876f",
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "",
    });
    chart.priceScale("").applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
    });

    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setHoverCandle(null);
        return;
      }
      const data = param.seriesData.get(candleSeries) as
        | { open: number; high: number; low: number; close: number }
        | undefined;
      if (data) {
        setHoverCandle({
          time: Number(param.time),
          open: data.open,
          high: data.high,
          low: data.low,
          close: data.close,
          volume: 0,
        });
      }
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;
    fitKeyRef.current = "";

    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box && box.width > 0 && box.height > 0) {
        chart.resize(box.width, box.height);
      }
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
    };
  }, [isNight]);

  // Apply Price/MC & USD/SOL transform + strict sort/dedup/filter to candles
  const transformedCandles = useMemo(() => {
    const supply = overview?.supply || ohlcvSupply || 0;
    const mcMult = chartMode === "MC" && supply > 0 ? supply : 1;
    const solDiv =
      chartUnit === "SOL" && status?.solPriceUsd && status.solPriceUsd > 0
        ? status.solPriceUsd
        : 1;
    const factor = mcMult / solDiv;
    const cleaned = ohlcv
      .map((c) => ({
        time: Math.floor(Number(c.time)) as UTCTimestamp,
        open: Number(c.open) * factor,
        high: Number(c.high) * factor,
        low: Number(c.low) * factor,
        close: Number(c.close) * factor,
        volume: Math.max(0, Number(c.volume) / solDiv),
      }))
      .filter(
        (c) =>
          Number.isFinite(c.time) &&
          c.time > 0 &&
          Number.isFinite(c.open) &&
          c.open > 0 &&
          Number.isFinite(c.high) &&
          c.high > 0 &&
          Number.isFinite(c.low) &&
          c.low > 0 &&
          Number.isFinite(c.close) &&
          c.close > 0
      )
      .sort((a, b) => Number(a.time) - Number(b.time));

    const deduped: typeof cleaned = [];
    for (const c of cleaned) {
      if (deduped.length && deduped[deduped.length - 1].time === c.time) {
        deduped[deduped.length - 1] = c;
      } else {
        deduped.push(c);
      }
    }
    return deduped;
  }, [ohlcv, chartMode, chartUnit, overview?.supply, ohlcvSupply, status?.solPriceUsd]);

  useEffect(() => {
    const cs = candleSeriesRef.current;
    const vs = volumeSeriesRef.current;
    const chart = chartRef.current;
    if (!cs || !vs || !chart) return;

    cs.setData(
      transformedCandles.map(({ time, open, high, low, close }) => ({
        time,
        open,
        high,
        low,
        close,
      }))
    );
    vs.setData(
      transformedCandles.map((c) => ({
        time: c.time,
        value: c.volume,
        color:
          c.close >= c.open
            ? "rgba(34, 197, 94, 0.28)"
            : "rgba(239, 68, 68, 0.28)",
      }))
    );

    const last = transformedCandles[transformedCandles.length - 1];
    const rawPrec =
      last && last.close > 0 && last.close < 1
        ? Math.ceil(-Math.log10(last.close)) + 3
        : 2;
    const precision = Math.max(2, Math.min(10, rawPrec));
    const minMove = Number(Math.pow(10, -precision).toFixed(precision));
    cs.applyOptions({
      priceFormat: { type: "price", precision, minMove },
    });

    const fitKey = `${targetMint}:${tf}:${chartMode}:${chartUnit}`;
    if (transformedCandles.length > 0 && fitKeyRef.current !== fitKey) {
      chart.timeScale().fitContent();
      fitKeyRef.current = fitKey;
    }
  }, [transformedCandles, targetMint, tf, chartMode, chartUnit]);

  // Exact atomic input using payToken.decimals
  const atomicInput = useMemo(
    () => toAtomicUnits(amount, payToken.decimals),
    [amount, payToken.decimals]
  );

  // Live 200ms debounced Rust quote using activePreset.slippageBps
  useEffect(() => {
    if (execMode !== "MARKET" || executionLoading) return;
    if (!atomicInput || payToken.mint === receiveToken.mint) {
      setQuoteData(null);
      setQuoteLoading(false);
      return;
    }

    const controller = new AbortController();
    let intervalId: number | undefined;
    const runQuote = async () => {
      setQuoteLoading(true);
      try {
        const res = await fetch(
          `${ENGINE_URL}/api/quote?inputMint=${encodeURIComponent(
            payToken.mint
          )}&outputMint=${encodeURIComponent(
            receiveToken.mint
          )}&amount=${encodeURIComponent(atomicInput)}&slippageBps=${activePreset.slippageBps}`,
          { cache: "no-store", signal: controller.signal }
        );
        if (!res.ok) throw new Error(await res.text());
        const json = (await res.json()) as QuoteResponse;
        if (!controller.signal.aborted) {
          setQuoteData(json);
          setExecError("");
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setQuoteData(null);
          setExecError(prettifyError(err instanceof Error ? err.message : "Quote unavailable."));
        }
      } finally {
        if (!controller.signal.aborted) setQuoteLoading(false);
      }
    };

    const debounce = window.setTimeout(() => {
      void runQuote();
      intervalId = window.setInterval(() => void runQuote(), 15_000);
    }, 200);

    return () => {
      controller.abort();
      window.clearTimeout(debounce);
      if (intervalId !== undefined) window.clearInterval(intervalId);
    };
  }, [
    execMode,
    executionLoading,
    atomicInput,
    payToken.mint,
    receiveToken.mint,
    activePreset.slippageBps,
  ]);

  const payBalanceRaw = balancesLoaded ? (balances[payToken.mint] ?? "0") : null;
  const insufficientBalance = useMemo(() => {
    if (!authenticated || !balancesLoaded || !payBalanceRaw || !atomicInput) return false;
    try {
      return BigInt(atomicInput) > BigInt(payBalanceRaw);
    } catch {
      return false;
    }
  }, [authenticated, balancesLoaded, payBalanceRaw, atomicInput]);

  const executeMarketSwap = async () => {
    if (!authenticated || !wallet?.address) {
      login();
      return;
    }
    if (!quoteData) return;

    setExecutionLoading(true);
    setExecError("");
    setExecStatus("Building swap transaction…");
    try {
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
          quoteResponse: quoteData.quoteResponse || quoteData,
          maxPriorityLamports: activePreset.maxPriorityLamports,
        }),
      });
      if (!swapRes.ok) throw new Error(prettifyError(await swapRes.text()));
      const swapJson = await swapRes.json();
      if (!swapJson?.swapTransaction) throw new Error("Missing unsigned swap transaction.");

      const txBytes = base64ToUint8Array(swapJson.swapTransaction);
      verifySolanaSwapTx(txBytes, wallet.address);

      setExecStatus("Approve in wallet…");
      const sent = await signAndSendTransaction({
        transaction: txBytes,
        wallet,
        chain: "solana:mainnet",
      });
      const sig = normalizeSignatureToBase58(sent.signature);

      const inHuman = fromAtomicPlain(quoteData.inAmount, payToken.decimals);
      const outHuman = fromAtomicPlain(quoteData.outAmount, receiveToken.decimals);
      const tdsHuman = fromAtomicPlain(quoteData.tdsEstimate.tdsDeducted, receiveToken.decimals);
      const routeSummary = (quoteData.routePlan || [])
        .slice(0, 3)
        .map((l, i) => `${l.swapInfo?.label || `Venue ${i + 1}`} ${l.percent ?? 100}%`)
        .join(" + ");

      await fetch(`${ENGINE_URL}/api/transactions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tx_signature: sig,
          user_wallet: wallet.address,
          input_token: payToken.symbol,
          output_token: receiveToken.symbol,
          amount: inHuman,
          out_amount: outHuman,
          route_summary: routeSummary,
          tds_deducted: tdsHuman,
        }),
      });

      setShowReview(false);
      setExecStatus("Submitted on Solana");
      pushToast({
        kind: "success",
        title: `Swap submitted: ${inHuman} ${payToken.symbol} → ${outHuman} ${receiveToken.symbol}`,
        signature: sig,
      });
      void Promise.all([refreshBalances(targetMint, true), loadWalletTables()]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Transaction cancelled or failed.";
      setExecError(msg.toLowerCase().includes("reject") ? "Transaction rejected in wallet." : msg);
      setExecStatus("");
    } finally {
      setExecutionLoading(false);
    }
  };

  const handlePlaceLimitOrder = async () => {
    if (!authenticated || !wallet?.address) {
      login();
      return;
    }
    if (!atomicInput) {
      setExecError("Enter a valid order amount.");
      return;
    }
    const targetPx = Number(limitPriceUsd);
    if (!Number.isFinite(targetPx) || targetPx <= 0) {
      setExecError("Enter a valid positive target USD price.");
      return;
    }

    setExecutionLoading(true);
    setExecError("");
    try {
      const res = await fetch(`${ENGINE_URL}/api/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userWallet: wallet.address,
          side: side === "BUY" ? "buy" : "sell",
          inputMint: payToken.mint,
          outputMint: receiveToken.mint,
          inputAmount: atomicInput,
          targetPriceUsd: targetPx,
          slippageBps: activePreset.slippageBps,
        }),
      });
      if (!res.ok) throw new Error(prettifyError(await res.text()));
      pushToast({
        kind: "success",
        title: `Limit ${side} placed at ${fmtTokenUsd(targetPx)}`,
      });
      setBottomTab("orders");
      await loadWalletTables();
    } catch (err) {
      setExecError(err instanceof Error ? err.message : "Failed to create limit order.");
    } finally {
      setExecutionLoading(false);
    }
  };

  const handleExecuteTriggeredOrder = async (order: LimitOrder) => {
    if (!wallet?.address) return;
    setSigningOrderId(order.id);
    try {
      const inDec =
        TOKENS.find((t) => t.mint === order.inputMint)?.decimals ?? activeToken.decimals;
      const outDec =
        TOKENS.find((t) => t.mint === order.outputMint)?.decimals ?? activeToken.decimals;
      const inSym =
        TOKENS.find((t) => t.mint === order.inputMint)?.symbol ?? shortAddr(order.inputMint);
      const outSym =
        TOKENS.find((t) => t.mint === order.outputMint)?.symbol ?? shortAddr(order.outputMint);

      const res = await executeSignedSwap({
        inputMint: order.inputMint,
        outputMint: order.outputMint,
        atomicAmount: order.inputAmount,
        inputSymbol: inSym,
        outputSymbol: outSym,
        inputDecimals: inDec,
        outputDecimals: outDec,
        slippageBps: order.slippageBps,
        maxPriorityLamports: activePreset.maxPriorityLamports,
      });

      await fetch(`${ENGINE_URL}/api/orders/${encodeURIComponent(order.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userWallet: wallet.address,
          status: "executed",
          txSignature: res.signature,
        }),
      });
      await loadWalletTables();
    } catch (err) {
      pushToast({
        kind: "error",
        title: err instanceof Error ? err.message : "Order execution cancelled.",
      });
    } finally {
      setSigningOrderId(null);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    if (!wallet?.address) return;
    try {
      await fetch(
        `${ENGINE_URL}/api/orders/${encodeURIComponent(
          orderId
        )}?wallet=${encodeURIComponent(wallet.address)}`,
        { method: "DELETE" }
      );
      await loadWalletTables();
    } catch {
      // Ignore transient errors
    }
  };

  const activePosition = useMemo(
    () => portfolio?.positions?.find((p) => p.mint === targetMint),
    [portfolio, targetMint]
  );

  const chartPairAddress = ohlcvPairAddress || overview?.pairAddress || null;
  const autoEmbedDexScreener =
    chartProvider === "dexscreener" ||
    (ohlcvLoaded && transformedCandles.length < 2 && Boolean(chartPairAddress));
  const displayedCandle = hoverCandle || transformedCandles[transformedCandles.length - 1] || null;
  const outputHumanDisplay = quoteData
    ? fromAtomicDisplay(quoteData.outAmount, receiveToken.decimals, 6)
    : "—";
  const minReceivedDisplay = quoteData?.otherAmountThreshold
    ? `${fromAtomicDisplay(quoteData.otherAmountThreshold, receiveToken.decimals, 6)} ${receiveToken.symbol}`
    : "—";
  const routeCount = quoteData?.routePlan?.length ?? 0;
  const watched = isWatched(targetMint);
  const netPositive = (overview?.netVol5m ?? 0) >= 0;

  return (
    <div className="ly-pro-term">
      {/* 1. TOP TOKEN METRICS STRIP */}
      <section className="ly-tok-strip">
        <div className="ly-tok-strip-id">
          <div className="ly-tok-avatar">
            {overview?.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={overview.imageUrl} alt={activeToken.symbol} />
            ) : (
              <span>{activeToken.symbol.slice(0, 2)}</span>
            )}
          </div>
          <div>
            <div className="ly-tok-title-row">
              <h1>{activeToken.symbol}</h1>
              <span className="ly-tok-fullname">{activeToken.name}</span>
              {overview?.createdAt ? (
                <span className="ly-tok-pill-age mono">{fmtAge(overview.createdAt)}</span>
              ) : null}
              <button
                type="button"
                className="ly-star-btn"
                onClick={() => void toggleWatchlist(targetMint)}
                aria-label={watched ? "Unstar token" : "Star token"}
              >
                <Star
                  size={14}
                  fill={watched ? "#ffca1c" : "none"}
                  color={watched ? "#ffca1c" : "currentColor"}
                />
              </button>
            </div>
            <div className="ly-tok-sub-row mono">
              <button
                type="button"
                className="ly-mint-copy"
                onClick={() => {
                  void navigator.clipboard?.writeText(targetMint);
                  setCopiedMint(true);
                  window.setTimeout(() => setCopiedMint(false), 1200);
                }}
              >
                {shortAddr(targetMint, 6, 6)}
                {copiedMint ? <Check size={11} /> : <Copy size={11} />}
              </button>
              {overview?.dexId && <span className="ly-dex-tag">{overview.dexId}</span>}
              {overview?.socials?.website && (
                <a href={overview.socials.website} target="_blank" rel="noreferrer">
                  Web ↗
                </a>
              )}
              {overview?.socials?.twitter && (
                <a href={overview.socials.twitter} target="_blank" rel="noreferrer">
                  X ↗
                </a>
              )}
              {overview?.socials?.telegram && (
                <a href={overview.socials.telegram} target="_blank" rel="noreferrer">
                  TG ↗
                </a>
              )}
            </div>
          </div>
        </div>

        <div className="ly-tok-metrics mono">
          <div>
            <small>Price USD</small>
            <b>{overview?.priceUsd ? fmtTokenUsd(overview.priceUsd) : "—"}</b>
          </div>
          <div>
            <small>Market Cap</small>
            <b>{overview?.marketCap ? fmtCompactUsd(overview.marketCap) : "—"}</b>
          </div>
          <div>
            <small>Liquidity</small>
            <b>{overview?.liquidityUsd ? fmtCompactUsd(overview.liquidityUsd) : "—"}</b>
          </div>
          <div>
            <small>Supply</small>
            <b>
              {overview?.supply
                ? overview.supply.toLocaleString("en-US", { maximumFractionDigits: 0 })
                : "—"}
            </b>
          </div>
          <div>
            <small>5m Vol</small>
            <b>{overview?.volume5m ? fmtCompactUsd(overview.volume5m) : "$0"}</b>
          </div>
          <div>
            <small>Buys / Sells (5m)</small>
            <b>
              <span className="is-up">{overview?.buys5m ?? 0}</span> /{" "}
              <span className="is-down">{overview?.sells5m ?? 0}</span>
            </b>
          </div>
          <div>
            <small>Net Vol (5m)</small>
            <b className={netPositive ? "is-up" : "is-down"}>
              {netPositive ? "+" : ""}
              {fmtCompactUsd(overview?.netVol5m ?? 0)}
            </b>
          </div>
        </div>
      </section>

      {/* 2. MAIN WORKSPACE: CHART + BOTTOM PANEL (LEFT) & EXECUTION SIDEBAR (RIGHT) */}
      <div className="ly-pro-grid">
        <div className="ly-pro-main">
          {/* Chart Pane */}
          <div className="ly-chart-card">
            <div className="ly-chart-bar mono">
              <div className="ly-chart-tfs">
                {OHLCV_TIMEFRAMES.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    className={tf === opt ? "is-active" : ""}
                    onClick={() => setTf(opt)}
                  >
                    {opt.toUpperCase()}
                  </button>
                ))}
              </div>

              <div className="ly-chart-toggles">
                {chartPairAddress && (
                  <div className="ly-seg">
                    <button
                      type="button"
                      className={!autoEmbedDexScreener ? "is-active" : ""}
                      onClick={() => setChartProvider("native")}
                    >
                      Native
                    </button>
                    <button
                      type="button"
                      className={autoEmbedDexScreener ? "is-active" : ""}
                      onClick={() => setChartProvider("dexscreener")}
                    >
                      DexScreener
                    </button>
                  </div>
                )}
                <div className="ly-seg">
                  <button
                    type="button"
                    className={chartMode === "PRICE" ? "is-active" : ""}
                    onClick={() => setChartMode("PRICE")}
                  >
                    Price
                  </button>
                  <button
                    type="button"
                    className={chartMode === "MC" ? "is-active" : ""}
                    onClick={() => setChartMode("MC")}
                  >
                    MarketCap
                  </button>
                </div>
                <div className="ly-seg">
                  <button
                    type="button"
                    className={chartUnit === "USD" ? "is-active" : ""}
                    onClick={() => setChartUnit("USD")}
                  >
                    USD
                  </button>
                  <button
                    type="button"
                    className={chartUnit === "SOL" ? "is-active" : ""}
                    onClick={() => setChartUnit("SOL")}
                  >
                    SOL
                  </button>
                </div>
                <span className="ly-chart-src">
                  {autoEmbedDexScreener
                    ? "DexScreener Live"
                    : `${ohlcvSource}${ohlcvResolvedTf !== tf ? ` (${ohlcvResolvedTf.toUpperCase()})` : ""}`}
                </span>
                <button
                  type="button"
                  className="ly-chart-ref"
                  title="Refresh chart and trades"
                  aria-label="Refresh chart"
                  disabled={ohlcvRefreshing}
                  onClick={async () => {
                    void loadOhlcvData(true);
                    try {
                      const trRes = await fetch(
                        `${ENGINE_URL}/api/tokens/${encodeURIComponent(targetMint)}/trades?refresh=true`,
                        { cache: "no-store" }
                      );
                      if (trRes.ok) {
                        const tj = await trRes.json();
                        if (Array.isArray(tj?.trades)) setTrades(tj.trades);
                      }
                    } catch {
                      // Ignore refresh error
                    }
                  }}
                >
                  <RefreshCw size={12} className={ohlcvRefreshing ? "spin" : ""} />
                </button>
              </div>
            </div>

            {!autoEmbedDexScreener && displayedCandle && (
              <div className="ly-ohlc-readout mono">
                <span>O {displayedCandle.open.toPrecision(5)}</span>
                <span>H {displayedCandle.high.toPrecision(5)}</span>
                <span>L {displayedCandle.low.toPrecision(5)}</span>
                <span>C {displayedCandle.close.toPrecision(5)}</span>
              </div>
            )}

            <div
              className="ly-chart-canvas"
              ref={chartContainerRef}
              style={{ display: autoEmbedDexScreener ? "none" : "block" }}
            />
            {autoEmbedDexScreener && chartPairAddress && (
              <iframe
                title={`${activeToken.symbol} DexScreener candlestick chart`}
                src={`https://dexscreener.com/solana/${encodeURIComponent(
                  chartPairAddress
                )}?embed=1&loadChartSettings=0&trades=0&tabs=0&info=0&chartLeftToolbar=0&chartTheme=${
                  isNight ? "dark" : "light"
                }&theme=${isNight ? "dark" : "light"}&chartStyle=1&chartType=usd&interval=15`}
                className="ly-chart-iframe"
                loading="lazy"
              />
            )}
            {!autoEmbedDexScreener && ohlcvLoaded && transformedCandles.length === 0 && (
              <div className="ly-chart-empty mono">
                No historical OHLCV candles returned for this token yet.
              </div>
            )}
          </div>

          {/* Bottom 5-Tab Panel */}
          <section className="ly-bottom-panel">
            <div className="ly-bottom-tabs">
              {(
                [
                  ["trades", "Trades"],
                  ["positions", "Positions"],
                  ["orders", `Orders (${orders.filter((o) => o.status === "open" || o.status === "triggered").length})`],
                  ["holders", "Holders"],
                  ["tds", "1% TDS Ledger"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={bottomTab === key ? "is-active" : ""}
                  onClick={() => setBottomTab(key)}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                className="ly-tab-refresh mono"
                onClick={() => void loadWalletTables()}
                aria-label="Refresh workspace tables"
              >
                <RefreshCw size={12} />
              </button>
            </div>

            <div className="ly-bottom-body">
              {bottomTab === "trades" && (
                <div className="ly-tbl-wrap">
                  <table className="ly-tbl">
                    <thead>
                      <tr>
                        <th>Type</th>
                        <th>USD</th>
                        <th>Amount</th>
                        <th>Price</th>
                        <th>Maker</th>
                        <th>Tx</th>
                      </tr>
                    </thead>
                    <tbody>
                      {trades.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="ly-tbl-empty mono">
                            No recent pool trades returned right now.
                          </td>
                        </tr>
                      ) : (
                        trades.slice(0, 25).map((tr, i) => (
                          <tr key={`${tr.txHash}-${i}`}>
                            <td className={`mono ${tr.side === "buy" ? "is-up" : "is-down"}`}>
                              {tr.side.toUpperCase()}
                            </td>
                            <td className="mono">{fmtCompactUsd(tr.volumeUsd)}</td>
                            <td className="mono">{tr.tokenAmount.toLocaleString("en-US", { maximumFractionDigits: 3 })}</td>
                            <td className="mono">{fmtTokenUsd(tr.priceUsd)}</td>
                            <td className="mono">{shortAddr(tr.maker)}</td>
                            <td className="mono">
                              {tr.txHash ? (
                                <a
                                  href={`https://solscan.io/tx/${tr.txHash}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="ly-solscan-a"
                                >
                                  {shortAddr(tr.txHash, 4, 3)} <ExternalLink size={10} />
                                </a>
                              ) : (
                                "—"
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {bottomTab === "positions" && (
                <div className="ly-tbl-wrap">
                  {!authenticated ? (
                    <div className="ly-tbl-cta">
                      <p>Connect your Solana wallet to view live SPL & Token-2022 positions.</p>
                      <button type="button" className="ly-connect-btn" onClick={() => login()}>
                        Connect Wallet
                      </button>
                    </div>
                  ) : (
                    <table className="ly-tbl">
                      <thead>
                        <tr>
                          <th>Token</th>
                          <th>Holding</th>
                          <th>Value</th>
                          <th>Bought</th>
                          <th>Sold</th>
                          <th>PnL</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {!portfolio?.positions?.length ? (
                          <tr>
                            <td colSpan={7} className="ly-tbl-empty mono">
                              No open SPL balances or trade history found.
                            </td>
                          </tr>
                        ) : (
                          portfolio.positions.map((pos) => (
                            <tr key={pos.mint}>
                              <td>
                                <strong>{pos.symbol}</strong>
                              </td>
                              <td className="mono">{pos.holdingAmount.toLocaleString("en-US", { maximumFractionDigits: 4 })}</td>
                              <td className="mono">{fmtCompactUsd(pos.holdingUsd)}</td>
                              <td className="mono">{fmtCompactUsd(pos.boughtUsd)}</td>
                              <td className="mono">{fmtCompactUsd(pos.soldUsd)}</td>
                              <td className={`mono ${pos.pnlUsd >= 0 ? "is-up" : "is-down"}`}>
                                {pos.boughtUsd > 0 ? fmtCompactUsd(pos.pnlUsd) : "—"}
                              </td>
                              <td>
                                <Link href={`/terminal/${pos.mint}`} className="ly-solscan-a mono">
                                  Trade →
                                </Link>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {bottomTab === "orders" && (
                <div className="ly-tbl-wrap">
                  {!authenticated ? (
                    <div className="ly-tbl-cta">
                      <p>Connect your wallet to manage non-custodial Limit Orders and swap history.</p>
                      <button type="button" className="ly-connect-btn" onClick={() => login()}>
                        Connect Wallet
                      </button>
                    </div>
                  ) : (
                    <table className="ly-tbl">
                      <thead>
                        <tr>
                          <th>Type</th>
                          <th>Side</th>
                          <th>Amount</th>
                          <th>Target USD</th>
                          <th>Status</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {orders.map((ord) => (
                          <tr key={ord.id}>
                            <td className="mono">LIMIT</td>
                            <td className={`mono ${ord.side === "buy" ? "is-up" : "is-down"}`}>
                              {ord.side.toUpperCase()}
                            </td>
                            <td className="mono">
                              {fromAtomicPlain(
                                ord.inputAmount,
                                TOKENS.find((t) => t.mint === ord.inputMint)?.decimals ?? activeToken.decimals,
                                4
                              )}{" "}
                              {TOKENS.find((t) => t.mint === ord.inputMint)?.symbol ?? shortAddr(ord.inputMint, 3, 3)}
                            </td>
                            <td className="mono">{fmtTokenUsd(ord.targetPriceUsd)}</td>
                            <td className="mono">
                              <span className={`ly-ord-badge is-${ord.status}`}>{ord.status}</span>
                            </td>
                            <td className="mono">
                              <div className="ly-ord-acts">
                                {ord.status === "triggered" && (
                                  <button
                                    type="button"
                                    className="ly-exec-trig-btn"
                                    disabled={signingOrderId === ord.id}
                                    onClick={() => void handleExecuteTriggeredOrder(ord)}
                                  >
                                    {signingOrderId === ord.id ? "Signing…" : "Sign & Execute"}
                                  </button>
                                )}
                                {(ord.status === "open" || ord.status === "triggered") && (
                                  <button
                                    type="button"
                                    className="ly-cancel-btn"
                                    onClick={() => void handleCancelOrder(ord.id)}
                                  >
                                    Cancel
                                  </button>
                                )}
                                {ord.txSignature && (
                                  <a
                                    href={`https://solscan.io/tx/${ord.txSignature}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="ly-solscan-a"
                                  >
                                    Solscan ↗
                                  </a>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                        {activity.slice(0, 10).map((tx) => (
                          <tr key={`tx-${tx.id}`}>
                            <td className="mono">MARKET</td>
                            <td className="mono">SWAP</td>
                            <td className="mono">
                              {tx.amount} {tx.input_token} → {tx.out_amount || "—"} {tx.output_token}
                            </td>
                            <td className="mono">{tx.route_summary || "Jupiter"}</td>
                            <td className="mono">
                              <span className={`ly-ord-badge is-${tx.status.toLowerCase()}`}>
                                {tx.status}
                              </span>
                            </td>
                            <td className="mono">
                              <a
                                href={`https://solscan.io/tx/${tx.tx_signature}`}
                                target="_blank"
                                rel="noreferrer"
                                className="ly-solscan-a"
                              >
                                Solscan ↗
                              </a>
                            </td>
                          </tr>
                        ))}
                        {orders.length === 0 && activity.length === 0 && (
                          <tr>
                            <td colSpan={6} className="ly-tbl-empty mono">
                              No limit orders or market swaps recorded yet.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {bottomTab === "holders" && (
                <div className="ly-tbl-wrap">
                  <table className="ly-tbl">
                    <thead>
                      <tr>
                        <th>Rank</th>
                        <th>Account</th>
                        <th>Balance</th>
                        <th>% Supply</th>
                      </tr>
                    </thead>
                    <tbody>
                      {!audit?.holders?.length ? (
                        <tr>
                          <td colSpan={4} className="ly-tbl-empty mono">
                            Holder distribution unavailable for this mint right now.
                          </td>
                        </tr>
                      ) : (
                        audit.holders.map((h, idx) => (
                          <tr key={h.address}>
                            <td className="mono">#{idx + 1}</td>
                            <td className="mono">
                              <a
                                href={`https://solscan.io/account/${h.address}`}
                                target="_blank"
                                rel="noreferrer"
                                className="ly-solscan-a"
                              >
                                {shortAddr(h.address, 6, 6)} <ExternalLink size={10} />
                              </a>
                            </td>
                            <td className="mono">{h.uiAmount.toLocaleString("en-US", { maximumFractionDigits: 2 })}</td>
                            <td className="mono">
                              <div className="ly-hold-pct">
                                <span>{h.pctOfSupply.toFixed(2)}%</span>
                                <div className="ly-hold-bar">
                                  <span style={{ width: `${Math.min(100, h.pctOfSupply)}%` }} />
                                </div>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {bottomTab === "tds" && (
                <div className="ly-tbl-wrap">
                  <div className="ly-tds-bar mono">
                    <span>Informational 1% TDS Ledger (100% gross output settles to wallet)</span>
                    <Link href="/terminal/history" className="ly-solscan-a">
                      Full receipts & CSV export →
                    </Link>
                  </div>
                  <table className="ly-tbl">
                    <thead>
                      <tr>
                        <th>Pair</th>
                        <th>Paid</th>
                        <th>Received</th>
                        <th>1% TDS (Info)</th>
                        <th>Status</th>
                        <th>Cert</th>
                      </tr>
                    </thead>
                    <tbody>
                      {!activity.length ? (
                        <tr>
                          <td colSpan={6} className="ly-tbl-empty mono">
                            {authenticated ? "No TDS receipts recorded yet." : "Connect wallet to view TDS receipts."}
                          </td>
                        </tr>
                      ) : (
                        activity.map((tx) => (
                          <tr key={`tds-${tx.id}`}>
                            <td className="mono">
                              {tx.input_token} → {tx.output_token}
                            </td>
                            <td className="mono">
                              {tx.amount} {tx.input_token}
                            </td>
                            <td className="mono">
                              {tx.out_amount ? `${tx.out_amount} ${tx.output_token}` : "—"}
                            </td>
                            <td className="mono">
                              {tx.tds_deducted} {tx.output_token}
                            </td>
                            <td className="mono">{tx.status}</td>
                            <td className="mono">
                              {wallet?.address && (
                                <a
                                  href={`${ENGINE_URL}/api/transactions/${tx.id}/tds-cert?wallet=${encodeURIComponent(
                                    wallet.address
                                  )}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="ly-solscan-a"
                                >
                                  Download ↗
                                </a>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </div>

        {/* RIGHT EXECUTION & ON-CHAIN AUDIT SIDEBAR */}
        <aside className={`ly-pro-side tm ${isNight ? "theme-night" : "theme-paper"}`}>
          <div className="ly-side-card">
            <div className="sides">
              <button
                type="button"
                className={side === "BUY" ? "on buy" : ""}
                onClick={() => {
                  setSide("BUY");
                  setQuoteData(null);
                  setShowReview(false);
                }}
              >
                Buy {activeToken.symbol}
              </button>
              <button
                type="button"
                className={side === "SELL" ? "on sell" : ""}
                onClick={() => {
                  setSide("SELL");
                  setQuoteData(null);
                  setShowReview(false);
                }}
              >
                Sell {activeToken.symbol}
              </button>
            </div>

            <div className="ly-exec-modes mono">
              <button
                type="button"
                className={execMode === "MARKET" ? "is-active" : ""}
                onClick={() => setExecMode("MARKET")}
              >
                Market
              </button>
              <button
                type="button"
                className={execMode === "LIMIT" ? "is-active" : ""}
                onClick={() => setExecMode("LIMIT")}
              >
                Limit
              </button>
              <span className="ly-preset-tag">
                P{activePresetSlot} · {(activePreset.slippageBps / 100).toFixed(2)}%
              </span>
            </div>

            <div className="leg">
              <div className="leg-top">
                <span>You pay</span>
                {authenticated && payBalanceRaw !== null ? (
                  <div className="bal-row mono">
                    <span>
                      Bal: {fromAtomicPlain(payBalanceRaw, payToken.decimals, 4)} {payToken.symbol}
                    </span>
                    <button
                      type="button"
                      className="bal-btn"
                      onClick={() => {
                        setAmount(halfAtomicUnits(payBalanceRaw, payToken.decimals));
                        setShowReview(false);
                      }}
                    >
                      Half
                    </button>
                    <button
                      type="button"
                      className="bal-btn"
                      onClick={() => {
                        setAmount(
                          maxSpendableAmount(payBalanceRaw, payToken.symbol, payToken.decimals)
                        );
                        setShowReview(false);
                      }}
                    >
                      Max
                    </button>
                  </div>
                ) : (
                  <span>{payToken.name}</span>
                )}
              </div>

              <div className="leg-main">
                <input
                  className="amount"
                  value={amount}
                  onChange={(e) => {
                    const next = e.target.value.replace(/[^0-9.]/g, "");
                    setAmount(next);
                    if (!next || Number(next) <= 0) setQuoteData(null);
                    setShowReview(false);
                  }}
                  inputMode="decimal"
                  aria-label="Order amount"
                />
                <TokenPicker
                  value={payToken}
                  excludeMint={receiveToken.mint}
                  options={pickerOptions}
                  balances={balancesLoaded ? balances : undefined}
                  onChange={(tok) => {
                    setPayToken(tok);
                    setQuoteData(null);
                    setShowReview(false);
                  }}
                />
              </div>

              {/* Quick preset buttons */}
              <div className="ly-quick-row mono">
                {side === "BUY"
                  ? (payToken.symbol === "USDC" || payToken.symbol === "USDT"
                      ? [10, 50, 100, 500]
                      : activePreset.quickAmounts
                    ).map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => {
                          setAmount(String(q));
                          setShowReview(false);
                        }}
                      >
                        {q} {payToken.symbol}
                      </button>
                    ))
                  : [25, 50, 75, 100].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        disabled={!payBalanceRaw || payBalanceRaw === "0"}
                        onClick={() => {
                          if (!payBalanceRaw) return;
                          try {
                            const frac = (BigInt(payBalanceRaw) * BigInt(pct)) / 100n;
                            setAmount(fromAtomicPlain(frac.toString(), payToken.decimals, 6));
                            setShowReview(false);
                          } catch {
                            // Ignore
                          }
                        }}
                      >
                        {pct}%
                      </button>
                    ))}
              </div>
            </div>

            {execMode === "MARKET" ? (
              <>
                <div className="flip-row">
                  <button
                    type="button"
                    className="flip-btn"
                    aria-label="Invert pair"
                    onClick={() => {
                      setSide((s) => (s === "BUY" ? "SELL" : "BUY"));
                      setQuoteData(null);
                      setShowReview(false);
                    }}
                  >
                    <ArrowDownUp size={13} />
                  </button>
                </div>

                <div className="leg">
                  <div className="leg-top">
                    <span>You receive</span>
                    <span>{receiveToken.name}</span>
                  </div>
                  <div className="leg-main">
                    <div
                      className="amount"
                      aria-live="polite"
                      style={{
                        opacity: quoteLoading && quoteData ? 0.55 : 1,
                        transition: "opacity 120ms ease",
                      }}
                    >
                      {outputHumanDisplay}
                    </div>
                    <TokenPicker
                      value={receiveToken}
                      excludeMint={payToken.mint}
                      options={pickerOptions}
                      balances={balancesLoaded ? balances : undefined}
                      onChange={(tok) => {
                        setReceiveToken(tok);
                        setQuoteData(null);
                        setShowReview(false);
                      }}
                    />
                  </div>
                </div>

                <dl
                  className="facts"
                  style={{
                    opacity: quoteLoading && quoteData ? 0.55 : 1,
                    transition: "opacity 120ms ease",
                  }}
                >
                  <div>
                    <dt>Route ({routeCount || 1} venue)</dt>
                    <dd className="route">
                      {(quoteData?.routePlan?.slice(0, 3) ?? []).map((leg, i) => (
                        <span key={`${leg.swapInfo?.label || "venue"}-${i}`}>
                          {leg.swapInfo?.label || `Venue ${i + 1}`} {leg.percent ?? 100}%
                        </span>
                      ))}
                      {!quoteData && (
                        <span>{quoteLoading ? "Fetching live route…" : "Enter amount"}</span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Minimum received</dt>
                    <dd>{minReceivedDisplay}</dd>
                  </div>
                  <div>
                    <dt>1% TDS estimate (info)</dt>
                    <dd>
                      {quoteData?.tdsEstimate?.tdsDeducted
                        ? `${fromAtomicPlain(
                            quoteData.tdsEstimate.tdsDeducted,
                            receiveToken.decimals,
                            6
                          )} ${receiveToken.symbol}`
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt>Quote source</dt>
                    <dd>
                      {quoteData?.contextSlot
                        ? `Slot #${quoteData.contextSlot.toLocaleString("en-US")}`
                        : "Jupiter Metis"}
                    </dd>
                  </div>
                </dl>

                {execError && <div className="ly-side-msg is-err mono">{execError}</div>}
                {execStatus && <div className="ly-side-msg is-ok mono">{execStatus}</div>}

                {!authenticated ? (
                  <button type="button" className="ly-exec-primary" onClick={() => login()}>
                    Connect Wallet to Trade
                  </button>
                ) : (
                  <button
                    type="button"
                    className={`ly-exec-primary ${side === "BUY" ? "is-buy" : "is-sell"}`}
                    disabled={!quoteData || quoteLoading || insufficientBalance || executionLoading}
                    onClick={() => setShowReview(true)}
                  >
                    {insufficientBalance
                      ? `Insufficient ${payToken.symbol}`
                      : executionLoading
                        ? "Signing…"
                        : `Review ${side === "BUY" ? "Buy" : "Sell"}`}
                  </button>
                )}
              </>
            ) : (
              <div className="ly-limit-box">
                <label className="ly-limit-field">
                  <span className="mono">Target Price (USD)</span>
                  <input
                    value={limitPriceUsd}
                    onChange={(e) => setLimitPriceUsd(e.target.value.replace(/[^0-9.]/g, ""))}
                    placeholder={overview?.priceUsd ? overview.priceUsd.toPrecision(5) : "0.00"}
                    inputMode="decimal"
                    className="mono"
                  />
                </label>

                <div className="ly-quick-row mono">
                  {[-10, -5, 5, 10].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      disabled={!overview?.priceUsd}
                      onClick={() => {
                        if (!overview?.priceUsd) return;
                        setLimitPriceUsd((overview.priceUsd * (1 + pct / 100)).toPrecision(5));
                      }}
                    >
                      {pct > 0 ? `+${pct}%` : `${pct}%`}
                    </button>
                  ))}
                </div>

                <p className="ly-limit-note">
                  Triggers alert for one-click wallet signing when price hits target.
                </p>

                {execError && <div className="ly-side-msg is-err mono">{execError}</div>}

                <button
                  type="button"
                  className={`ly-exec-primary ${side === "BUY" ? "is-buy" : "is-sell"}`}
                  disabled={executionLoading}
                  onClick={() => void handlePlaceLimitOrder()}
                >
                  {authenticated
                    ? executionLoading
                      ? "Saving…"
                      : `Place Limit ${side === "BUY" ? "Buy" : "Sell"}`
                    : "Connect Wallet"}
                </button>
              </div>
            )}

            {/* Live Position Summary Bar */}
            <div className="ly-pos-strip mono">
              <div>
                <small>Bought</small>
                <b>{activePosition ? fmtCompactUsd(activePosition.boughtUsd) : "$0"}</b>
              </div>
              <div>
                <small>Sold</small>
                <b>{activePosition ? fmtCompactUsd(activePosition.soldUsd) : "$0"}</b>
              </div>
              <div>
                <small>Holding</small>
                <b>{activePosition ? fmtCompactUsd(activePosition.holdingUsd) : "$0"}</b>
              </div>
              <div>
                <small>PnL</small>
                <b className={(activePosition?.pnlUsd ?? 0) >= 0 ? "is-up" : "is-down"}>
                  {activePosition && activePosition.boughtUsd > 0
                    ? `${activePosition.pnlUsd >= 0 ? "+" : ""}${fmtCompactUsd(
                        activePosition.pnlUsd
                      )}`
                    : "—"}
                </b>
              </div>
            </div>

            {/* P1 / P2 / P3 Switcher */}
            <div className="ly-preset-bar">
              <div className="ly-preset-tabs mono">
                {presets.map((p) => (
                  <button
                    key={p.presetSlot}
                    type="button"
                    className={activePresetSlot === p.presetSlot ? "is-active" : ""}
                    onClick={() => setActivePresetSlot(p.presetSlot)}
                  >
                    PRESET {p.presetSlot}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="ly-preset-edit mono"
                onClick={() => {
                  setEditSlipPct((activePreset.slippageBps / 100).toFixed(2));
                  setEditPrioSol((activePreset.maxPriorityLamports / 1e9).toFixed(4));
                  setPresetEditOpen((v) => !v);
                }}
              >
                {presetEditOpen ? "Close" : "Edit"}
              </button>
            </div>

            {presetEditOpen && (
              <div className="ly-preset-inline mono">
                <label>
                  <span>Slippage (%)</span>
                  <input
                    value={editSlipPct}
                    onChange={(e) => setEditSlipPct(e.target.value)}
                    inputMode="decimal"
                  />
                </label>
                <label>
                  <span>Max Priority (SOL)</span>
                  <input
                    value={editPrioSol}
                    onChange={(e) => setEditPrioSol(e.target.value)}
                    inputMode="decimal"
                  />
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    await savePreset({
                      ...activePreset,
                      slippageBps: Math.max(
                        1,
                        Math.min(5000, Math.round(Number(editSlipPct) * 100) || 50)
                      ),
                      maxPriorityLamports: Math.max(
                        50_000,
                        Math.min(10_000_000, Math.round((Number(editPrioSol) || 0.001) * 1e9))
                      ),
                    });
                    setPresetEditOpen(false);
                  }}
                >
                  Save P{activePresetSlot}
                </button>
              </div>
            )}
          </div>

          {/* Token Info & On-Chain Security Audit Card */}
          <div className="ly-audit-card">
            <div className="ly-audit-head">
              <span className="mono">Token Info &amp; On-Chain Audit</span>
              {audit ? (
                <span className={`ly-audit-pill mono is-${audit.safetyStatus}`}>
                  {audit.safetyStatus === "safe" ? (
                    <ShieldCheck size={12} />
                  ) : audit.safetyStatus === "caution" ? (
                    <AlertTriangle size={12} />
                  ) : (
                    <ShieldAlert size={12} />
                  )}
                  {audit.safetyStatus.toUpperCase()}
                </span>
              ) : (
                <span className="ly-audit-pill mono">CHECKING</span>
              )}
            </div>

            <div className="ly-audit-grid mono">
              <div>
                <small>Mint Auth</small>
                <b className={audit?.mintAuthorityRevoked ? "is-up" : "is-down"}>
                  {audit ? (audit.mintAuthorityRevoked ? "Revoked" : "Active") : "—"}
                </b>
              </div>
              <div>
                <small>Freeze Auth</small>
                <b className={audit?.freezeAuthorityRevoked ? "is-up" : "is-down"}>
                  {audit ? (audit.freezeAuthorityRevoked ? "Revoked" : "Active") : "—"}
                </b>
              </div>
              <div>
                <small>Top 10 Holders</small>
                <b
                  className={
                    audit?.top10HoldersPct != null
                      ? audit.top10HoldersPct >= 60
                        ? "is-down"
                        : audit.top10HoldersPct >= 30
                          ? "is-warn"
                          : "is-up"
                      : ""
                  }
                >
                  {audit?.top10HoldersPct != null ? `${audit.top10HoldersPct.toFixed(1)}%` : "—"}
                </b>
              </div>
              <div>
                <small>Largest Holder</small>
                <b>
                  {audit?.largestHolderPct != null ? `${audit.largestHolderPct.toFixed(1)}%` : "—"}
                </b>
              </div>
              <div>
                <small>Decimals</small>
                <b>{activeToken.decimals}</b>
              </div>
              <div>
                <small>1% TDS (Info)</small>
                <b>Gross Settled</b>
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* PRE-SIGN VERIFICATION MODAL */}
      {showReview && quoteData && (
        <div className="ly-modal-back" role="dialog" aria-modal="true" aria-label="Review swap">
          <div className="ly-modal-card">
            <div className="ly-modal-head">
              <h2>Review &amp; Sign Transaction</h2>
              <button type="button" onClick={() => setShowReview(false)} aria-label="Close">
                <X size={16} />
              </button>
            </div>
            <div className="ly-modal-rows mono">
              <div>
                <span>You Pay</span>
                <b>
                  {fromAtomicDisplay(quoteData.inAmount, payToken.decimals, 6)} {payToken.symbol}
                </b>
              </div>
              <div>
                <span>Minimum Received</span>
                <b>{minReceivedDisplay}</b>
              </div>
              <div>
                <span>Slippage / Priority Cap</span>
                <b>
                  {(activePreset.slippageBps / 100).toFixed(2)}% · ≤{" "}
                  {(activePreset.maxPriorityLamports / 1e9).toFixed(4)} SOL
                </b>
              </div>
              <div>
                <span>1% TDS Estimate (Info)</span>
                <b>
                  {fromAtomicPlain(quoteData.tdsEstimate.tdsDeducted, receiveToken.decimals, 6)}{" "}
                  {receiveToken.symbol}
                </b>
              </div>
            </div>
            <p className="ly-modal-note">
              Non-custodial: Rust + client verification confirms feePayer equals{" "}
              <code className="mono">{shortAddr(wallet?.address || "")}</code> before your wallet
              prompts for signature.
            </p>
            <div className="ly-modal-acts">
              <button
                type="button"
                className="ly-modal-cancel"
                onClick={() => setShowReview(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="ly-exec-primary is-buy"
                disabled={executionLoading}
                onClick={() => void executeMarketSwap()}
              >
                {executionLoading ? "Signing…" : "Confirm & Sign in Wallet"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
