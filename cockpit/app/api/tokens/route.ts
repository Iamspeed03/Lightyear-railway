import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

type CacheEntry = { data: any[]; timestamp: number };
const tokenCache = new Map<string, CacheEntry>();
const inFlightTokenRequests = new Map<string, Promise<any[]>>();
const CACHE_DURATION_MS = 10_000;
const MAX_CACHE_ENTRIES = 128;

const DEFAULT_SYMBOLS = 'BTC+ETH+SOL+DOGE+PEPE+BONK+JUP';

const nameMap: Record<string, string> = {
    BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana', DOGE: 'Dogecoin',
    PEPE: 'Pepe', BONK: 'Bonk', JUP: 'Jupiter', WIF: 'dogwifhat',
    SHIB: 'Shiba Inu', FLOKI: 'Floki', ADA: 'Cardano', XRP: 'XRP',
    AVAX: 'Avalanche', MATIC: 'Polygon', LINK: 'Chainlink', DOT: 'Polkadot',
    NEAR: 'NEAR', ARB: 'Arbitrum', OP: 'Optimism', SUI: 'Sui', WBTC: 'Wrapped Bitcoin',
    USDC: 'USD Coin', USDT: 'Tether USD', JTO: 'Jito', PYTH: 'Pyth Network',
    RAY: 'Raydium', RENDER: 'Render',
};

const imgMap: Record<string, string> = {
    BTC: 'https://assets.coingecko.com/coins/images/1/standard/bitcoin.png',
    ETH: 'https://assets.coingecko.com/coins/images/279/standard/ethereum.png',
    SOL: 'https://assets.coingecko.com/coins/images/4128/standard/solana.png',
    DOGE: 'https://assets.coingecko.com/coins/images/5/standard/dogecoin.png',
    PEPE: 'https://assets.coingecko.com/coins/images/29850/standard/pepe-token.jpeg',
    BONK: 'https://assets.coingecko.com/coins/images/28600/standard/bonk.jpg',
    JUP: 'https://assets.coingecko.com/coins/images/34188/standard/jup.png',
    WIF: 'https://assets.coingecko.com/coins/images/33566/standard/dogwifhat.jpg',
    SHIB: 'https://assets.coingecko.com/coins/images/11939/standard/shiba.png',
    FLOKI: 'https://assets.coingecko.com/coins/images/16746/standard/FLOKI.png',
    ADA: 'https://assets.coingecko.com/coins/images/975/standard/cardano.png',
    XRP: 'https://assets.coingecko.com/coins/images/44/standard/xrp-symbol-white-128.png',
};

const mintMap: Record<string, string> = {
    USDC: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    SOL: 'So11111111111111111111111111111111111111112',
    USDT: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
    JUP: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    ETH: '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs',
    WBTC: '3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh',
    BONK: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    WIF: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
    JTO: 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL',
    PYTH: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3',
    RAY: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R',
    RENDER: 'rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof',
};


type ApiCoin = {
    symbol?: string;
    price?: number | string;
    last?: number | string;
    change_24h?: number | string;
    daily_change_percentage?: number | string;
    highest?: number | string;
    lowest?: number | string;
    high?: number | string;
    low?: number | string;
    source_exchange?: string;
};

function toNumber(value: unknown): number {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
}

function extractRows(payload: any): ApiCoin[] {
    if (Array.isArray(payload?.symbols)) return payload.symbols;
    if (Array.isArray(payload?.result)) return payload.result;
    if (Array.isArray(payload?.data)) return payload.data;
    if (Array.isArray(payload?.data?.symbols)) return payload.data.symbols;
    if (Array.isArray(payload?.data?.result)) return payload.data.result;
    if (payload?.symbol) return [payload];
    return [];
}

