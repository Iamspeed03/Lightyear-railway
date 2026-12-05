"use client";

import React, { useState, useCallback, useEffect, useRef } from 'react';
import { GlassCard } from './ui/GlassCard';

// Solana tokens with mint addresses — includes all tokens from Live Prices + popular DeFi tokens
const POPULAR_TOKENS = [
    { symbol: 'SOL', name: 'Solana', mint: 'So11111111111111111111111111111111111111112', decimals: 9, image: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/So11111111111111111111111111111111111111112/logo.png', coingeckoSymbol: 'SOL' },
    { symbol: 'USDC', name: 'USD Coin', mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', decimals: 6, image: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v/logo.png', coingeckoSymbol: 'USDC' },
    { symbol: 'USDT', name: 'Tether', mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', decimals: 6, image: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB/logo.svg', coingeckoSymbol: 'USDT' },
    { symbol: 'JUP', name: 'Jupiter', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', decimals: 6, image: 'https://assets.coingecko.com/coins/images/34188/standard/jup.png', coingeckoSymbol: 'JUP' },
    { symbol: 'BONK', name: 'Bonk', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', decimals: 5, image: 'https://assets.coingecko.com/coins/images/28600/standard/bonk.jpg', coingeckoSymbol: 'BONK' },
    { symbol: 'WIF', name: 'dogwifhat', mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', decimals: 6, image: 'https://assets.coingecko.com/coins/images/33566/standard/dogwifhat.jpg', coingeckoSymbol: 'WIF' },
    { symbol: 'RAY', name: 'Raydium', mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', decimals: 6, image: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R/logo.png', coingeckoSymbol: 'RAY' },
    { symbol: 'PYTH', name: 'Pyth Network', mint: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3', decimals: 6, image: 'https://assets.coingecko.com/coins/images/31924/standard/pyth.png', coingeckoSymbol: 'PYTH' },
    { symbol: 'DOGE', name: 'Dogecoin (Wormhole)', mint: 'KMNo3nJsBXfcpJTVhZcXLW7RmTwTt4GVFE7suUBo9sS', decimals: 8, image: 'https://assets.coingecko.com/coins/images/5/standard/dogecoin.png', coingeckoSymbol: 'DOGE' },
    { symbol: 'PEPE', name: 'Pepe', mint: '3Ysmnbdwje3yBJAiMG7cNoHQuCaz91PVbKMBM4B7JHbf', decimals: 8, image: 'https://assets.coingecko.com/coins/images/29850/standard/pepe-token.jpeg', coingeckoSymbol: 'PEPE' },
    { symbol: 'ETH', name: 'Ethereum (Wormhole)', mint: '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs', decimals: 8, image: 'https://assets.coingecko.com/coins/images/279/standard/ethereum.png', coingeckoSymbol: 'ETH' },
    { symbol: 'BTC', name: 'Bitcoin (Wormhole)', mint: '3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh', decimals: 8, image: 'https://assets.coingecko.com/coins/images/1/standard/bitcoin.png', coingeckoSymbol: 'BTC' },
    { symbol: 'FLOKI', name: 'Floki', mint: 'FLoKifKbMVou3mA1R5Bri3ZvH5a7qjzG1fkFioEMpKsY', decimals: 5, image: 'https://assets.coingecko.com/coins/images/16746/standard/FLOKI.png', coingeckoSymbol: 'FLOKI' },
    { symbol: 'W', name: 'Wormhole', mint: '85VBFQZC9TZkfaptBWjvUw7YbZjy52A6mjtPGjstQAmQ', decimals: 6, image: 'https://assets.coingecko.com/coins/images/35087/standard/womrhole_logo_full_color_rgb_2000px_72ppi_1.png', coingeckoSymbol: 'W' },
    { symbol: 'JTO', name: 'Jito', mint: 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL', decimals: 9, image: 'https://assets.coingecko.com/coins/images/33228/standard/jto.png', coingeckoSymbol: 'JTO' },
    { symbol: 'RNDR', name: 'Render', mint: 'rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof', decimals: 8, image: 'https://assets.coingecko.com/coins/images/11636/standard/rndr.png', coingeckoSymbol: 'RNDR' },
];

type TokenInfo = typeof POPULAR_TOKENS[0];

interface SwapWidgetProps {
    onExecute: (inputMint: string, outputMint: string, amount: string) => void;
    loading: boolean;
    disabled: boolean;
    status: string | null;
}

function TokenSelector({ selected, onSelect, exclude }: { selected: TokenInfo; onSelect: (t: TokenInfo) => void; exclude?: string }) {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    const ref = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (ref.current && !ref.current.contains(e.target as Node)) { setOpen(false); setSearch(''); }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);

    useEffect(() => {
        if (open && inputRef.current) inputRef.current.focus();
    }, [open]);

    const filtered = POPULAR_TOKENS
        .filter(t => t.mint !== exclude)
        .filter(t => {
            if (!search) return true;
            const q = search.toLowerCase();
            return t.symbol.toLowerCase().includes(q) || t.name.toLowerCase().includes(q);
        });

    return (
        <div className="relative" ref={ref}>
            <button
                onClick={() => setOpen(!open)}
                className="flex items-center gap-2 bg-surface hover:bg-surface-hover px-4 py-2 rounded-xl border border-border-glass transition-colors active:scale-95 shadow-sm"
            >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={selected.image} alt={selected.symbol} className="w-6 h-6 rounded-full" />
                <span className="font-semibold">{selected.symbol}</span>
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`opacity-50 ml-1 transition-transform ${open ? 'rotate-180' : ''}`}><polyline points="6 9 12 15 18 9"></polyline></svg>
            </button>

            {open && (
                <div className="absolute top-full right-0 mt-2 w-64 bg-base border border-border-glass rounded-xl shadow-2xl z-50 overflow-hidden">
                    {/* Search Input */}
                    <div className="p-2 border-b border-border-glass">
                        <div className="relative">
                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="absolute left-3 top-2.5 text-text-muted"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                            <input
                                ref={inputRef}
                                type="text"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Search tokens..."
                                className="w-full pl-9 pr-3 py-2 rounded-lg bg-surface/50 border border-border-glass text-sm text-text-main placeholder-text-muted focus:outline-none focus:border-secondary/50"
                            />
                        </div>
                    </div>
                    {/* Token List */}
                    <div className="max-h-56 overflow-y-auto custom-scrollbar">
                        {filtered.length === 0 ? (
                            <div className="text-center text-text-muted text-xs py-4">No tokens found</div>
                        ) : filtered.map(token => (
                            <button
                                key={token.mint}
                                onClick={() => { onSelect(token); setOpen(false); setSearch(''); }}
                                className={`w-full flex items-center gap-3 px-4 py-2.5 hover:bg-surface/80 transition-colors text-left ${token.mint === selected.mint ? 'bg-surface/50' : ''}`}
                            >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={token.image} alt={token.symbol} className="w-6 h-6 rounded-full" />
                                <div className="flex flex-col">
                                    <span className="text-sm font-medium text-text-main">{token.symbol}</span>
                                    <span className="text-xs text-text-muted">{token.name}</span>
                                </div>
                            </button>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

export function SwapWidget({ onExecute, loading, disabled, status }: SwapWidgetProps) {
    const [fromToken, setFromToken] = useState(POPULAR_TOKENS[0]); // SOL
    const [toToken, setToToken] = useState(POPULAR_TOKENS[1]); // USDC
    const [amount, setAmount] = useState('0.01');
    const [estimatedOutput, setEstimatedOutput] = useState<string | null>(null);
    const [prices, setPrices] = useState<Record<string, number>>({});

    // Fetch live prices from FreeCryptoAPI
    useEffect(() => {
        const fetchPrices = async () => {
            try {
                const symbols = POPULAR_TOKENS.map(t => t.coingeckoSymbol).join('+');
                const res = await fetch(`/api/tokens?symbols=${symbols}`);
                const json = await res.json();
                if (Array.isArray(json.data)) {
                    const priceMap: Record<string, number> = {};
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    json.data.forEach((t: any) => { priceMap[t.symbol] = t.current_price; });
                    setPrices(priceMap);
                }
            } catch (e) { console.error('Failed to fetch prices:', e); }
        };
        fetchPrices();
        const interval = setInterval(fetchPrices, 30000);
        return () => clearInterval(interval);
    }, []);

    // Estimate output based on live prices
    useEffect(() => {
        const fromPrice = prices[fromToken.coingeckoSymbol];
        const toPrice = prices[toToken.coingeckoSymbol];
        const amountNum = parseFloat(amount);
        if (fromPrice && toPrice && amountNum > 0) {
            const estimated = (amountNum * fromPrice) / toPrice;
            setEstimatedOutput(estimated.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 6 }));
        } else {
            setEstimatedOutput(null);
        }
    }, [amount, fromToken, toToken, prices]);

    const handleSwapDirection = useCallback(() => {
        setFromToken(toToken);
        setToToken(fromToken);
        setAmount('');
        setEstimatedOutput(null);
    }, [fromToken, toToken]);

    const handleExecute = useCallback(() => {
        const amountNum = parseFloat(amount);
        if (isNaN(amountNum) || amountNum <= 0) return;
        // Convert to lamports/smallest unit
        const rawAmount = Math.round(amountNum * Math.pow(10, fromToken.decimals)).toString();
        onExecute(fromToken.mint, toToken.mint, rawAmount);
    }, [amount, fromToken, toToken, onExecute]);

    const fromPrice = prices[fromToken.coingeckoSymbol];
    const usdValue = fromPrice && parseFloat(amount) > 0 ? (parseFloat(amount) * fromPrice).toFixed(2) : null;

    return (
        <GlassCard className="w-full flex flex-col gap-4 relative z-10">
            <div className="flex justify-between items-center mb-2">
                <h2 className="text-lg font-display font-medium">Swap</h2>
                {fromPrice && prices[toToken.coingeckoSymbol] && (
                    <span className="text-xs text-text-muted font-mono">
                        1 {fromToken.symbol} ≈ {(fromPrice / prices[toToken.coingeckoSymbol]).toFixed(4)} {toToken.symbol}
                    </span>
                )}
            </div>

            {/* From Token */}
            <div className="bg-base/50 p-5 rounded-2xl border border-border-glass transition-colors focus-within:border-primary/50 focus-within:ring-1 focus-within:ring-primary/50">
                <div className="flex justify-between text-sm text-text-muted mb-3">
                    <span>From</span>
                    <span>Balance: --</span>
                </div>
                <div className="flex justify-between items-center gap-3">
                    <div className="flex flex-col flex-1 min-w-0">
                        <input
                            type="number"
                            value={amount}
                            onChange={(e) => setAmount(e.target.value)}
                            placeholder="0.00"
                            className="bg-transparent text-3xl font-mono text-text-main outline-none w-full placeholder:text-text-muted/30 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        />
                        {usdValue && (
                            <span className="text-xs text-text-muted font-mono mt-1">≈ ${usdValue}</span>
                        )}
                    </div>
                    <TokenSelector selected={fromToken} onSelect={setFromToken} exclude={toToken.mint} />
                </div>
            </div>

            {/* Arrow Divider */}
            <div className="flex justify-center -my-5 z-20 relative">
                <button
                    onClick={handleSwapDirection}
                    className="bg-surface border-2 border-base p-2.5 rounded-xl hover:border-primary/50 hover:text-primary transition-colors text-text-muted active:scale-95 shadow-md group"
                >
                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="transition-transform group-hover:rotate-180 duration-300"><line x1="12" y1="5" x2="12" y2="19"></line><polyline points="19 12 12 19 5 12"></polyline></svg>
                </button>
            </div>

            {/* To Token */}
            <div className="bg-base/50 p-5 rounded-2xl border border-border-glass transition-colors focus-within:border-secondary/50 focus-within:ring-1 focus-within:ring-secondary/50">
                <div className="flex justify-between text-sm text-text-muted mb-3">
                    <span>To (Estimated)</span>
                    <span>Balance: --</span>
                </div>
                <div className="flex justify-between items-center gap-3">
                    <input
                        type="text"
                        readOnly
                        value={estimatedOutput || ''}
                        placeholder="--"
                        className="bg-transparent text-3xl font-mono text-text-muted outline-none flex-1 min-w-0"
                    />
                    <TokenSelector selected={toToken} onSelect={setToToken} exclude={fromToken.mint} />
                </div>
            </div>

            <button
                onClick={handleExecute}
                disabled={disabled || !amount || parseFloat(amount) <= 0}
                className="w-full mt-2 bg-primary hover:bg-primary-hover text-white font-medium py-4 px-4 rounded-xl transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98] shadow-[0_0_15px_rgba(143,182,200,0.12)] hover:shadow-[0_0_25px_rgba(143,182,200,0.28)] relative overflow-hidden group"
            >
                <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/10 to-transparent -translate-x-[150%] group-hover:translate-x-[150%] transition-transform duration-700"></div>
                {loading ? (
                    <span className="flex items-center justify-center gap-2">
                        <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                        {status || "Executing..."}
                    </span>
                ) : (
                    `Swap ${fromToken.symbol} → ${toToken.symbol}`
                )}
            </button>

            {status && !loading && (
                <p className="text-center text-sm mt-1 text-secondary font-mono animate-pulse">
                    {status}
                </p>
            )}
        </GlassCard>
    );
}
