"use client";

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { GlassCard } from './ui/GlassCard';
import { TradingViewChart } from './TradingViewChart';

interface TokenInfo {
    id: string;
    symbol: string;
    name: string;
    image: string;
    current_price: number;
    price_change_24h: number;
    high_24h: number;
    low_24h: number;
}

interface SearchResult {
    id: string;
    symbol: string;
    name: string;
    image: string;
    market_cap_rank: number | null;
}

const DEFAULT_SYMBOLS = ['BTC', 'ETH', 'SOL', 'DOGE', 'PEPE', 'BONK', 'JUP'];

function PriceRangeBar({ low, high, current }: { low: number; high: number; current: number }) {
    const range = high - low || 1;
    const position = ((current - low) / range) * 100;
    return (
        <div className="w-full h-1.5 bg-base/50 rounded-full relative mt-1">
            <div
                className="absolute h-1.5 rounded-full bg-gradient-to-r from-red-400/60 via-text-muted/20 to-green-400/60"
                style={{ width: '100%' }}
            />
            <div
                className="absolute w-2 h-2 -top-[1px] rounded-full bg-secondary border border-base shadow-md"
                style={{ left: `calc(${Math.min(Math.max(position, 2), 98)}% - 4px)` }}
            />
        </div>
    );
}

