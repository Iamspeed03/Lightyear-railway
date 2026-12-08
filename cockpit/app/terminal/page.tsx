"use client";

import Link from "next/link";
import { AlertCircle, ArrowDownUp, ArrowUpRight, Check, ChevronDown, ExternalLink, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CandlestickSeries, CrosshairMode, createChart, type IChartApi, type ISeriesApi } from "lightweight-charts";
import { usePrivy } from "@privy-io/react-auth";
import { useSignAndSendTransaction, useWallets } from "@privy-io/react-auth/solana";

type Token = {
  symbol: string;
  name: string;
  mint: string;
  decimals: number;
};

type Market = {
  pair: string;
  symbol: string;
  name: string;
  signal: string;
  depth: string;
  slip: string;
  strength: number;
  fallbackPrice: number;
  inputMint: string;
  outputMint: string;
  marketDecimals: number;
};

type QuoteResponse = {
  route_data: any;
  compliance: {
    gross_output: string;
    tds_deducted: string;
    net_output: string;
    tax_rate: string;
  };
};

type ActivityTx = {
  id: number;
  tx_signature: string;
  input_token: string;
  output_token: string;
  amount: string;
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

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SOL_MINT = "So11111111111111111111111111111111111111112";
const JUP_MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const ETH_MINT = "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs";
const WBTC_MINT = "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh";

const TOKENS: Token[] = [
  { symbol: "USDC", name: "USD Coin", mint: USDC_MINT, decimals: 6 },
  { symbol: "SOL", name: "Solana", mint: SOL_MINT, decimals: 9 },
  { symbol: "JUP", name: "Jupiter", mint: JUP_MINT, decimals: 6 },
  { symbol: "ETH", name: "Wrapped Ether", mint: ETH_MINT, decimals: 8 },
  { symbol: "WBTC", name: "Wrapped Bitcoin", mint: WBTC_MINT, decimals: 8 },
];

const MARKETS: Market[] = [
  {
    pair: "ETH / USDC",
    symbol: "ETH",
    name: "Ethereum",
    signal: "Liquidity expansion",
    depth: "$18.4M",
    slip: "0.07%",
    strength: 78,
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
    strength: 66,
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
    strength: 59,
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
    strength: 71,
    fallbackPrice: 116208,
    inputMint: USDC_MINT,
    outputMint: WBTC_MINT,
    marketDecimals: 8,
  },
];

const TIMEFRAMES = ["1H", "4H", "1D", "1W"] as const;
const ENGINE_URL = process.env.NEXT_PUBLIC_ENGINE_URL || "http://localhost:8080";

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

function formatPrice(value: number, symbol: string) {
  if (!Number.isFinite(value)) return "—";
  const digits = symbol === "JUP" ? 4 : value >= 1000 ? 2 : 2;
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

function formatUnits(raw: string, decimals: number, max = 6) {
  try {
    const value = BigInt(raw || "0");
    const base = 10n ** BigInt(decimals);
    const whole = value / base;
    const fraction = value % base;
    if (fraction === 0n) return whole.toLocaleString("en-US");
    const fractionString = fraction.toString().padStart(decimals, "0").replace(/0+$/, "").slice(0, max);
    return `${whole.toLocaleString("en-US")}.${fractionString}`;
  } catch {
    return "—";
  }
}

function toBase58(bytes: Uint8Array) {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros += 1;
  let digits = [0];
  for (const byte of bytes) {
    let carry = byte;
    for (let i = 0; i < digits.length; i += 1) {
      const value = digits[i] * 256 + carry;
      digits[i] = value % 58;
      carry = Math.floor(value / 58);
    }
    while (carry) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  return "1".repeat(zeros) + digits.reverse().map((d) => alphabet[d]).join("");
}

function prettifyError(message: string) {
  const clean = message.replace(/^Error:\s*/i, "").trim();
  try {
    const parsed = JSON.parse(clean);
    const value = parsed?.error ?? parsed?.message ?? parsed?.detail ?? parsed;
    if (typeof value === "string") return value.replace(/^Error:\s*/i, "").trim();
  } catch {
    // The backend may return plain text rather than JSON.
  }
  return clean || "Something went wrong while preparing the transaction.";
}

const candleIntervalMs: Record<(typeof TIMEFRAMES)[number], number> = {
  "1H": 60 * 1000,
  "4H": 5 * 60 * 1000,
  "1D": 15 * 60 * 1000,
  "1W": 60 * 60 * 1000,
};

function TokenPicker({
  value,
  onChange,
  exclude,
}: {
  value: Token;
  onChange: (token: Token) => void;
  exclude?: string;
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
    <div
      className="token-picker"
      ref={ref}
      style={{ position: "relative", zIndex: 120, flex: "0 0 auto" }}
    >
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        style={{
          appearance: "none",
          WebkitAppearance: "none",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 5,
          minWidth: 68,
          height: 34,
          padding: "0 9px",
          border: "1px solid rgba(143,182,200,.24)",
          borderRadius: 4,
          background: "#151d23",
          color: "#e6ebef",
          cursor: "pointer",
          font: "500 13px var(--font-geist-mono), monospace",
          lineHeight: 1,
          outline: "none",
          boxShadow: open ? "0 0 0 1px rgba(143,182,200,.10)" : "inset 0 1px 0 rgba(230,235,239,.02)",
        }}
      >
        <span>{value.symbol}</span>
        <ChevronDown size={12} strokeWidth={1.7} style={{ transform: open ? "rotate(180deg)" : "none", color: "#a8b5bd" }} />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Select token"
          style={{
            position: "absolute",
            right: 0,
            top: "calc(100% + 6px)",
            width: 215,
            padding: 4,
            border: "1px solid rgba(143,182,200,.22)",
            borderRadius: 5,
            background: "#0f161b",
            boxShadow: "0 18px 45px rgba(0,0,0,.62)",
            color: "#e6ebef",
            zIndex: 9999,
            boxSizing: "border-box",
          }}
        >
          {visibleTokens.map((token) => {
            const selectedToken = token.symbol === value.symbol;
            return (
              <button
                type="button"
                role="option"
                aria-selected={selectedToken}
                key={token.symbol}
                onClick={() => {
                  onChange(token);
                  setOpen(false);
                }}
                style={{
                  appearance: "none",
                  WebkitAppearance: "none",
                  width: "100%",
                  minHeight: 40,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  border: 0,
                  borderRadius: 3,
                  background: selectedToken ? "#18232a" : "transparent",
                  color: "#e6ebef",
                  padding: "8px 9px",
                  margin: 0,
                  cursor: "pointer",
                  textAlign: "left",
                  boxSizing: "border-box",
                }}
                onMouseEnter={(event) => {
                  if (!selectedToken) event.currentTarget.style.background = "#151f25";
                }}
                onMouseLeave={(event) => {
                  event.currentTarget.style.background = selectedToken ? "#18232a" : "transparent";
                }}
              >
                <span style={{ display: "flex", alignItems: "baseline", gap: 9, minWidth: 0 }}>
                  <strong style={{ color: "#e6ebef", font: "600 11px var(--font-geist-mono), monospace" }}>{token.symbol}</strong>
                  <small style={{ color: "#86949d", font: "500 9px var(--font-geist-mono), monospace", whiteSpace: "nowrap" }}>{token.name}</small>
                </span>
                {selectedToken && <Check size={13} strokeWidth={1.8} style={{ color: "#8fb6c8", flex: "0 0 auto" }} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function TerminalPage() {
  const [selected, setSelected] = useState(0);
  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [payToken, setPayToken] = useState(TOKENS[0]);
  const [receiveToken, setReceiveToken] = useState(TOKENS[1]);
  const [amount, setAmount] = useState("2500000");
  const [timeframe, setTimeframe] = useState<(typeof TIMEFRAMES)[number]>("4H");
  const [live, setLive] = useState<Record<string, LiveToken>>({});
  const liveRef = useRef<Record<string, LiveToken>>({});
  const [history, setHistory] = useState<CandlePoint[]>([]);
  const [nowTick, setNowTick] = useState(Date.now());
  const [quoteData, setQuoteData] = useState<QuoteResponse | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [executionLoading, setExecutionLoading] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [notification, setNotification] = useState<"submitted" | "confirmed" | "failed" | "">("");
  const [signature, setSignature] = useState("");
  const [showReview, setShowReview] = useState(false);
  const [showActivity, setShowActivity] = useState(false);
  const [activity, setActivity] = useState<ActivityTx[]>([]);
  const [lastPriceUpdate, setLastPriceUpdate] = useState<number>(Date.now());
  const chartFitKeyRef = useRef("");
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);

  const { authenticated, login, logout, user } = usePrivy();
  const { wallets } = useWallets();
  const { signAndSendTransaction } = useSignAndSendTransaction();
  const wallet = wallets[0];
  const market = MARKETS[selected];
  const liveToken = live[market.symbol];

  const trade = useMemo(() => ({
    input: payToken,
    output: receiveToken,
  }), [payToken, receiveToken]);

  const chartPoints = useMemo(() => {
    const windowStart = Date.now() - timeframeMeta[timeframe].durationMs;
    return history.filter((point) => point.time >= windowStart && point.time <= Date.now());
  }, [history, timeframe]);
  const visiblePrice = liveToken?.current_price || market.fallbackPrice;
  const chartLow = chartPoints.length ? Math.min(...chartPoints.map((point) => point.low)) : visiblePrice;
  const chartHigh = chartPoints.length ? Math.max(...chartPoints.map((point) => point.high)) : visiblePrice;
  const priceChange = liveToken?.price_change_24h ?? 0;
  const routeCount = quoteData?.route_data?.routePlan?.length ?? 0;
  const priceImpact = quoteData?.route_data?.priceImpactPct ? `${quoteData.route_data.priceImpactPct}%` : market.slip;

  const tokenUsdPrice = useCallback((token: Token) => {
    if (token.symbol === "USDC") return 1;
    const price = live[token.symbol]?.current_price;
    return Number.isFinite(price) && price > 0 ? price : null;
  }, [live]);

  const estimatedOutput = useMemo(() => {
    const numericAmount = Number(amount.replace(/,/g, ""));
    const inputPrice = tokenUsdPrice(trade.input);
    const outputPrice = tokenUsdPrice(trade.output);

    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || !inputPrice || !outputPrice) return "—";

    const result = (numericAmount * inputPrice) / outputPrice;
    if (!Number.isFinite(result) || result <= 0) return "—";

    const digits = trade.output.symbol === "JUP" ? 4 : result >= 1000 ? 2 : 6;
    return result.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: digits });
  }, [amount, tokenUsdPrice, trade.input, trade.output]);

  const outputAmount = quoteData
    ? formatUnits(quoteData.compliance.net_output, trade.output.decimals)
    : estimatedOutput;

  const minimumReceived = quoteData
    ? formatUnits(quoteData.route_data.otherAmountThreshold, trade.output.decimals)
    : "—";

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
      const res = await fetch(`/api/tokens?symbols=${encodeURIComponent("ETH+SOL+JUP+WBTC")}`, {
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
        const symbol = String(item?.symbol ?? item?.ticker ?? '').replace(/@.*$/, '').toUpperCase();
        const currentPrice = Number(item?.current_price ?? item?.price ?? item?.last ?? item?.value);
        if (symbol && Number.isFinite(currentPrice) && currentPrice > 0) {
          next[symbol] = {
            symbol,
            current_price: currentPrice,
            price_change_24h: Number(item?.price_change_24h ?? item?.change_24h ?? item?.daily_change_percentage ?? item?.change) || 0,
            high_24h: Number(item?.high_24h ?? item?.highest ?? item?.high) || 0,
            low_24h: Number(item?.low_24h ?? item?.lowest ?? item?.low) || 0,
          };
        }
      }

      if (Object.keys(next).length === 0) {
        console.warn('TOKEN PRICES: no usable rows returned', data);
        return false;
      }

      console.log('TOKEN PRICES', next);
      setLive(next);
      setLastPriceUpdate(Date.now());
      return true;
    } catch {
      // keep the last successful values
      return false;
    }
  }, []);

  const loadActivity = useCallback(async () => {
    if (!wallet?.address) return [] as ActivityTx[];
    try {
      const res = await fetch(`${ENGINE_URL}/api/transactions?wallet=${encodeURIComponent(wallet.address)}`, { cache: "no-store" });
      if (!res.ok) return [] as ActivityTx[];
      const rows = await res.json();
      const list = Array.isArray(rows) ? rows as ActivityTx[] : [];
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
      body: JSON.stringify({ privy_id: user.id, solana_wallet: wallet.address, kyc_verified: false }),
    });
    if (!res.ok) throw new Error(await res.text());
  }, [authenticated, user?.id, wallet?.address]);

  const waitForConfirmation = useCallback(async (sig: string) => {
    for (let i = 0; i < 30; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const rows = await loadActivity();
      const tx = rows.find((item) => item.tx_signature === sig);
      if (tx?.status === "SUCCESS") return "SUCCESS";
      if (tx?.status === "FAILED") return "FAILED";
    }
    return "PENDING";
  }, [loadActivity]);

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

  // The chart is driven directly from the normalized live price state. This keeps
  // polling and chart state separate and prevents a stale market closure from
  // writing samples for the wrong asset after a market switch.
  useEffect(() => {
    let cancelled = false;

    const loadHistoricalPrices = async () => {
      try {
        const res = await fetch(`/api/market/history?symbol=${encodeURIComponent(market.symbol)}&timeframe=${timeframe}`, {
          cache: "no-store",
          headers: { "Cache-Control": "no-cache" },
        });
        if (!res.ok) throw new Error(await res.text());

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
              .filter((point: CandlePoint) =>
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
              points.push({ time: bucket, open: current, high: current, low: current, close: current });
            }
          }
          setHistory(points);
        }
      } catch (error) {
        console.error(`Failed to load ${market.symbol} historical data:`, error);
        if (!cancelled) setHistory([]);
      }
    };

    loadHistoricalPrices();
    return () => { cancelled = true; };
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
        return [...prev.slice(0, -1), updated].filter((point) => point.time >= cutoff).slice(-20000);
      }

      return [...prev, {
        time: bucket,
        open: current,
        high: current,
        low: current,
        close: current,
      }].filter((point) => point.time >= cutoff).slice(-20000);
    });
  }, [live, market.symbol, timeframe]);

  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      width: container.clientWidth,
      height: container.clientHeight,
      layout: {
        background: { color: "#0f151a" },
        textColor: "#5f6d77",
        fontFamily: "var(--font-geist-mono), monospace",
        fontSize: 9,
      },
      grid: {
        vertLines: { color: "rgba(230,235,239,.035)" },
        horzLines: { color: "rgba(230,235,239,.055)" },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "rgba(143,182,200,.28)", width: 1, style: 2, labelBackgroundColor: "#18242b" },
        horzLine: { color: "rgba(143,182,200,.28)", width: 1, style: 2, labelBackgroundColor: "#18242b" },
      },
      rightPriceScale: {
        borderColor: "rgba(230,235,239,.08)",
        scaleMargins: { top: 0.08, bottom: 0.08 },
      },
      timeScale: {
        borderColor: "rgba(230,235,239,.08)",
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 3,
        barSpacing: 7,
        minBarSpacing: 2,
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: true },
    });

    const precision = market.symbol === "JUP" ? 4 : 2;
    const minMove = market.symbol === "JUP" ? 0.0001 : 0.01;
    const series = chart.addSeries(CandlestickSeries, {
      upColor: "#22c55e",
      downColor: "#ef4444",
      borderUpColor: "#22c55e",
      borderDownColor: "#ef4444",
      wickUpColor: "#22c55e",
      wickDownColor: "#ef4444",
      priceFormat: { type: "price", precision, minMove },
    });

    chartRef.current = chart;
    candleSeriesRef.current = series;
    chartFitKeyRef.current = "";

    const resize = () => {
      if (!chartContainerRef.current || !chartRef.current) return;
      chartRef.current.applyOptions({ width: chartContainerRef.current.clientWidth, height: chartContainerRef.current.clientHeight });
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
    if (!authenticated || !wallet?.address || !user?.id) return;
    ensureUser().catch((err) => setError(prettifyError(err instanceof Error ? `Wallet sync failed: ${err.message}` : "Wallet sync failed.")));
    loadActivity();
  }, [authenticated, wallet?.address, user?.id, ensureUser, loadActivity]);

  const fetchQuote = useCallback(async () => {
    const numericAmount = Number(amount.replace(/,/g, ""));
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError("Enter a valid order size.");
      return false;
    }
    if (trade.input.symbol === trade.output.symbol) {
      setError("Choose two different tokens.");
      return false;
    }

    setQuoteLoading(true);
    setError("");
    setStatus("Finding the most efficient route…");
    try {
      const rawAmount = Math.round(numericAmount * 10 ** trade.input.decimals).toString();
      const res = await fetch(`${ENGINE_URL}/api/quote?inputMint=${encodeURIComponent(trade.input.mint)}&outputMint=${encodeURIComponent(trade.output.mint)}&amount=${rawAmount}`, { cache: "no-store" });
      if (!res.ok) throw new Error(await res.text());
      const data = await res.json() as QuoteResponse;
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
  }, [amount, trade]);

  const executeSwap = useCallback(async () => {
    if (!wallet?.address) {
      await login();
      return;
    }
    if (!quoteData) {
      await fetchQuote();
      return;
    }

    setExecutionLoading(true);
    setError("");
    setStatus("Preparing transaction…");
    setNotification("");

    try {
      await ensureUser();
      const swapRes = await fetch(`${ENGINE_URL}/api/swap`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userPublicKey: wallet.address, quoteResponse: quoteData.route_data }),
      });
      if (!swapRes.ok) throw new Error(await swapRes.text());
      const swapData = await swapRes.json();
      if (!swapData.swapTransaction) throw new Error("No signable transaction returned by the engine.");

      setStatus("Awaiting wallet approval…");
      const binary = atob(swapData.swapTransaction);
      const txBytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
      const result = await signAndSendTransaction({ transaction: txBytes, wallet, chain: "solana:mainnet" });
      const sig = toBase58(result.signature);
      setSignature(sig);
      setNotification("submitted");
      setStatus("Transaction broadcast. Waiting for Solana confirmation…");

      const numericAmount = Number(amount.replace(/,/g, ""));
      const rawAmount = Math.round(numericAmount * 10 ** trade.input.decimals).toString();
      const recordRes = await fetch(`${ENGINE_URL}/api/transactions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tx_signature: sig,
          user_wallet: wallet.address,
          input_token: trade.input.symbol,
          output_token: trade.output.symbol,
          amount: rawAmount,
          tds_deducted: quoteData.compliance.tds_deducted,
        }),
      });
      if (!recordRes.ok) throw new Error(`Transaction was sent, but could not be recorded: ${await recordRes.text()}`);

      setShowReview(false);
      setQuoteData(null);
      const confirmation = await waitForConfirmation(sig);
      if (confirmation === "SUCCESS") {
        setNotification("confirmed");
        setStatus("Transaction confirmed on Solana.");
        await loadActivity();
      } else if (confirmation === "FAILED") {
        setNotification("failed");
        setStatus("Solana reported the transaction as failed.");
      } else {
        setStatus("Submitted. Confirmation is still pending.");
        await loadActivity();
      }
    } catch (err) {
      setNotification(err instanceof Error && signature ? "failed" : "");
      setError(prettifyError(err instanceof Error ? err.message : "Transaction failed."));
      setStatus("");
    } finally {
      setExecutionLoading(false);
    }
  }, [amount, ensureUser, fetchQuote, loadActivity, login, quoteData, signAndSendTransaction, trade, waitForConfirmation, wallet, signature]);

  const flipTrade = () => {
    setPayToken(receiveToken);
    setReceiveToken(payToken);
    setQuoteData(null);
    setShowReview(false);
  };

  return (
    <main className="ly-terminal">
      <style jsx>{`
        .ly-terminal{--bg:#0c1014;--surface:#11171c;--surface2:#151d23;--text:#e6ebef;--muted:#8a97a1;--dim:#5f6d77;--line:rgba(230,235,239,.09);--line2:rgba(143,182,200,.22);--ice:#8fb6c8;--ice2:#b8d0dc;min-height:100vh;background:var(--bg);color:var(--text);font-family:var(--font-geist),system-ui,sans-serif}
        .ly-header{height:68px;border-bottom:1px solid var(--line);display:grid;grid-template-columns:1fr auto 1fr;align-items:center;padding:0 28px;background:rgba(12,16,20,.96);position:sticky;top:0;z-index:30}
        .ly-header-left{display:flex;align-items:center;gap:14px}
        .ly-brand{display:inline-flex;align-items:center;gap:10px;color:var(--text);text-decoration:none}
        .ly-brand-mark{width:22px;height:18px;display:block;position:relative}
        .ly-brand-mark span{position:absolute;width:12px;height:6px;background:var(--text);border-radius:2px;transform:rotate(-38deg);transform-origin:center}
        .ly-brand-mark span:nth-child(1){left:0;top:8px}.ly-brand-mark span:nth-child(2){left:7px;top:4px}.ly-brand-mark span:nth-child(3){left:14px;top:0}
        .ly-wallet-ready{display:flex;align-items:center;gap:6px;color:var(--ice);font:500 8px var(--font-geist-mono),monospace;letter-spacing:.08em;text-transform:uppercase}
        .ly-wallet-ready i{width:5px;height:5px;border-radius:50%;background:var(--ice);box-shadow:0 0 10px rgba(143,182,200,.5)}
        .ly-nav{display:flex;gap:32px;align-items:center;font:500 10px var(--font-geist-mono),monospace;color:var(--dim);text-transform:uppercase}
        .ly-nav button{border:0;background:none;color:inherit;font:inherit;cursor:pointer;padding:0}.ly-nav button:hover,.ly-nav .active{color:var(--text)}
        .ly-right{justify-self:end;display:flex;align-items:center;gap:9px}.ly-network{padding:8px 10px;border:1px solid var(--line);color:var(--muted);font:500 9px var(--font-geist-mono),monospace;letter-spacing:.05em}.ly-wallet{height:34px;border:1px solid var(--line2);border-radius:4px;background:transparent;color:var(--text);padding:0 12px;cursor:pointer;font:500 10px var(--font-geist-mono),monospace}.ly-wallet:hover{border-color:var(--ice);background:rgba(143,182,200,.05)}
        .ly-workspace{width:min(1540px,100%);height:calc(100vh - 68px);margin:0 auto;display:grid;grid-template-columns:22% minmax(0,56%) 22%;padding:12px 14px 14px}.ly-feed{border-right:1px solid var(--line);padding:18px 14px}.ly-center{min-width:0;background:#0f151a;border:1px solid rgba(230,235,239,.045);border-radius:3px;padding:18px 22px;position:relative;overflow:hidden}.ly-execution{border-left:1px solid var(--line);padding:12px 14px;overflow:visible;position:relative;z-index:5}
        .ly-kicker{margin:4px 2px 12px;color:var(--dim);font:500 9px var(--font-geist-mono),monospace;letter-spacing:.15em;text-transform:uppercase}.ly-feed-status{display:flex;justify-content:space-between;align-items:center;margin-bottom:9px;color:var(--dim);font:500 8px var(--font-geist-mono),monospace;text-transform:uppercase}.ly-feed-status strong{color:var(--ice);font-weight:500}
        .ly-opportunity{appearance:none;width:100%;padding:14px 7px;border:0;border-bottom:1px solid rgba(230,235,239,.055);background:transparent;color:inherit;text-align:left;cursor:pointer;transition:background .16s ease}.ly-opportunity:hover{background:rgba(143,182,200,.025)}.ly-opportunity.active{background:rgba(143,182,200,.06);box-shadow:inset 2px 0 0 var(--ice)}.ly-opportunity-head{display:flex;justify-content:space-between;gap:15px}.ly-pair{font-size:12px;font-weight:500}.ly-signal{margin-top:5px;color:var(--dim);font-size:9px}.ly-metrics{text-align:right;font:500 9px var(--font-geist-mono),monospace}.ly-depth{display:block;color:#c3cdd4}.ly-slip{display:block;color:var(--ice);margin-top:5px}.ly-strength{height:2px;background:#232d34;margin-top:10px}.ly-strength span{display:block;height:100%;background:linear-gradient(90deg,var(--ice),rgba(143,182,200,.08))}
        .ly-market-head{display:flex;align-items:flex-start;justify-content:space-between;gap:20px}.ly-market-pair{color:var(--muted);font:500 10px var(--font-geist-mono),monospace;letter-spacing:.03em}.ly-market-price{margin-top:7px;font-size:33px;line-height:1;letter-spacing:-.05em}.ly-market-price small{margin-left:10px;color:var(--ice);font:500 10px var(--font-geist-mono),monospace;vertical-align:middle}.ly-market-actions{display:flex;align-items:center;gap:7px}.ly-live{display:flex;align-items:center;gap:6px;color:var(--ice);font:500 8px var(--font-geist-mono),monospace;text-transform:uppercase}.ly-live i{width:5px;height:5px;border-radius:50%;background:var(--ice);box-shadow:0 0 12px rgba(143,182,200,.45)}.ly-icon-button{width:31px;height:31px;border:1px solid var(--line);background:transparent;color:var(--muted);display:grid;place-items:center;cursor:pointer;border-radius:3px}.ly-icon-button:hover{color:var(--ice);border-color:var(--line2)}
        .ly-chart-meta{display:flex;justify-content:space-between;align-items:center;margin-top:16px;padding:7px 0;border-top:1px solid rgba(230,235,239,.04);border-bottom:1px solid rgba(230,235,239,.04);color:var(--dim);font:500 8px var(--font-geist-mono),monospace;text-transform:uppercase;letter-spacing:.07em}.ly-chart-meta strong{color:var(--muted);font-weight:500}.ly-timeframes{display:flex;gap:3px}.ly-timeframes button{border:0;background:transparent;color:var(--dim);font:500 8px var(--font-geist-mono),monospace;padding:5px 7px;cursor:pointer}.ly-timeframes button:hover{color:var(--ice)}.ly-timeframes button.active{color:var(--text);background:rgba(143,182,200,.08);box-shadow:inset 0 -1px 0 var(--ice)}
        .ly-chart-shell{height:390px;position:relative;margin-top:4px;overflow:hidden;border-bottom:1px solid rgba(230,235,239,.04)}.ly-chart-canvas{position:absolute;inset:0}.ly-chart-loading{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:var(--dim);font:500 9px var(--font-geist-mono),monospace;letter-spacing:.08em;text-transform:uppercase;pointer-events:none}.ly-price-tag{position:absolute;right:5px;top:50%;transform:translateY(-50%);background:#11191f;border:1px solid rgba(143,182,200,.32);padding:5px 7px;color:var(--ice2);font:600 9px var(--font-geist-mono),monospace;border-radius:2px;pointer-events:none}.ly-x-labels{display:flex;justify-content:space-between;padding:7px 5px 0;color:#4f5c65;font:500 8px var(--font-geist-mono),monospace}.ly-chart-footer{display:flex;align-items:center;gap:25px;padding-top:12px;color:var(--dim);font:500 9px var(--font-geist-mono),monospace}.ly-chart-footer b{color:#bec9d0;font-weight:500}.ly-chart-footer .live-stat{color:var(--ice)}
        .ly-execution-head{display:flex;gap:20px;border-bottom:1px solid var(--line);padding:0 2px 12px}.ly-side{border:0;background:none;color:var(--dim);padding:0;cursor:pointer;font:500 10px var(--font-geist-mono),monospace;position:relative}.ly-side.active{color:var(--text)}.ly-side.active:after{content:"";position:absolute;left:0;right:0;bottom:-13px;height:1px;background:var(--ice)}
        .trade-card{margin-top:14px;border:1px solid rgba(230,235,239,.08);background:linear-gradient(180deg,rgba(143,182,200,.028),rgba(143,182,200,.012));border-radius:6px;padding:12px 13px;transition:border-color .16s ease,background .16s ease}.trade-card.small{margin-top:7px}.trade-card:focus-within{border-color:rgba(143,182,200,.30);background:rgba(143,182,200,.045)}.trade-top{display:flex;justify-content:space-between;align-items:center}.trade-label{color:var(--dim);font:500 8px var(--font-geist-mono),monospace;text-transform:uppercase;letter-spacing:.08em}.trade-value{display:flex;justify-content:space-between;align-items:center;margin-top:7px;gap:9px}.trade-input{border:0;outline:0;background:transparent;color:var(--text);width:100%;font-size:22px;letter-spacing:-.04em}.trade-token-name{color:var(--ice);font:500 8px var(--font-geist-mono),monospace}
        .token-picker{position:relative;z-index:2000;display:block;flex:none}.token-picker-button{appearance:none !important;-webkit-appearance:none !important;-moz-appearance:none !important;display:inline-flex !important;align-items:center;justify-content:center;gap:6px;min-width:70px;height:34px;margin:0;padding:0 9px;border:1px solid rgba(143,182,200,.24) !important;border-radius:4px;background:#151d23 !important;background-color:#151d23 !important;color:#e6ebef !important;-webkit-tap-highlight-color:transparent;box-shadow:inset 0 1px 0 rgba(230,235,239,.02);cursor:pointer;font:500 13px var(--font-geist-mono),monospace;line-height:1;outline:none;color-scheme:dark;transition:border-color .16s ease,background .16s ease,box-shadow .16s ease}.token-picker-button:hover,.token-picker-button:focus-visible{border-color:rgba(143,182,200,.55) !important;background:#1b252c !important;background-color:#1b252c !important;box-shadow:0 0 0 1px rgba(143,182,200,.08),0 0 18px rgba(143,182,200,.06)}.picker-chevron{transition:transform .16s ease;color:#a8b5bd}.picker-chevron.open{transform:rotate(180deg)}.token-menu{position:absolute;right:0;top:calc(100% + 7px);width:215px;max-height:260px;overflow:auto;z-index:10000;border:1px solid rgba(143,182,200,.22) !important;background:#0f161b !important;background-color:#0f161b !important;border-radius:5px;padding:4px !important;box-shadow:0 18px 45px rgba(0,0,0,.62),0 0 0 1px rgba(230,235,239,.02);backdrop-filter:blur(10px);color:#e6ebef !important}.token-option{appearance:none !important;-webkit-appearance:none !important;-moz-appearance:none !important;display:flex !important;align-items:center;justify-content:space-between;width:100%;min-height:40px;border:0 !important;background:transparent !important;background-color:transparent !important;color:#e6ebef !important;padding:8px 9px !important;border-radius:3px !important;cursor:pointer;text-align:left;font:inherit;line-height:1.1;box-sizing:border-box}.token-option:hover,.token-option.selected{background:#18232a !important;background-color:#18232a !important}.token-option:focus-visible{outline:1px solid rgba(143,182,200,.46);outline-offset:-1px}.token-option-copy{display:flex;align-items:baseline;gap:8px;min-width:0}.token-option strong{font:600 11px var(--font-geist-mono),monospace;color:#e6ebef !important}.token-option small{color:#86949d !important;font:500 9px var(--font-geist-mono),monospace;white-space:nowrap}.token-option-check{color:var(--ice) !important;flex:none}
        .flip-button{width:27px;height:27px;border-radius:50%;border:1px solid var(--line2);background:#121a20;color:var(--ice);display:grid;place-items:center;cursor:pointer;margin:8px auto 0;position:relative;z-index:2}.flip-button:hover{border-color:var(--ice);background:rgba(143,182,200,.08)}
        .route-head,.exec-row{display:flex;justify-content:space-between;gap:15px;border-bottom:1px solid rgba(230,235,239,.055);padding:11px 2px;color:var(--dim);font:500 8px var(--font-geist-mono),monospace}.route-head b,.exec-row b{color:#c2cdd4;font-weight:500}.route-list{padding:5px 2px}.route-row{display:flex;justify-content:space-between;padding:6px 0;color:var(--muted);font:500 8px var(--font-geist-mono),monospace}.route-row b{color:#aec0ca;font-weight:500}
        .review-button{width:100%;height:44px;margin-top:12px;border:1px solid rgba(143,182,200,.34);background:rgba(143,182,200,.06);color:var(--text);display:flex;align-items:center;justify-content:center;gap:7px;cursor:pointer;font:600 9px var(--font-geist-mono),monospace;border-radius:4px;transition:all .17s ease}.review-button:hover:not(:disabled){border-color:var(--ice);background:rgba(143,182,200,.11);box-shadow:0 0 22px rgba(143,182,200,.10);transform:translateY(-1px)}.review-button:disabled{opacity:.5;cursor:not-allowed}
        .ly-status{margin-top:10px;color:var(--dim);font:500 8px/1.5 var(--font-geist-mono),monospace;min-height:24px}.ly-status strong{color:var(--ice);font-weight:500}.ly-error{display:flex;align-items:flex-start;gap:9px;margin-top:10px;padding:10px 9px;border:1px solid rgba(239,68,68,.24);background:linear-gradient(180deg,rgba(239,68,68,.07),rgba(239,68,68,.035));color:#e4b2b2;font:500 8px/1.45 var(--font-geist-mono),monospace;border-radius:4px;box-shadow:inset 2px 0 0 rgba(239,68,68,.65)}.ly-error-icon{color:#ef7070;flex:none;margin-top:1px}.ly-error-copy{min-width:0;flex:1}.ly-error-title{color:#f0caca;font:600 8px var(--font-geist-mono),monospace;letter-spacing:.06em;text-transform:uppercase}.ly-error-message{margin-top:3px;color:#a98d92;word-break:break-word}.ly-error-close{flex:none;border:0;background:transparent;color:#7e6d72;cursor:pointer;padding:0;display:grid;place-items:center}.ly-error-close:hover{color:#e4b2b2}
        .ly-info-strip{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-top:10px}.info-cell{border-top:1px solid var(--line);padding-top:9px}.info-cell span{display:block;color:var(--dim);font:500 8px var(--font-geist-mono),monospace;text-transform:uppercase}.info-cell b{display:block;margin-top:4px;color:var(--muted);font:500 9px var(--font-geist-mono),monospace}
        .toast{position:fixed;right:24px;top:82px;z-index:80;width:min(390px,calc(100vw - 32px));border:1px solid var(--line2);background:#111a20;box-shadow:0 20px 50px rgba(0,0,0,.46);padding:14px;border-radius:5px;animation:toastIn .22s ease}.toast.submitted{box-shadow:0 0 0 1px rgba(143,182,200,.05),0 20px 50px rgba(0,0,0,.46)}.toast.failed{border-color:rgba(205,112,112,.3)}@keyframes toastIn{from{transform:translateY(-8px);opacity:0}to{transform:translateY(0);opacity:1}}.toast-top{display:flex;justify-content:space-between;align-items:center}.toast-title{font:600 10px var(--font-geist-mono),monospace;letter-spacing:.08em;text-transform:uppercase;color:var(--text)}.toast-close{border:0;background:none;color:var(--muted);cursor:pointer}.toast-message{margin-top:8px;color:var(--muted);font:500 9px/1.5 var(--font-geist-mono),monospace}.toast-sig{margin-top:8px;color:var(--ice);font:500 9px var(--font-geist-mono),monospace}.toast-actions{display:flex;justify-content:space-between;align-items:center;margin-top:12px}.toast-link{color:var(--ice);text-decoration:none;font:600 8px var(--font-geist-mono),monospace}.toast-link:hover{color:var(--text)}
        .modal-backdrop{position:fixed;inset:0;z-index:70;background:rgba(4,7,9,.64);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:20px}.modal{width:min(530px,100%);background:#11191f;border:1px solid var(--line2);border-radius:6px;box-shadow:0 30px 90px rgba(0,0,0,.56)}.modal-head{display:flex;justify-content:space-between;align-items:center;padding:14px 16px;border-bottom:1px solid var(--line)}.modal-title{font:600 10px var(--font-geist-mono),monospace;letter-spacing:.08em;text-transform:uppercase}.close{border:0;background:none;color:var(--muted);cursor:pointer}.modal-body{padding:16px}.review-grid{display:grid;grid-template-columns:1fr 1fr;gap:7px}.review-cell{border:1px solid var(--line);background:rgba(143,182,200,.018);padding:10px}.review-cell span{display:block;color:var(--dim);font:500 8px var(--font-geist-mono),monospace;text-transform:uppercase}.review-cell b{display:block;margin-top:6px;color:var(--text);font:500 13px var(--font-geist-mono),monospace}.review-note{margin-top:12px;padding-top:12px;border-top:1px solid var(--line);color:var(--muted);font:500 8px/1.55 var(--font-geist-mono),monospace}.modal-actions{display:flex;gap:8px;margin-top:15px}.secondary,.primary{height:40px;flex:1;border-radius:4px;font:600 9px var(--font-geist-mono),monospace;cursor:pointer}.secondary{border:1px solid var(--line);background:transparent;color:var(--muted)}.primary{border:1px solid var(--ice);background:var(--ice);color:#0b1115}.primary:hover:not(:disabled){box-shadow:0 0 26px rgba(143,182,200,.18)}.primary:disabled,.secondary:disabled{opacity:.5;cursor:not-allowed}.activity-list{max-height:55vh;overflow:auto}.activity-row{display:flex;justify-content:space-between;gap:15px;padding:11px 0;border-bottom:1px solid var(--line)}.activity-pair{font:500 9px var(--font-geist-mono),monospace;color:var(--text)}.activity-meta{margin-top:4px;color:var(--dim);font:500 8px var(--font-geist-mono),monospace}.activity-status{align-self:center;color:var(--ice);font:600 8px var(--font-geist-mono),monospace}.empty{text-align:center;color:var(--dim);font:500 8px var(--font-geist-mono),monospace;padding:24px 0}
        @media(max-width:1050px){.ly-workspace{grid-template-columns:1fr;height:auto}.ly-feed,.ly-execution{display:none}.ly-center{min-height:calc(100vh - 68px)}}
        @media(max-width:720px){.ly-header{grid-template-columns:1fr auto;padding:0 14px}.ly-nav{display:none}.ly-network{display:none}.ly-center{border-left:0;border-right:0;padding:15px 13px}.ly-chart-shell{height:300px}.ly-info-strip{grid-template-columns:1fr 1fr}.review-grid{grid-template-columns:1fr}}
      `}</style>

      <header className="ly-header">
        <div className="ly-header-left">
          <Link href="/" className="ly-brand" aria-label="Lightyear home">
            <span className="ly-brand-mark"><span /><span /><span /></span>
          </Link>
          {authenticated && <span className="ly-wallet-ready"><i /> Wallet ready</span>}
        </div>

        <nav className="ly-nav">
          <button type="button" onClick={() => setSelectedMarket(selected)}>Markets</button>
          <button type="button" className="active">Terminal</button>
          <button type="button" onClick={() => setShowActivity(true)}>Activity</button>
        </nav>

        <div className="ly-right">
          <span className="ly-network">SOLANA · LIVE</span>
          {authenticated ? (
            <button type="button" className="ly-wallet" onClick={logout}>{wallet?.address ? `${wallet.address.slice(0,4)}…${wallet.address.slice(-4)}` : "Wallet"}</button>
          ) : (
            <button type="button" className="ly-wallet" onClick={login}>Connect Wallet</button>
          )}
        </div>
      </header>

      <div className="ly-workspace">
        <aside className="ly-feed">
          <div className="ly-kicker">Opportunity feed</div>
          <div className="ly-feed-status"><strong>● LIVE STREAM</strong><span>{MARKETS.length} SIGNALS</span></div>
          {MARKETS.map((item, index) => (
            <button type="button" key={item.pair} className={`ly-opportunity ${index === selected ? "active" : ""}`} onClick={() => setSelectedMarket(index)}>
              <div className="ly-opportunity-head">
                <div><div className="ly-pair">{item.pair}</div><div className="ly-signal">{item.signal}</div></div>
                <div className="ly-metrics"><span className="ly-depth">{item.depth}</span><span className="ly-slip">{item.slip}</span></div>
              </div>
              <div className="ly-strength"><span style={{ width: `${item.strength}%` }} /></div>
            </button>
          ))}
        </aside>

        <section className="ly-center">
          <div className="ly-market-head">
            <div>
              <div className="ly-market-pair">{market.name.toUpperCase()} · {market.pair}</div>
              <div className="ly-market-price">{formatPrice(liveToken?.current_price || market.fallbackPrice, market.symbol)}<small>{priceChange >= 0 ? "+" : ""}{priceChange.toFixed(2)}%</small></div>
            </div>
            <div className="ly-market-actions">
              <div className="ly-live"><i /> LIVE</div>
              <button className="ly-icon-button" type="button" aria-label="Refresh market data" onClick={syncLivePrices}><RefreshCw size={13} /></button>
            </div>
          </div>

          <div className="ly-chart-meta">
            <span>LIVE PRICE TRACE · <strong>{timeframeMeta[timeframe].label}</strong> · UPDATED {updateAge}s AGO</span>
            <div className="ly-timeframes">
              {TIMEFRAMES.map((tf) => <button key={tf} type="button" className={timeframe === tf ? "active" : ""} onClick={() => setTimeframe(tf)}>{tf}</button>)}
            </div>
          </div>

          <div className="ly-chart-shell" aria-label={`${market.symbol} candlestick price chart`}>
            <div ref={chartContainerRef} className="ly-chart-canvas" />
            {chartPoints.length === 0 && <div className="ly-chart-loading">WAITING FOR MARKET DATA</div>}
          </div>
          <div className="ly-x-labels"><span>{timeframe === "1H" ? "NOW − 60M" : timeframe === "4H" ? "NOW − 4H" : timeframe === "1D" ? "NOW − 24H" : "NOW − 7D"}</span><span>MID</span><span>NOW</span></div>

          <div className="ly-chart-footer">
            <span>24H HIGH <b>{formatPrice(liveToken?.high_24h ?? chartHigh, market.symbol)}</b></span>
            <span>24H LOW <b>{formatPrice(liveToken?.low_24h ?? chartLow, market.symbol)}</b></span>
            <span>DEPTH <b>{market.depth}</b></span>
            <span>ROUTES <b>{routeCount || 7}</b></span>
            <span className="live-stat">● LIVE</span>
          </div>
        </section>

        <aside className="ly-execution">
          <div className="ly-execution-head">
            <button type="button" className={`ly-side ${side === "BUY" ? "active" : ""}`} onClick={() => { setSide("BUY"); setQuoteData(null); setShowReview(false); }}>BUY</button>
            <button type="button" className={`ly-side ${side === "SELL" ? "active" : ""}`} onClick={() => { setSide("SELL"); setQuoteData(null); setShowReview(false); }}>SELL</button>
          </div>

          <div className="trade-card">
            <div className="trade-top"><span className="trade-label">You pay</span><span className="trade-token-name">{trade.input.name}</span></div>
            <div className="trade-value">
              <input className="trade-input" value={amount} onChange={(e) => { setAmount(e.target.value.replace(/[^0-9.]/g, "")); setQuoteData(null); setShowReview(false); }} inputMode="decimal" aria-label="Order size" />
              <TokenPicker value={payToken} exclude={receiveToken.symbol} onChange={(token) => { setPayToken(token); setQuoteData(null); setShowReview(false); }} />
            </div>
          </div>

          <button className="flip-button" type="button" onClick={flipTrade} aria-label="Swap input and output tokens"><ArrowDownUp size={13} /></button>

          <div className="trade-card small">
            <div className="trade-top"><span className="trade-label">You receive</span><span className="trade-token-name">{trade.output.name}</span></div>
            <div className="trade-value">
              <div className="trade-input" aria-live="polite">{outputAmount}</div>
              <TokenPicker value={receiveToken} exclude={payToken.symbol} onChange={(token) => { setReceiveToken(token); setQuoteData(null); setShowReview(false); }} />
            </div>
          </div>

          <div className="route-head"><span>Smart route</span><b>{routeCount || 7} venues</b></div>
          <div className="route-list">
            {(quoteData?.route_data?.routePlan?.slice(0, 4) ?? []).map((item: any, index: number) => <div className="route-row" key={`${item?.swapInfo?.label ?? "venue"}-${index}`}><span>{item?.swapInfo?.label ?? `Venue ${index + 1}`}</span><b>{item?.percent ?? "—"}%</b></div>)}
            {!quoteData && ["Jupiter", "Raydium", "Orca", "Meteora"].map((venue, index) => <div className="route-row" key={venue}><span>{venue}</span><b>{[42,31,17,10][index]}%</b></div>)}
          </div>

          <div className="exec-row"><span>Price impact</span><b>{priceImpact}</b></div>
          <div className="exec-row"><span>Slippage tolerance</span><b>0.50%</b></div>
          <div className="exec-row"><span>Minimum received</span><b>{minimumReceived === "—" ? "—" : `${minimumReceived} ${trade.output.symbol}`}</b></div>

          <div className="ly-info-strip">
            <div className="info-cell"><span>Market depth</span><b>{market.depth}</b></div>
            <div className="info-cell"><span>Signal</span><b>{market.strength >= 70 ? "Strong" : "Active"}</b></div>
          </div>

          <button className="review-button" type="button" onClick={quoteData ? executeSwap : fetchQuote} disabled={quoteLoading || executionLoading}>
            {quoteLoading ? "FETCHING ROUTE…" : executionLoading ? "SIGNING…" : quoteData ? "EXECUTE SWAP" : "REVIEW EXECUTION"}
            <ArrowUpRight size={13} />
          </button>

          <div className="ly-status">
            {authenticated ? <>Wallet connected · <strong>{wallet?.address ? `${wallet.address.slice(0,6)}…${wallet.address.slice(-4)}` : "ready"}</strong></> : "Connect wallet to prepare a live transaction."}
            {status && <><br />{status}</>}
            {error && (
              <div className="ly-error" role="alert">
                <div className="ly-error-icon"><AlertCircle size={14} strokeWidth={1.8} /></div>
                <div className="ly-error-copy">
                  <div className="ly-error-title">Unable to continue</div>
                  <div className="ly-error-message">{error}</div>
                </div>
                <button type="button" className="ly-error-close" onClick={() => setError("")} aria-label="Dismiss error"><X size={13} /></button>
              </div>
            )}
          </div>
        </aside>
      </div>

      {notification && signature && (
        <div className={`toast ${notification}`}>
          <div className="toast-top">
            <div className="toast-title">{notification === "confirmed" ? "Transaction confirmed" : notification === "failed" ? "Transaction failed" : "Transaction submitted"}</div>
            <button type="button" className="toast-close" onClick={() => setNotification("")}><X size={14} /></button>
          </div>
          <div className="toast-message">{notification === "confirmed" ? "Your swap has been confirmed on Solana and is now visible in Activity." : notification === "failed" ? "The transaction was sent but Solana reported a failure." : "The transaction reached the network. Lightyear is waiting for Solana confirmation."}</div>
          <div className="toast-sig">{signature.slice(0, 10)}…{signature.slice(-10)}</div>
          <div className="toast-actions"><a className="toast-link" href={`https://solscan.io/tx/${signature}`} target="_blank" rel="noreferrer">OPEN EXPLORER <ExternalLink size={10} style={{ verticalAlign: "middle" }} /></a><span style={{ color: "var(--dim)", font: "500 8px var(--font-geist-mono),monospace" }}>{notification === "submitted" ? "CONFIRMING" : notification.toUpperCase()}</span></div>
        </div>
      )}

      {showReview && quoteData && (
        <div className="modal-backdrop" onClick={() => !executionLoading && setShowReview(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><div className="modal-title">Review execution · {trade.input.symbol} → {trade.output.symbol}</div><button type="button" className="close" onClick={() => !executionLoading && setShowReview(false)}><X size={16} /></button></div>
            <div className="modal-body">
              <div className="review-grid">
                <div className="review-cell"><span>You pay</span><b>{Number(amount).toLocaleString("en-US")} {trade.input.symbol}</b></div>
                <div className="review-cell"><span>Quoted output</span><b>{formatUnits(quoteData.compliance.gross_output, trade.output.decimals)} {trade.output.symbol}</b></div>
                <div className="review-cell"><span>Minimum received</span><b>{minimumReceived} {trade.output.symbol}</b></div>
                <div className="review-cell"><span>Price impact</span><b>{priceImpact}</b></div>
              </div>
              <div className="review-note">Route through {routeCount || 1} venue{(routeCount || 1) === 1 ? "" : "s"}. Slippage tolerance 0.50%. The transaction is prepared by Lightyear Engine and signed by your wallet.</div>
              <div className="modal-actions"><button type="button" className="secondary" disabled={executionLoading} onClick={() => setShowReview(false)}>Cancel</button><button type="button" className="primary" disabled={executionLoading} onClick={executeSwap}>{executionLoading ? "SIGNING…" : authenticated ? "CONFIRM & SIGN" : "CONNECT WALLET"}{!executionLoading && (authenticated ? <Check size={13} /> : <ArrowUpRight size={13} />)}</button></div>
            </div>
          </div>
        </div>
      )}

      {showActivity && (
        <div className="modal-backdrop" onClick={() => setShowActivity(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><div className="modal-title">Activity</div><button type="button" className="close" onClick={() => setShowActivity(false)}><X size={16} /></button></div>
            <div className="modal-body">
              {!authenticated ? <div className="empty">Connect your wallet to view activity.</div> : activity.length === 0 ? <div className="empty">No transactions recorded yet.</div> : <div className="activity-list">{activity.map((tx) => <div className="activity-row" key={tx.id}><div><div className="activity-pair">{tx.input_token} → {tx.output_token}</div><div className="activity-meta">{new Date(tx.created_at).toLocaleString("en-IN")} · {tx.tx_signature.slice(0,8)}…{tx.tx_signature.slice(-8)}</div></div><div className="activity-status">{tx.status}</div></div>)}</div>}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
