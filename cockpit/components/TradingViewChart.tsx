"use client";

import React, { useEffect, useRef } from 'react';

interface TradingViewChartProps {
    symbol: string;
    onClose: () => void;
}

export function TradingViewChart({ symbol, onClose }: TradingViewChartProps) {
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!containerRef.current) return;

        // Clear previous widget
        containerRef.current.innerHTML = '';

        // Map our symbols to TradingView format
        const tvSymbolMap: Record<string, string> = {
            BTC: 'BINANCE:BTCUSDT',
            ETH: 'BINANCE:ETHUSDT',
            SOL: 'BINANCE:SOLUSDT',
            DOGE: 'BINANCE:DOGEUSDT',
            PEPE: 'BINANCE:PEPEUSDT',
            BONK: 'BINANCE:BONKUSDT',
            JUP: 'BINANCE:JUPUSDT',
            WIF: 'BINANCE:WIFUSDT',
            FLOKI: 'BINANCE:FLOKIUSDT',
            RAY: 'BINANCE:RAYUSDT',
            PYTH: 'BINANCE:PYTHUSDT',
            RNDR: 'BINANCE:RNDRUSDT',
            JTO: 'BINANCE:JTOUSDT',
            W: 'BINANCE:WUSDT',
            USDC: 'BINANCE:USDCUSDT',
            USDT: 'BINANCE:USDCUSDT',
        };

        const tvSymbol = tvSymbolMap[symbol] || `BINANCE:${symbol}USDT`;

        const script = document.createElement('script');
        script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
        script.type = 'text/javascript';
        script.async = true;
        script.innerHTML = JSON.stringify({
            autosize: true,
            symbol: tvSymbol,
            interval: "60",
            timezone: "Etc/UTC",
            theme: "dark",
            style: "1", // Candlestick
            locale: "en",
            backgroundColor: "rgba(12, 16, 20, 1)",
            gridColor: "rgba(230, 235, 239, 0.04)",
            hide_top_toolbar: false,
            hide_legend: false,
            allow_symbol_change: false,
            save_image: false,
            calendar: false,
            hide_volume: false,
            support_host: "https://www.tradingview.com",
        });

        containerRef.current.appendChild(script);

        return () => {
            if (containerRef.current) {
                // eslint-disable-next-line react-hooks/exhaustive-deps
                containerRef.current.innerHTML = '';
            }
        };
    }, [symbol]);

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="w-[90vw] max-w-4xl h-[75vh] bg-base border border-border-glass rounded-2xl shadow-2xl overflow-hidden flex flex-col">
                {/* Header */}
                <div className="flex items-center justify-between px-5 py-3 border-b border-border-glass bg-surface/50">
                    <div className="flex items-center gap-3">
                        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-secondary"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"></polyline><polyline points="16 7 22 7 22 13"></polyline></svg>
                        <h3 className="text-lg font-display font-medium text-text-main">{symbol}/USDT</h3>
                        <span className="text-xs text-text-muted font-mono bg-base/50 px-2 py-0.5 rounded">Candlestick · 1H</span>
                    </div>
                    <button
                        onClick={onClose}
                        className="p-2 rounded-lg border border-border-glass hover:bg-surface-hover text-text-muted hover:text-text-main transition-colors"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                    </button>
                </div>

                {/* Chart Container */}
                <div className="flex-1 relative">
                    <div
                        ref={containerRef}
                        className="tradingview-widget-container w-full h-full"
                    />
                </div>
            </div>
        </div>
    );
}
