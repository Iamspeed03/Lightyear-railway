import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const API_KEY = process.env.FREECRYPTO_API_KEY || '';

type Timeframe = '1H' | '4H' | '1D' | '1W';

type HistoryConfig = {
  interval: '1m' | '5m' | '15m' | '1h';
  bars: number;
};

const timeframeConfig: Record<Timeframe, HistoryConfig> = {
  '1H': { interval: '1m', bars: 60 },
  '4H': { interval: '5m', bars: 48 },
  '1D': { interval: '15m', bars: 96 },
  '1W': { interval: '1h', bars: 168 },
};

// Binance spot symbols are used only as a public historical fallback when the
// current FreeCryptoAPI key does not include historical-data access.
const binanceSymbols: Record<string, string> = {
  ETH: 'ETHUSDT',
  SOL: 'SOLUSDT',
  JUP: 'JUPUSDT',
  WBTC: 'WBTCUSDT',
};

function number(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeFreeCryptoRows(payload: any) {
  const rows = Array.isArray(payload?.symbols)
    ? payload.symbols
    : Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.data?.symbols)
        ? payload.data.symbols
        : [];

  return rows
    .map((row: any) => ({
      time: number(row?.time ?? row?.timestamp ?? row?.date),
      close: number(row?.close ?? row?.price ?? row?.last),
      open: number(row?.open),
      high: number(row?.high),
      low: number(row?.low),
    }))
    .filter((row: any) => row.time !== null && row.close !== null && row.close > 0)
    .map((row: any) => ({
      ...row,
      time: row.time < 10_000_000_000 ? row.time * 1000 : row.time,
    }))
    .sort((a: any, b: any) => a.time - b.time);
}

async function fetchFreeCrypto(symbol: string, config: HistoryConfig) {
  if (!API_KEY) return [];

  const headers = { Authorization: `Bearer ${API_KEY}` };
  const urls = [
    `https://api.freecryptoapi.com/v1/getOHLCIntraday?symbol=${encodeURIComponent(symbol)}&timeframe=${config.interval}&bars=${config.bars}`,
    `https://api.freecryptoapi.com/v1/getHistory?symbol=${encodeURIComponent(symbol)}&days=${config.interval === '1h' ? 7 : 1}`,
  ];

  for (const url of urls) {
    try {
      const res = await fetch(url, { headers, cache: 'no-store' });
      if (!res.ok) continue;
      const payload = await res.json();
      const rows = normalizeFreeCryptoRows(payload);
      if (rows.length) return rows.slice(-config.bars);
    } catch {
      // Try the next source.
    }
  }

  return [];
}

async function fetchBinance(symbol: string, config: HistoryConfig) {
  const pair = binanceSymbols[symbol];
  if (!pair) return [];

  const url = `https://api.binance.com/api/v3/klines?symbol=${pair}&interval=${config.interval}&limit=${config.bars}`;

  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return [];
    const payload = await res.json();
    if (!Array.isArray(payload)) return [];

    return payload
      .map((candle: any[]) => ({
        time: number(candle?.[0]),
        open: number(candle?.[1]),
        high: number(candle?.[2]),
        low: number(candle?.[3]),
        close: number(candle?.[4]),
      }))
      .filter((row: any) => row.time !== null && row.close !== null && row.close > 0);
  } catch {
    return [];
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const symbol = String(searchParams.get('symbol') || '').trim().toUpperCase();
  const timeframe = String(searchParams.get('timeframe') || '4H').toUpperCase() as Timeframe;
  const config = timeframeConfig[timeframe];

  if (!config || !binanceSymbols[symbol]) {
    return NextResponse.json(
      { error: 'Unsupported symbol or timeframe' },
      { status: 400 }
    );
  }

  let data = await fetchFreeCrypto(symbol, config);
  let source = 'FreeCryptoAPI';

  if (!data.length) {
    data = await fetchBinance(symbol, config);
    source = 'Binance Spot';
  }

  if (!data.length) {
    return NextResponse.json(
      { error: `No historical data available for ${symbol}`, data: [] },
      { status: 502 }
    );
  }

  return NextResponse.json(
    { symbol, timeframe, source, data },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } }
  );
}
