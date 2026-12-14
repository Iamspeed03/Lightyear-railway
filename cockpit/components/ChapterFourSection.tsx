"use client";

import { useEffect, useRef } from "react";

export function ChapterFourSection() {
  const runwayRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const leg1Ref = useRef<SVGPathElement | null>(null);
  const leg2Ref = useRef<SVGPathElement | null>(null);

  useEffect(() => {
    const runway = runwayRef.current;
    const stage = stageRef.current;
    const track = trackRef.current;
    const leg1 = leg1Ref.current;
    const leg2 = leg2Ref.current;
    if (!runway || !stage || !track || !leg1 || !leg2) return;

    const reduceQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const wideQuery = window.matchMedia("(min-width: 901px) and (min-height: 560px)");

    let len1 = 1189;
    let len2 = 1189;
    try {
      len1 = leg1.getTotalLength() || 1189;
      len2 = leg2.getTotalLength() || 1189;
    } catch {
      // Fallback safely if SVG not yet measured
    }

    let dist = 0;
    let isVisible = true;
    let rafId = 0;

    const resetStatic = () => {
      runway.style.height = "";
      track.style.transform = "";
      leg1.style.strokeDasharray = "";
      leg1.style.strokeDashoffset = "";
      leg2.style.strokeDasharray = "";
      leg2.style.strokeDashoffset = "";
    };

    const recalcBounds = () => {
      if (reduceQuery.matches || !wideQuery.matches) {
        dist = 0;
        resetStatic();
        return;
      }

      const stageH = stage.offsetHeight || window.innerHeight;
      dist = Math.max(0, track.scrollWidth - window.innerWidth);
      runway.style.height = `${stageH + dist}px`;

      try {
        len1 = leg1.getTotalLength() || 1189;
        len2 = leg2.getTotalLength() || 1189;
      } catch {
        // Keep measured fallback
      }
      leg1.style.strokeDasharray = `${len1}`;
      leg2.style.strokeDasharray = `${len2}`;
    };

    const renderScrollFrame = () => {
      rafId = 0;
      if (reduceQuery.matches || !wideQuery.matches || dist <= 0) {
        resetStatic();
        return;
      }
      if (document.hidden) return;

      const rect = runway.getBoundingClientRect();
      const stageH = stage.offsetHeight || window.innerHeight;
      const scrollable = Math.max(1, runway.offsetHeight - stageH);
      const p = Math.min(1, Math.max(0, -rect.top / scrollable));

      track.style.transform = `translate3d(${-(dist * p)}px, 0, 0)`;

      // Staggered path draw matching Chapter 4 choreography (0.22..0.67 and 0.30..0.75)
      const p1 = Math.min(1, Math.max(0, (p - 0.22) / 0.45));
      const p2 = Math.min(1, Math.max(0, (p - 0.30) / 0.45));
      leg1.style.strokeDashoffset = `${len1 * (1 - p1)}`;
      leg2.style.strokeDashoffset = `${len2 * (1 - p2)}`;
    };

    const scheduleFrame = () => {
      if (!isVisible || document.hidden || rafId) return;
      rafId = window.requestAnimationFrame(renderScrollFrame);
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        isVisible = entry.isIntersecting;
        if (isVisible) scheduleFrame();
      },
      { rootMargin: "200px 0px" }
    );
    observer.observe(runway);

    const onResize = () => {
      recalcBounds();
      renderScrollFrame();
    };

    const onMediaChange = () => {
      recalcBounds();
      renderScrollFrame();
    };

    recalcBounds();
    renderScrollFrame();

    window.addEventListener("scroll", scheduleFrame, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("visibilitychange", scheduleFrame);
    reduceQuery.addEventListener("change", onMediaChange);
    wideQuery.addEventListener("change", onMediaChange);

    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", scheduleFrame);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", scheduleFrame);
      reduceQuery.removeEventListener("change", onMediaChange);
      wideQuery.removeEventListener("change", onMediaChange);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <section id="route" ref={runwayRef} className="ly-route-runway" aria-label="The route">
      <div ref={stageRef} className="ly-route-stage">
        <div ref={trackRef} className="ly-route-track">
          {/* Panel 1: Editorial Intro */}
          <div className="ly-route-panel">
            <p className="ly-route-kick mono">Chapter 4 · The route</p>
            <h2 className="ly-route-h2">One order, split in the open.</h2>
            <p className="ly-route-lede serif">
              A swap rarely goes to one place. Jupiter divides it across pools to lose less to price
              impact, and the quote says exactly how.
            </p>
          </div>

          {/* Panel 2: Wide Scroll-Drawn Split-Route Diagram */}
          <div className="ly-route-panel ly-route-dia">
            <svg
              className="ly-route-svg ly-route-dia-h"
              viewBox="0 0 1500 620"
              role="img"
              aria-label="Example route: 250 USDC splits 70 percent through Meteora DLMM and 30 percent through Orca, and both legs arrive as SOL"
            >
              {/* Faint guide rails so geometry reads cleanly while paths draw */}
              <path
                d="M170 310 C420 310 470 150 700 150 S1010 310 1300 310"
                fill="none"
                stroke="#1d1f24"
                strokeWidth="14"
                strokeLinecap="round"
              />
              <path
                d="M170 310 C420 310 470 470 700 470 S1010 310 1300 310"
                fill="none"
                stroke="#1d1f24"
                strokeWidth="6"
                strokeLinecap="round"
              />

              {/* Animated drawn legs */}
              <path
                ref={leg1Ref}
                className="ly-route-rp"
                d="M170 310 C420 310 470 150 700 150 S1010 310 1300 310"
                fill="none"
                stroke="#2997ff"
                strokeWidth="14"
                strokeLinecap="round"
              />
              <path
                ref={leg2Ref}
                className="ly-route-rp"
                d="M170 310 C420 310 470 470 700 470 S1010 310 1300 310"
                fill="none"
                stroke="#eef1f3"
                strokeWidth="6"
                strokeLinecap="round"
              />

              <circle cx="170" cy="310" r="96" fill="#09090b" stroke="#2c313b" strokeWidth="3" />
              <text x="170" y="300" fill="#eef1f3" textAnchor="middle" fontSize="44" fontWeight="800">
                250
              </text>
              <text x="170" y="340" fill="#aeb6bd" textAnchor="middle" fontSize="24">
                USDC
              </text>

              <circle cx="1300" cy="310" r="96" fill="#ffca1c" />
              <text x="1300" y="300" fill="#0b0c0e" textAnchor="middle" fontSize="44" fontWeight="800">
                1.755
              </text>
              <text x="1300" y="340" fill="#0b0c0e" textAnchor="middle" fontSize="24" fontWeight="600">
                SOL
              </text>

              <rect
                x="550"
                y="108"
                width="300"
                height="84"
                rx="42"
                fill="#09090b"
                stroke="#2997ff"
                strokeWidth="2.5"
              />
              <text x="700" y="160" textAnchor="middle" fontSize="26" fill="#eef1f3" fontWeight="600">
                Meteora DLMM, 70%
              </text>

              <rect
                x="595"
                y="428"
                width="210"
                height="84"
                rx="42"
                fill="#09090b"
                stroke="#2c313b"
                strokeWidth="2.5"
              />
              <text x="700" y="480" textAnchor="middle" fontSize="26" fill="#eef1f3" fontWeight="600">
                Orca, 30%
              </text>
            </svg>

            <svg
              className="ly-route-svg ly-route-dia-v"
              viewBox="0 0 600 860"
              role="img"
              aria-label="Example route: 250 USDC splits 70 percent through Meteora DLMM and 30 percent through Orca, and both legs arrive as SOL"
            >
              <path
                d="M300 220 C300 330 175 350 175 430 S300 540 300 640"
                fill="none"
                stroke="#2997ff"
                strokeWidth="14"
                strokeLinecap="round"
              />
              <path
                d="M300 220 C300 330 425 350 425 430 S300 540 300 640"
                fill="none"
                stroke="#eef1f3"
                strokeWidth="6"
                strokeLinecap="round"
              />
              <circle cx="300" cy="120" r="100" fill="#09090b" stroke="#2c313b" strokeWidth="3" />
              <text x="300" y="122" fill="#eef1f3" textAnchor="middle" fontSize="56" fontWeight="800">
                250
              </text>
              <text x="300" y="166" fill="#aeb6bd" textAnchor="middle" fontSize="30">
                USDC
              </text>

              <circle cx="300" cy="740" r="100" fill="#ffca1c" />
              <text x="300" y="742" fill="#0b0c0e" textAnchor="middle" fontSize="56" fontWeight="800">
                1.755
              </text>
              <text x="300" y="786" fill="#0b0c0e" textAnchor="middle" fontSize="30" fontWeight="600">
                SOL
              </text>

              <rect
                x="28"
                y="392"
                width="292"
                height="76"
                rx="38"
                fill="#09090b"
                stroke="#2997ff"
                strokeWidth="2.5"
              />
              <text x="174" y="440" textAnchor="middle" fontSize="26" fill="#eef1f3" fontWeight="600">
                Meteora DLMM, 70%
              </text>

              <rect
                x="350"
                y="392"
                width="170"
                height="76"
                rx="38"
                fill="#09090b"
                stroke="#2c313b"
                strokeWidth="2.5"
              />
              <text x="435" y="440" textAnchor="middle" fontSize="26" fill="#eef1f3" fontWeight="600">
                Orca, 30%
              </text>
            </svg>

            <p className="ly-route-spec mono">
              Example quote, not live. Line weight is each leg&apos;s share of the order.
            </p>
          </div>

          {/* Panel 3: Minimum Received & Execution Protection */}
          <div className="ly-route-panel">
            <p className="ly-route-lede serif" style={{ marginTop: 0 }}>
              Before you sign, you see the minimum you will receive. If the price moves past your
              tolerance on the way, the swap cancels itself and only the network fee is spent.
            </p>
            <p className="ly-route-spec mono" style={{ marginTop: "3vh" }}>
              Quotes expire after 30 seconds and can be used once.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
