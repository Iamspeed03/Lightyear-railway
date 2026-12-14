"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { HeroChartBackdrop } from "./HeroChartBackdrop";
import { ChapterFourSection } from "./ChapterFourSection";
import { SiteFooter, SiteNav, StarSvg } from "./SiteChrome";

type BezelToken = {
  symbol: string;
  price: number;
  change24h: number;
};

type MarketCardMeta = {
  symbol: string;
  name: string;
  mint: string;
  category: "Majors" | "Solana DeFi" | "Ecosystem";
};

const DEFAULT_BEZEL_TOKENS: BezelToken[] = [
  { symbol: "SOL", price: 58.18, change24h: 0.56 },
  { symbol: "ETH", price: 1491.8, change24h: 2.25 },
  { symbol: "JUP", price: 0.209, change24h: 6.46 },
  { symbol: "WBTC", price: 48580.85, change24h: 2.21 },
];

const CURATED_MARKETS: MarketCardMeta[] = [
  { symbol: "SOL", name: "Solana", mint: "So11111111111111111111111111111111111111112", category: "Majors" },
  { symbol: "USDC", name: "USD Coin", mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", category: "Majors" },
  { symbol: "USDT", name: "Tether USD", mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", category: "Majors" },
  { symbol: "ETH", name: "Wrapped Ether", mint: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", category: "Majors" },
  { symbol: "WBTC", name: "Wrapped Bitcoin", mint: "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh", category: "Majors" },
  { symbol: "JUP", name: "Jupiter", mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", category: "Solana DeFi" },
  { symbol: "JTO", name: "Jito", mint: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL", category: "Solana DeFi" },
  { symbol: "RAY", name: "Raydium", mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", category: "Solana DeFi" },
  { symbol: "PYTH", name: "Pyth Network", mint: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3", category: "Solana DeFi" },
  { symbol: "BONK", name: "Bonk", mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", category: "Ecosystem" },
  { symbol: "WIF", name: "dogwifhat", mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", category: "Ecosystem" },
  { symbol: "RENDER", name: "Render", mint: "rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof", category: "Ecosystem" },
];

function formatBezelPrice(sym: string, price: number): string {
  if (!Number.isFinite(price) || price <= 0) return "—";
  const digits = sym === "BONK" ? 6 : sym === "JUP" || sym === "PYTH" ? 4 : price >= 1000 ? 0 : 2;
  return `$${price.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

const STATEMENT_METRICS = [
  { label: "Rust Engine", value: "Sub-150ms quote & v0 tx builder" },
  { label: "Non-Custodial", value: "Signed directly in your Solana wallet" },
  { label: "0% Beta Fee", value: "Zero Lightyear markup · ≤ 0.001 SOL priority cap" },
  { label: "1% TDS Ready", value: "Gross on-chain settlement · exportable receipts" },
] as const;

const ANATOMY_TABS = [
  {
    id: 0,
    tag: "01 · Split-Route Pricing",
    title: "Simultaneous multi-pool execution",
    body: "Routing across Meteora DLMM, Orca Whirlpools, Raydium, and Jupiter simultaneously captures tighter spreads and lower price impact than any single pool.",
  },
  {
    id: 1,
    tag: "02 · Pre-Sign v0 Verification",
    title: "Independent transaction byte inspection",
    body: "Before Phantom or Privy prompts you, both our Rust engine and your browser decode the unsigned Solana v0 transaction to lock feePayer, instruction count, slippage floor, and priority fee cap.",
  },
  {
    id: 2,
    tag: "03 · On-Chain Receipts & 1% TDS Ledger",
    title: "Gross settlement with exportable tax records",
    body: "100% of swap output settles directly to your wallet. Lightyear records confirmed signatures with an informational 1% TDS calculation ready for CSV and PDF certificate exports.",
  },
] as const;

const SPLIT_SIZES = {
  "100": {
    label: "$100",
    singleOut: "1.7204 SOL",
    singleImpact: "0.08%",
    splitOut: "1.7239 SOL",
    splitImpact: "0.01%",
    savings: "+0.20% saved",
  },
  "1000": {
    label: "$1,000",
    singleOut: "17.1680 SOL",
    singleImpact: "0.24%",
    splitOut: "17.2340 SOL",
    splitImpact: "0.04%",
    savings: "+0.38% saved",
  },
  "10000": {
    label: "$10,000",
    singleOut: "169.9200 SOL",
    singleImpact: "1.18%",
    splitOut: "171.9450 SOL",
    splitImpact: "0.14%",
    savings: "+1.19% saved",
  },
} as const;

const PRESIGN_CHECKS = [
  { label: "VersionedTransaction v0", detail: "Compiled message decoded client-side before wallet prompt" },
  { label: "feePayer === Connected Wallet", detail: "Rejects any payload whose signer key mismatches your session" },
  { label: "otherAmountThreshold locked on-chain", detail: "Slippage floor enforced inside signed swap instructions" },
  { label: "Dynamic auto · capped ≤ 0.001 SOL", detail: "P1 preset caps priority lamports against fee spikes" },
  { label: "0 approvals · 100% wallet-signed", detail: "No token spending allowances left lingering after execution" },
] as const;

const COMPARISON_ROWS = [
  {
    metric: "Custody",
    lightyear: "100% self-custody (wallet signed)",
    singleDex: "Self-custody",
    cex: "Custodial exchange wallet",
  },
  {
    metric: "Liquidity Routing",
    lightyear: "Split across Meteora, Orca, Raydium & Jupiter",
    singleDex: "Single DEX pools only",
    cex: "Internal orderbook",
  },
  {
    metric: "Platform Fee",
    lightyear: "0% beta fee · ≤ 0.001 SOL priority cap",
    singleDex: "0%–0.25% frontend fee",
    cex: "0.10%–0.60% taker fee + withdrawal fee",
  },
  {
    metric: "Pre-Sign Proof",
    lightyear: "Rust + client v0 verify + slot & minimum out cited",
    singleDex: "Basic quote estimate",
    cex: "Opaque fill execution",
  },
  {
    metric: "Tax / 1% TDS Records",
    lightyear: "Automatic Solscan receipts + CSV & TDS certificates",
    singleDex: "Manual explorer lookup",
    cex: "Delayed periodic statements",
  },
] as const;

const FAQS = [
  {
    q: "Does Lightyear ever hold custody of my tokens or private keys?",
    a: "Never. Every swap constructs an unsigned Solana VersionedTransaction in Rust, verifies that your connected wallet is the exact feePayer, and prompts Phantom, Solflare, Backpack, or your Privy wallet to sign client-side.",
  },
  {
    q: "Why does split-route execution beat swapping on a single DEX?",
    a: "Large or volatile orders move a single liquidity pool along its price curve. Lightyear queries Jupiter Metis routing across Meteora DLMM, Orca Whirlpools, Raydium CLMM, and other Solana venues simultaneously to capture shallower combined slippage.",
  },
  {
    q: "How does gross settlement interact with 1% TDS tracking?",
    a: "Lightyear is non-custodial and never withholds tokens on-chain—100% of swap output settles directly to your wallet. We log each confirmed signature alongside an informational 1% TDS estimate so Indian and global traders can export audit-ready CSVs and certificates from Receipts.",
  },
  {
    q: "What are Lightyear's fees and priority-fee caps?",
    a: "Lightyear charges 0% platform fee during public beta. You pay only underlying DEX pool fees and Solana network fees, protected by P1/P2/P3 execution presets (default P1 caps priority fees at ≤ 0.001 SOL).",
  },
  {
    q: "Which Solana wallets are supported?",
    a: "You can connect Phantom, Solflare, Backpack, and any Solana Wallet Standard wallet, or create a non-custodial embedded Solana wallet cleanly via Privy.",
  },
] as const;

export function LandingExperience() {
  const coverRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const statementRef = useRef<HTMLElement | null>(null);
  const starWrapRef = useRef<HTMLSpanElement | null>(null);
  const w1Ref = useRef<HTMLSpanElement | null>(null);
  const w2Ref = useRef<HTMLSpanElement | null>(null);
  const pillRef = useRef<HTMLDivElement | null>(null);
  const fadeRef = useRef<HTMLDivElement | null>(null);
  const foldFadeRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [inStarBeat, setInStarBeat] = useState(false);
  const [anatomyTab, setAnatomyTab] = useState<0 | 1 | 2>(0);
  const [splitSize, setSplitSize] = useState<"100" | "1000" | "10000">("1000");
  const [marketCategory, setMarketCategory] = useState<"All" | "Majors" | "Solana DeFi" | "Ecosystem">("All");
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [bezelTokens, setBezelTokens] = useState<BezelToken[]>(DEFAULT_BEZEL_TOKENS);
  const [marketPrices, setMarketPrices] = useState<Record<string, BezelToken>>({});

  useEffect(() => {
    const controller = new AbortController();
    const fetchMarketFeed = async () => {
      try {
        const syms = CURATED_MARKETS.map((m) => m.symbol).join("+");
        const res = await fetch(`/api/tokens?symbols=${encodeURIComponent(syms)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) return;
        const payload = await res.json();
        const rows = Array.isArray(payload?.data)
          ? payload.data
          : Array.isArray(payload?.symbols)
            ? payload.symbols
            : Array.isArray(payload)
              ? payload
              : [];

        const bySym: Record<string, BezelToken> = {};
        for (const item of rows) {
          const sym = String(item?.symbol ?? item?.ticker ?? "")
            .replace(/@.*$/, "")
            .toUpperCase();
          const price = Number(item?.current_price ?? item?.price ?? item?.last ?? item?.value);
          const change24h = Number(
            item?.price_change_24h ?? item?.daily_change_percentage ?? item?.change_24h ?? 0
          );
          if (sym && Number.isFinite(price) && price > 0) {
            bySym[sym] = {
              symbol: sym,
              price,
              change24h: Number.isFinite(change24h) ? change24h : 0,
            };
          }
        }
        if (Object.keys(bySym).length > 0) {
          setMarketPrices(bySym);
          setBezelTokens((prev) => prev.map((t) => bySym[t.symbol] ?? t));
        }
      } catch {
        // Keep clean fallback prices if offline
      }
    };
    void fetchMarketFeed();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const coverEl = coverRef.current;
    const statementEl = statementRef.current;

    const statementObserver = statementEl
      ? new IntersectionObserver(
          ([entry]) => {
            setInStarBeat(entry.isIntersecting);
          },
          { rootMargin: "-20% 0px -20% 0px", threshold: 0.05 }
        )
      : null;
    if (statementEl && statementObserver) statementObserver.observe(statementEl);

    // Scroll-linked Retina <canvas> Star-to-Yellow expansion (desktop, reduced-motion safe)
    const reduceQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const wideQuery = window.matchMedia("(min-width: 901px)");
    let rafId = 0;

    const resizeCanvas = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      canvas.width = Math.round(vw * dpr);
      canvas.height = Math.round(vh * dpr);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };

    const clearAndHideCanvas = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      }
      canvas.style.display = "none";
    };

    const resetHeroMotion = () => {
      if (w1Ref.current) {
        w1Ref.current.style.transform = "";
        w1Ref.current.style.opacity = "";
      }
      if (w2Ref.current) {
        w2Ref.current.style.transform = "";
        w2Ref.current.style.opacity = "";
      }
      if (pillRef.current) {
        pillRef.current.style.opacity = "";
      }
      if (fadeRef.current) {
        fadeRef.current.style.transform = "";
        fadeRef.current.style.opacity = "";
      }
      if (foldFadeRef.current) {
        foldFadeRef.current.style.opacity = "";
      }
      if (backdropRef.current) {
        backdropRef.current.style.opacity = "";
      }
      if (starWrapRef.current) {
        starWrapRef.current.style.opacity = "1";
      }
      if (stageRef.current) {
        stageRef.current.style.backgroundColor = "";
      }
      if (statementEl) {
        statementEl.style.opacity = "";
        statementEl.style.pointerEvents = "";
      }
      clearAndHideCanvas();
    };

    const updateStarScroll = () => {
      rafId = 0;
      if (!coverEl || reduceQuery.matches || !wideQuery.matches) {
        resetHeroMotion();
        return;
      }

      const rect = coverEl.getBoundingClientRect();
      const stageHeight = stageRef.current?.offsetHeight || window.innerHeight;
      const startTop = coverEl.offsetTop;
      const scrollable = Math.max(1, coverEl.offsetHeight - stageHeight);
      const p = Math.min(1, Math.max(0, (startTop - rect.top) / scrollable));

      const wordFade = Math.max(0, 1 - p / 0.36);
      const wordShift = p * 85;
      if (w1Ref.current) {
        w1Ref.current.style.transform = `translate3d(${-wordShift}px, 0, 0)`;
        w1Ref.current.style.opacity = String(wordFade);
      }
      if (w2Ref.current) {
        w2Ref.current.style.transform = `translate3d(${wordShift}px, 0, 0)`;
        w2Ref.current.style.opacity = String(wordFade);
      }

      const contentFade = Math.max(0, 1 - p / 0.30);
      if (pillRef.current) {
        pillRef.current.style.opacity = String(contentFade);
      }
      if (fadeRef.current) {
        fadeRef.current.style.opacity = String(contentFade);
        fadeRef.current.style.transform = `translate3d(0, ${p * 24}px, 0)`;
      }
      if (foldFadeRef.current) {
        foldFadeRef.current.style.opacity = String(contentFade);
      }
      if (backdropRef.current) {
        backdropRef.current.style.opacity = String(contentFade);
      }

      if (statementEl) {
        const statementAlpha =
          p < 0.78 ? 0 : Math.min(1, Math.max(0, (p - 0.78) / 0.14));
        statementEl.style.opacity = String(statementAlpha);
        statementEl.style.pointerEvents = statementAlpha < 0.05 ? "none" : "";
      }

      const statementTop = statementEl ? statementEl.getBoundingClientRect().top : Infinity;
      const handedOff = p >= 0.94 || statementTop <= startTop + 4;

      if (stageRef.current) {
        stageRef.current.style.backgroundColor = p >= 0.90 ? "#ffca1c" : "";
      }

      if (p <= 0 || handedOff) {
        if (starWrapRef.current) {
          starWrapRef.current.style.opacity = p <= 0 ? "1" : "0";
        }
        clearAndHideCanvas();
        return;
      }

      const canvas = canvasRef.current;
      const starEl = starWrapRef.current;
      if (!canvas || !starEl) return;

      const starRect = starEl.getBoundingClientRect();
      const cx = starRect.left + starRect.width / 2;
      const cy = starRect.top + starRect.height / 2;
      const startR = Math.max(8, starRect.width / 2);

      // Hide inline SVG star once canvas takes over
      starEl.style.opacity = "0";
      canvas.style.display = "block";

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const t = Math.min(1, Math.max(0, p / 0.92));
      const posEase = 1 - Math.pow(1 - t, 2);
      const radiusEase = Math.pow(t, 2.05);

      const x = cx + (vw / 2 - cx) * posEase;
      const y = cy + (vh / 2 - cy) * posEase;
      const maxR = Math.hypot(vw, vh) * 1.15;
      const r = startR + (maxR - startR) * radiusEase;
      const angleRad = ((135 * radiusEase) * Math.PI) / 180;

      ctx.clearRect(0, 0, vw, vh);
      const c1 = 0.1 * r;
      const c2 = 0.35 * r;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angleRad);
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.bezierCurveTo(c1, -c2, c2, -c1, r, 0);
      ctx.bezierCurveTo(c2, c1, c1, c2, 0, r);
      ctx.bezierCurveTo(-c1, c2, -c2, c1, -r, 0);
      ctx.bezierCurveTo(-c2, -c1, -c1, -c2, 0, -r);
      ctx.closePath();
      ctx.fillStyle = "#ffca1c";
      ctx.fill();
      ctx.restore();
    };

    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(updateStarScroll);
    };

    const onResize = () => {
      resizeCanvas();
      if (!rafId) rafId = window.requestAnimationFrame(updateStarScroll);
    };

    resizeCanvas();
    updateStarScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });

    return () => {
      statementObserver?.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div className={`ly-landing ${inStarBeat ? "is-star-beat" : ""}`}>
      <SiteNav variant="void" />
      <canvas ref={canvasRef} className="ly-star-canvas" aria-hidden="true" />

      <main>
        {/* =======================================================
            1. CENTERED HERO (#cover, Light ★ year + Real Terminal Shot)
           ======================================================= */}
        <section id="cover" ref={coverRef} className="ly-cover-track">
          <div ref={stageRef} className="ly-cover-stage">
            <HeroChartBackdrop
              solPrice={bezelTokens[0]?.price}
              backdropRef={backdropRef}
            />
            <div ref={foldFadeRef} className="ly-hero-fold-fade" aria-hidden="true" />
            <div className="ly-wrap ly-hero-center">
              <div ref={pillRef} className="ly-hero-status-pill mono">
                <span className="ly-live-dot" aria-hidden="true" />
                <span>Solana DEX Aggregator · Non-Custodial · 0% Beta Fee</span>
              </div>

              <h1 className="ly-cover-wordmark" aria-label="Lightyear">
                <span ref={w1Ref} className="w1">
                  Light
                </span>
                <span ref={starWrapRef} className="ly-cover-star-wrap">
                  <StarSvg size="100%" className="ly-cover-star" />
                </span>
                <span ref={w2Ref} className="w2">
                  year
                </span>
              </h1>

              <div ref={fadeRef} className="ly-cover-fade">
                <p className="ly-hero-sub">
                  Swap Solana tokens at the best split-routed price across Meteora, Orca, and
                  Jupiter—signed directly from your wallet with live block citations and 1% TDS
                  receipts.
                </p>

                <div className="ly-hero-cta">
                  <Link href="/terminal" className="ly-btn-cta ly-btn-cta--hero">
                    Start trading →
                  </Link>
                </div>

                <p className="ly-hero-cue mono">
                  1. Connect wallet · 2. Pick a Solana pair · 3. Sign swap on-chain
                </p>

                <div className="ly-hero-shot-wrap">
                  <Link
                    href="/terminal"
                    className="ly-hero-shot-frame"
                    aria-label="Open Lightyear Solana trading terminal"
                  >
                    <div className="ly-hero-bezel">
                      <div className="ly-hero-bezel-feed mono tabular">
                        {bezelTokens.map((tok, i) => {
                          const up = tok.change24h >= 0;
                          return (
                            <span
                              key={tok.symbol}
                              className={`ly-bezel-item ${i > 0 ? "ly-bezel-item--desk" : ""}`}
                            >
                              <b>{tok.symbol}</b>
                              <span>{formatBezelPrice(tok.symbol, tok.price)}</span>
                              <em className={up ? "is-up" : "is-down"}>
                                {up ? "+" : ""}
                                {tok.change24h.toFixed(2)}%
                              </em>
                            </span>
                          );
                        })}
                      </div>
                      <span className="ly-hero-bezel-cta mono">Launch live terminal ↗</span>
                    </div>

                    <Image
                      src="/images/terminal-preview.webp"
                      alt="Lightyear non-custodial Solana trading terminal showing live SOL/USDC chart and Meteora DLMM / Orca split-route swap ticket"
                      width={2880}
                      height={1800}
                      unoptimized
                      priority
                      fetchPriority="high"
                      className="w-full h-auto block"
                    />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* =======================================================
            2. OPENING STAR-TO-YELLOW STATEMENT BEAT (#ffca1c -> #000000)
           ======================================================= */}
        <section id="statement" ref={statementRef} className="ly-statement">
          <div className="ly-wrap">
            <p className="ly-statement-pull serif">“Show the source, or show nothing.”</p>
            <p className="ly-statement-sub">
              Every swap quote cites its Solana slot, liquidity split, and minimum received before
              your wallet ever opens.
            </p>

            <div className="ly-statement-bar">
              {STATEMENT_METRICS.map((item) => (
                <div key={item.label} className="ly-statement-metric">
                  <span className="ly-statement-num mono">{item.label}</span>
                  <span className="ly-statement-val">{item.value}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* =======================================================
            3. INTERACTIVE ANATOMY OF A LIGHTYEAR SWAP (#features)
           ======================================================= */}
        <section id="features" className="ly-sec-tight">
          <div className="ly-wrap">
            <div className="ly-sec-head">
              <span className="ly-kick ly-kick--blue mono">Anatomy of a swap</span>
              <h2>How Lightyear executes</h2>
              <p>See what happens between typing an amount and signing on-chain.</p>
            </div>

            <div className="ly-anatomy-grid">
              <div className="ly-anatomy-tabs" role="tablist" aria-label="Execution steps">
                {ANATOMY_TABS.map((tab) => {
                  const active = anatomyTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={`ly-anatomy-tab ${active ? "is-active" : ""}`}
                      onClick={() => setAnatomyTab(tab.id as 0 | 1 | 2)}
                    >
                      <span className="ly-anatomy-tab-tag mono">{tab.tag}</span>
                      <h3>{tab.title}</h3>
                      <p>{tab.body}</p>
                    </button>
                  );
                })}
              </div>

              <div className="ly-anatomy-inspector tabular" role="tabpanel">
                {anatomyTab === 0 && (
                  <div className="ly-insp-body">
                    <div className="ly-insp-top">
                      <div>
                        <span className="ly-insp-kicker mono">USDC → SOL · Live Route Simulator</span>
                        <p className="ly-insp-note">
                          Illustrative split comparison · live quotes inside <code>/terminal</code>
                        </p>
                      </div>
                      <div className="ly-size-pills" role="group" aria-label="Order size">
                        {(["100", "1000", "10000"] as const).map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            className={`ly-size-pill mono ${splitSize === sz ? "is-active" : ""}`}
                            onClick={() => setSplitSize(sz)}
                          >
                            {SPLIT_SIZES[sz].label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="ly-compare-cards">
                      <div className="ly-route-box">
                        <span className="ly-route-box-label mono">Single Pool</span>
                        <div className="ly-route-box-out">{SPLIT_SIZES[splitSize].singleOut}</div>
                        <span className="ly-route-box-sub mono">
                          Est. impact {SPLIT_SIZES[splitSize].singleImpact}
                        </span>
                      </div>
                      <div className="ly-route-box is-best">
                        <div className="ly-route-box-row">
                          <span className="ly-route-box-label mono">Lightyear Split Route</span>
                          <span className="ly-save-badge mono">{SPLIT_SIZES[splitSize].savings}</span>
                        </div>
                        <div className="ly-route-box-out">{SPLIT_SIZES[splitSize].splitOut}</div>
                        <span className="ly-route-box-sub mono">
                          Est. impact {SPLIT_SIZES[splitSize].splitImpact}
                        </span>
                      </div>
                    </div>

                    <div className="ly-split-bars">
                      <div className="ly-split-row">
                        <div className="ly-split-meta mono">
                          <span>Meteora DLMM</span>
                          <span>68%</span>
                        </div>
                        <div className="ly-split-track">
                          <span className="ly-split-fill is-blue" style={{ width: "68%" }} />
                        </div>
                      </div>
                      <div className="ly-split-row">
                        <div className="ly-split-meta mono">
                          <span>Orca Whirlpool</span>
                          <span>32%</span>
                        </div>
                        <div className="ly-split-track">
                          <span className="ly-split-fill is-light" style={{ width: "32%" }} />
                        </div>
                      </div>
                    </div>

                    <div className="ly-insp-foot mono">
                      <span>Slot #480,931,512</span>
                      <span>0% Lightyear fee</span>
                    </div>
                  </div>
                )}

                {anatomyTab === 1 && (
                  <div className="ly-insp-body">
                    <div className="ly-insp-top">
                      <div>
                        <span className="ly-insp-kicker mono">Pre-Sign v0 Inspector</span>
                        <p className="ly-insp-note">
                          Every unsigned base64 wire payload is verified twice before wallet signing.
                        </p>
                      </div>
                    </div>

                    <ul className="ly-pass-list">
                      {PRESIGN_CHECKS.map((chk) => (
                        <li key={chk.label} className="ly-pass-item">
                          <span className="ly-pass-badge mono">PASS</span>
                          <div>
                            <strong>{chk.label}</strong>
                            <p>{chk.detail}</p>
                          </div>
                        </li>
                      ))}
                    </ul>

                    <div className="ly-insp-foot mono">
                      <span>Max tx size: 1,232 bytes</span>
                      <span>Non-custodial wallet sign</span>
                    </div>
                  </div>
                )}

                {anatomyTab === 2 && (
                  <div className="ly-insp-body">
                    <div className="ly-insp-top">
                      <div>
                        <span className="ly-insp-kicker mono">Execution Receipt & 1% TDS Ledger</span>
                        <p className="ly-insp-note">
                          Confirmed swaps auto-log to PostgreSQL with exportable receipts.
                        </p>
                      </div>
                      <span className="ly-pass-badge mono">Solscan Verified</span>
                    </div>

                    <div className="ly-receipt-box">
                      <div className="ly-receipt-row">
                        <span>Pair</span>
                        <strong className="mono">100.00 USDC → 1.7239 SOL</strong>
                      </div>
                      <div className="ly-receipt-row">
                        <span>Gross Settled On-Chain</span>
                        <strong className="mono">1.7239 SOL (100% to wallet)</strong>
                      </div>
                      <div className="ly-receipt-row">
                        <span>1% TDS Estimate (Informational)</span>
                        <strong className="mono">0.017239 SOL</strong>
                      </div>
                      <div className="ly-receipt-row">
                        <span>Route Summary</span>
                        <strong className="mono">Meteora DLMM 68% + Orca 32%</strong>
                      </div>
                      <div className="ly-receipt-row">
                        <span>Signature</span>
                        <strong className="mono">5xKp…9mQw (Confirmed)</strong>
                      </div>
                    </div>

                    <div className="ly-insp-foot mono">
                      <span>CSV & TDS certificates</span>
                      <Link href="/terminal/history" className="ly-insp-link">
                        Open Receipts ledger →
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* =======================================================
            4. CHAPTER 4: SIDEWAYS SPLIT-ROUTE SCROLL JOURNEY (#route)
           ======================================================= */}
        <ChapterFourSection />

        {/* =======================================================
            5. COMPARISON MATRIX (#execution)
           ======================================================= */}
        <section id="execution" className="ly-sec-tight">
          <div className="ly-wrap">
            <div className="ly-sec-head">
              <span className="ly-kick ly-kick--star mono">Comparison</span>
              <h2>Why traders use Lightyear</h2>
            </div>

            <div className="ly-cmp-wrap">
              <table className="ly-cmp-table">
                <thead>
                  <tr>
                    <th>Dimension</th>
                    <th className="is-ly">Lightyear</th>
                    <th>Single-DEX UI</th>
                    <th>Centralized Exchange</th>
                  </tr>
                </thead>
                <tbody>
                  {COMPARISON_ROWS.map((row) => (
                    <tr key={row.metric}>
                      <td className="ly-cmp-dim">{row.metric}</td>
                      <td className="is-ly">{row.lightyear}</td>
                      <td>{row.singleDex}</td>
                      <td>{row.cex}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* =======================================================
            5. LIVE 12-TOKEN MARKETS GATEWAY (#markets)
           ======================================================= */}
        <section id="markets" className="ly-sec-tight">
          <div className="ly-wrap">
            <div className="ly-mkt-head">
              <div>
                <span className="ly-kick ly-kick--blue mono">Solana Mainnet</span>
                <h2>Trade 12 core markets or scan live Pulse pairs</h2>
              </div>
              <Link href="/terminal/pulse" className="ly-pulse-link mono">
                Open Pulse Scanner →
              </Link>
            </div>

            <div className="ly-mkt-filters" role="group" aria-label="Filter markets">
              {(["All", "Majors", "Solana DeFi", "Ecosystem"] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`ly-mkt-filter mono ${marketCategory === cat ? "is-active" : ""}`}
                  onClick={() => setMarketCategory(cat)}
                >
                  {cat === "All" ? "All (12)" : cat}
                </button>
              ))}
            </div>

            <div className="ly-mkt-grid">
              {CURATED_MARKETS.filter(
                (m) => marketCategory === "All" || m.category === marketCategory
              ).map((tok) => {
                const liveInfo = marketPrices[tok.symbol];
                const up = (liveInfo?.change24h ?? 0) >= 0;
                return (
                  <Link
                    key={tok.mint}
                    href={`/terminal/${tok.mint}`}
                    className="ly-mkt-card"
                  >
                    <div className="ly-mkt-card-top">
                      <div>
                        <strong>{tok.symbol}</strong>
                        <span>{tok.name}</span>
                      </div>
                      <span className="ly-mkt-trade mono">Trade →</span>
                    </div>
                    <div className="ly-mkt-card-bot tabular">
                      <span className="ly-mkt-price mono">
                        {liveInfo ? formatBezelPrice(tok.symbol, liveInfo.price) : tok.symbol === "USDC" || tok.symbol === "USDT" ? "$1.00" : "Live quote"}
                      </span>
                      {liveInfo && (
                        <span className={`ly-mkt-chg mono ${up ? "is-up" : "is-down"}`}>
                          {up ? "+" : ""}
                          {liveInfo.change24h.toFixed(2)}%
                        </span>
                      )}
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </section>

        {/* =======================================================
            6. HIGH-SIGNAL FAQ & CLOSING CTA (#faq & #footer)
           ======================================================= */}
        <section id="faq" className="ly-sec-tight">
          <div className="ly-wrap">
            <div className="ly-faq-wrap">
              <h2 className="ly-faq-title">Frequently asked questions</h2>
              <div className="ly-faq-list">
                {FAQS.map((item, idx) => {
                  const isOpen = openFaq === idx;
                  const panelId = `ly-faq-panel-${idx}`;
                  return (
                    <div key={item.q} className="ly-faq-item">
                      <button
                        type="button"
                        className="ly-faq-btn"
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        onClick={() => setOpenFaq(isOpen ? null : idx)}
                      >
                        <span>{item.q}</span>
                        <span className="ly-faq-icon mono" aria-hidden="true">
                          {isOpen ? "−" : "+"}
                        </span>
                      </button>
                      {isOpen && (
                        <div id={panelId} className="ly-faq-answer">
                          <p>{item.a}</p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        <section className="ly-closing-band">
          <div className="ly-wrap ly-closing-inner">
            <h2 className="ly-closing-headline">Ready to inspect every route before you sign?</h2>
            <Link href="/terminal" className="ly-btn-cta ly-btn-cta--hero">
              Start trading →
            </Link>
          </div>
        </section>
      </main>

      <SiteFooter showClosingBand={false} />
    </div>
  );
}
