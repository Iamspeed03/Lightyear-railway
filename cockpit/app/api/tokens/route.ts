import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

type CacheEntry = { data: any[]; timestamp: number };
const tokenCache = new Map<string, CacheEntry>();
const CACHE_DURATION_MS = 1000;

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
                signal: AbortSignal.timeout(8000),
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

async function fetchSymbols(symbols: string[]): Promise<ApiCoin[]> {
    const requested = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))];
    if (!requested.length) return [];

    const apiKey = process.env.FREECRYPTO_API_KEY || '';
    if (!apiKey) {
        return fetchJupiterPrices(requested);
    }

    const headers = { Authorization: `Bearer ${apiKey}` };

    // FreeCryptoAPI's /getData endpoint can legitimately return
    // { status: "success", symbols: [] } for symbols it cannot resolve.
    // /getTop is a better source for the live market snapshot because it
    // returns ranked coins together with their live data.
    try {
        const topRes = await fetch(
            'https://api.freecryptoapi.com/v1/getTop?top=200',
            { headers, cache: 'no-store', signal: AbortSignal.timeout(8000) }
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

                if (matched.length) {
                    const missing = requested.filter(
                        (symbol) => !bySymbol.has(symbol)
                    );

                    // Only query symbols that were not present in the top-200
                    // snapshot. This keeps normal polling to a single API call.
                    if (!missing.length) return matched;

                    console.warn(
                        'FreeCryptoAPI /getTop did not contain all requested symbols; fetching missing symbols:',
                        missing
                    );

                    const individualRows = await Promise.all(
                        missing.map(async (symbol) => {
                            try {
                                const res = await fetch(
                                    `https://api.freecryptoapi.com/v1/getData?symbol=${encodeURIComponent(symbol)}`,
                                    { headers, cache: 'no-store', signal: AbortSignal.timeout(8000) }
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
                            } catch (error) {
                                console.error(`FreeCryptoAPI failed for ${symbol}:`, error);
                                return null;
                            }
                        })
                    );

                    const directRows = individualRows.filter(
                        (row): row is ApiCoin => row !== null
                    );
                    const foundSymbols = new Set(
                        [...matched, ...directRows].map((row) => String(row.symbol).toUpperCase())
                    );
                    const stillMissing = requested.filter((symbol) => !foundSymbols.has(symbol));
                    const jupiterRows = stillMissing.length
                        ? await fetchJupiterPrices(stillMissing)
                        : [];

                    return [...matched, ...directRows, ...jupiterRows];
                }
            }

            console.warn('FreeCryptoAPI /getTop returned no usable rows:', {
                status: topRes.status,
                data: topData,
            });
        } else {
            console.warn('FreeCryptoAPI /getTop returned HTTP', topRes.status);
        }
    } catch (error) {
        console.error('FreeCryptoAPI /getTop failed:', error);
    }

    // Last-resort path: query every requested symbol individually, then fill gaps via Jupiter Price v3.
    const individualRows = await Promise.all(
        requested.map(async (symbol) => {
            try {
                const res = await fetch(
                    `https://api.freecryptoapi.com/v1/getData?symbol=${encodeURIComponent(symbol)}`,
                    { headers, cache: 'no-store', signal: AbortSignal.timeout(8000) }
                );
                if (!res.ok) return null;
                const data = await res.json();
                const rows = extractRows(data);

                return (
                    rows.find(
                        (row) => String(row.symbol || '').toUpperCase() === symbol
                    ) || rows[0] || null
                );
            } catch (error) {
                console.error(`FreeCryptoAPI failed for ${symbol}:`, error);
                return null;
            }
        })
    );

    const directRows = individualRows.filter((row): row is ApiCoin => row !== null);
    if (directRows.length) {
        const foundSymbols = new Set(directRows.map((row) => String(row.symbol).toUpperCase()));
        const stillMissing = requested.filter((symbol) => !foundSymbols.has(symbol));
        const jupiterRows = stillMissing.length ? await fetchJupiterPrices(stillMissing) : [];
        return [...directRows, ...jupiterRows];
    }

    console.warn('FreeCryptoAPI returned no usable live prices; falling back to Jupiter Price API.');
    return fetchJupiterPrices(requested);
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
            { headers: { 'Cache-Control': 'no-store, max-age=0' } }
        );
    }

    try {
        const rows = await fetchSymbols(symbols);

        if (!rows.length) {
            return NextResponse.json(
                { data: [], fallback: true, warning: 'No live token price rows available', symbols },
                { status: 200, headers: { 'Cache-Control': 'no-store, max-age=0' } }
            );
        }

        const tokens = rows.map((coin) => {
            const symbol = String(coin.symbol || '').toUpperCase();
            // Current FreeCryptoAPI documentation uses `price`; `last` is kept
            // as a compatibility fallback for older response shapes.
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
        }).filter((token) => token.symbol && token.current_price > 0);

        if (!tokens.length) {
            console.error('Token price feeds returned rows but no usable prices:', rows);
            return NextResponse.json(
                { data: [], fallback: true, warning: 'No usable token prices available' },
                { status: 200, headers: { 'Cache-Control': 'no-store, max-age=0' } }
            );
        }

        tokenCache.set(cacheKey, { data: tokens, timestamp: Date.now() });

        return NextResponse.json(
            { data: tokens },
            { headers: { 'Cache-Control': 'no-store, max-age=0' } }
        );
    } catch (error) {
        console.error('Error fetching tokens:', error);
        return NextResponse.json(
            { data: [], fallback: true, warning: 'Token price feed temporarily unavailable' },
            { status: 200, headers: { 'Cache-Control': 'no-store, max-age=0' } }
        );
    }
}
