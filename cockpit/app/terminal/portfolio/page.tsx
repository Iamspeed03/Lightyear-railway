"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Star } from "lucide-react";
import { useWalletBridge } from "../../../components/Providers";
import { useTerminal } from "../../../components/TerminalContext";
import { ENGINE_URL } from "../../../lib/engine";
import {
  fmtCompactUsd,
  fmtTokenUsd,
  shortAddr,
  type LimitOrder,
  type PortfolioResponse,
} from "../../../lib/terminal-types";

export default function PortfolioPage() {
  const { authenticated, login, wallets } = useWalletBridge();
  const wallet = wallets[0];
  const { watchlist, toggleWatchlist } = useTerminal();

  const [portfolio, setPortfolio] = useState<PortfolioResponse | null>(null);
  const [orders, setOrders] = useState<LimitOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadPortfolio = useCallback(
    async (forceRefresh = false) => {
      if (!authenticated || !wallet?.address) {
        setPortfolio(null);
        setOrders([]);
        return;
      }
      setLoading(true);
      setError("");
      try {
        const refreshSuffix = forceRefresh ? "&refresh=true" : "";
        const [portRes, ordRes] = await Promise.all([
          fetch(
            `${ENGINE_URL}/api/portfolio?wallet=${encodeURIComponent(
              wallet.address
            )}${refreshSuffix}`,
            { cache: "no-store" }
          ),
          fetch(
            `${ENGINE_URL}/api/orders?wallet=${encodeURIComponent(wallet.address)}`,
            { cache: "no-store" }
          ),
        ]);
        if (portRes.ok) {
          setPortfolio((await portRes.json()) as PortfolioResponse);
        } else {
          setError(await portRes.text());
        }
        if (ordRes.ok) {
          const oj = await ordRes.json();
          setOrders(Array.isArray(oj?.orders) ? oj.orders : []);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load portfolio.");
      } finally {
        setLoading(false);
      }
    },
    [authenticated, wallet?.address]
  );

  useEffect(() => {
    void loadPortfolio(false);
  }, [loadPortfolio]);

  if (!authenticated || !wallet?.address) {
    return (
      <div className="ly-port-page">
        <div className="ly-port-empty-card">
          <h1>Portfolio & Positions</h1>
          <p>
            Connect your Solana wallet to inspect SPL & Token-2022 holdings, cost basis from
            confirmed swaps, open limit orders, and watchlist tokens.
          </p>
          <button type="button" className="ly-connect-btn" onClick={() => login()}>
            Connect Wallet
          </button>
        </div>
      </div>
    );
  }

  const pnlPositive = (portfolio?.totalPnlUsd ?? 0) >= 0;

  return (
    <div className="ly-port-page">
      <div className="ly-port-head">
        <div>
          <h1>Portfolio</h1>
          <p className="mono">{wallet.address}</p>
        </div>
        <button
          type="button"
          className="ly-pulse-btn mono"
          onClick={() => void loadPortfolio(true)}
          disabled={loading}
        >
          <RefreshCw size={13} className={loading ? "spin" : ""} />
          <span>{loading ? "Refreshing…" : "Refresh Balances"}</span>
        </button>
      </div>

      {error && <div className="ly-port-err mono">{error}</div>}

      <div className="ly-port-stats">
        <div className="ly-port-stat">
          <span className="mono">Total Balance USD</span>
          <strong>{fmtCompactUsd(portfolio?.totalBalanceUsd ?? 0)}</strong>
        </div>
        <div className="ly-port-stat">
          <span className="mono">SOL Balance</span>
          <strong>{(portfolio?.solBalance ?? 0).toFixed(4)} SOL</strong>
        </div>
        <div className="ly-port-stat">
          <span className="mono">Net PnL</span>
          <strong className={pnlPositive ? "is-up" : "is-down"}>
            {pnlPositive ? "+" : ""}
            {fmtCompactUsd(portfolio?.totalPnlUsd ?? 0)}
          </strong>
        </div>
        <div className="ly-port-stat">
          <span className="mono">Open Limit Orders</span>
          <strong>{portfolio?.openOrdersCount ?? orders.filter((o) => o.status === "open" || o.status === "triggered").length}</strong>
        </div>
        <div className="ly-port-stat">
          <span className="mono">Verified Swaps</span>
          <strong>{portfolio?.totalSwapsCount ?? 0}</strong>
        </div>
      </div>

      <section className="ly-port-panel">
        <div className="ly-port-panel-head">
          <h2>Active Positions</h2>
          <Link href="/terminal/history" className="ly-port-link mono">
            Full 1% TDS Receipts →
          </Link>
        </div>

        <div className="ly-port-table-wrap">
          <table className="ly-port-table">
            <thead>
              <tr>
                <th>Token</th>
                <th>Holding</th>
                <th>Price</th>
                <th>Value</th>
                <th>Bought</th>
                <th>Sold</th>
                <th>PnL</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {!portfolio?.positions?.length ? (
                <tr>
                  <td colSpan={8} className="ly-port-td-empty mono">
                    {loading
                      ? "Scanning SPL & Token-2022 accounts…"
                      : "No non-zero SPL balances or swap history found for this wallet."}
                  </td>
                </tr>
              ) : (
                portfolio.positions.map((pos) => {
                  const posUp = pos.pnlUsd >= 0;
                  return (
                    <tr key={pos.mint}>
                      <td>
                        <div className="ly-port-tok">
                          <strong>{pos.symbol}</strong>
                          <span className="mono">{shortAddr(pos.mint)}</span>
                        </div>
                      </td>
                      <td className="mono">{pos.holdingAmount.toLocaleString("en-US", { maximumFractionDigits: 4 })}</td>
                      <td className="mono">{fmtTokenUsd(pos.priceUsd)}</td>
                      <td className="mono">
                        <b>{fmtCompactUsd(pos.holdingUsd)}</b>
                      </td>
                      <td className="mono">{fmtCompactUsd(pos.boughtUsd)}</td>
                      <td className="mono">{fmtCompactUsd(pos.soldUsd)}</td>
                      <td className={`mono ${pos.boughtUsd > 0 ? (posUp ? "is-up" : "is-down") : ""}`}>
                        {pos.boughtUsd > 0
                          ? `${posUp ? "+" : ""}${fmtCompactUsd(pos.pnlUsd)} (${pos.pnlPct.toFixed(1)}%)`
                          : "—"}
                      </td>
                      <td className="ly-port-act">
                        <Link href={`/terminal/${pos.mint}`} className="ly-port-trade mono">
                          Trade →
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="ly-port-panel">
        <div className="ly-port-panel-head">
          <h2>Watchlist ({watchlist.length})</h2>
          <Link href="/terminal/pulse" className="ly-port-link mono">
            Discover on Pulse →
          </Link>
        </div>

        {watchlist.length === 0 ? (
          <p className="ly-port-sub mono">
            Star any token on Pulse or Terminal to track it here.
          </p>
        ) : (
          <div className="ly-port-watch-grid">
            {watchlist.map((mint) => (
              <div key={mint} className="ly-port-watch-card">
                <Link href={`/terminal/${mint}`} className="mono">
                  {shortAddr(mint, 6, 6)}
                </Link>
                <button
                  type="button"
                  onClick={() => void toggleWatchlist(mint)}
                  aria-label="Remove from watchlist"
                >
                  <Star size={13} fill="#ffca1c" color="#ffca1c" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
