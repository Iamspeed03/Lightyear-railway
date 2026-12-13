"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTheme } from "next-themes";
import {
  Activity as ActivityIcon,
  AlertCircle,
  ArrowDownUp,
  CandlestickChart,
  Check,
  ChevronDown,
  ExternalLink,
  List,
  Moon,
  RefreshCw,
  Repeat,
  Search,
  Sun,
  X,
} from "lucide-react";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CandlestickSeries,
  CrosshairMode,
  createChart,
  type IChartApi,
  type ISeriesApi,
} from "lightweight-charts";
import { useWalletBridge } from "../../components/Providers";
import { ENGINE_URL } from "../../lib/engine";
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
} from "../../lib/tokens";

type Market = {
  pair: string;
  symbol: string;
  name: string;
  signal: string;
  depth: string;
  slip: string;
  buyShare: number;
  fallbackPrice: number;
  inputMint: string;
  outputMint: string;
  marketDecimals: number;
};

type RoutePlanLeg = {
  swapInfo?: {
    ammKey?: string;
    label?: string;
  };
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
  timeTaken?: number;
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

type LiveToken = {
  symbol: string;
  current_price: number;
  price_change_24h: number;
  high_24h: number;
  low_24h: number;
};

const ETH_MINT = TOKENS.find((t) => t.symbol === "ETH")?.mint || "";
const JUP_MINT = TOKENS.find((t) => t.symbol === "JUP")?.mint || "";
const WBTC_MINT = TOKENS.find((t) => t.symbol === "WBTC")?.mint || "";

const MARKETS: Market[] = [
  {
    pair: "ETH / USDC",
    symbol: "ETH",
    name: "Ethereum",
    signal: "Liquidity expansion",
    depth: "$18.4M",
    slip: "0.07%",
    buyShare: 64,
    fallbackPrice: 3842.16,
    inputMint: USDC_MINT,
    outputMint: ETH_MINT,
    marketDecimals: 8,
  },
  {
    pair: "SOL / USDC",
    symbol: "SOL",
    name: "Solana",
    signal: "Large buy pressure",
    depth: "$9.2M",
    slip: "0.11%",
    buyShare: 61,
    fallbackPrice: 201.84,
    inputMint: USDC_MINT,
    outputMint: SOL_MINT,
    marketDecimals: 9,
  },
  {
    pair: "JUP / USDC",
    symbol: "JUP",
    name: "Jupiter",
    signal: "Price divergence",
    depth: "$4.6M",
    slip: "0.09%",
    buyShare: 41,
    fallbackPrice: 0.72,
    inputMint: USDC_MINT,
    outputMint: JUP_MINT,
    marketDecimals: 6,
  },
  {
    pair: "WBTC / USDC",
    symbol: "WBTC",
    name: "Wrapped Bitcoin",
    signal: "Deep route available",
    depth: "$12.8M",
    slip: "0.06%",
    buyShare: 58,
    fallbackPrice: 116208,
    inputMint: USDC_MINT,
    outputMint: WBTC_MINT,
    marketDecimals: 8,
  },
];

const TIMEFRAMES = ["1H", "4H", "1D", "1W"] as const;
const SLIPPAGE_PRESETS = ["0.10", "0.50", "1.00"] as const;

const LIVE_SYMBOLS_QUERY = "ETH+SOL+JUP+WBTC+USDT+BONK+WIF+JTO+PYTH+RAY+RENDER";

type CandlePoint = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
};

const timeframeMeta: Record<(typeof TIMEFRAMES)[number], { durationMs: number; label: string }> = {
  "1H": { durationMs: 60 * 60 * 1000, label: "1 hour" },
  "4H": { durationMs: 4 * 60 * 60 * 1000, label: "4 hours" },
  "1D": { durationMs: 24 * 60 * 60 * 1000, label: "1 day" },
  "1W": { durationMs: 7 * 24 * 60 * 60 * 1000, label: "1 week" },
};

const candleIntervalMs: Record<(typeof TIMEFRAMES)[number], number> = {
  "1H": 60 * 1000,
  "4H": 5 * 60 * 1000,
  "1D": 15 * 60 * 1000,
  "1W": 60 * 60 * 1000,
};

