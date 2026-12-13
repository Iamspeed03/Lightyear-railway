export type TokenSocials = {
  website?: string;
  twitter?: string;
  telegram?: string;
};

export type PulseToken = {
  mint: string;
  pairAddress: string;
  symbol: string;
  name: string;
  imageUrl?: string;
  dexId: string;
  createdAt: number;
  priceUsd: number;
  priceNative: number;
  marketCap: number;
  fdv: number;
  liquidityUsd: number;
  volume5m: number;
  volume24h: number;
  txns5mBuys: number;
  txns5mSells: number;
  txns24hBuys: number;
  txns24hSells: number;
  priceChange5m: number;
  priceChange24h: number;
  socials: TokenSocials;
  decimals?: number | null;
};

export type PulseResponse = {
  newPairs: PulseToken[];
  finalStretch: PulseToken[];
  migrated: PulseToken[];
  updatedAt: number;
};

export type TokenOverview = {
  mint: string;
  symbol: string;
  name: string;
  imageUrl?: string;
  pairAddress: string;
  dexId: string;
  createdAt: number;
  priceUsd: number;
  priceNative: number;
  marketCap: number;
  fdv: number;
  liquidityUsd: number;
  volume5m: number;
  volume24h: number;
  buys5m: number;
  sells5m: number;
  netVol5m: number;
  priceChange5m: number;
  priceChange24h: number;
  decimals: number;
  supply: number;
  supplyRaw: string;
  mintAuthority?: string | null;
  freezeAuthority?: string | null;
  mintAuthorityRevoked: boolean;
  freezeAuthorityRevoked: boolean;
  socials: TokenSocials;
};

export type HolderEntry = {
  address: string;
  uiAmount: number;
  pctOfSupply: number;
};

export type TokenAuditResponse = {
  mint: string;
  decimals: number;
  supplyUi: number;
  mintAuthorityRevoked: boolean;
  freezeAuthorityRevoked: boolean;
  top10HoldersPct: number | null;
  largestHolderPct: number | null;
  holderDistributionRisk: string;
  holders: HolderEntry[];
  safetyStatus: "safe" | "caution" | "risk";
};

export type OhlcvCandle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type OhlcvResponse = {
  mint: string;
  timeframe: string;
  resolvedTf?: string;
  pairAddress?: string | null;
  candles: OhlcvCandle[];
  totalSupply: number;
  source: string;
};

export type TradeRow = {
  txHash: string;
  timestamp: string;
  side: string;
  priceUsd: number;
  volumeUsd: number;
  tokenAmount: number;
  maker: string;
};

export type TradingPreset = {
  presetSlot: 1 | 2 | 3;
  slippageBps: number;
  maxPriorityLamports: number;
  quickAmounts: number[];
  mevGuard: boolean;
  updatedAt?: string;
};

export type LimitOrder = {
  id: string;
  userWallet: string;
  side: "buy" | "sell";
  inputMint: string;
  outputMint: string;
  inputAmount: string;
  targetPriceUsd: number;
  slippageBps: number;
  status: "open" | "triggered" | "executed" | "cancelled";
  txSignature?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type PortfolioPosition = {
  mint: string;
  symbol: string;
  decimals: number;
  rawAmount: string;
  holdingAmount: number;
  priceUsd: number;
  holdingUsd: number;
  boughtUsd: number;
  soldUsd: number;
  pnlUsd: number;
  pnlPct: number;
};

export type PortfolioResponse = {
  wallet: string;
  totalBalanceUsd: number;
  solBalance: number;
  totalPnlUsd: number;
  openOrdersCount: number;
  totalSwapsCount: number;
  positions: PortfolioPosition[];
};

export type StatusResponse = {
  solPriceUsd: number;
  ethPriceUsd: number;
  btcPriceUsd: number;
  rpcStatus: string;
  dbStatus: string;
  slot?: number | null;
};

export function fmtCompactUsd(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return "$0";
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  if (val >= 1) return `$${val.toFixed(2)}`;
  return `$${val.toFixed(4)}`;
}

export function fmtTokenUsd(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return "—";
  if (val >= 1000) {
    return `$${val.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (val >= 1) return `$${val.toFixed(4).replace(/0+$/, "").replace(/\.$/, "")}`;
  if (val >= 0.0001) return `$${val.toFixed(6).replace(/0+$/, "").replace(/\.$/, "")}`;
  return `$${val.toPrecision(4)}`;
}

export function fmtAge(createdAtMs: number): string {
  if (!Number.isFinite(createdAtMs) || createdAtMs <= 0) return "—";
  const diffSec = Math.max(0, Math.floor((Date.now() - createdAtMs) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 48) return `${diffHr}h`;
  return `${Math.floor(diffHr / 24)}d`;
}

export function shortAddr(addr: string, head = 4, tail = 4): string {
  if (!addr || addr.length <= head + tail + 2) return addr;
  return `${addr.slice(0, head)}…${addr.slice(-tail)}`;
}