async function fetchJupiterPrices(symbols: string[]): Promise<ApiCoin[]> {
    const requested = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))];
    const mints = requested.map((symbol) => mintMap[symbol]).filter(Boolean);

    if (!mints.length) return [];

    const jupiterApiKey = process.env.JUPITER_API_KEY || '';
    const headers: Record<string, string> = {};
    if (jupiterApiKey) headers['x-api-key'] = jupiterApiKey;

    const urls = [
        `https://lite-api.jup.ag/price/v3?ids=${encodeURIComponent(mints.join(','))}`,
        ...(jupiterApiKey
            ? [`https://api.jup.ag/price/v3?ids=${encodeURIComponent(mints.join(','))}`]
            : []),
    ];

    for (const url of urls) {
        try {
            const res = await fetch(url, {
                headers,
                cache: 'no-store',
                signal: AbortSignal.timeout(4000),
            });
            if (!res.ok) {
                console.warn('Jupiter Price API failed:', res.status, url.split('?')[0]);
                continue;
            }

            const payload = await res.json();
            const rows: ApiCoin[] = [];

            for (const symbol of requested) {
                const mint = mintMap[symbol];
                const item = mint ? payload?.[mint] : null;
                const price = Number(item?.usdPrice);

                if (Number.isFinite(price) && price > 0) {
                    rows.push({
                        symbol,
                        price,
                        change_24h: item?.priceChange24h,
                    });
                }
            }

            if (rows.length) return rows;
        } catch (error) {
            console.error('Jupiter Price API error:', error);
        }
    }

    return [];
}

async function fetchFreeCryptoFallback(requested: string[]): Promise<ApiCoin[]> {
    const apiKey = process.env.FREECRYPTO_API_KEY || '';
    if (!apiKey || !requested.length) return [];

    const headers = { Authorization: `Bearer ${apiKey}` };

    try {
        const topRes = await fetch(
            'https://api.freecryptoapi.com/v1/getTop?top=200',
            { headers, cache: 'no-store', signal: AbortSignal.timeout(1200) }
        );

        if (topRes.ok) {
            const topData = await topRes.json();
            const topRows = extractRows(topData);

            if (topRows.length) {
                const bySymbol = new Map(
                    topRows
                        .filter((row) => row.symbol)
                        .map((row) => [String(row.symbol).toUpperCase(), row])
                );

                const matched = requested
                    .map((symbol) => bySymbol.get(symbol))
                    .filter((row): row is ApiCoin => Boolean(row));

                if (matched.length === requested.length) {
                    return matched;
                }

                const missing = requested.filter((symbol) => !bySymbol.has(symbol));
                if (missing.length) {
                    const individualRows = await Promise.all(
                        missing.map(async (symbol) => {
                            try {
                                const res = await fetch(
                                    `https://api.freecryptoapi.com/v1/getData?symbol=${encodeURIComponent(symbol)}`,
                                    { headers, cache: 'no-store', signal: AbortSignal.timeout(1200) }
                                );
                                if (!res.ok) return null;
                                const data = await res.json();
                                const rows = extractRows(data);

                                return (
                                    rows.find(
                                        (row) =>
                                            String(row.symbol || '').toUpperCase() === symbol
                                    ) || rows[0] || null
                                );
                            } catch {
                                return null;
                            }
                        })
                    );

                    const directRows = individualRows.filter((row): row is ApiCoin => row !== null);
                    return [...matched, ...directRows];
                }
            }
        }
    } catch (error) {
        console.warn('FreeCryptoAPI /getTop fallback timed out or failed:', error);
    }

    const individualRows = await Promise.all(
        requested.map(async (symbol) => {
            try {
                const res = await fetch(
                    `https://api.freecryptoapi.com/v1/getData?symbol=${encodeURIComponent(symbol)}`,
                    { headers, cache: 'no-store', signal: AbortSignal.timeout(1200) }
                );
                if (!res.ok) return null;
                const data = await res.json();
                const rows = extractRows(data);

                return (
                    rows.find(
                        (row) => String(row.symbol || '').toUpperCase() === symbol
                    ) || rows[0] || null
                );
            } catch {
                return null;
            }
        })
    );

    return individualRows.filter((row): row is ApiCoin => row !== null);
}

