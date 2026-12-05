import React from 'react';
import { GlassCard } from './ui/GlassCard';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function TransactionReceipt({ quoteData }: { quoteData: any }) {
    if (!quoteData) return null;

    return (
        <GlassCard className="w-full flex flex-col gap-4 animate-in slide-in-from-bottom-4 duration-500 fill-mode-both">
            <h2 className="text-lg font-display font-medium text-text-main flex items-center gap-2">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-secondary"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>
                Route Secured
            </h2>

            <div className="space-y-4 text-sm mt-2">
                <div className="flex justify-between items-center text-text-muted">
                    <span>Gross Output</span>
                    <span className="font-mono text-text-main">
                        {Number(quoteData.compliance.gross_output) / 1000000} <span className="text-xs">USDC</span>
                    </span>
                </div>

                <div className="flex justify-between items-center text-text-muted">
                    <span className="flex items-center gap-1">
                        Network Fee
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="opacity-50"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>
                    </span>
                    <span className="font-mono text-text-main">~0.00005 <span className="text-xs">SOL</span></span>
                </div>

                <div className="flex justify-between items-center text-red-400 border-b border-border-glass pb-4">
                    <span>TDS Deduction (1%)</span>
                    <span className="font-mono">
                        - {Number(quoteData.compliance.tds_deducted) / 1000000} <span className="text-xs">USDC</span>
                    </span>
                </div>

                <div className="flex justify-between items-center pt-2">
                    <span className="font-medium text-text-main">Net to Wallet</span>
                    <span className="font-mono text-xl text-secondary text-glow">
                        {Number(quoteData.compliance.net_output) / 1000000} <span className="text-sm">USDC</span>
                    </span>
                </div>
            </div>
        </GlassCard>
    );
}
