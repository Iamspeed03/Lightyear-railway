"use client";

import { useState } from "react";
import { usePrivy } from "@privy-io/react-auth";

interface KYCModalProps {
    onClose: () => void;
    onSuccess: () => void;
}

const panRegex = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;

export function KYCModal({ onClose, onSuccess }: KYCModalProps) {
    const { user } = usePrivy();
    const [pan, setPan] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const [submitted, setSubmitted] = useState(false);
    const engineUrl = process.env.NEXT_PUBLIC_ENGINE_URL;

    const handleSubmit = async () => {
        const upper = pan.toUpperCase().trim();
        if (!panRegex.test(upper)) {
            setError("Invalid PAN format. Must be like ABCDE1234F");
            return;
        }
        setError("");
        setLoading(true);
        try {
            const res = await fetch(`${engineUrl}/api/users/kyc`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    privy_id: user?.id,
                    pan_number: upper,
                }),
            });
            if (!res.ok) {
                const msg = await res.text();
                setError(msg || "Submission failed. Please try again.");
                return;
            }
            setSubmitted(true);
            setTimeout(onSuccess, 1500);
        } catch {
            setError("Network error. Please try again.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
            <div className="w-full max-w-md mx-4 bg-base border border-border-glass rounded-2xl shadow-2xl p-6 flex flex-col gap-5">
                <div className="flex items-start justify-between">
                    <div className="flex flex-col gap-1">
                        <h2 className="text-lg font-display font-medium text-text-main">Complete KYC</h2>
                        <p className="text-sm text-text-muted">Required under Section 194S of the Income Tax Act for swaps above ₹50,000</p>
                    </div>
                    <button onClick={onClose} className="p-1.5 rounded-lg text-text-muted hover:text-text-main hover:bg-surface transition-colors">
                        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                    </button>
                </div>

                {submitted ? (
                    <div className="flex flex-col items-center gap-3 py-6">
                        <div className="w-12 h-12 rounded-full bg-green-900/30 flex items-center justify-center">
                            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-green-400"><polyline points="20 6 9 17 4 12"></polyline></svg>
                        </div>
                        <p className="text-sm text-text-main font-medium">PAN submitted successfully</p>
                        <p className="text-xs text-text-muted text-center">Your KYC is under review. You will be verified shortly.</p>
                    </div>
                ) : (
                    <>
                        <div className="flex flex-col gap-2">
                            <label className="text-sm font-medium text-text-main">PAN Number</label>
                            <input
                                type="text"
                                value={pan}
                                onChange={e => { setPan(e.target.value.toUpperCase()); setError(""); }}
                                placeholder="ABCDE1234F"
                                maxLength={10}
                                className="w-full px-4 py-3 rounded-xl bg-surface border border-border-glass text-text-main font-mono text-sm placeholder-text-muted focus:outline-none focus:border-secondary/50 transition-colors uppercase tracking-widest"
                            />
                            {error && (
                                <p className="text-xs text-red-400">{error}</p>
                            )}
                            <p className="text-xs text-text-muted">Your PAN is stored securely and used only for TDS compliance.</p>
                        </div>

                        <div className="flex gap-3">
                            <button
                                onClick={onClose}
                                className="flex-1 py-3 rounded-xl border border-border-glass text-text-muted hover:text-text-main hover:bg-surface transition-colors text-sm"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleSubmit}
                                disabled={loading || pan.length !== 10}
                                className="flex-1 py-3 rounded-xl bg-primary hover:bg-primary-hover text-white font-medium text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {loading ? "Submitting..." : "Submit PAN"}
                            </button>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
