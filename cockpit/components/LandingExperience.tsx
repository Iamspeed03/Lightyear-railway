"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { HeroChartBackdrop } from "./HeroChartBackdrop";
import { SiteFooter, SiteNav, StarSvg } from "./SiteChrome";

type BezelToken = {
  symbol: string;
  price: number;
  change24h: number;
};

const DEFAULT_BEZEL_TOKENS: BezelToken[] = [
  { symbol: "SOL", price: 58.18, change24h: 0.56 },
  { symbol: "ETH", price: 1491.8, change24h: 2.25 },
  { symbol: "JUP", price: 0.209, change24h: 6.46 },
  { symbol: "WBTC", price: 48580.85, change24h: 2.21 },
];

function formatBezelPrice(sym: string, price: number): string {
  if (!Number.isFinite(price) || price <= 0) return "—";
  const digits = sym === "JUP" ? 4 : price >= 1000 ? 0 : 2;
  return `$${price.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

const STATEMENT_PROMISES = [
  {
    num: "01",
    title: "Your keys stay yours",
    body: "Non-custodial wallet signing; Lightyear never holds custody.",
  },
  {
    num: "02",
    title: "Every number is cited",
    body: "Live Solana block, pool split, and minimum received shown before you sign.",
  },
  {
    num: "03",
    title: "Built for verifiable execution",
    body: "0% beta fee with downloadable on-chain receipts and 1% TDS certificates.",
  },
] as const;

const FEATURES = [
  {
    num: "01",
    title: "Split-route execution",
    body: "Automatically splits orders across Meteora DLMM, Orca, and Solana pools for lower impact.",
  },
  {
    num: "02",
    title: "Block-cited quotes",
    body: "Every price and minimum received links directly to its on-chain source.",
  },
  {
    num: "03",
    title: "Zero-custody signing",
    body: "Review exact balances and sign every transaction inside your own wallet.",
  },
  {
    num: "04",
    title: "0% beta fee · 1% TDS ready",
    body: "No Lightyear platform fee during beta, plus instant CSV & TDS receipt exports.",
  },
] as const;

const SAFETY_CHECKS = [
  {
    title: "Verified payer",
    detail: "First account key matches the wallet you authenticated by signature.",
  },
  {
    title: "Fresh blockhash",
    detail: "Locked to the quote blockhash so stale or replayed orders fail cleanly.",
  },
  {
    title: "Strict program allowlist",
    detail: "Verifies the transaction targets Jupiter v6 routing without hidden swaps.",
  },
  {
    title: "Exact signature match",
    detail: "Validates signed message bytes before broadcasting and tracks confirmation.",
  },
] as const;

const TX_PARTS = [
  { name: "Signatures", size: "64B each", hit: true },
  { name: "Header", size: "3B", hit: false },
  { name: "Account keys", size: "32B each", hit: false },
  { name: "Recent blockhash", size: "32B", hit: false },
  { name: "Instructions", size: "program · data", hit: true },
  { name: "Lookup tables", size: "v0 only", hit: false },
] as const;

const QUICK_TOKENS = [
  "SOL",
  "USDC",
  "USDT",
  "JUP",
  "ETH",
  "WBTC",
  "BONK",
  "WIF",
  "JTO",
  "PYTH",
  "RAY",
  "RENDER",
] as const;

const FAQS = [
  {
    q: "What is Lightyear?",
    a: "Lightyear is a non-custodial Solana trading terminal and split-routing aggregator built for verifiable execution. Every quote cites its on-chain pool split, block source, and minimum received before your wallet prompts you to sign.",
  },
  {
    q: "Does Lightyear ever hold my funds?",
    a: "No. Lightyear never takes custody of your private keys or tokens. Orders execute directly from your connected Solana wallet through verified Jupiter v6 swap instructions, and Lightyear validates the signed transaction bytes before broadcast.",
  },
  {
    q: "Which pools and tokens can I trade?",
    a: "You can swap across 12 curated Solana mainnet markets—SOL, USDC, USDT, JUP, ETH, WBTC, BONK, WIF, JTO, PYTH, RAY, and RENDER—routed across Meteora DLMM, Orca, Raydium, and other Solana liquidity pools.",
  },
  {
    q: "What are the fees?",
    a: "Lightyear charges a 0% platform fee during public beta. You only pay standard Solana network transaction fees and underlying DEX liquidity pool fees, both itemized transparently on every quote.",
  },
  {
    q: "How do 1% TDS receipts work?",
    a: "Every swap records an informational 1% TDS estimate alongside pre- and post-trade wallet balances from the confirmed Solana transaction. You can inspect past executions and export receipts or TDS certificates from Execution History.",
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
  const [rawOpen, setRawOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [bezelTokens, setBezelTokens] = useState<BezelToken[]>(DEFAULT_BEZEL_TOKENS);

  useEffect(() => {
    const controller = new AbortController();
    const fetchBezel = async () => {
      try {
        const res = await fetch("/api/tokens?symbols=SOL%2BETH%2BJUP%2BWBTC", {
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

        const bySym = new Map<string, BezelToken>();
        for (const item of rows) {
          const sym = String(item?.symbol ?? item?.ticker ?? "")
            .replace(/@.*$/, "")
            .toUpperCase();
          const price = Number(item?.current_price ?? item?.price ?? item?.last ?? item?.value);
          const change24h = Number(
            item?.price_change_24h ?? item?.daily_change_percentage ?? item?.change_24h ?? 0
          );
          if (sym && Number.isFinite(price) && price > 0) {
            bySym.set(sym, {
              symbol: sym,
              price,
              change24h: Number.isFinite(change24h) ? change24h : 0,
            });
          }
        }
        if (bySym.size > 0) {
          setBezelTokens((prev) => prev.map((t) => bySym.get(t.symbol) ?? t));
        }
      } catch {
        // Keep clean fallback prices if offline
      }
    };
    void fetchBezel();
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

            <div className="ly-statement-grid">
              {STATEMENT_PROMISES.map((p) => (
                <div key={p.num} className="ly-statement-cell">
                  <span className="ly-statement-num mono tabular">{p.num}</span>
                  <h3>{p.title}</h3>
                  <p>{p.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* =======================================================
            3. CONCISE CAPABILITIES & MARKETS (#features, #execution, #markets)
           ======================================================= */}
        <section id="features" className="ly-sec-tight">
          <div className="ly-wrap">
            <div className="ly-cap-strip" aria-label="Core capabilities">
              {FEATURES.map((f) => (
                <div key={f.num} className="ly-cap-cell">
                  <span className="ly-cap-num tabular">{f.num}</span>
                  <h2 className="ly-cap-title">{f.title}</h2>
                  <p className="ly-cap-desc">{f.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="execution" className="ly-sec-tight">
          <div className="ly-wrap">
            <div className="ly-exec-grid">
              {/* Left Card: Split Routing */}
              <div className="ly-exec-card">
                <div className="ly-exec-head">
                  <span className="ly-kick ly-kick--blue mono">Split routing</span>
                  <h2>One order, split across pools.</h2>
                  <p>
                    Orders divide across liquidity venues to reduce price impact, with each leg
                    named before you sign.
                  </p>
                </div>

                <div className="ly-exec-dia">
                  <svg
                    className="ly-dia-svg ly-dia-h"
                    viewBox="0 0 900 320"
                    role="img"
                    aria-label="Example split route: 10.00 SOL splits 70 percent through Meteora DLMM and 30 percent through Orca to receive 1,409.46 USDC"
                  >
                    <path
                      d="M110 160 C270 160 300 76 450 76 S630 160 790 160"
                      fill="none"
                      stroke="#1d1f24"
                      strokeWidth="10"
                      strokeLinecap="round"
                    />
                    <path
                      className="ly-route-pulse"
                      d="M110 160 C270 160 300 76 450 76 S630 160 790 160"
                      fill="none"
                      stroke="#2997ff"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                    />
                    <path
                      d="M110 160 C270 160 300 244 450 244 S630 160 790 160"
                      fill="none"
                      stroke="#1d1f24"
                      strokeWidth="6"
                      strokeLinecap="round"
                    />
                    <path
                      className="ly-route-pulse"
                      d="M110 160 C270 160 300 244 450 244 S630 160 790 160"
                      fill="none"
                      stroke="#aeb6bd"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    />
                    <circle cx="110" cy="160" r="56" fill="#050507" stroke="#2c3038" strokeWidth="1.5" />
                    <text x="110" y="156" fill="#eef1f3" textAnchor="middle" fontSize="22" fontWeight="700">
                      10.00
                    </text>
                    <text x="110" y="178" fill="#aeb6bd" textAnchor="middle" fontSize="13">
                      SOL
                    </text>

                    <circle cx="790" cy="160" r="56" fill="#0071e3" />
                    <text x="790" y="156" fill="#ffffff" textAnchor="middle" fontSize="19" fontWeight="700">
                      1,409.46
                    </text>
                    <text x="790" y="178" fill="#eef1f3" textAnchor="middle" fontSize="13" fontWeight="600">
                      USDC
                    </text>

                    <rect
                      x="345"
                      y="50"
                      width="210"
                      height="52"
                      rx="26"
                      fill="#050507"
                      stroke="#2997ff"
                      strokeWidth="1.5"
                    />
                    <text x="450" y="81" textAnchor="middle" fontSize="15" fill="#eef1f3">
                      Meteora DLMM · 70%
                    </text>

                    <rect
                      x="375"
                      y="218"
                      width="150"
                      height="52"
                      rx="26"
                      fill="#050507"
                      stroke="#1d1f24"
                      strokeWidth="1.5"
                    />
                    <text x="450" y="249" textAnchor="middle" fontSize="15" fill="#eef1f3">
                      Orca · 30%
                    </text>
                  </svg>

                  <svg
                    className="ly-dia-svg ly-dia-v"
                    viewBox="0 0 420 420"
                    role="img"
                    aria-label="Example split route: 10.00 SOL splits 70 percent through Meteora DLMM and 30 percent through Orca to receive 1,409.46 USDC"
                  >
                    <path
                      className="ly-route-pulse"
                      d="M210 92 C210 156 112 164 112 210 S210 264 210 328"
                      fill="none"
                      stroke="#2997ff"
                      strokeWidth="4"
                      strokeLinecap="round"
                    />
                    <path
                      className="ly-route-pulse"
                      d="M210 92 C210 156 308 164 308 210 S210 264 210 328"
                      fill="none"
                      stroke="#aeb6bd"
                      strokeWidth="3"
                      strokeLinecap="round"
                    />
                    <circle cx="210" cy="62" r="44" fill="#050507" stroke="#2c3038" strokeWidth="1.5" />
                    <text x="210" y="60" fill="#eef1f3" textAnchor="middle" fontSize="17" fontWeight="700">
                      10.00
                    </text>
                    <text x="210" y="78" fill="#aeb6bd" textAnchor="middle" fontSize="12">
                      SOL
                    </text>
                    <rect
                      x="24"
                      y="186"
                      width="176"
                      height="46"
                      rx="23"
                      fill="#050507"
                      stroke="#2997ff"
                      strokeWidth="1.5"
                    />
                    <text x="112" y="214" textAnchor="middle" fontSize="13.5" fill="#eef1f3">
                      Meteora · 70%
                    </text>
                    <rect
                      x="228"
                      y="186"
                      width="160"
                      height="46"
                      rx="23"
                      fill="#050507"
                      stroke="#1d1f24"
                      strokeWidth="1.5"
                    />
                    <text x="308" y="214" textAnchor="middle" fontSize="13.5" fill="#eef1f3">
                      Orca · 30%
                    </text>
                    <circle cx="210" cy="358" r="46" fill="#0071e3" />
                    <text x="210" y="355" fill="#ffffff" textAnchor="middle" fontSize="16" fontWeight="700">
                      1,409.46
                    </text>
                    <text x="210" y="374" fill="#eef1f3" textAnchor="middle" fontSize="12" fontWeight="600">
                      USDC
                    </text>
                  </svg>
                </div>

                <p className="ly-exec-foot mono tabular">
                  Example quote · Jupiter Metis routePlan · Valid 30s
                </p>
              </div>

              {/* Right Card: Pre-Sign Safety Checks */}
              <div className="ly-exec-card">
                <div className="ly-exec-head">
                  <span className="ly-kick ly-kick--star mono">Pre-sign checks</span>
                  <h2>Verified before broadcast.</h2>
                  <p>
                    Every transaction of up to <span className="tabular">1,232 bytes</span> passes
                    four deterministic checks before reaching Solana.
                  </p>
                </div>

                <ul className="ly-check-list">
                  {SAFETY_CHECKS.map((item) => (
                    <li key={item.title} className="ly-check-item">
                      <span className="ly-check-mark" aria-hidden="true">
                        ✓
                      </span>
                      <div>
                        <h3>{item.title}</h3>
                        <p>{item.detail}</p>
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="ly-raw-wrap">
                  <button
                    type="button"
                    className="ly-raw-btn"
                    aria-expanded={rawOpen}
                    onClick={() => setRawOpen((v) => !v)}
                  >
                    <span>Inspect 1,232-byte tx structure</span>
                    <span>{rawOpen ? "Hide −" : "Expand +"}</span>
                  </button>

                  {rawOpen && (
                    <div className="ly-raw-panel">
                      <div className="ly-tx-compact">
                        {TX_PARTS.map((part) => (
                          <div
                            key={part.name}
                            className={`ly-blk ${part.hit ? "hit" : ""}`}
                          >
                            <b>{part.name}</b>
                            <span className="tabular">{part.size}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="markets" className="ly-sec-tight">
          <div className="ly-wrap ly-markets-wrap">
            <h2 className="ly-markets-title">Trade 12 Solana markets</h2>
            <div className="ly-markets-row">
              {QUICK_TOKENS.map((sym) => (
                <Link key={sym} href={`/terminal?token=${sym}`} className="ly-tok-pill">
                  {sym}
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* =======================================================
            4. COMPACT ACCORDION FAQ (#faq, Pitch Black #000000)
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
      </main>

      <SiteFooter showClosingBand />
    </div>
  );
}