function formatPrice(price: number): string {
    if (price >= 1) return `$${price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    if (price >= 0.01) return `$${price.toFixed(4)}`;
    return `$${price.toFixed(8)}`;
}

export function TokenTracker() {
    const [tokens, setTokens] = useState<TokenInfo[]>([]);
    const [loading, setLoading] = useState(true);
    const [pinnedSymbols, setPinnedSymbols] = useState<string[]>([]);
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
    const [searching, setSearching] = useState(false);
    const [showSearch, setShowSearch] = useState(false);
    const [chartSymbol, setChartSymbol] = useState<string | null>(null);
    const searchTimeout = useRef<NodeJS.Timeout | null>(null);

    // Load pinned tokens from localStorage
    useEffect(() => {
        const saved = localStorage.getItem('lightyear_pinned_tokens');
        if (saved) {
            try { setPinnedSymbols(JSON.parse(saved)); } catch { /* ignore */ }
        }
    }, []);

    const togglePin = useCallback((symbol: string) => {
        setPinnedSymbols(prev => {
            const next = prev.includes(symbol) ? prev.filter(p => p !== symbol) : [...prev, symbol];
            localStorage.setItem('lightyear_pinned_tokens', JSON.stringify(next));
            return next;
        });
    }, []);

    // Fetch token data
    const fetchTokens = useCallback(async () => {
        try {
            const allSymbols = [...new Set([...DEFAULT_SYMBOLS, ...pinnedSymbols])];
            const res = await fetch(`/api/tokens?symbols=${allSymbols.join('+')}`);
            const json = await res.json();
            if (Array.isArray(json.data)) {
                // Sort: pinned first, then by price descending
                const sorted = json.data.sort((a: TokenInfo, b: TokenInfo) => {
                    const aPinned = pinnedSymbols.includes(a.symbol);
                    const bPinned = pinnedSymbols.includes(b.symbol);
                    if (aPinned && !bPinned) return -1;
                    if (!aPinned && bPinned) return 1;
                    return b.current_price - a.current_price;
                });
                setTokens(sorted);
            }
        } catch (e) {
            console.error('Failed to fetch tokens:', e);
        } finally {
            setLoading(false);
        }
    }, [pinnedSymbols]);

    useEffect(() => {
        fetchTokens();
        const interval = setInterval(fetchTokens, 30000); // refresh every 30s
        return () => clearInterval(interval);
    }, [fetchTokens]);

    // Search handler with debounce — searches through known tokens
    const handleSearch = useCallback((q: string) => {
        setSearchQuery(q);
        if (searchTimeout.current) clearTimeout(searchTimeout.current);
        if (q.length < 1) { setSearchResults([]); return; }
        setSearching(true);
        searchTimeout.current = setTimeout(async () => {
            try {
                const res = await fetch(`/api/tokens/search?q=${encodeURIComponent(q)}`);
                const json = await res.json();
                setSearchResults(json.data || []);
            } catch { setSearchResults([]); }
            setSearching(false);
        }, 300);
    }, []);

    const addAndPin = useCallback((symbol: string) => {
        const next = [...new Set([...pinnedSymbols, symbol])];
        setPinnedSymbols(next);
        localStorage.setItem('lightyear_pinned_tokens', JSON.stringify(next));
        setSearchQuery('');
        setSearchResults([]);
        setShowSearch(false);
    }, [pinnedSymbols]);

    return (
        <GlassCard className="w-full flex flex-col animate-in slide-in-from-right-4 duration-500 fill-mode-both h-[600px] overflow-hidden p-0">
            {/* Header */}
            <div className="sticky top-0 bg-surface/80 backdrop-blur-md p-4 border-b border-border-glass z-10">
                <div className="flex items-center justify-between mb-1">
                    <h2 className="text-lg font-display font-medium text-text-main flex items-center gap-2">
                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-secondary"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"></polyline><polyline points="16 7 22 7 22 13"></polyline></svg>
                        Live Prices
                    </h2>
                    <button
                        onClick={() => setShowSearch(!showSearch)}
                        className="p-2 rounded-lg border border-border-glass bg-base/50 hover:bg-base/80 text-text-muted hover:text-secondary transition-all"
                        title="Search & Pin Tokens"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                    </button>
                </div>

                {/* Search Bar */}
                {showSearch && (
                    <div className="relative mt-3">
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => handleSearch(e.target.value)}
                            placeholder="Search tokens to pin..."
                            className="w-full px-3 py-2 rounded-lg bg-base/70 border border-border-glass text-sm text-text-main placeholder-text-muted focus:outline-none focus:border-secondary/50 transition-colors"
                            autoFocus
                        />
                        {searching && (
                            <div className="absolute right-3 top-2.5">
                                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-secondary"></div>
                            </div>
                        )}
                        {searchResults.length > 0 && (
                            <div className="absolute top-full left-0 right-0 mt-1 bg-base border border-border-glass rounded-lg shadow-2xl z-50 max-h-48 overflow-y-auto custom-scrollbar">
                                {searchResults.map((coin) => (
                                    <button
                                        key={coin.id}
                                        onClick={() => addAndPin(coin.symbol)}
                                        className="w-full flex items-center gap-3 px-3 py-2 hover:bg-surface/80 transition-colors text-left"
                                    >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img src={coin.image} alt={coin.name} className="w-6 h-6 rounded-full" />
                                        <div className="flex-1 min-w-0">
                                            <span className="text-sm text-text-main font-medium">{coin.name}</span>
                                            <span className="text-xs text-text-muted ml-2">{coin.symbol}</span>
                                        </div>
                                        {coin.market_cap_rank && (
                                            <span className="text-xs text-text-muted">#{coin.market_cap_rank}</span>
                                        )}
                                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-secondary flex-shrink-0"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Token List */}
            <div className="flex-1 overflow-y-auto custom-scrollbar">
                {loading ? (
                    <div className="flex justify-center items-center h-40">
                        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-secondary"></div>
                    </div>
                ) : tokens.length === 0 ? (
                    <div className="text-center text-text-muted text-sm py-10">No token data available.</div>
                ) : tokens.map((token) => {
                    const isPinned = pinnedSymbols.includes(token.symbol);
                    const change24h = token.price_change_24h ?? 0;
                    const isPositive = change24h >= 0;

                    return (
                        <div key={token.symbol} className={`px-4 py-3 border-b border-border-glass/50 hover:bg-base/30 transition-colors cursor-pointer ${isPinned ? 'bg-base/20' : ''}`} onClick={() => setChartSymbol(token.symbol)}>
                            <div className="flex items-center gap-3">
                                {/* Pin Button */}
                                <button
                                    onClick={(e) => { e.stopPropagation(); togglePin(token.symbol); }}
                                    className={`flex-shrink-0 transition-colors ${isPinned ? 'text-secondary' : 'text-text-muted/30 hover:text-text-muted'}`}
                                    title={isPinned ? 'Unpin' : 'Pin'}
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill={isPinned ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>
                                </button>

                                {/* Token Icon & Name */}
                                <div className="flex items-center gap-2 min-w-0 w-24">
                                    {token.image ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img src={token.image} alt={token.name} className="w-7 h-7 rounded-full flex-shrink-0" />
                                    ) : (
                                        <div className="w-7 h-7 rounded-full bg-surface border border-border-highlight flex items-center justify-center text-xs font-bold text-text-main flex-shrink-0">{token.symbol[0]}</div>
                                    )}
                                    <div className="flex flex-col min-w-0">
                                        <span className="text-sm font-medium text-text-main truncate">{token.symbol}</span>
                                        <span className="text-xs text-text-muted truncate">{token.name}</span>
                                    </div>
                                </div>

                                {/* Price & Change */}
                                <div className="flex flex-col items-end ml-auto flex-shrink-0">
                                    <span className="font-mono text-sm text-text-main">{formatPrice(token.current_price)}</span>
                                    <span className={`text-xs font-mono font-medium ${isPositive ? 'text-green-400' : 'text-red-400'}`}>
                                        {isPositive ? '↑' : '↓'} {Math.abs(change24h).toFixed(2)}%
                                    </span>
                                </div>

                                {/* Chart icon */}
                                <div className="flex-shrink-0 text-text-muted/40 hover:text-secondary transition-colors" title="View Chart">
                                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"></polyline><polyline points="16 7 22 7 22 13"></polyline></svg>
                                </div>
                            </div>

                            {/* 24h Range Bar */}
                            <div className="mt-1 pl-8">
                                <div className="flex justify-between text-[10px] text-text-muted font-mono">
                                    <span>{formatPrice(token.low_24h)}</span>
                                    <span>{formatPrice(token.high_24h)}</span>
                                </div>
                                <PriceRangeBar low={token.low_24h} high={token.high_24h} current={token.current_price} />
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Footer */}
            <div className="px-4 py-2 border-t border-border-glass/50 text-xs text-text-muted text-center bg-surface/30">
                Data from FreeCryptoAPI · Updates every 30s
            </div>

            {/* TradingView Chart Modal */}
            {chartSymbol && (
                <TradingViewChart symbol={chartSymbol} onClose={() => setChartSymbol(null)} />
            )}
        </GlassCard>
    );
}
