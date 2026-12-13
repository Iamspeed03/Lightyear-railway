"use client";

import Link from "next/link";
import { useTheme } from "next-themes";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, ExternalLink, Moon, RefreshCw, Sun } from "lucide-react";
import { useWalletBridge } from "../../../components/Providers";
import { ENGINE_URL } from "../../../lib/engine";

type ReceiptTx = {
  id: number;
  tx_signature: string;
  input_token: string;
  output_token: string;
  amount: string;
  out_amount?: string | null;
  route_summary?: string | null;
  tds_deducted: string;
  status: string;
  created_at: string;
};

export default function TerminalHistoryPage() {
  const { authenticated, login, logout, wallets } = useWalletBridge();
  const wallet = wallets[0];
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  const [txs, setTxs] = useState<ReceiptTx[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setMounted(true);
  }, []);

  const isNight = mounted && resolvedTheme === "dark";

  const loadReceipts = useCallback(async () => {
    if (!authenticated || !wallet?.address) {
      setTxs([]);
      return;
    }

    setLoading(true);
    setError("");
    try {
      const res = await fetch(
        `${ENGINE_URL}/api/transactions?wallet=${encodeURIComponent(wallet.address)}`,
        { cache: "no-store" }
      );
      if (!res.ok) throw new Error(await res.text());
      const rows = await res.json();
      setTxs(Array.isArray(rows) ? (rows as ReceiptTx[]) : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load execution receipts.");
    } finally {
      setLoading(false);
    }
  }, [authenticated, wallet?.address]);

  useEffect(() => {
    if (!authenticated || !wallet?.address) {
      setTxs([]);
      return;
    }
    void loadReceipts();
  }, [authenticated, wallet?.address, loadReceipts]);

  const summary = useMemo(() => {
    const confirmed = txs.filter((t) => t.status === "SUCCESS").length;
    const pending = txs.filter((t) => t.status !== "SUCCESS" && t.status !== "FAILED").length;
    return { total: txs.length, confirmed, pending };
  }, [txs]);

  const exportCsv = () => {
    if (!txs.length) return;
    const header = [
      "id",
      "tx_signature",
      "input_token",
      "output_token",
      "amount_paid",
      "amount_received",
      "route_summary",
      "tds_estimate",
      "status",
      "created_at",
    ];
    const lines = [
      header.join(","),
      ...txs.map((t) =>
        [
          t.id,
          t.tx_signature,
          t.input_token,
          t.output_token,
          t.amount,
          t.out_amount ?? "",
          t.route_summary ?? "",
          t.tds_deducted,
          t.status,
          t.created_at,
        ]
          .map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`)
          .join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lightyear-tds-receipts-${wallet?.address?.slice(0, 6) || "wallet"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main className={`hist ${isNight ? "theme-night" : "theme-paper"} tabular`}>
      <style jsx>{`
        .hist {
          min-height: 100vh;
          background: var(--ground);
          color: var(--ink);
          font-family: var(--font-sans), "Archivo", system-ui, sans-serif;
          font-variant-numeric: tabular-nums;
        }
        .hist.theme-paper {
          --ground: #eceeeb;
          --raise: #e3e6e1;
          --sheet: #f5f6f3;
          --ink: #0b0c0e;
          --ink-2: #4b545b;
          --ink-3: #5d666d;
          --rule: #0b0c0e;
          --rule-soft: #cfd3ce;
          --star: #ffca1c;
          --star-ink: #0b0c0e;
          --cta-bg: #0071e3;
          --cta-hover: #0077ed;
          --cta-active: #0062cc;
          --cta-ink: #ffffff;
          --cta-border: #0071e3;
          --bid: #1a7f50;
          --ask: #b8452e;
          --warn: #8a5a00;
          --good-bg: #d8ecdf;
          --bad-bg: #f6ddd5;
          --warn-bg: #fbecc4;
        }
        .hist.theme-night {
          --ground: #000000;
          --raise: #09090b;
          --sheet: #050507;
          --ink: #eef1f3;
          --ink-2: #aeb6bd;
          --ink-3: #7d8790;
          --rule: #1d1f24;
          --rule-soft: #16181c;
          --star: #ffca1c;
          --star-ink: #0b0c0e;
          --cta-bg: #0071e3;
          --cta-hover: #0077ed;
          --cta-active: #0062cc;
          --cta-ink: #ffffff;
          --cta-border: #0071e3;
          --bid: #3fbf7f;
          --ask: #ef6a4c;
          --warn: #f0b43a;
          --good-bg: rgba(63, 191, 127, 0.14);
          --bad-bg: rgba(239, 106, 76, 0.14);
          --warn-bg: rgba(240, 180, 58, 0.12);
        }
        :where(.hist button) {
          font: inherit;
          color: inherit;
          background: transparent;
          border: 0;
          cursor: pointer;
        }
        .hist-top {
          height: 58px;
          padding: 0 16px;
          border-bottom: 2px solid var(--rule);
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 14px;
          position: sticky;
          top: 0;
          background: var(--ground);
          z-index: 20;
        }
        .hist-left {
          display: flex;
          align-items: center;
          gap: 18px;
        }
        .hist-brand {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          font-size: 15px;
          font-weight: 600;
          font-variation-settings: "wdth" 112;
        }
        .hist-links {
          display: flex;
          gap: 18px;
          font-size: 13.5px;
          color: var(--ink-2);
        }
        .hist-links :global(a:hover),
        .hist-links .on {
          color: var(--ink);
          text-decoration: underline;
          text-underline-offset: 4px;
          font-weight: 600;
        }
        .hist-tools {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .tool-btn {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          min-height: 36px;
          padding: 0 12px;
          border-radius: 999px;
          border: 1px solid var(--rule-soft);
          font-weight: 600;
          font-size: 13px;
        }
        .tool-btn:hover {
          border-color: var(--ink);
        }
        .tool-btn.icon {
          width: 36px;
          justify-content: center;
          padding: 0;
        }
        .hist .cta-pill {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          min-height: 36px;
          padding: 0 16px;
          border-radius: 999px;
          background: var(--cta-bg);
          color: var(--cta-ink);
          border: 1px solid var(--cta-border);
          font-weight: 700;
          font-size: 13.5px;
        }
        .hist .cta-pill:hover:not(:disabled) {
          background: var(--cta-hover);
        }
        .hist .cta-pill:active:not(:disabled) {
          background: var(--cta-active);
        }
        .wrap {
          max-width: 1180px;
          margin: 0 auto;
          padding: 36px max(5vw, 16px) 72px;
        }
        .head {
          display: flex;
          justify-content: space-between;
          align-items: flex-end;
          gap: 20px;
          flex-wrap: wrap;
          padding-bottom: 24px;
          border-bottom: 2px solid var(--rule);
        }
        .head h1 {
          margin: 8px 0 0;
          font-family: var(--font-serif), "Instrument Serif", Georgia, serif;
          font-size: clamp(38px, 5vw, 64px);
          font-weight: 400;
          line-height: 0.96;
        }
        .head p {
          margin: 10px 0 0;
          color: var(--ink-2);
          max-width: 56ch;
          font-size: 15px;
        }
        .kicker {
          font-size: 13px;
          font-weight: 600;
          color: var(--ink-2);
        }
        .actions {
          display: flex;
          gap: 10px;
          flex-wrap: wrap;
        }
        .stats {
          margin-top: 24px;
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          border-top: 1px solid var(--rule-soft);
          border-bottom: 1px solid var(--rule);
        }
        .stat {
          padding: 16px;
          border-right: 1px solid var(--rule-soft);
        }
        .stat:last-child {
          border-right: 0;
        }
        .stat span {
          display: block;
          font-size: 12px;
          color: var(--ink-3);
        }
        .stat strong {
          display: block;
          margin-top: 4px;
          font-size: 32px;
          font-weight: 300;
          font-variation-settings: "wdth" 68;
          line-height: 1;
        }
        .box {
          margin-top: 24px;
          background: var(--sheet);
          border: 1px solid var(--rule-soft);
          overflow-x: auto;
        }
        .empty {
          padding: 48px 24px;
          text-align: center;
          display: grid;
          gap: 14px;
          justify-items: center;
        }
        .empty p {
          margin: 0;
          color: var(--ink-2);
          max-width: 44ch;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          font-size: 13px;
        }
        th {
          text-align: left;
          padding: 10px 14px;
          border-bottom: 1px solid var(--rule);
          color: var(--ink-3);
          font-weight: 500;
          font-size: 12px;
        }
        td {
          padding: 12px 14px;
          border-bottom: 1px solid var(--rule-soft);
        }
        tr:last-child td {
          border-bottom: 0;
        }
        .mono {
          font-family: var(--font-mono), monospace;
        }
        .chip {
          display: inline-flex;
          padding: 2px 8px;
          border-radius: 999px;
          font-size: 11px;
          font-weight: 600;
        }
        .chip.ok {
          background: var(--good-bg);
          color: var(--bid);
        }
        .chip.fail {
          background: var(--bad-bg);
          color: var(--ask);
        }
        .chip.wait {
          background: var(--warn-bg);
          color: var(--warn);
        }
        .links {
          display: flex;
          gap: 14px;
          font-weight: 600;
          font-size: 12.5px;
        }
        .links a {
          text-decoration: underline;
          text-underline-offset: 3px;
        }
        @media (max-width: 720px) {
          .hist-links {
            display: none;
          }
          .stats {
            grid-template-columns: 1fr;
          }
          .stat {
            border-right: 0;
            border-bottom: 1px solid var(--rule-soft);
          }
        }
      `}</style>

      <header className="hist-top">
        <div className="hist-left">
          <Link href="/" className="hist-brand" aria-label="Lightyear home">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={isNight ? "/brand/logo.svg" : "/brand/logo-ink.svg"}
              alt=""
              width={30}
              height={30}
            />
            <span>Lightyear</span>
          </Link>
          <nav className="hist-links" aria-label="Terminal navigation">
            <Link href="/terminal">Terminal</Link>
            <Link href="/terminal/history" className="on">
              Receipts
            </Link>
            <Link href="/">Overview</Link>
          </nav>
        </div>

        <div className="hist-tools">
          <button
            type="button"
            className="tool-btn icon"
            aria-label={isNight ? "Switch to paper theme" : "Switch to night theme"}
            onClick={() => setTheme(isNight ? "light" : "dark")}
          >
            {isNight ? <Sun size={15} /> : <Moon size={15} />}
          </button>

          {authenticated ? (
            <button type="button" className="tool-btn" onClick={logout}>
              {wallet?.address
                ? `${wallet.address.slice(0, 4)}…${wallet.address.slice(-4)}`
                : "Wallet"}
            </button>
          ) : (
            <button type="button" className="cta-pill" onClick={login}>
              Connect Wallet
            </button>
          )}
        </div>
      </header>

      <div className="wrap">
        <div className="head">
          <div>
            <span className="kicker">Execution receipts &amp; 1% TDS ledger</span>
            <h1>Order history</h1>
            <p>
              Verified Solana transaction signatures, 1% TDS estimates recorded at execution, and
              exportable receipts.
            </p>
          </div>
          <div className="actions">
            <Link href="/terminal" className="tool-btn">
              ← Back to terminal
            </Link>
            {authenticated && wallet?.address && (
              <>
                <button
                  type="button"
                  className="tool-btn"
                  onClick={loadReceipts}
                  disabled={loading}
                >
                  <RefreshCw size={13} />
                  <span>{loading ? "Refreshing…" : "Refresh"}</span>
                </button>
                <button
                  type="button"
                  className="cta-pill"
                  onClick={exportCsv}
                  disabled={!txs.length}
                >
                  <Download size={14} />
                  <span>Export CSV</span>
                </button>
              </>
            )}
          </div>
        </div>

        <div className="stats">
          <div className="stat">
            <span>Recorded swaps</span>
            <strong>{summary.total}</strong>
          </div>
          <div className="stat">
            <span>Confirmed on Solana</span>
            <strong>{summary.confirmed}</strong>
          </div>
          <div className="stat">
            <span>Pending confirmation</span>
            <strong>{summary.pending}</strong>
          </div>
        </div>

        <div className="box">
          {!authenticated || !wallet?.address ? (
            <div className="empty">
              <p>
                Connect your Solana wallet to view verified swap receipts and download 1% TDS
                certificates.
              </p>
              <button type="button" className="cta-pill" onClick={login}>
                Connect Wallet
              </button>
            </div>
          ) : error ? (
            <div className="empty">
              <p>{error}</p>
              <button type="button" className="tool-btn" onClick={loadReceipts}>
                Retry
              </button>
            </div>
          ) : txs.length === 0 ? (
            <div className="empty">
              <p>
                {loading
                  ? "Loading execution receipts…"
                  : "No swaps recorded for this wallet yet."}
              </p>
              <Link href="/terminal" className="cta-pill">
                Start trading
              </Link>
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Pair</th>
                  <th>Amount paid</th>
                  <th>Received</th>
                  <th>1% TDS estimate</th>
                  <th>Status</th>
                  <th>Date</th>
                  <th>Verification</th>
                </tr>
              </thead>
              <tbody>
                {txs.map((tx) => (
                  <tr key={tx.id}>
                    <td className="mono">
                      <strong>
                        {tx.input_token} → {tx.output_token}
                      </strong>
                    </td>
                    <td className="mono">
                      {tx.amount} {tx.input_token}
                    </td>
                    <td className="mono">
                      {tx.out_amount ? `${tx.out_amount} ${tx.output_token}` : "—"}
                    </td>
                    <td className="mono">
                      {tx.tds_deducted} {tx.output_token}
                    </td>
                    <td>
                      <span
                        className={`chip ${
                          tx.status === "SUCCESS"
                            ? "ok"
                            : tx.status === "FAILED"
                              ? "fail"
                              : "wait"
                        }`}
                      >
                        {tx.status}
                      </span>
                    </td>
                    <td className="mono">{new Date(tx.created_at).toLocaleString("en-IN")}</td>
                    <td>
                      <div className="links">
                        <a
                          href={`https://solscan.io/tx/${tx.tx_signature}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Solscan <ExternalLink size={10} style={{ verticalAlign: "middle" }} />
                        </a>
                        <a
                          href={`${ENGINE_URL}/api/transactions/${tx.id}/tds-cert?wallet=${encodeURIComponent(
                            wallet.address
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          TDS cert
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </main>
  );
}