function formatPrice(value: number, symbol: string) {
  if (!Number.isFinite(value)) return "—";
  const digits = symbol === "JUP" || symbol === "BONK" ? 4 : 2;
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

function formatUnits(raw: string, decimals: number, max = 6) {
  return fromAtomicDisplay(raw, decimals, max);
}

function prettifyError(message: string) {
  const clean = message.replace(/^Error:\s*/i, "").trim();
  try {
    const parsed = JSON.parse(clean);
    const value = parsed?.error ?? parsed?.message ?? parsed?.detail ?? parsed;
    if (typeof value === "string") return value.replace(/^Error:\s*/i, "").trim();
  } catch {
    // Plain text fallback
  }
  return clean || "Something went wrong while preparing the transaction.";
}

function TokenPicker({
  value,
  onChange,
  exclude,
  balances,
}: {
  value: Token;
  onChange: (token: Token) => void;
  exclude?: string;
  balances?: Record<string, string>;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handlePointer = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handlePointer);
    return () => document.removeEventListener("mousedown", handlePointer);
  }, []);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, []);

  const visibleTokens = TOKENS.filter((token) => token.symbol !== exclude);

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
          {visibleTokens.map((token) => {
            const selectedToken = token.symbol === value.symbol;
            const rawBal = balances?.[token.mint];
            let balText = "";
            if (rawBal) {
              try {
                if (BigInt(rawBal) > 0n) {
                  balText = fromAtomicDisplay(rawBal, token.decimals, 4);
                }
              } catch {
                // Ignore malformed balance strings cleanly
              }
            }
            return (
              <li key={token.symbol}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selectedToken}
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
                    {selectedToken && (
                      <Check size={14} strokeWidth={2.2} className="picker-opt-check" />
                    )}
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

function TerminalContent() {
  const searchParams = useSearchParams();
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  const [selected, setSelected] = useState(1); // Default SOL / USDC
  const [marketQuery, setMarketQuery] = useState("");
  const [mobileView, setMobileView] = useState<"markets" | "chart" | "trade" | "activity">("chart");
  const [activityTab, setActivityTab] = useState<"orders" | "tds">("orders");
  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [slippage, setSlippage] = useState("0.50");
  const [payToken, setPayToken] = useState<Token>(TOKENS[0]); // USDC
  const [receiveToken, setReceiveToken] = useState<Token>(TOKENS[1]); // SOL
  const [amount, setAmount] = useState("100");
  const [timeframe, setTimeframe] = useState<(typeof TIMEFRAMES)[number]>("1D");
  const [live, setLive] = useState<Record<string, LiveToken>>({});
  const liveRef = useRef<Record<string, LiveToken>>({});
  const [history, setHistory] = useState<CandlePoint[]>([]);
  const [historyUnavailable, setHistoryUnavailable] = useState(false);
  const [nowTick, setNowTick] = useState(Date.now());
  const [quoteData, setQuoteData] = useState<QuoteResponse | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteNonce, setQuoteNonce] = useState(0);
  const [quoteExpired, setQuoteExpired] = useState(false);
  const [executionLoading, setExecutionLoading] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [notification, setNotification] = useState<"submitted" | "confirmed" | "failed" | "">("");
  const [signature, setSignature] = useState("");
  const [showReview, setShowReview] = useState(false);
  const [activity, setActivity] = useState<ActivityTx[]>([]);
  const [balances, setBalances] = useState<Record<string, string>>({});
  const [balancesLoaded, setBalancesLoaded] = useState(false);
  const [lastPriceUpdate, setLastPriceUpdate] = useState<number>(Date.now());

  const chartFitKeyRef = useRef("");
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);

  const { authenticated, login, logout, user, wallets, signAndSendTransaction } =
    useWalletBridge();
  const wallet = wallets[0];

  useEffect(() => {
    setMounted(true);
  }, []);

  const isNight = mounted && resolvedTheme === "dark";

  // Deep-linking: ?token= and ?pair= with collision-safe pair assignment
  useEffect(() => {
    const rawPair = searchParams.get("pair");
    const rawToken = searchParams.get("token");
    if (!rawPair && !rawToken) return;

    let baseSymbol = "";
    let quoteSymbol = "USDC";

    if (rawPair) {
      const parts = rawPair
        .toUpperCase()
        .split(/[/\-_]/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (parts[0]) baseSymbol = parts[0];
      if (parts[1]) quoteSymbol = parts[1];
    } else if (rawToken) {
      baseSymbol = rawToken.trim().toUpperCase();
    }

    if (!baseSymbol) return;
    const targetToken = TOKENS.find((t) => t.symbol === baseSymbol);
    if (!targetToken) return;

    const marketIdx = MARKETS.findIndex((m) => m.symbol === targetToken.symbol);
    if (marketIdx >= 0) {
      setSelected(marketIdx);
    } else if (targetToken.symbol === "USDC") {
      setSelected(1);
    }

    if (targetToken.symbol === "USDC") {
      const solToken = TOKENS.find((t) => t.symbol === "SOL") || TOKENS[1];
      setPayToken(solToken);
      setReceiveToken(targetToken);
    } else {
      const counterToken =
        TOKENS.find((t) => t.symbol === quoteSymbol && t.symbol !== targetToken.symbol) ||
        TOKENS.find((t) => t.symbol !== targetToken.symbol) ||
        TOKENS[0];
      setPayToken(counterToken);
      setReceiveToken(targetToken);
    }

    setQuoteData(null);
    setShowReview(false);
    setError("");
  }, [searchParams]);

  const market = MARKETS[selected];
  const liveToken = live[market.symbol];

  const filteredMarkets = useMemo(() => {
    const q = marketQuery.trim().toLowerCase();
    if (!q) return MARKETS;
    return MARKETS.filter(
      (m) => m.symbol.toLowerCase().includes(q) || m.name.toLowerCase().includes(q)
    );
  }, [marketQuery]);

  const trade = useMemo(
    () => ({
      input: payToken,
      output: receiveToken,
    }),
    [payToken, receiveToken]
  );

  const chartPoints = useMemo(() => {
    const windowStart = Date.now() - timeframeMeta[timeframe].durationMs;
    return history.filter((point) => point.time >= windowStart && point.time <= Date.now());
  }, [history, timeframe]);

  const visiblePrice = liveToken?.current_price || market.fallbackPrice;
  const chartLow = chartPoints.length
    ? Math.min(...chartPoints.map((point) => point.low))
    : visiblePrice;
  const chartHigh = chartPoints.length
    ? Math.max(...chartPoints.map((point) => point.high))
    : visiblePrice;
  const priceChange = liveToken?.price_change_24h ?? 0;
  const routeCount = quoteData?.routePlan?.length ?? 0;
  const priceImpact = quoteData?.priceImpactPct
    ? `${Number(quoteData.priceImpactPct).toFixed(4).replace(/\.?0+$/, "")}%`
    : "—";

  const atomicInput = useMemo(
    () => toAtomicUnits(amount, trade.input.decimals),
    [amount, trade.input.decimals]
  );

  const payBalanceRaw = balancesLoaded ? (balances[trade.input.mint] ?? "0") : null;
  const insufficientBalance = useMemo(() => {
    if (!authenticated || !balancesLoaded || !payBalanceRaw || !atomicInput) return false;
    try {
      return BigInt(atomicInput) > BigInt(payBalanceRaw);
    } catch {
      return false;
    }
  }, [authenticated, atomicInput, balancesLoaded, payBalanceRaw]);

  const tokenUsdPrice = useCallback(
    (token: Token) => {
      if (token.symbol === "USDC" || token.symbol === "USDT") return 1;
      const price = live[token.symbol]?.current_price;
      return Number.isFinite(price) && price > 0 ? price : null;
    },
    [live]
  );

  const estimatedOutput = useMemo(() => {
    const numericAmount = Number(amount.replace(/,/g, ""));
    const inputPrice = tokenUsdPrice(trade.input);
    const outputPrice = tokenUsdPrice(trade.output);

    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || !inputPrice || !outputPrice) {
      return "—";
    }

    const result = (numericAmount * inputPrice) / outputPrice;
    if (!Number.isFinite(result) || result <= 0) return "—";

    const digits =
      trade.output.symbol === "JUP" || trade.output.symbol === "BONK"
        ? 4
        : result >= 1000
          ? 2
          : 6;
    return result.toLocaleString("en-US", {
      minimumFractionDigits: 0,
      maximumFractionDigits: digits,
    });
  }, [amount, tokenUsdPrice, trade.input, trade.output]);

  const outputAmount = quoteData
    ? formatUnits(quoteData.outAmount, trade.output.decimals)
    : estimatedOutput;

  const minimumReceived = quoteData?.otherAmountThreshold
    ? formatUnits(quoteData.otherAmountThreshold, trade.output.decimals)
    : "—";

  const routeSummaryText = useMemo(() => {
    if (!quoteData?.routePlan?.length) return "";
    return quoteData.routePlan
      .slice(0, 3)
      .map((leg, i) => `${leg.swapInfo?.label || `Venue ${i + 1}`} ${leg.percent ?? 100}%`)
      .join(" + ");
  }, [quoteData]);

  const setSelectedMarket = useCallback((index: number) => {
    setSelected(index);
    setQuoteData(null);
    setShowReview(false);
    setError("");
    const item = MARKETS[index];
    const asset = TOKENS.find((token) => token.symbol === item.symbol) || TOKENS[1];
    setReceiveToken(asset);
    setPayToken(TOKENS[0]);
  }, []);

  const syncLivePrices = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch(`/api/tokens?symbols=${encodeURIComponent(LIVE_SYMBOLS_QUERY)}`, {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
      if (!res.ok) return false;

      const data = await res.json();
      const rows = Array.isArray(data?.data)
        ? data.data
        : Array.isArray(data?.symbols)
          ? data.symbols
          : Array.isArray(data)
            ? data
            : [];

      const next: Record<string, LiveToken> = {};
      for (const item of rows) {
        const symbol = String(item?.symbol ?? item?.ticker ?? "")
          .replace(/@.*$/, "")
          .toUpperCase();
        const currentPrice = Number(
          item?.current_price ?? item?.price ?? item?.last ?? item?.value
        );
        if (symbol && Number.isFinite(currentPrice) && currentPrice > 0) {
          next[symbol] = {
            symbol,
            current_price: currentPrice,
            price_change_24h:
              Number(
                item?.price_change_24h ??
                  item?.change_24h ??
                  item?.daily_change_percentage ??
                  item?.change
              ) || 0,
            high_24h: Number(item?.high_24h ?? item?.highest ?? item?.high) || 0,
            low_24h: Number(item?.low_24h ?? item?.lowest ?? item?.low) || 0,
          };
        }
      }

      if (Object.keys(next).length === 0) return false;

      setLive(next);
      setLastPriceUpdate(Date.now());
      return true;
    } catch {
      return false;
    }
  }, []);

  const loadBalances = useCallback(async (forceRefresh = false) => {
    if (!wallet?.address) {
      setBalances({});
      setBalancesLoaded(false);
      return;
    }
    try {
      const refreshParam = forceRefresh ? "&refresh=true" : "";
      const res = await fetch(
        `${ENGINE_URL}/api/balances?wallet=${encodeURIComponent(wallet.address)}${refreshParam}`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const payload = (await res.json()) as { balances?: Record<string, string> };
      if (payload?.balances && typeof payload.balances === "object") {
        setBalances(payload.balances);
        setBalancesLoaded(true);
      }
    } catch {
      // Keep prior balances cleanly on transient network errors
    }
  }, [wallet?.address]);

  const loadActivity = useCallback(async () => {
    if (!wallet?.address) return [] as ActivityTx[];
    try {
      const res = await fetch(
        `${ENGINE_URL}/api/transactions?wallet=${encodeURIComponent(wallet.address)}`,
        { cache: "no-store" }
      );
      if (!res.ok) return [] as ActivityTx[];
      const rows = await res.json();
      const list = Array.isArray(rows) ? (rows as ActivityTx[]) : [];
      setActivity(list);
      return list;
    } catch {
      return [] as ActivityTx[];
    }
  }, [wallet?.address]);

  const ensureUser = useCallback(async () => {
    if (!authenticated || !user?.id || !wallet?.address) return;
    const res = await fetch(`${ENGINE_URL}/api/users`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        privy_id: user.id,
        solana_wallet: wallet.address,
        kyc_verified: false,
      }),
    });
    if (!res.ok) throw new Error(await res.text());
  }, [authenticated, user?.id, wallet?.address]);

  const waitForConfirmation = useCallback(
    async (sig: string) => {
      for (let i = 0; i < 30; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        const rows = await loadActivity();
        const tx = rows.find((item) => item.tx_signature === sig);
        if (tx?.status === "SUCCESS") return "SUCCESS";
        if (tx?.status === "FAILED") return "FAILED";
      }
      return "PENDING";
    },
    [loadActivity]
  );

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    let failureCount = 0;

    const schedule = async () => {
      const ok = await syncLivePrices();
      if (cancelled) return;
      failureCount = ok ? 0 : Math.min(failureCount + 1, 4);
      const delayMs = ok ? 2500 : Math.min(2500 * 2 ** failureCount, 30000);
      timer = window.setTimeout(schedule, delayMs);
    };

    void schedule();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [syncLivePrices]);

  useEffect(() => {
    liveRef.current = live;
  }, [live]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const updateAge = Math.max(0, Math.floor((nowTick - lastPriceUpdate) / 1000));

  useEffect(() => {
    let cancelled = false;

    const loadHistoricalPrices = async () => {
      try {
        const res = await fetch(
          `/api/market/history?symbol=${encodeURIComponent(market.symbol)}&timeframe=${timeframe}`,
          {
            cache: "no-store",
            headers: { "Cache-Control": "no-cache" },
          }
        );
        if (!res.ok) {
          if (!cancelled) {
            setHistory([]);
            setHistoryUnavailable(true);
          }
          return;
        }
        if (!cancelled) setHistoryUnavailable(false);

        const payload = await res.json();
        const points = Array.isArray(payload?.data)
          ? payload.data
              .map((point: any) => {
                const close = Number(point?.close ?? point?.price);
                const open = Number(point?.open ?? close);
                const high = Number(point?.high ?? Math.max(open, close));
                const low = Number(point?.low ?? Math.min(open, close));
                return { time: Number(point?.time), open, high, low, close };
              })
              .filter(
                (point: CandlePoint) =>
                  Number.isFinite(point.time) &&
                  Number.isFinite(point.open) &&
                  Number.isFinite(point.high) &&
                  Number.isFinite(point.low) &&
                  Number.isFinite(point.close) &&
                  point.close > 0
              )
          : [];

        if (!cancelled) {
          const current = liveRef.current[market.symbol]?.current_price;
          if (Number.isFinite(current) && current > 0) {
            const sampleTime = Date.now();
            const interval = candleIntervalMs[timeframe];
            const bucket = Math.floor(sampleTime / interval) * interval;
            const lastCandle = points[points.length - 1];
            if (lastCandle?.time === bucket) {
              points[points.length - 1] = {
                ...lastCandle,
                high: Math.max(lastCandle.high, current),
                low: Math.min(lastCandle.low, current),
                close: current,
              };
            } else {
              points.push({
                time: bucket,
                open: current,
                high: current,
                low: current,
                close: current,
              });
            }
          }
          setHistory(points);
        }
      } catch {
        if (!cancelled) {
          setHistory([]);
          setHistoryUnavailable(true);
        }
      }
    };

    loadHistoricalPrices();
    return () => {
      cancelled = true;
    };
  }, [market.symbol, timeframe]);

  useEffect(() => {
    const current = live[market.symbol]?.current_price;
    if (!Number.isFinite(current) || current <= 0) return;

    const sampleTime = Date.now();
    const interval = candleIntervalMs[timeframe];
    const bucket = Math.floor(sampleTime / interval) * interval;

    setHistory((prev) => {
      const cutoff = sampleTime - timeframeMeta["1W"].durationMs;
      const lastCandle = prev[prev.length - 1];

      if (lastCandle && lastCandle.time === bucket) {
        const updated = {
          ...lastCandle,
          high: Math.max(lastCandle.high, current),
          low: Math.min(lastCandle.low, current),
          close: current,
        };
        return [...prev.slice(0, -1), updated]
          .filter((point) => point.time >= cutoff)
          .slice(-20000);
      }

      return [
        ...prev,
        {
          time: bucket,
          open: current,
          high: current,
          low: current,
          close: current,
        },
      ]
        .filter((point) => point.time >= cutoff)
        .slice(-20000);
    });
  }, [live, market.symbol, timeframe]);

  const isNightRef = useRef(isNight);
  useEffect(() => {
    isNightRef.current = isNight;
  }, [isNight]);

  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;

    const night = isNightRef.current;
    const bgColor = night ? "#000000" : "#eceeeb";
    const textColor = night ? "#a3a9ad" : "#4b545b";
    const gridColor = night ? "rgba(238,241,243,0.05)" : "rgba(11,12,14,0.06)";
    const borderColor = night ? "#1d1f24" : "#cfd3ce";
    const upColor = night ? "#2fa86c" : "#1e8e5a";
    const downColor = night ? "#c9583f" : "#d4876f";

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
        vertLine: { color: "#ffca1c", width: 1, style: 2, labelBackgroundColor: "#0b0c0e" },
        horzLine: { color: "#ffca1c", width: 1, style: 2, labelBackgroundColor: "#0b0c0e" },
      },
      rightPriceScale: {
        borderColor,
        scaleMargins: { top: 0.08, bottom: 0.08 },
      },
      timeScale: {
        borderColor,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 3,
        barSpacing: 7,
        minBarSpacing: 2,
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: true },
    });

    const precision = market.symbol === "JUP" ? 4 : 2;
    const minMove = market.symbol === "JUP" ? 0.0001 : 0.01;
    const series = chart.addSeries(CandlestickSeries, {
      upColor,
      downColor,
      borderUpColor: upColor,
      borderDownColor: downColor,
      wickUpColor: upColor,
      wickDownColor: downColor,
      priceFormat: { type: "price", precision, minMove },
    });

    chartRef.current = chart;
    candleSeriesRef.current = series;
    chartFitKeyRef.current = "";

    const resize = () => {
      if (!chartContainerRef.current || !chartRef.current) return;
      chartRef.current.applyOptions({
        width: chartContainerRef.current.clientWidth,
        height: chartContainerRef.current.clientHeight,
      });
    };

    window.addEventListener("resize", resize);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    observer?.observe(container);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", resize);
      candleSeriesRef.current = null;
      chartRef.current = null;
      chart.remove();
    };
  }, [market.symbol]);

  useEffect(() => {
    const chart = chartRef.current;
    const series = candleSeriesRef.current;
    if (!chart || !series) return;

    const bgColor = isNight ? "#000000" : "#eceeeb";
    const textColor = isNight ? "#a3a9ad" : "#4b545b";
    const gridColor = isNight ? "rgba(238,241,243,0.05)" : "rgba(11,12,14,0.06)";
    const borderColor = isNight ? "#1d1f24" : "#cfd3ce";
    const upColor = isNight ? "#2fa86c" : "#1e8e5a";
    const downColor = isNight ? "#c9583f" : "#d4876f";

    chart.applyOptions({
      layout: { background: { color: bgColor }, textColor },
      grid: { vertLines: { color: gridColor }, horzLines: { color: gridColor } },
      rightPriceScale: { borderColor },
      timeScale: { borderColor },
    });
    series.applyOptions({
      upColor,
      downColor,
      borderUpColor: upColor,
      borderDownColor: downColor,
      wickUpColor: upColor,
      wickDownColor: downColor,
    });
  }, [isNight]);

  useEffect(() => {
    const series = candleSeriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart) return;

    const data = chartPoints
      .map((candle) => ({
        time: Math.floor(candle.time / 1000) as any,
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close,
      }))
      .filter((candle, index, rows) => index === 0 || candle.time > rows[index - 1].time);

    series.setData(data);

    const fitKey = `${market.symbol}:${timeframe}`;
    if (data.length > 0 && chartFitKeyRef.current !== fitKey) {
      chart.timeScale().fitContent();
      chartFitKeyRef.current = fitKey;
    }
  }, [chartPoints, market.symbol, timeframe]);

  useEffect(() => {
    if (!authenticated || !wallet?.address) {
      setBalances({});
      setBalancesLoaded(false);
      return;
    }
    void loadBalances();
    if (user?.id) {
      ensureUser().catch((err) =>
        setError(
          prettifyError(
            err instanceof Error ? `Wallet sync failed: ${err.message}` : "Wallet sync failed."
          )
        )
      );
    }
    void loadActivity();
  }, [authenticated, wallet?.address, user?.id, ensureUser, loadActivity, loadBalances]);

  // Live debounced quote (200ms) with AbortController + 15s auto-refresh (paused while signing)
  useEffect(() => {
    if (executionLoading) return;
    if (!atomicInput || trade.input.mint === trade.output.mint) {
      setQuoteData(null);
      setQuoteLoading(false);
      return;
    }

    const controller = new AbortController();
    let refreshTimer: number | undefined;
    const slippageBps = Math.max(1, Math.min(5000, Math.round(Number(slippage) * 100) || 50));

    const runQuote = async () => {
      setQuoteLoading(true);
      try {
        const res = await fetch(
          `${ENGINE_URL}/api/quote?inputMint=${encodeURIComponent(
            trade.input.mint
          )}&outputMint=${encodeURIComponent(
            trade.output.mint
          )}&amount=${encodeURIComponent(atomicInput)}&slippageBps=${slippageBps}`,
          { cache: "no-store", signal: controller.signal }
        );
        if (!res.ok) throw new Error(await res.text());
        const data = (await res.json()) as QuoteResponse;
        if (!controller.signal.aborted) {
          setQuoteData(data);
          setQuoteExpired(false);
          setError((prev) =>
            prev.toLowerCase().includes("quote") ? "" : prev
          );
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setQuoteData(null);
        setError(prettifyError(err instanceof Error ? err.message : "Unable to fetch quote."));
      } finally {
        if (!controller.signal.aborted) {
          setQuoteLoading(false);
        }
      }
    };

    const debounceTimer = window.setTimeout(() => {
      void runQuote();
      refreshTimer = window.setInterval(() => {
        void runQuote();
      }, 15_000);
    }, 200);

    return () => {
      controller.abort();
      window.clearTimeout(debounceTimer);
      if (refreshTimer !== undefined) window.clearInterval(refreshTimer);
    };
  }, [atomicInput, executionLoading, quoteNonce, slippage, trade.input.mint, trade.output.mint]);

  const fetchQuote = useCallback(async () => {
    if (!atomicInput) {
      setError("Enter a valid order size.");
      return false;
    }
    if (trade.input.symbol === trade.output.symbol) {
      setError("Choose two different tokens.");
      return false;
    }

    setQuoteLoading(true);
    setError("");
    setQuoteExpired(false);
    setStatus("Fetching live Jupiter route…");
    try {
      const slippageBps = Math.max(1, Math.min(5000, Math.round(Number(slippage) * 100) || 50));
      const res = await fetch(
        `${ENGINE_URL}/api/quote?inputMint=${encodeURIComponent(
          trade.input.mint
        )}&outputMint=${encodeURIComponent(
          trade.output.mint
        )}&amount=${encodeURIComponent(atomicInput)}&slippageBps=${slippageBps}`,
        { cache: "no-store" }
      );
      if (!res.ok) throw new Error(await res.text());
      const data = (await res.json()) as QuoteResponse;
      setQuoteData(data);
      setShowReview(true);
      setStatus("Route ready.");
      return true;
    } catch (err) {
      setError(prettifyError(err instanceof Error ? err.message : "Unable to fetch quote."));
      setStatus("");
      return false;
    } finally {
      setQuoteLoading(false);
    }
  }, [atomicInput, slippage, trade.input.mint, trade.input.symbol, trade.output.mint, trade.output.symbol]);

  const executeSwap = useCallback(async () => {
    if (!wallet?.address) {
      await login();
      return;
    }
    if (!quoteData) {
      await fetchQuote();
      return;
    }
    if (!atomicInput) {
      setError("Enter a valid order size.");
      return;
    }
    if (insufficientBalance) {
      setError(`Insufficient ${trade.input.symbol} balance.`);
      return;
    }

    setExecutionLoading(true);
    setError("");
    setQuoteExpired(false);
    setStatus("Building transaction…");
    setNotification("");

    let broadcastSig = "";
    try {
      await ensureUser();
      const swapRes = await fetch(`${ENGINE_URL}/api/swap`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userPublicKey: wallet.address,
          quoteResponse: quoteData.quoteResponse,
        }),
      });
      if (!swapRes.ok) {
        const errText = await swapRes.text();
        if (/expire|blockhash|quote|stale/i.test(errText)) {
          setQuoteExpired(true);
        }
        throw new Error(errText);
      }
      const swapData = await swapRes.json();
      if (!swapData.swapTransaction) {
        throw new Error("No signable transaction returned by the engine.");
      }

      const txBytes = base64ToUint8Array(swapData.swapTransaction);
      verifySolanaSwapTx(txBytes, wallet.address);

      setStatus("Awaiting wallet signature…");
      const result = await signAndSendTransaction({
        transaction: txBytes,
        wallet,
        chain: "solana:mainnet",
      });
      broadcastSig = normalizeSignatureToBase58(result.signature as string | Uint8Array);
      setSignature(broadcastSig);
      setNotification("submitted");
      setStatus("Broadcasting to Solana… Confirming on-chain…");

      const humanPaid = fromAtomicPlain(atomicInput, trade.input.decimals, trade.input.decimals);
      const humanReceived = fromAtomicPlain(
        quoteData.outAmount,
        trade.output.decimals,
        trade.output.decimals
      );
      const humanTds = fromAtomicPlain(
        quoteData.tdsEstimate.tdsDeducted,
        trade.output.decimals,
        trade.output.decimals
      );

      const recordRes = await fetch(`${ENGINE_URL}/api/transactions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tx_signature: broadcastSig,
          user_wallet: wallet.address,
          input_token: trade.input.symbol,
          output_token: trade.output.symbol,
          amount: humanPaid,
          out_amount: humanReceived,
          route_summary: routeSummaryText || undefined,
          tds_deducted: humanTds,
        }),
      });
      if (!recordRes.ok) {
        throw new Error(
          `Broadcast succeeded (${broadcastSig.slice(0, 8)}…), but receipt logging failed: ${await recordRes.text()}`
        );
      }

      setShowReview(false);
      setQuoteData(null);
      const confirmation = await waitForConfirmation(broadcastSig);
      if (confirmation === "SUCCESS") {
        setNotification("confirmed");
        setStatus("Swap confirmed.");
        await Promise.all([loadActivity(), loadBalances(true)]);
      } else if (confirmation === "FAILED") {
        setNotification("failed");
        setStatus("Solana reported the transaction as failed.");
      } else {
        setStatus("Submitted. Confirmation is still pending — check Solscan receipt.");
        await Promise.all([loadActivity(), loadBalances(true)]);
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : "Transaction failed.";
      if (/reject|declined|cancel/i.test(rawMsg)) {
        setError("Signature request was cancelled in your wallet.");
      } else if (/expire|blockhash/i.test(rawMsg)) {
        setQuoteExpired(true);
        setError("Quote expired before confirmation. Refresh the quote and retry.");
      } else if (/insufficient.*lamport|insufficient funds/i.test(rawMsg)) {
        setError("Insufficient SOL available for transaction fees.");
      } else {
        setError(prettifyError(rawMsg));
      }
      setNotification(broadcastSig ? "failed" : "");
      setStatus("");
    } finally {
      setExecutionLoading(false);
    }
  }, [
    atomicInput,
    ensureUser,
    fetchQuote,
    insufficientBalance,
    loadActivity,
    loadBalances,
    login,
    quoteData,
    routeSummaryText,
    signAndSendTransaction,
    trade.input.decimals,
    trade.input.symbol,
    trade.output.decimals,
    trade.output.symbol,
    waitForConfirmation,
    wallet,
  ]);

  const flipTrade = () => {
    setPayToken(receiveToken);
    setReceiveToken(payToken);
    setQuoteData(null);
    setShowReview(false);
  };

  return (
    <div className={`tm ${isNight ? "theme-night" : "theme-paper"} view-${mobileView}`}>
      <style jsx>{`
        .tm {
          --r-sm: 2px;
          --r-md: 3px;
          --pad: 16px;
          --top-h: 58px;
          --nav-h: 62px;
          display: grid;
          grid-template-columns: 284px minmax(0, 1fr) 368px;
          grid-template-rows: var(--top-h) minmax(0, 1fr);
          grid-template-areas:
            "top top top"
            "markets center ticket";
          height: 100dvh;
          min-height: 100vh;
          background: var(--ground);
          color: var(--ink);
          font-family: var(--font-sans), "Archivo", system-ui, sans-serif;
          font-variant-numeric: tabular-nums;
          font-size: 13.5px;
          line-height: 1.45;
          overflow: hidden;
        }

        .tm.theme-paper {
          --ground: #eceeeb;
          --raise: #e3e6e1;
          --raise-2: #d9ddd7;
          --sheet: #f5f6f3;
          --ink: #0b0c0e;
          --ink-2: #4b545b;
          --ink-3: #5d666d;
          --rule: #0b0c0e;
          --rule-soft: #cfd3ce;
          --star: #ffca1c;
          --star-ink: #0b0c0e;
          --cta-bg: #0071e3;
          --cta-hover: #0077ed;
          --cta-active: #0062cc;
          --cta-ink: #ffffff;
          --cta-border: #0071e3;
          --sel: #ffca1c;
          --sel-ink: #0b0c0e;
          --bid: #1a7f50;
          --ask: #b8452e;
          --bid-bar: #1e8e5a;
          --ask-bar: #d4876f;
          --warn: #8a5a00;
          --warn-bg: #fbecc4;
          --bad-bg: #f6ddd5;
          --good-bg: #d8ecdf;
          --shade: rgba(11, 12, 14, 0.42);
          --shadow: 0 18px 40px rgba(11, 12, 14, 0.18);
          color-scheme: light;
        }

        .tm.theme-night {
          --ground: #000000;
          --raise: #09090b;
          --raise-2: #14161b;
          --sheet: #050507;
          --ink: #eef1f3;
          --ink-2: #aeb6bd;
          --ink-3: #7d8790;
          --rule: #1d1f24;
          --rule-soft: #16181c;
          --star: #ffca1c;
          --star-ink: #0b0c0e;
          --cta-bg: #0071e3;
          --cta-hover: #0077ed;
          --cta-active: #0062cc;
          --cta-ink: #ffffff;
          --cta-border: #0071e3;
          --sel: #09090b;
          --sel-ink: #eef1f3;
          --bid: #3fbf7f;
          --ask: #ef6a4c;
          --bid-bar: #2fa86c;
          --ask-bar: #c9583f;
          --warn: #f0b43a;
          --warn-bg: rgba(240, 180, 58, 0.12);
          --bad-bg: rgba(239, 106, 76, 0.14);
          --good-bg: rgba(63, 191, 127, 0.14);
          --shade: rgba(0, 0, 0, 0.72);
          --shadow: 0 18px 40px rgba(0, 0, 0, 0.65);
          color-scheme: dark;
        }

        .tm .mono {
          font-family: var(--font-mono), "JetBrains Mono", monospace;
          font-size: 0.92em;
        }

        .tm .up {
          color: var(--bid);
        }

        .tm .down {
          color: var(--ask);
        }

        :where(.tm button) {
          cursor: pointer;
          color: inherit;
          font: inherit;
          background: transparent;
          border: 0;
        }

        :where(.tm button:disabled) {
          cursor: not-allowed;
        }

        .tm-top {
          grid-area: top;
          display: flex;
          align-items: center;
          gap: 14px;
          padding: 0 var(--pad);
          border-bottom: 2px solid var(--rule);
          min-width: 0;
        }

        .tm-brand {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          font-size: 15px;
          font-weight: 600;
          font-variation-settings: "wdth" 112;
          flex: none;
        }

        .tm-status {
          flex: 1;
          min-width: 0;
        }

        .pill {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          font-size: 12px;
          color: var(--ink-2);
          white-space: nowrap;
        }

        .pill::before {
          content: "";
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: currentColor;
        }

        .pill.ok {
          color: var(--bid);
        }

        .tm-tools {
          display: flex;
          align-items: center;
          gap: 8px;
          flex: none;
        }

        .tm :global(.tool-btn) {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          min-height: 36px;
          padding: 0 12px;
          border-radius: 999px;
          border: 1px solid var(--rule-soft);
          font-weight: 600;
          font-variation-settings: "wdth" 108;
          white-space: nowrap;
        }

        .tm :global(.tool-btn:hover) {
          border-color: var(--ink);
        }

        .tm :global(.tool-btn.icon) {
          width: 36px;
          justify-content: center;
          padding: 0;
        }

        .tm .wallet-cta {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-height: 36px;
          padding: 0 16px;
          border-radius: 999px;
          background: var(--cta-bg);
          color: var(--cta-ink);
          border: 1px solid var(--cta-border);
          font-weight: 700;
          font-variation-settings: "wdth" 110;
          white-space: nowrap;
        }

        .tm .wallet-cta:hover {
          background: var(--cta-hover);
        }

        .tm .wallet-cta:active {
          background: var(--cta-active);
        }

        .tm .acct-btn {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          min-height: 36px;
          padding: 0 12px;
          border-radius: 999px;
          border: 1px solid var(--ink);
          font-weight: 600;
          white-space: nowrap;
        }

        .acct-btn:hover {
          background: var(--raise);
        }

        .panel {
          min-width: 0;
        }

        .panel-head {
          padding: 12px var(--pad) 10px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
        }

        .panel-head h2 {
          font-size: 15px;
          font-weight: 700;
          font-variation-settings: "wdth" 115;
          letter-spacing: -0.01em;
          margin: 0;
        }

        /* Markets */
        .markets {
          grid-area: markets;
          border-right: 1px solid var(--rule);
          display: flex;
          flex-direction: column;
          overflow: hidden;
        }

        .search {
          border: 1px solid var(--rule-soft);
          min-height: 32px;
          border-radius: 999px;
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 0 10px;
          color: var(--ink-3);
        }

        .search:focus-within {
          border-color: var(--ink);
        }

        .search input {
          width: 105px;
          border: 0;
          outline: 0;
          background: transparent;
          color: var(--ink);
          font-size: 12.5px;
        }

        .markets-cols {
          display: flex;
          justify-content: space-between;
          padding: 0 var(--pad) 6px;
          color: var(--ink-3);
          border-bottom: 1px solid var(--rule);
          font-size: 11px;
        }

        .market-rows {
          flex: 1;
          list-style: none;
          margin: 0;
          padding: 0;
          overflow-y: auto;
        }

        .market-rows > li {
          border-bottom: 1px solid var(--rule-soft);
        }

        .market-row {
          width: 100%;
          padding: 11px var(--pad);
          text-align: left;
          display: grid;
          grid-template-columns: 1fr auto;
          grid-template-rows: auto 5px;
          gap: 8px 10px;
        }

        .market-row:hover {
          background: var(--raise);
        }

        .market-row.active {
          background: var(--sel);
          color: var(--sel-ink);
          box-shadow: inset 4px 0 0 var(--star);
        }

        .mr-token {
          display: flex;
          flex-direction: column;
        }

        .mr-token b {
          font-weight: 700;
          font-variation-settings: "wdth" 110;
        }

        .mr-token small,
        .mr-price small {
          color: var(--ink-2);
          font-size: 11px;
        }

        .market-row.active small {
          color: inherit;
          opacity: 0.78;
        }

        .mr-price {
          display: flex;
          flex-direction: column;
          align-items: flex-end;
        }

        .mr-price b {
          font-weight: 500;
        }

        .flow {
          grid-column: 1 / -1;
          height: 5px;
          background: var(--ask-bar);
          position: relative;
          overflow: hidden;
        }

        .flow-buy {
          position: absolute;
          inset: 0 auto 0 0;
          background: var(--bid-bar);
        }

        .flow-mid {
          position: absolute;
          left: 50%;
          top: -2px;
          bottom: -2px;
          width: 2px;
          margin-left: -1px;
          background: var(--ground);
        }

        .markets-note {
          padding: 10px var(--pad) 12px;
          color: var(--ink-3);
          border-top: 1px solid var(--rule);
          margin: 0;
          font-size: 11px;
        }

        /* Center */
        .tm-center {
          grid-area: center;
          display: flex;
          flex-direction: column;
          min-width: 0;
          overflow-y: auto;
        }

        .mh {
          padding: 14px var(--pad) 12px;
          border-bottom: 1px solid var(--rule);
        }

        .mh-id {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .mh-id h1 {
          margin: 0;
          font-size: 24px;
          font-weight: 800;
          font-variation-settings: "wdth" 118;
          letter-spacing: -0.025em;
          line-height: 1.05;
        }

        .mh-id p {
          margin: 0;
          color: var(--ink-2);
          font-family: var(--font-serif), "Instrument Serif", Georgia, serif;
          font-style: italic;
          font-size: 17px;
          line-height: 1.1;
        }

        .mh-price {
          margin-left: auto;
          text-align: right;
        }

        .mh-price b {
          display: block;
          font-size: clamp(30px, 3.2vw, 44px);
          font-weight: 300;
          font-variation-settings: "wdth" 68;
          letter-spacing: -0.035em;
          line-height: 1;
        }

        .mh-price span {
          font-size: 12px;
        }

        .mh-src {
          display: block;
          margin-top: 3px;
          color: var(--ink-3);
          font-size: 11px;
        }

        .mh-stats {
          border-top: 1px solid var(--rule-soft);
          margin: 12px 0 0;
          padding-top: 10px;
          display: grid;
          grid-template-columns: repeat(5, minmax(0, 1fr));
          gap: 12px;
        }

        .mh-stats dt {
          color: var(--ink-3);
          font-size: 11px;
        }

        .mh-stats dd {
          margin: 2px 0 0;
          font-weight: 600;
          font-variation-settings: "wdth" 108;
        }

        .chart {
          border-bottom: 1px solid var(--rule);
          display: flex;
          flex-direction: column;
        }

        .chart-bar {
          padding: 8px var(--pad);
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
        }

        .tfs {
          display: inline-flex;
          gap: 16px;
        }

        .tfs button {
          color: var(--ink-2);
          border-bottom: 2px solid transparent;
          padding: 6px 0 4px;
          font-size: 12.5px;
          font-weight: 600;
        }

        .tfs button.on {
          color: var(--ink);
          border-bottom-color: var(--ink);
        }

        .theme-night .tfs button.on {
          border-bottom-color: var(--star);
        }

        .chart-src {
          color: var(--ink-3);
          font-size: 11px;
          display: flex;
          align-items: center;
          gap: 8px;
        }

        .chart-box {
          height: clamp(240px, 38vh, 430px);
          position: relative;
        }

        .chart-canvas {
          position: absolute;
          inset: 0 6px 6px;
        }

        .chart-overlay {
          position: absolute;
          inset: 0;
          display: grid;
          place-items: center;
          color: var(--ink-2);
          font-size: 12px;
          pointer-events: none;
        }

        .quick-trade {
          display: none;
        }

        .activity {
          flex: 1;
          min-height: 210px;
        }

        .tabs {
          display: inline-flex;
          gap: 18px;
        }

        .tabs button {
          color: var(--ink-2);
          border-bottom: 2px solid transparent;
          padding: 4px 0;
          font-weight: 600;
        }

        .tabs button.on {
          color: var(--ink);
          border-bottom-color: var(--ink);
        }

        .theme-night .tabs button.on {
          border-bottom-color: var(--star);
        }

        .text-btn {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          font-size: 12.5px;
          font-weight: 600;
          text-decoration: underline;
          text-decoration-color: var(--rule-soft);
          text-underline-offset: 3px;
        }

        .text-btn:hover {
          text-decoration-color: currentColor;
        }

        .table-wrap {
          padding: 0 0 12px;
          overflow-x: auto;
        }

        table.orders {
          border-collapse: collapse;
          width: 100%;
          font-size: 12.5px;
        }

        .orders th {
          text-align: left;
          color: var(--ink-3);
          border-bottom: 1px solid var(--rule);
          padding: 6px 8px;
          font-weight: 500;
          white-space: nowrap;
        }

        .orders th:first-child,
        .orders td:first-child {
          padding-left: var(--pad);
        }

        .orders th:last-child,
        .orders td:last-child {
          padding-right: var(--pad);
        }

        .orders td {
          border-bottom: 1px solid var(--rule-soft);
          padding: 9px 8px;
          white-space: nowrap;
        }

        .chip {
          display: inline-flex;
          align-items: center;
          padding: 2px 8px;
          border-radius: 999px;
          background: var(--raise-2);
          color: var(--ink-2);
          font-size: 11px;
          font-weight: 600;
        }

        .chip.confirmed {
          background: var(--good-bg);
          color: var(--bid);
        }

        .chip.failed {
          background: var(--bad-bg);
          color: var(--ask);
        }

        .chip.submitted {
          background: var(--warn-bg);
          color: var(--warn);
        }

        .empty {
          padding: 24px var(--pad);
          color: var(--ink-2);
          text-align: center;
        }

        .empty p {
          margin: 0 0 12px;
        }

        /* Ticket */
        .ticket {
          grid-area: ticket;
          border-left: 1px solid var(--rule);
          padding: 12px var(--pad) var(--pad);
          display: flex;
          flex-direction: column;
          gap: 10px;
          overflow-y: auto;
        }

        .sides {
          display: grid;
          grid-template-columns: 1fr 1fr;
          border-bottom: 1px solid var(--rule);
        }

        .sides button {
          padding: 10px 4px;
          margin-bottom: -1px;
          border-bottom: 3px solid transparent;
          color: var(--ink-2);
          font-weight: 700;
          font-variation-settings: "wdth" 110;
        }

        .sides button.on.buy {
          color: var(--bid);
          border-bottom-color: var(--bid);
        }

        .sides button.on.sell {
          color: var(--ask);
          border-bottom-color: var(--ask);
        }

        .slip {
          background: var(--sheet);
          border: 1px solid var(--rule-soft);
          padding: 9px 12px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
        }

        .slip span {
          font-size: 12px;
          color: var(--ink-2);
        }

        .slip-opts {
          display: flex;
          gap: 5px;
        }

        .slip-opts button {
          min-height: 28px;
          padding: 0 9px;
          border-radius: 999px;
          border: 1px solid var(--rule-soft);
          font-size: 11.5px;
        }

        .slip-opts button.on {
          background: var(--ink);
          color: var(--ground);
          border-color: var(--ink);
        }

        .leg {
          position: relative;
          overflow: visible;
          background: var(--sheet);
          border: 1px solid var(--rule-soft);
          padding: 12px;
        }

        .leg:focus-within {
          border-color: var(--ink);
        }

        .leg-top {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
          color: var(--ink-2);
          font-size: 12px;
        }

        .bal-row {
          display: inline-flex;
          align-items: center;
          gap: 6px;
        }

        .bal-btn {
          padding: 2px 7px;
          border-radius: 999px;
          border: 1px solid var(--rule-soft);
          font-size: 10.5px;
          font-weight: 600;
          color: var(--ink-2);
        }

        .bal-btn:hover {
          border-color: var(--ink);
          color: var(--ink);
        }

        .leg-main {
          display: flex;
          align-items: center;
          gap: 10px;
          margin-top: 8px;
        }

        .amount {
          flex: 1;
          min-width: 0;
          border: 0;
          outline: 0;
          background: transparent;
          color: var(--ink);
          font-family: inherit;
          font-size: 32px;
          font-weight: 300;
          font-variation-settings: "wdth" 70;
          letter-spacing: -0.03em;
          padding: 0;
        }

        .flip {
          z-index: 1;
          align-self: center;
          width: 32px;
          height: 32px;
          margin: -16px 0;
          border-radius: 50%;
          background: var(--ground);
          border: 1px solid var(--ink);
          display: grid;
          place-items: center;
        }

        .flip:hover {
          background: var(--star);
          color: var(--star-ink);
        }

        .facts {
          display: flex;
          flex-direction: column;
          gap: 6px;
          margin: 2px 0 0;
          font-size: 12.5px;
        }

        .facts > div {
          display: flex;
          justify-content: space-between;
          gap: 12px;
        }

        .facts dt {
          color: var(--ink-2);
        }

        .facts dd {
          margin: 0;
          text-align: right;
        }

        .facts .route {
          display: flex;
          flex-wrap: wrap;
          justify-content: flex-end;
          gap: 4px;
        }

        .facts .route span {
          border: 1px solid var(--rule-soft);
          border-radius: 999px;
          padding: 1px 7px;
          font-size: 11.5px;
        }

        .tm .primary {
          width: 100%;
          min-height: 50px;
          padding: 13px 16px;
          border-radius: 999px;
          background: var(--cta-bg);
          color: var(--cta-ink);
          border: 1px solid var(--cta-border);
          font-size: 15px;
          font-weight: 700;
          font-variation-settings: "wdth" 112;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
        }

        .tm .primary:hover:not(:disabled) {
          background: var(--cta-hover);
        }

        .tm .primary:active:not(:disabled) {
          background: var(--cta-active);
        }

        .tm .primary:disabled {
          opacity: 0.6;
        }

        .tm .primary.compact {
          width: auto;
          min-height: 36px;
          padding: 0 18px;
          font-size: 13px;
        }

        .secondary {
          width: 100%;
          min-height: 44px;
          padding: 0 14px;
          border-radius: 999px;
          border: 1px solid var(--ink);
          font-weight: 600;
        }

        .secondary:hover:not(:disabled) {
          background: var(--raise);
        }

        .ticket-msg {
          margin: 0;
          font-size: 12px;
          color: var(--ink-2);
        }

        .ticket-err {
          display: flex;
          align-items: flex-start;
          gap: 8px;
          padding: 10px;
          background: var(--bad-bg);
          color: var(--ask);
          font-size: 12px;
        }

        .ticket-foot {
          margin: 0;
          text-align: center;
          color: var(--ink-3);
          font-size: 11px;
        }

        /* Toast & Modals */
        .toast {
          position: fixed;
          right: 20px;
          top: 72px;
          z-index: 80;
          width: min(390px, calc(100vw - 32px));
          border: 1px solid var(--ink);
          background: var(--ground);
          box-shadow: var(--shadow);
          padding: 14px;
        }

        .toast-top {
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-weight: 700;
        }

        .toast-msg {
          margin-top: 6px;
          font-size: 12.5px;
          color: var(--ink-2);
        }

        .toast-sig {
          margin-top: 6px;
          font-size: 12px;
        }

        .toast-actions {
          margin-top: 10px;
          display: flex;
          justify-content: space-between;
          font-size: 12.5px;
          font-weight: 600;
        }

        .modal-backdrop {
          position: fixed;
          inset: 0;
          z-index: 70;
          background: var(--shade);
          backdrop-filter: blur(3px);
          display: grid;
          place-items: center;
          padding: 16px;
        }

        .modal {
          width: min(440px, 100%);
          background: var(--ground);
          color: var(--ink);
          border: 1px solid var(--ink);
          box-shadow: var(--shadow);
          padding: 20px;
          display: flex;
          flex-direction: column;
          gap: 14px;
        }

        .modal-head {
          display: flex;
          justify-content: space-between;
          align-items: center;
        }

        .modal-head h2 {
          margin: 0;
          font-family: var(--font-serif), "Instrument Serif", Georgia, serif;
          font-size: 30px;
          font-weight: 400;
          line-height: 1.02;
        }

        .pair {
          display: grid;
          gap: 8px;
        }

        .pair > div {
          background: var(--sheet);
          border: 1px solid var(--rule-soft);
          padding: 10px 12px;
        }

        .pair span {
          display: block;
          font-size: 12px;
          color: var(--ink-2);
        }

        .pair b {
          font-size: 24px;
          font-weight: 300;
          font-variation-settings: "wdth" 70;
        }

        .modal-actions {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px;
        }

        .tm-nav {
          display: none;
        }

        @media (max-width: 1279px) {
          .tm {
            grid-template-columns: 248px minmax(0, 1fr) 340px;
          }
          .mh-stats {
            grid-template-columns: repeat(3, minmax(0, 1fr));
          }
        }

        @media (max-width: 1023px) {
          .tm {
            grid-template-columns: minmax(0, 1fr) 340px;
            grid-template-rows: var(--top-h) auto minmax(0, 1fr);
            grid-template-areas:
              "top top"
              "markets markets"
              "center ticket";
          }
          .markets {
            border-right: 0;
            border-bottom: 1px solid var(--rule);
          }
          .markets .panel-head,
          .markets-cols,
          .markets-note {
            display: none;
          }
          .market-rows {
            display: flex;
            overflow-x: auto;
          }
          .market-rows > li {
            flex: 0 0 172px;
            border-bottom: 0;
            border-right: 1px solid var(--rule-soft);
          }
          .tool-label {
            display: none;
          }
        }

        @media (max-width: 767px) {
          .tm {
            --pad: 14px;
            --top-h: 54px;
            grid-template-columns: minmax(0, 1fr);
            grid-template-rows: var(--top-h) minmax(0, 1fr) calc(var(--nav-h) + env(safe-area-inset-bottom, 0px));
            grid-template-areas:
              "top"
              "main"
              "nav";
          }
          .tm-status,
          .tm-brand span {
            display: none;
          }
          .tm-tools {
            margin-left: auto;
          }
          .markets,
          .tm-center,
          .ticket {
            border: 0;
            grid-area: main;
            display: none;
          }
          .tm.view-markets .markets,
          .tm.view-chart .tm-center,
          .tm.view-activity .tm-center,
          .tm.view-trade .ticket {
            display: flex;
          }
          .tm.view-chart .activity {
            display: none;
          }
          .tm.view-activity .chart,
          .tm.view-activity .mh,
          .tm.view-activity .quick-trade {
            display: none;
          }
          .markets .panel-head,
          .markets-cols,
          .markets-note {
            display: flex;
          }
          .markets-note {
            display: block;
          }
          .market-rows {
            display: block;
            overflow-y: auto;
          }
          .market-rows > li {
            border-right: 0;
            border-bottom: 1px solid var(--rule-soft);
          }
          .mh-stats {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .quick-trade {
            padding: 10px var(--pad);
            border-top: 1px solid var(--rule);
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 10px;
          }
          .quick-trade button {
            min-height: 46px;
            border-radius: 999px;
            font-weight: 700;
            color: #fff;
          }
          .quick-trade .qb {
            background: var(--bid);
          }
          .quick-trade .qs {
            background: var(--ask);
          }
          .tm-nav {
            grid-area: nav;
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            border-top: 2px solid var(--rule);
            background: var(--ground);
          }
          .tm-nav button {
            min-height: var(--nav-h);
            color: var(--ink-2);
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 3px;
            font-size: 11.5px;
            font-weight: 600;
            position: relative;
          }
          .tm-nav button[aria-current="page"] {
            color: var(--ink);
          }
          .tm-nav button[aria-current="page"]::before {
            content: "";
            position: absolute;
            top: -2px;
            left: 22%;
            right: 22%;
            height: 3px;
            background: var(--star);
          }
        }
      `}</style>

      <header className="tm-top">
        <Link href="/" className="tm-brand" aria-label="Lightyear home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={isNight ? "/brand/logo.svg" : "/brand/logo-ink.svg"}
            alt=""
            width={30}
            height={30}
          />
          <span>Lightyear</span>
        </Link>

        <div className="tm-status" aria-live="polite" />

        <div className="tm-tools">
          <Link href="/terminal/history" className="tool-btn">
            <ActivityIcon size={15} />
            <span className="tool-label">Receipts</span>
          </Link>

          <button
            type="button"
            className="tool-btn icon"
            aria-label={isNight ? "Switch to the paper theme" : "Switch to the night theme"}
            title={isNight ? "Paper theme" : "Night theme"}
            onClick={() => setTheme(isNight ? "light" : "dark")}
          >
            {isNight ? <Sun size={15} /> : <Moon size={15} />}
          </button>

          {authenticated ? (
            <button type="button" className="acct-btn" onClick={logout}>
              <span>
                {wallet?.address
                  ? `${wallet.address.slice(0, 4)}…${wallet.address.slice(-4)}`
                  : "Wallet"}
              </span>
            </button>
          ) : (
            <button type="button" className="wallet-cta" onClick={login}>
              Connect Wallet
            </button>
          )}
        </div>
      </header>

      <section className="panel markets" aria-label="Markets">
        <div className="panel-head">
          <h2>Markets</h2>
          <label className="search">
            <Search size={13} />
            <input
              placeholder="Search"
              aria-label="Search tokens"
              value={marketQuery}
              onChange={(e) => setMarketQuery(e.target.value)}
            />
          </label>
        </div>

        <div className="markets-cols" aria-hidden="true">
          <span>Token</span>
          <span>Price</span>
        </div>

        <ul className="market-rows">
          {filteredMarkets.map((item) => {
            const index = MARKETS.findIndex((m) => m.symbol === item.symbol);
            const rowLive = live[item.symbol];
            const rowPrice = rowLive?.current_price || item.fallbackPrice;
            const rowChange = rowLive?.price_change_24h ?? 0;

            return (
              <li key={item.pair}>
                <button
                  type="button"
                  className={`market-row ${index === selected ? "active" : ""}`}
                  onClick={() => {
                    setSelectedMarket(index);
                    setMobileView("chart");
                  }}
                >
                  <div className="mr-token">
                    <b>{item.symbol}</b>
                    <small>{item.name}</small>
                  </div>
                  <div className="mr-price">
                    <b>{formatPrice(rowPrice, item.symbol)}</b>
                    <small className={rowChange >= 0 ? "up" : "down"}>
                      {rowChange >= 0 ? "+" : ""}
                      {rowChange.toFixed(2)}%
                    </small>
                  </div>
                  <div className="flow" aria-hidden="true">
                    <div className="flow-buy" style={{ width: `${item.buyShare}%` }} />
                    <div className="flow-mid" />
                  </div>
                </button>
              </li>
            );
          })}
        </ul>

        <p className="markets-note">
          Bar: share of the last hour’s flow that was buys. Middle line is 50%.
        </p>
      </section>

      <main className="tm-center">
        <div className="mh">
          <div className="mh-id">
            <div>
              <h1>{market.symbol}</h1>
              <p>{market.name}</p>
            </div>
            <div className="mh-price">
              <b>{formatPrice(visiblePrice, market.symbol)}</b>
              <span className={priceChange >= 0 ? "up" : "down"}>
                {priceChange >= 0 ? "+" : ""}
                {priceChange.toFixed(2)}% (24h)
              </span>
              <span className="mh-src">Jupiter Price v3 · Updated {updateAge}s ago</span>
            </div>
          </div>

          <dl className="mh-stats">
            <div>
              <dt>24h high</dt>
              <dd>{formatPrice(liveToken?.high_24h ?? chartHigh, market.symbol)}</dd>
            </div>
            <div>
              <dt>24h low</dt>
              <dd>{formatPrice(liveToken?.low_24h ?? chartLow, market.symbol)}</dd>
            </div>
            <div>
              <dt>Pool depth</dt>
              <dd>{market.depth}</dd>
            </div>
            <div>
              <dt>Est. impact</dt>
              <dd>{priceImpact}</dd>
            </div>
            <div>
              <dt>Lightyear fee</dt>
              <dd>0% beta</dd>
            </div>
          </dl>
        </div>

        <section className="panel chart" aria-label="Price chart">
          <div className="chart-bar">
            <div className="tfs" role="group" aria-label="Timeframe">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  className={timeframe === tf ? "on" : ""}
                  aria-pressed={timeframe === tf}
                  onClick={() => setTimeframe(tf)}
                >
                  {tf}
                </button>
              ))}
            </div>

            <div className="chart-src">
              <span>{timeframeMeta[timeframe].label} candles</span>
              <button
                type="button"
                className="tool-btn icon"
                aria-label="Refresh prices"
                onClick={syncLivePrices}
              >
                <RefreshCw size={13} />
              </button>
            </div>
          </div>

          <div className="chart-box">
            <div ref={chartContainerRef} className="chart-canvas" />
            {chartPoints.length === 0 && (
              <div className="chart-overlay">
                {historyUnavailable
                  ? "Historical candles unavailable — awaiting live feed"
                  : "Loading market candles…"}
              </div>
            )}
          </div>
        </section>

        <div className="quick-trade">
          <button
            type="button"
            className="qb"
            onClick={() => {
              setSide("BUY");
              setMobileView("trade");
            }}
          >
            Buy {trade.output.symbol}
          </button>
          <button
            type="button"
            className="qs"
            onClick={() => {
              setSide("SELL");
              setMobileView("trade");
            }}
          >
            Sell {trade.input.symbol}
          </button>
        </div>

        <section className="panel activity" aria-label="Your activity">
          <div className="panel-head">
            <div className="tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activityTab === "orders"}
                className={activityTab === "orders" ? "on" : ""}
                onClick={() => setActivityTab("orders")}
              >
                Orders
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activityTab === "tds"}
                className={activityTab === "tds" ? "on" : ""}
                onClick={() => setActivityTab("tds")}
              >
                1% TDS Ledger
              </button>
            </div>
            <Link href="/terminal/history" className="text-btn">
              Full receipts →
            </Link>
          </div>

          {!authenticated ? (
            <div className="empty">
              <p>Connect your Solana wallet to view verified orders and 1% TDS receipts.</p>
              <button type="button" className="primary compact" onClick={login}>
                Connect Wallet
              </button>
            </div>
          ) : activity.length === 0 ? (
            <div className="empty">
              <p>No swaps recorded for this wallet yet.</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="orders">
                <thead>
                  <tr>
                    <th>Swap</th>
                    <th>Amount paid</th>
                    <th>{activityTab === "tds" ? "1% TDS" : "Status"}</th>
                    <th>Receipt</th>
                  </tr>
                </thead>
                <tbody>
                  {activity.slice(0, 8).map((tx) => (
                    <tr key={tx.id}>
                      <td>
                        <strong>
                          {tx.input_token} → {tx.output_token}
                        </strong>
                      </td>
                      <td className="mono">
                        {tx.amount} {tx.input_token}
                      </td>
                      <td>
                        {activityTab === "tds" ? (
                          <span className="mono">
                            {tx.tds_deducted} {tx.output_token}
                          </span>
                        ) : (
                          <span
                            className={`chip ${
                              tx.status === "SUCCESS"
                                ? "confirmed"
                                : tx.status === "FAILED"
                                  ? "failed"
                                  : "submitted"
                            }`}
                          >
                            {tx.status}
                          </span>
                        )}
                      </td>
                      <td>
                        <a
                          href={`https://solscan.io/tx/${tx.tx_signature}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-btn"
                        >
                          Solscan
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      <section className="panel ticket" aria-label="Order ticket">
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
            BUY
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
            SELL
          </button>
        </div>

        <div className="slip">
          <span>Slippage tolerance</span>
          <div className="slip-opts">
            {SLIPPAGE_PRESETS.map((s) => (
              <button
                key={s}
                type="button"
                className={slippage === s ? "on" : ""}
                onClick={() => setSlippage(s)}
              >
                {s}%
              </button>
            ))}
          </div>
        </div>

        <div className="leg">
          <div className="leg-top">
            <span>You pay</span>
            {authenticated && payBalanceRaw !== null ? (
              <div className="bal-row mono">
                <span>
                  Bal: {formatUnits(payBalanceRaw, trade.input.decimals, 4)} {trade.input.symbol}
                </span>
                <button
                  type="button"
                  className="bal-btn"
                  onClick={() => {
                    setAmount(halfAtomicUnits(payBalanceRaw, trade.input.decimals));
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
                      maxSpendableAmount(payBalanceRaw, trade.input.symbol, trade.input.decimals)
                    );
                    setShowReview(false);
                  }}
                >
                  Max
                </button>
              </div>
            ) : (
              <span>{trade.input.name}</span>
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
              aria-label="Order size"
            />
            <TokenPicker
              value={payToken}
              exclude={receiveToken.symbol}
              balances={balancesLoaded ? balances : undefined}
              onChange={(token) => {
                setPayToken(token);
                setQuoteData(null);
                setShowReview(false);
              }}
            />
          </div>
        </div>

        <button
          className="flip"
          type="button"
          onClick={flipTrade}
          aria-label="Swap input and output tokens"
        >
          <ArrowDownUp size={14} />
        </button>

        <div className="leg">
          <div className="leg-top">
            <span>You receive</span>
            <span>{trade.output.name}</span>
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
              {outputAmount}
            </div>
            <TokenPicker
              value={receiveToken}
              exclude={payToken.symbol}
              balances={balancesLoaded ? balances : undefined}
              onChange={(token) => {
                setReceiveToken(token);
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
            <dt>
              Route ({routeCount || 2} venue{(routeCount || 2) === 1 ? "" : "s"})
            </dt>
            <dd className="route">
              {(quoteData?.routePlan?.slice(0, 3) ?? []).map(
                (item, index) => (
                  <span key={`${item?.swapInfo?.label ?? "venue"}-${index}`}>
                    {item?.swapInfo?.label ?? `Venue ${index + 1}`} {item?.percent ?? 100}%
                  </span>
                )
              )}
              {!quoteData && (
                <span>{quoteLoading ? "Fetching live route…" : "Enter amount for quote"}</span>
              )}
            </dd>
          </div>
          <div>
            <dt>Price impact</dt>
            <dd>{priceImpact}</dd>
          </div>
          <div>
            <dt>Minimum received</dt>
            <dd>{minimumReceived === "—" ? "—" : `${minimumReceived} ${trade.output.symbol}`}</dd>
          </div>
          <div>
            <dt>1% TDS estimate (info)</dt>
            <dd>
              {quoteData
                ? `${formatUnits(quoteData.tdsEstimate.tdsDeducted, trade.output.decimals)} ${
                    trade.output.symbol
                  }`
                : "Shown on quote"}
            </dd>
          </div>
          <div>
            <dt>Lightyear fee</dt>
            <dd>0% beta</dd>
          </div>
          {quoteData?.contextSlot && (
            <div>
              <dt>Quote source</dt>
              <dd className="mono">Slot #{quoteData.contextSlot.toLocaleString("en-US")}</dd>
            </div>
          )}
        </dl>

        <button
          className="primary"
          type="button"
          onClick={() => {
            if (insufficientBalance) return;
            if (quoteData) {
              setShowReview(true);
            } else {
              void fetchQuote();
            }
          }}
          disabled={quoteLoading || executionLoading || insufficientBalance}
        >
          {insufficientBalance
            ? `Insufficient ${trade.input.symbol} balance`
            : quoteLoading
              ? "Fetching live route…"
              : executionLoading
                ? "Awaiting signature…"
                : "Review Execution"}
        </button>

        {status && <p className="ticket-msg">{status}</p>}

        {error && (
          <div className="ticket-err" role="alert">
            <AlertCircle size={15} />
            <div style={{ flex: 1 }}>
              <div>{error}</div>
              {quoteExpired && (
                <button
                  type="button"
                  className="text-btn"
                  style={{ marginTop: 4, textDecoration: "underline" }}
                  onClick={() => {
                    setQuoteExpired(false);
                    setError("");
                    setQuoteNonce((n) => n + 1);
                  }}
                >
                  Refresh quote
                </button>
              )}
            </div>
            <button type="button" onClick={() => setError("")} aria-label="Dismiss error">
              <X size={14} />
            </button>
          </div>
        )}

        <p className="ticket-foot">
          {authenticated && wallet?.address
            ? `Connected: ${wallet.address.slice(0, 6)}…${wallet.address.slice(-4)}`
            : "Non-custodial: every swap is reviewed and signed in your wallet."}
        </p>
      </section>

      <nav className="tm-nav" aria-label="Terminal sections">
        <button
          type="button"
          aria-current={mobileView === "markets" ? "page" : undefined}
          onClick={() => setMobileView("markets")}
        >
          <List size={18} />
          Markets
        </button>
        <button
          type="button"
          aria-current={mobileView === "chart" ? "page" : undefined}
          onClick={() => setMobileView("chart")}
        >
          <CandlestickChart size={18} />
          Chart
        </button>
        <button
          type="button"
          aria-current={mobileView === "trade" ? "page" : undefined}
          onClick={() => setMobileView("trade")}
        >
          <Repeat size={18} />
          Trade
        </button>
        <button
          type="button"
          aria-current={mobileView === "activity" ? "page" : undefined}
          onClick={() => setMobileView("activity")}
        >
          <ActivityIcon size={18} />
          Activity
        </button>
      </nav>

      {notification && signature && (
        <div className="toast">
          <div className="toast-top">
            <span>
              {notification === "confirmed"
                ? "Transaction confirmed"
                : notification === "failed"
                  ? "Transaction failed"
                  : "Transaction submitted"}
            </span>
            <button type="button" onClick={() => setNotification("")} aria-label="Close toast">
              <X size={14} />
            </button>
          </div>
          <p className="toast-msg">
            {notification === "confirmed"
              ? "Confirmed on Solana and logged in Receipts."
              : notification === "failed"
                ? "Solana reported that this swap failed."
                : "Broadcast to Solana. Waiting for confirmation."}
          </p>
          <div className="toast-sig mono">
            {signature.slice(0, 10)}…{signature.slice(-10)}
          </div>
          <div className="toast-actions">
            <a href={`https://solscan.io/tx/${signature}`} target="_blank" rel="noreferrer">
              Open Solscan <ExternalLink size={11} style={{ verticalAlign: "middle" }} />
            </a>
            <Link href="/terminal/history">View Receipts →</Link>
          </div>
        </div>
      )}

      {showReview && quoteData && (
        <div className="modal-backdrop" onClick={() => !executionLoading && setShowReview(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h2>
                Review {trade.input.symbol} → {trade.output.symbol}
              </h2>
              <button
                type="button"
                onClick={() => !executionLoading && setShowReview(false)}
                aria-label="Close review modal"
              >
                <X size={18} />
              </button>
            </div>
            <div className="pair">
              <div>
                <span>You pay</span>
                <b>
                  {amount} {trade.input.symbol}
                </b>
              </div>
              <div>
                <span>You receive (est. gross)</span>
                <b>
                  {formatUnits(quoteData.outAmount, trade.output.decimals)}{" "}
                  {trade.output.symbol}
                </b>
              </div>
              <div>
                <span>Minimum received ({slippage}% slippage)</span>
                <b>
                  {minimumReceived} {trade.output.symbol}
                </b>
              </div>
            </div>
            <p className="ticket-msg">
              {routeSummaryText ? `Route: ${routeSummaryText}. ` : ""}
              {quoteData.contextSlot ? `Solana slot #${quoteData.contextSlot.toLocaleString("en-US")}. ` : ""}
              Price impact: {priceImpact}. Network fee paid in SOL (~0.000005–0.001 SOL).
              Informational 1% TDS estimate:{" "}
              {formatUnits(quoteData.tdsEstimate.tdsDeducted, trade.output.decimals)}{" "}
              {trade.output.symbol} (not withheld on-chain).
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="secondary"
                disabled={executionLoading}
                onClick={() => setShowReview(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary"
                disabled={executionLoading || insufficientBalance}
                onClick={executeSwap}
              >
                {executionLoading
                  ? "Signing…"
                  : insufficientBalance
                    ? `Insufficient ${trade.input.symbol}`
                    : authenticated
                      ? "Confirm & Sign in Wallet"
                      : "Connect Wallet"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function TerminalPage() {
  return (
    <Suspense
      fallback={
        <div
          style={{
            minHeight: "100vh",
            background: "#eceeeb",
            color: "#0b0c0e",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontFamily: "var(--font-mono), monospace",
            fontSize: 12,
          }}
        >
          LOADING TERMINAL…
        </div>
      }
    >
      <TerminalContent />
    </Suspense>
  );
}
