"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  Pause,
  Play,
  SlidersHorizontal,
  Star,
  Zap,
} from "lucide-react";
import { useTerminal } from "../../../components/TerminalContext";
import { ENGINE_URL } from "../../../lib/engine";
import { SOL_MINT, toAtomicUnits } from "../../../lib/tokens";
import {
  fmtAge,
  fmtCompactUsd,
  fmtTokenUsd,
  shortAddr,
  type PulseResponse,
  type PulseToken,
} from "../../../lib/terminal-types";

const QUICK_SOL_OPTIONS = ["0.05", "0.1", "0.25", "0.5"];

export default function PulsePage() {
  const {
    presets,
    activePresetSlot,
    activePreset,
    setActivePresetSlot,
    isWatched,
    toggleWatchlist,
    executeSignedSwap,
    pushToast,
  } = useTerminal();

  const [pulse, setPulse] = useState<PulseResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [quickSol, setQuickSol] = useState("0.1");
  const [paused, setPaused] = useState(false);
  const [hoverPaused, setHoverPaused] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [minLiqUsd, setMinLiqUsd] = useState(0);
  const [colFilter, setColFilter] = useState({ new: "", stretch: "", migrated: "" });
  const [mobileCol, setMobileCol] = useState<"new" | "stretch" | "migrated">("new");
  const [buyingMint, setBuyingMint] = useState<string | null>(null);
  const [copiedMint, setCopiedMint] = useState<string | null>(null);

  const loadPulse = useCallback(async () => {
    try {
      const res = await fetch(`${ENGINE_URL}/api/pulse`, { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as PulseResponse;
      if (json && Array.isArray(json.newPairs)) {
        setPulse(json);
      }
    } catch {
      // Retain prior snapshot cleanly
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPulse();
  }, [loadPulse]);

  // Poll every 10s unless manually paused, card hovered, or tab hidden
  useEffect(() => {
    const id = window.setInterval(() => {
      if (paused || hoverPaused || (typeof document !== "undefined" && document.hidden)) {
        return;
      }
      void loadPulse();
    }, 10_000);
    return () => window.clearInterval(id);
  }, [paused, hoverPaused, loadPulse]);

  const handleQuickBuy = async (e: React.MouseEvent, tok: PulseToken) => {
    e.preventDefault();
    e.stopPropagation();
    const atomic = toAtomicUnits(quickSol, 9);
    if (!atomic) {
      pushToast({ kind: "error", title: "Enter a valid Quick-Buy SOL amount." });
      return;
    }

    setBuyingMint(tok.mint);
    try {
      await executeSignedSwap({
        inputMint: SOL_MINT,
        outputMint: tok.mint,
        atomicAmount: atomic,
        inputSymbol: "SOL",
        outputSymbol: tok.symbol,
        inputDecimals: 9,
        outputDecimals: tok.decimals ?? 6,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Quick-Buy cancelled.";
      pushToast({ kind: "error", title: msg.slice(0, 140) });
    } finally {
      setBuyingMint(null);
    }
  };

  const handleCopyMint = (e: React.MouseEvent, mint: string) => {
    e.preventDefault();
    e.stopPropagation();
    void navigator.clipboard?.writeText(mint);
    setCopiedMint(mint);
    window.setTimeout(() => setCopiedMint((m) => (m === mint ? null : m)), 1200);
  };

  const filterList = useCallback(
    (items: PulseToken[] | undefined, queryText: string) => {
      const list = items ?? [];
      const q = queryText.trim().toLowerCase();
      return list.filter((tok) => {
        if (minLiqUsd > 0 && tok.liquidityUsd < minLiqUsd) return false;
        if (!q) return true;
        return (
          tok.symbol.toLowerCase().includes(q) ||
          tok.name.toLowerCase().includes(q) ||
          tok.mint.toLowerCase().includes(q)
        );
      });
    },
    [minLiqUsd]
  );

  const cols = useMemo(
    () => [
      {
        key: "new" as const,
        title: "New Pairs",
        subtitle: "Newest Solana pools",
        items: filterList(pulse?.newPairs, colFilter.new),
        query: colFilter.new,
      },
      {
        key: "stretch" as const,
        title: "Final Stretch",
        subtitle: "High 5m momentum",
        items: filterList(pulse?.finalStretch, colFilter.stretch),
        query: colFilter.stretch,
      },
      {
        key: "migrated" as const,
        title: "Migrated",
        subtitle: "Established deep pools",
        items: filterList(pulse?.migrated, colFilter.migrated),
        query: colFilter.migrated,
      },
    ],
    [pulse, colFilter, filterList]
  );

  return (
    <div className="ly-pulse-page">
      <div className="ly-pulse-bar">
        <div className="ly-pulse-title-group">
          <h1>Pulse</h1>
          <span className={`ly-pulse-live mono ${paused || hoverPaused ? "is-paused" : ""}`}>
            <span className="ly-dot" />
            {hoverPaused ? "Hover paused" : paused ? "Paused" : "Live 10s"}
          </span>
        </div>

        <div className="ly-pulse-controls">
          <div className="ly-qb-box">
            <span className="mono">Quick Buy</span>
            <div className="ly-qb-pills">
              {QUICK_SOL_OPTIONS.map((v) => (
                <button
                  key={v}
                  type="button"
                  className={`mono ${quickSol === v ? "is-active" : ""}`}
                  onClick={() => setQuickSol(v)}
                >
                  {v}
                </button>
              ))}
              <input
                value={quickSol}
                onChange={(e) => setQuickSol(e.target.value.replace(/[^0-9.]/g, ""))}
                inputMode="decimal"
                aria-label="Custom Quick-Buy SOL amount"
                className="mono"
              />
              <span className="mono">SOL</span>
            </div>
          </div>

          <div className="ly-pulse-p-pills" role="group" aria-label="Preset selector">
            {presets.map((p) => (
              <button
                key={p.presetSlot}
                type="button"
                className={`mono ${activePresetSlot === p.presetSlot ? "is-active" : ""}`}
                onClick={() => setActivePresetSlot(p.presetSlot)}
                title={`Slippage ${(p.slippageBps / 100).toFixed(2)}% · Max priority ${(
                  p.maxPriorityLamports / 1e9
                ).toFixed(4)} SOL`}
              >
                P{p.presetSlot}
              </button>
            ))}
          </div>

          <div className="ly-pulse-filter-wrap">
            <button
              type="button"
              className={`ly-pulse-btn mono ${minLiqUsd > 0 ? "is-active" : ""}`}
              onClick={() => setFilterOpen((v) => !v)}
            >
              <SlidersHorizontal size={13} />
              <span>Filter</span>
            </button>
            {filterOpen && (
              <div className="ly-filter-pop">
                <div className="ly-filter-head mono">Min Liquidity (USD)</div>
                <div className="ly-filter-opts">
                  {[0, 10_000, 50_000, 250_000].map((v) => (
                    <button
                      key={v}
                      type="button"
                      className={`mono ${minLiqUsd === v ? "is-active" : ""}`}
                      onClick={() => {
                        setMinLiqUsd(v);
                        setFilterOpen(false);
                      }}
                    >
                      {v === 0 ? "All Pools" : `>= ${fmtCompactUsd(v)}`}
                    </button>
                  ))}
                </div>
                <div className="ly-filter-note mono">
                  Active preset: P{activePresetSlot} ({(activePreset.slippageBps / 100).toFixed(2)}%
                  slip)
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            className={`ly-pulse-btn mono ${paused ? "is-active" : ""}`}
            onClick={() => setPaused((v) => !v)}
          >
            {paused ? <Play size={13} /> : <Pause size={13} />}
            <span>{paused ? "Resume" : "Pause"}</span>
          </button>
        </div>
      </div>

      {/* Mobile column switcher */}
      <div className="ly-pulse-mob-tabs">
        {cols.map((c) => (
          <button
            key={c.key}
            type="button"
            className={mobileCol === c.key ? "is-active" : ""}
            onClick={() => setMobileCol(c.key)}
          >
            {c.title} ({c.items.length})
          </button>
        ))}
      </div>

      <div className="ly-pulse-cols">
        {cols.map((col) => (
          <section
            key={col.key}
            className={`ly-pulse-col ${mobileCol === col.key ? "is-mob-active" : ""}`}
            onMouseEnter={() => setHoverPaused(true)}
            onMouseLeave={() => setHoverPaused(false)}
          >
            <header className="ly-pulse-col-head">
              <div>
                <h2>{col.title}</h2>
                <span>{col.subtitle}</span>
              </div>
              <input
                value={col.query}
                onChange={(e) =>
                  setColFilter((prev) => ({ ...prev, [col.key]: e.target.value }))
                }
                placeholder="Filter…"
                aria-label={`Filter ${col.title}`}
                className="mono"
              />
            </header>

            <div className="ly-pulse-list">
              {loading && !pulse ? (
                <div className="ly-pulse-empty mono">Loading Solana liquidity feeds…</div>
              ) : col.items.length === 0 ? (
                <div className="ly-pulse-empty mono">No matching pairs in this column.</div>
              ) : (
                col.items.map((tok) => {
                  const totalTx5m = tok.txns5mBuys + tok.txns5mSells;
                  const buyPct =
                    totalTx5m > 0 ? Math.round((tok.txns5mBuys / totalTx5m) * 100) : 50;
                  const watched = isWatched(tok.mint);
                  const chgUp = tok.priceChange5m >= 0;

                  return (
                    <Link
                      key={`${col.key}-${tok.mint}`}
                      href={`/terminal/${tok.mint}`}
                      className="ly-pcard"
                    >
                      <div className="ly-pcard-left">
                        <div className="ly-pcard-avatar">
                          {tok.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={tok.imageUrl} alt={tok.symbol} />
                          ) : (
                            <span>{tok.symbol.slice(0, 2)}</span>
                          )}
                        </div>
                        <button
                          type="button"
                          className="ly-pcard-star"
                          aria-label={watched ? "Remove from watchlist" : "Add to watchlist"}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            void toggleWatchlist(tok.mint);
                          }}
                        >
                          <Star
                            size={12}
                            fill={watched ? "#ffca1c" : "none"}
                            color={watched ? "#ffca1c" : "currentColor"}
                          />
                        </button>
                      </div>

                      <div className="ly-pcard-mid">
                        <div className="ly-pcard-title">
                          <strong>{tok.symbol}</strong>
                          <span className="ly-pcard-name">{tok.name}</span>
                          <span className="ly-pcard-dex mono">{tok.dexId}</span>
                        </div>

                        <div className="ly-pcard-meta mono">
                          <span>{fmtAge(tok.createdAt)}</span>
                          <button
                            type="button"
                            className="ly-copy-mint"
                            onClick={(e) => handleCopyMint(e, tok.mint)}
                            title="Copy mint address"
                          >
                            {shortAddr(tok.mint)}
                            {copiedMint === tok.mint ? <Check size={10} /> : <Copy size={10} />}
                          </button>
                          <span>Liq {fmtCompactUsd(tok.liquidityUsd)}</span>
                        </div>

                        <div className="ly-pcard-flow">
                          <div className="ly-flow-track" title={`5m Buys ${buyPct}%`}>
                            <span className="is-buy" style={{ width: `${buyPct}%` }} />
                            <span className="is-sell" style={{ width: `${100 - buyPct}%` }} />
                          </div>
                          <span className={`mono ${chgUp ? "is-up" : "is-down"}`}>
                            {chgUp ? "+" : ""}
                            {tok.priceChange5m.toFixed(1)}% 5m
                          </span>
                        </div>
                      </div>

                      <div className="ly-pcard-right">
                        <div className="ly-pcard-nums mono">
                          <div>
                            <small>MC</small>
                            <b>{fmtCompactUsd(tok.marketCap)}</b>
                          </div>
                          <div>
                            <small>V</small>
                            <span>{fmtCompactUsd(tok.volume24h)}</span>
                          </div>
                          <div>
                            <small>PX</small>
                            <span>{fmtTokenUsd(tok.priceUsd)}</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          className="ly-qb-cta mono"
                          disabled={buyingMint === tok.mint}
                          onClick={(e) => void handleQuickBuy(e, tok)}
                        >
                          <Zap size={11} />
                          <span>
                            {buyingMint === tok.mint ? "Signing…" : `Buy ${quickSol} SOL`}
                          </span>
                        </button>
                      </div>
                    </Link>
                  );
                })
              )}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
