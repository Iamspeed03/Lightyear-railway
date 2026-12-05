"use client";

import { useEffect, useState } from "react";
import { useWallets } from "@privy-io/react-auth/solana";
import { usePrivy } from "@privy-io/react-auth";
import { GlassCard } from "./ui/GlassCard";

interface Transaction {
    id: number;
    tx_signature: string;
    input_token: string;
    output_token: string;
    amount: string;
    tds_deducted: string;
    status: string;
    created_at: string;
}

export function TransactionHistory() {
    const { authenticated } = usePrivy();
    const { wallets } = useWallets();
    const wallet = wallets[0];
    const [txs, setTxs] = useState<Transaction[]>([]);
    const [loading, setLoading] = useState(true);
    const engineUrl = process.env.NEXT_PUBLIC_ENGINE_URL;

    useEffect(() => {
        if (!wallet?.address || !authenticated) {
            setLoading(false);
            return;
        }
        fetch(`${engineUrl}/api/transactions?wallet=${wallet.address}`)
            .then(r => r.json())
            .then(data => {
                setTxs(Array.isArray(data) ? data : []);
            })
            .catch(() => setTxs([]))
            .finally(() => setLoading(false));
    }, [wallet?.address, authenticated, engineUrl]);

    if (!authenticated || loading) return null;
    if (txs.length === 0) return null;

    return (
        <GlassCard className="w-full flex flex-col gap-3">
            <h2 className="text-base font-display font-medium text-text-main flex items-center gap-2">
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-secondary"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg>
                Transaction history
            </h2>
            <div className="flex flex-col divide-y divide-border-glass">
                {txs.map(tx => (
                    <div key={tx.id} className="py-3 flex items-center justify-between gap-3">
                        <div className="flex flex-col gap-0.5 min-w-0">
                            <span className="text-sm font-medium text-text-main">
                                {tx.input_token} → {tx.output_token}
                            </span>
                            <span className="text-xs text-text-muted">
                                TDS: {tx.tds_deducted} · {new Date(tx.created_at).toLocaleDateString('en-IN')}
                            </span>
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                            <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                                tx.status === "SUCCESS"
                                    ? "bg-green-900/30 text-green-400"
                                    : tx.status === "FAILED"
                                    ? "bg-red-900/30 text-red-400"
                                    : "bg-yellow-900/30 text-yellow-400"
                            }`}>
                                {tx.status}
                            </span>
                            <a
                                href={`https://solscan.io/tx/${tx.tx_signature}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-xs text-secondary hover:underline"
                                onClick={e => e.stopPropagation()}
                            >
                                Solscan
                            </a>
                            <a
                                href={`${engineUrl}/api/transactions/${tx.id}/tds-cert?wallet=${wallet?.address}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-xs text-text-muted hover:text-secondary hover:underline"
                                onClick={e => e.stopPropagation()}
                            >
                                TDS cert
                            </a>
                        </div>
                    </div>
                ))}
            </div>
        </GlassCard>
    );
}
