"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ExternalLink,
  Moon,
  Search,
  Settings,
  Star,
  Sun,
  X,
} from "lucide-react";
import { useWalletBridge } from "./Providers";
import { useTerminal } from "./TerminalContext";
import { ENGINE_URL } from "../lib/engine";
import {
  fmtCompactUsd,
  fmtTokenUsd,
  shortAddr,
  type PulseToken,
  type TradingPreset,
} from "../lib/terminal-types";

export function TerminalShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { authenticated, login, logout, wallets } = useWalletBridge();
  const wallet = wallets[0];

  const {
    isNight,
    toggleTheme,
    presets,
    activePresetSlot,
    activePreset,
    setActivePresetSlot,
    savePreset,
    watchlist,
    toggleWatchlist,
    status,
    solBalanceUi,
    toast,
    dismissToast,
  } = useTerminal();

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PulseToken[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [watchOpen, setWatchOpen] = useState(false);
  const [presetOpen, setPresetOpen] = useState(false);
  const [editSlipPct, setEditSlipPct] = useState("0.50");
  const [editPrioritySol, setEditPrioritySol] = useState("0.001");

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setEditSlipPct((activePreset.slippageBps / 100).toFixed(2));
    setEditPrioritySol((activePreset.maxPriorityLamports / 1e9).toFixed(4));
  }, [activePreset]);

  // Global Cmd+K / Ctrl+K shortcut for token search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
      } else if (e.key === "Escape") {
        setSearchOpen(false);
        setWatchOpen(false);
        setPresetOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Outside click closes search dropdown
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  // Debounced token search
  useEffect(() => {
    const clean = query.trim();
    if (!clean) {
      setResults([]);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(
          `${ENGINE_URL}/api/tokens/search?q=${encodeURIComponent(clean)}`,
          { cache: "no-store", signal: controller.signal }
        );
        if (!res.ok) return;
        const json = await res.json();
        if (!controller.signal.aborted && Array.isArray(json?.tokens)) {
          setResults(json.tokens);
        }
      } catch {
        // Ignore aborted searches
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 220);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  const handlePresetSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const slipBps = Math.max(1, Math.min(5000, Math.round(Number(editSlipPct) * 100) || 50));
    const prioLamports = Math.max(
      50_000,
      Math.min(10_000_000, Math.round((Number(editPrioritySol) || 0.001) * 1e9))
    );
    const updated: TradingPreset = {
      ...activePreset,
      slippageBps: slipBps,
      maxPriorityLamports: prioLamports,
    };
    await savePreset(updated);
    setPresetOpen(false);
  };

  const navTabs = [
    { href: "/terminal/pulse", label: "Pulse", match: (p: string) => p === "/terminal/pulse" },
    {
      href: "/terminal",
      label: "Terminal",
      match: (p: string) =>
        p === "/terminal" ||
        (p.startsWith("/terminal/") &&
          p !== "/terminal/pulse" &&
          p !== "/terminal/portfolio" &&
          p !== "/terminal/history"),
    },
    {
      href: "/terminal/portfolio",
      label: "Portfolio",
      match: (p: string) => p === "/terminal/portfolio",
    },
    {
      href: "/terminal/history",
      label: "Receipts",
      match: (p: string) => p === "/terminal/history",
    },
  ];

  const slotLabel = status?.slot ? status.slot.toLocaleString("en-US") : "Syncing";

  return (
    <div className={`ly-term-shell ${isNight ? "theme-night" : "theme-paper"} tabular`}>
      <header className="ly-shell-top">
        <div className="ly-shell-left">
          <Link href="/" className="ly-shell-brand" aria-label="Lightyear home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={isNight ? "/brand/logo.svg" : "/brand/logo-ink.svg"}
              alt=""
              width={20}
              height={20}
            />
            <span>Lightyear</span>
          </Link>

          <nav className="ly-shell-tabs" aria-label="Trading workspace">
            {navTabs.map((tab) => {
              const active = tab.match(pathname);
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  className={`ly-shell-tab ${active ? "is-active" : ""}`}
                >
                  {tab.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="ly-shell-search" ref={searchBoxRef}>
          <div className="ly-shell-search-box">
            <Search size={14} strokeWidth={2} />
            <input
              ref={searchInputRef}
              value={query}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setSearchOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && results[0]) {
                  setSearchOpen(false);
                  setQuery("");
                  router.push(`/terminal/${results[0].mint}`);
                }
              }}
              placeholder="Search any Solana token or mint…"
              aria-label="Search Solana tokens"
            />
            <span className="ly-kbd mono">⌘K</span>
          </div>

          {searchOpen && query.trim().length > 0 && (
            <div className="ly-search-drop">
              {searching && results.length === 0 ? (
                <div className="ly-search-empty mono">Searching Solana pools…</div>
              ) : results.length === 0 ? (
                <div className="ly-search-empty mono">No liquid Solana pair found.</div>
              ) : (
                results.slice(0, 8).map((tok) => (
                  <Link
                    key={tok.mint}
                    href={`/terminal/${tok.mint}`}
                    onClick={() => {
                      setSearchOpen(false);
                      setQuery("");
                    }}
                    className="ly-search-row"
                  >
                    <div className="ly-search-id">
                      <strong>{tok.symbol}</strong>
                      <span>{tok.name}</span>
                      <code className="mono">{shortAddr(tok.mint)}</code>
                    </div>
                    <div className="ly-search-nums mono">
                      <b>{fmtTokenUsd(tok.priceUsd)}</b>
                      <span>MC {fmtCompactUsd(tok.marketCap)} · Liq {fmtCompactUsd(tok.liquidityUsd)}</span>
                    </div>
                  </Link>
                ))
              )}
            </div>
          )}
        </div>

        <div className="ly-shell-right">
          <div className="ly-watch-wrap">
            <button
              type="button"
              className="ly-shell-icon-btn"
              onClick={() => setWatchOpen((v) => !v)}
              aria-label="Watchlist"
              title="Watchlist"
            >
              <Star size={14} fill={watchlist.length > 0 ? "#ffca1c" : "none"} color={watchlist.length > 0 ? "#ffca1c" : "currentColor"} />
              <span className="mono">{watchlist.length}</span>
            </button>
            {watchOpen && (
              <div className="ly-watch-pop">
                <div className="ly-watch-pop-head">
                  <span className="mono">Watchlist ({watchlist.length})</span>
                  <button type="button" onClick={() => setWatchOpen(false)} aria-label="Close">
                    <X size={13} />
                  </button>
                </div>
                {watchlist.length === 0 ? (
                  <p className="ly-watch-empty">
                    Star any token on Pulse or Terminal to pin it here.
                  </p>
                ) : (
                  <ul className="ly-watch-list">
                    {watchlist.map((m) => (
                      <li key={m}>
                        <Link
                          href={`/terminal/${m}`}
                          onClick={() => setWatchOpen(false)}
                          className="mono"
                        >
                          {shortAddr(m, 6, 6)}
                        </Link>
                        <button
                          type="button"
                          onClick={() => void toggleWatchlist(m)}
                          aria-label="Remove"
                        >
                          <X size={12} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            className="ly-shell-icon-btn"
            onClick={toggleTheme}
            aria-label={isNight ? "Switch to Paper theme" : "Switch to Night theme"}
            title={isNight ? "Paper theme" : "Night theme"}
          >
            {isNight ? <Sun size={14} /> : <Moon size={14} />}
          </button>

          {authenticated && wallet ? (
            <button
              type="button"
              className="ly-wallet-pill mono"
              onClick={() => void logout()}
              title="Connected Solana wallet (click to disconnect)"
            >
              <span className="ly-wallet-dot" />
              <span>{solBalanceUi.toFixed(2)} SOL</span>
              <span className="ly-wallet-addr">{shortAddr(wallet.address)}</span>
            </button>
          ) : (
            <button type="button" className="ly-connect-btn" onClick={() => login()}>
              Connect Wallet
            </button>
          )}
        </div>
      </header>

      <div className="ly-shell-body">{children}</div>

      {toast && (
        <div className={`ly-toast is-${toast.kind}`} role="status">
          <div className="ly-toast-txt">
            <span>{toast.title}</span>
            {toast.signature && (
              <a
                href={`https://solscan.io/tx/${toast.signature}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mono"
              >
                Solscan <ExternalLink size={11} />
              </a>
            )}
          </div>
          <button type="button" onClick={dismissToast} aria-label="Dismiss notification">
            <X size={13} />
          </button>
        </div>
      )}

      <footer className="ly-status-bar mono">
        <div className="ly-status-left">
          <div className="ly-preset-group" role="group" aria-label="Execution presets">
            {presets.map((p) => (
              <button
                key={p.presetSlot}
                type="button"
                className={`ly-p-pill ${activePresetSlot === p.presetSlot ? "is-active" : ""}`}
                onClick={() => setActivePresetSlot(p.presetSlot)}
              >
                P{p.presetSlot}
              </button>
            ))}
            <button
              type="button"
              className="ly-p-gear"
              onClick={() => setPresetOpen((v) => !v)}
              title="Customize active preset"
              aria-label="Edit preset"
            >
              <Settings size={12} />
            </button>
          </div>

          {presetOpen && (
            <form className="ly-preset-pop" onSubmit={(e) => void handlePresetSave(e)}>
              <div className="ly-preset-pop-head">
                <strong>Preset P{activePresetSlot}</strong>
                <button type="button" onClick={() => setPresetOpen(false)}>
                  <X size={12} />
                </button>
              </div>
              <label>
                <span>Slippage (%)</span>
                <input
                  value={editSlipPct}
                  onChange={(e) => setEditSlipPct(e.target.value)}
                  inputMode="decimal"
                />
              </label>
              <label>
                <span>Max Priority Fee (SOL)</span>
                <input
                  value={editPrioritySol}
                  onChange={(e) => setEditPrioritySol(e.target.value)}
                  inputMode="decimal"
                />
              </label>
              <button type="submit" className="ly-preset-save">
                Save P{activePresetSlot}
              </button>
            </form>
          )}

          {authenticated && wallet && (
            <span className="ly-status-bal">SOL {solBalanceUi.toFixed(3)}</span>
          )}
        </div>

        <div className="ly-status-center">
          <span>
            SOL <b>{status?.solPriceUsd ? fmtTokenUsd(status.solPriceUsd) : "—"}</b>
          </span>
          <span>
            ETH <b>{status?.ethPriceUsd ? fmtTokenUsd(status.ethPriceUsd) : "—"}</b>
          </span>
          <span>
            BTC <b>{status?.btcPriceUsd ? fmtTokenUsd(status.btcPriceUsd) : "—"}</b>
          </span>
        </div>

        <div className="ly-status-right">
          <span className={`ly-rpc-badge ${status?.rpcStatus === "degraded" ? "is-warn" : ""}`}>
            <Activity size={11} />
            <span>
              Rust Engine · {status?.rpcStatus === "helius" ? "Helius RPC" : "Solana RPC"} · #{slotLabel}
            </span>
          </span>
          <Link href="/terminal/history" className="ly-status-link">
            Receipts
          </Link>
        </div>
      </footer>
    </div>
  );
}
