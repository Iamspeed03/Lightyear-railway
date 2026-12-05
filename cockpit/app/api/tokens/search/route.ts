import { NextResponse } from 'next/server';

const API_KEY = process.env.FREECRYPTO_API_KEY || '';

// Cache the full crypto list to avoid repeated API calls
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let cryptoListCache: { data: any[]; timestamp: number } | null = null;
const CACHE_DURATION_MS = 60 * 60 * 1000; // 1 hr cache (list doesn't change often)

// Known names for popular tokens
const knownNames: Record<string, string> = {
    BTC: "Bitcoin", ETH: "Ethereum", SOL: "Solana", DOGE: "Dogecoin",
    PEPE: "Pepe", BONK: "Bonk", JUP: "Jupiter", WIF: "dogwifhat",
    SHIB: "Shiba Inu", FLOKI: "Floki", ADA: "Cardano", XRP: "XRP",
    AVAX: "Avalanche", MATIC: "Polygon", LINK: "Chainlink", DOT: "Polkadot",
    NEAR: "NEAR Protocol", ARB: "Arbitrum", OP: "Optimism", SUI: "Sui",
    BNB: "BNB", LTC: "Litecoin", UNI: "Uniswap", AAVE: "Aave",
    APT: "Aptos", ATOM: "Cosmos", FIL: "Filecoin", RENDER: "Render",
    INJ: "Injective", TIA: "Celestia", SEI: "Sei", PYTH: "Pyth Network",
    RAY: "Raydium", RNDR: "Render", MANA: "Decentraland", SAND: "The Sandbox",
    APE: "ApeCoin", CRV: "Curve", ALGO: "Algorand", FTM: "Fantom",
    HBAR: "Hedera", ICP: "Internet Computer", VET: "VeChain", EOS: "EOS",
    XLM: "Stellar", TRX: "TRON", THETA: "Theta", CAKE: "PancakeSwap",
    RUNE: "THORChain", MKR: "Maker", COMP: "Compound", SNX: "Synthetix",
    DYDX: "dYdX", GMX: "GMX", GALA: "Gala", IMX: "Immutable X",
    W: "Wormhole", JTO: "Jito", WEN: "WEN", MYRO: "Myro",
};

const knownImages: Record<string, string> = {
    BTC: "https://assets.coingecko.com/coins/images/1/standard/bitcoin.png",
    ETH: "https://assets.coingecko.com/coins/images/279/standard/ethereum.png",
    SOL: "https://assets.coingecko.com/coins/images/4128/standard/solana.png",
    DOGE: "https://assets.coingecko.com/coins/images/5/standard/dogecoin.png",
    PEPE: "https://assets.coingecko.com/coins/images/29850/standard/pepe-token.jpeg",
    BONK: "https://assets.coingecko.com/coins/images/28600/standard/bonk.jpg",
    JUP: "https://assets.coingecko.com/coins/images/34188/standard/jup.png",
    WIF: "https://assets.coingecko.com/coins/images/33566/standard/dogwifhat.jpg",
    SHIB: "https://assets.coingecko.com/coins/images/11939/standard/shiba.png",
    FLOKI: "https://assets.coingecko.com/coins/images/16746/standard/FLOKI.png",
    ADA: "https://assets.coingecko.com/coins/images/975/standard/cardano.png",
    XRP: "https://assets.coingecko.com/coins/images/44/standard/xrp-symbol-white-128.png",
    BNB: "https://assets.coingecko.com/coins/images/825/standard/bnb-icon2_2x.png",
    AVAX: "https://assets.coingecko.com/coins/images/12559/standard/Avalanche_Circle_RedWhite_Trans.png",
};

export async function GET(request: Request) {
    const { searchParams } = new URL(request.url);
    const query = searchParams.get('q');

    if (!query || query.length < 1) {
        return NextResponse.json({ data: [] });
    }

    try {
        // Load and cache the full crypto list
        if (!cryptoListCache || Date.now() - cryptoListCache.timestamp > CACHE_DURATION_MS) {
            const res = await fetch('https://api.freecryptoapi.com/v1/getCryptoList', {
                headers: { Authorization: `Bearer ${API_KEY}` }
            });
            const json = await res.json();
            if (json.status && Array.isArray(json.result)) {
                cryptoListCache = { data: json.result, timestamp: Date.now() };
            }
        }

        if (!cryptoListCache) {
            return NextResponse.json({ data: [] });
        }

        // Search by symbol match
        const q = query.toUpperCase();
        const matches = cryptoListCache.data
            .filter((coin: { symbol: string }) => coin.symbol.includes(q))
            .slice(0, 10)
            .map((coin: { symbol: string; id: string }) => ({
                id: coin.id,
                symbol: coin.symbol,
                name: knownNames[coin.symbol] || coin.symbol,
                image: knownImages[coin.symbol] || '',
                market_cap_rank: null,
            }));

        return NextResponse.json({ data: matches });
    } catch (error) {
        console.error('Error in token search:', error);
        return NextResponse.json({ error: 'Search failed' }, { status: 500 });
    }
}