async function fetchSymbols(symbols: string[]): Promise<ApiCoin[]> {
    const requested = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))];
    if (!requested.length) return [];

    // Prioritize Jupiter Price v3 for Solana mainnet tokens (sub-300ms) and only
    // query FreeCryptoAPI with a tight timeout for symbols Jupiter does not return.
    const jupiterSupported = requested.filter((symbol) => Boolean(mintMap[symbol]));
    const jupiterRows = jupiterSupported.length
        ? await fetchJupiterPrices(jupiterSupported)
        : [];

    const foundSymbols = new Set(
        jupiterRows.map((row) => String(row.symbol || '').toUpperCase())
    );
    const missing = requested.filter((symbol) => !foundSymbols.has(symbol));

    if (!missing.length) {
        return jupiterRows;
    }

    const fallbackRows = await fetchFreeCryptoFallback(missing);
    return [...jupiterRows, ...fallbackRows];
}

function formatTokens(rows: ApiCoin[]) {
    return rows
        .map((coin) => {
            const symbol = String(coin.symbol || '').toUpperCase();
            const price = toNumber(coin.price ?? coin.last);
            const change = toNumber(coin.change_24h ?? coin.daily_change_percentage);
            const high = toNumber(coin.high ?? coin.highest);
            const low = toNumber(coin.low ?? coin.lowest);

            return {
                id: symbol.toLowerCase(),
                symbol,
                name: nameMap[symbol] || symbol,
                image: imgMap[symbol] || '',
                current_price: price,
                price_change_24h: change,
                high_24h: high,
                low_24h: low,
                source: coin.source_exchange || '',
            };
        })
        .filter((token) => token.symbol && token.current_price > 0);
}

export async function GET(request: Request) {
    const { searchParams } = new URL(request.url);
    const rawSymbols = searchParams.get('symbols') || DEFAULT_SYMBOLS;
    const symbols = rawSymbols
        .replace(/\s+/g, '+')
        .split('+')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);

    const cacheKey = [...new Set(symbols)].sort().join('+');
    const cached = tokenCache.get(cacheKey);

    if (cached && Date.now() - cached.timestamp < CACHE_DURATION_MS) {
        return NextResponse.json(
            { data: cached.data, cached: true },
            { headers: { 'Cache-Control': 'public, s-maxage=10, stale-while-revalidate=30' } }
        );
    }

    try {
        let pending = inFlightTokenRequests.get(cacheKey);
        if (!pending) {
            pending = (async () => {
                const rows = await fetchSymbols(symbols);
                const tokens = formatTokens(rows);
                if (tokens.length) {
                    if (tokenCache.size >= MAX_CACHE_ENTRIES) {
                        const now = Date.now();
                        for (const [k, v] of tokenCache.entries()) {
                            if (now - v.timestamp >= CACHE_DURATION_MS) tokenCache.delete(k);
                        }
                        if (tokenCache.size >= MAX_CACHE_ENTRIES) {
                            const oldest = tokenCache.keys().next().value;
                            if (oldest !== undefined) tokenCache.delete(oldest);
                        }
                    }
                    tokenCache.set(cacheKey, { data: tokens, timestamp: Date.now() });
                }
                return tokens;
            })().finally(() => {
                inFlightTokenRequests.delete(cacheKey);
            });
            inFlightTokenRequests.set(cacheKey, pending);
        }

        const tokens = await pending;

        if (!tokens.length) {
            return NextResponse.json(
                { data: [], fallback: true, warning: 'No live token price rows available', symbols },
                { status: 200, headers: { 'Cache-Control': 'no-store, max-age=0' } }
            );
        }

        return NextResponse.json(
            { data: tokens },
            { headers: { 'Cache-Control': 'public, s-maxage=10, stale-while-revalidate=30' } }
        );
    } catch (error) {
        console.error('Error fetching tokens:', error);
        return NextResponse.json(
            { data: [], fallback: true, warning: 'Token price feed temporarily unavailable' },
            { status: 200, headers: { 'Cache-Control': 'no-store, max-age=0' } }
        );
    }
}
