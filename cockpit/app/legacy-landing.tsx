// @ts-nocheck
"use client";

import { useEffect } from "react";

const LANDING_HTML = `
<!-- =========================================================
       VELOCITY BACKGROUND
    ========================================================== -->

  <canvas id="velocity-field"></canvas>

  <div class="velocity-fade"></div>
  <div class="velocity-bottom"></div>


  <!-- =========================================================
       HEADER
    ========================================================== -->

  <header>

    <a href="#" class="brand">

      <span class="brand-mark">
        <span></span>
        <span></span>
        <span></span>
      </span>

      LIGHTYEAR

    </a>


    <nav class="nav">
      <a href="#product">
        Product
      </a>

      <a href="#why">
        Why Lightyear
      </a>
    </nav>


    <div class="header-right">

      <div
        class="palette-switcher"
        id="paletteSwitcher"
        role="status"
        aria-label="Current colour theme"
      >
        <span class="palette-dot"></span>
        <span id="paletteName">
          Ice Blue
        </span>
      </div>


      <a href="/terminal" class="header-cta">
        Get Early Access
      </a>

    </div>

  </header>


  <main>

    <!-- =======================================================
         HERO
    ======================================================== -->

    <section class="hero">

      <div class="hero-topline">

        <div class="eyebrow">

          <span class="eyebrow-line"></span>

          THE DEFI TRADING TERMINAL

        </div>


        <div class="hero-index">
          01 / 04
        </div>

      </div>


      <div class="hero-grid">

        <h1 class="hero-heading">

          Trade at the
          <br>

          speed of

          <span class="dim">
            opportunity.
          </span>

        </h1>


        <div class="hero-side">

          <div class="side-rule"></div>

          <p>
            Discover liquidity, route intelligently, and execute
            large trades with minimal friction.
          </p>


          <div class="hero-actions">

            <a
              href="/terminal"
              class="button button-primary"
            >
              Get Early Access ↗
            </a>


            <a
              href="/terminal"
              class="button button-secondary"
            >
              Explore Terminal ↓
            </a>

          </div>

        </div>

      </div>


      <div class="hero-caption">
        Built for serious DeFi traders
      </div>

    </section>


    <!-- =======================================================
         PRODUCT
    ======================================================== -->

    <section class="product" id="product">

      <div class="product-label">

        <span>
          THE MACHINE
        </span>

        <span>
          LIVE EXECUTION ENVIRONMENT
        </span>

      </div>


      <div class="terminal">

        <div class="terminal-top">

          <div class="terminal-dots">
            <i></i>
            <i></i>
            <i></i>
          </div>


          <div>
            LIGHTYEAR / TERMINAL
          </div>


          <div class="terminal-live">

            <i></i>

            LIVE

          </div>

        </div>


        <div class="terminal-body">


          <!-- MARKET LIST -->

          <aside class="market-list">

            <div class="terminal-label">
              Markets
            </div>


            <div class="market-item">

              <div>
                <div class="market-symbol">
                  ETH / USDC
                </div>

                <div class="market-source">
                  Jupiter
                </div>
              </div>


              <div class="market-price">

                $4,586

                <span class="market-change">
                  +2.84%
                </span>

              </div>

            </div>


            <div class="market-item">

              <div>
                <div class="market-symbol">
                  SOL / USDC
                </div>

                <div class="market-source">
                  Raydium
                </div>
              </div>


              <div class="market-price">

                $209.47

                <span class="market-change">
                  +6.12%
                </span>

              </div>

            </div>


            <div class="market-item">

              <div>
                <div class="market-symbol">
                  WBTC / USDC
                </div>

                <div class="market-source">
                  Meteora
                </div>
              </div>


              <div class="market-price">

                $116,208

                <span class="market-change">
                  +1.41%
                </span>

              </div>

            </div>


            <div class="market-item">

              <div>
                <div class="market-symbol">
                  JUP / USDC
                </div>

                <div class="market-source">
                  Jupiter
                </div>
              </div>


              <div class="market-price">

                $0.72

                <span class="market-change">
                  +9.08%
                </span>

              </div>

            </div>

          </aside>


          <!-- CHART -->

          <section class="chart-area">

            <div class="chart-header">

              <div>

                <div class="chart-pair">

                  ETH / USDC

                  <span>
                    PERP
                  </span>

                </div>


                <div class="chart-price">

                  $4,586.21

                  <small>
                    +2.84%
                  </small>

                </div>

              </div>


              <div class="chart-timeframes">

                <span>
                  1H
                </span>

                <span class="active">
                  4H
                </span>

                <span>
                  1D
                </span>

                <span>
                  1W
                </span>

              </div>

            </div>


            <div class="chart">

              <div class="chart-grid"></div>


              <svg
                viewBox="0 0 720 280"
                preserveAspectRatio="none"
                aria-hidden="true"
              >

                <defs>

                  <linearGradient
                    id="chartArea"
                    x1="0"
                    x2="0"
                    y1="0"
                    y2="1"
                  >

                    <stop
                      offset="0%"
                      stop-color="#8fb6c8"
                      stop-opacity=".18"
                    />

                    <stop
                      offset="100%"
                      stop-color="#8fb6c8"
                      stop-opacity="0"
                    />

                  </linearGradient>

                </defs>


                <path
                  d="
                    M0 218
                    C30 208 48 221 77 191
                    S119 181 145 197
                    S185 170 216 182
                    S253 158 284 173
                    S322 151 349 161
                    S389 138 417 154
                    S447 112 477 132
                    S511 120 539 135
                    S574 91 604 108
                    S637 98 663 68
                    S693 76 720 36

                    L720 280
                    L0 280
                    Z
                  "
                  fill="url(#chartArea)"
                />


                <path
                  d="
                    M0 218
                    C30 208 48 221 77 191
                    S119 181 145 197
                    S185 170 216 182
                    S253 158 284 173
                    S322 151 349 161
                    S389 138 417 154
                    S447 112 477 132
                    S511 120 539 135
                    S574 91 604 108
                    S637 98 663 68
                    S693 76 720 36
                  "
                  fill="none"
                  stroke="#8fb6c8"
                  stroke-width="2"
                  vector-effect="non-scaling-stroke"
                />

              </svg>

            </div>


            <div class="chart-footer">

              <span>
                Spread
                <b>0.01%</b>
              </span>

              <span>
                24h Vol
                <b>$4.82B</b>
              </span>

              <span>
                Depth
                <b>$18.4M</b>
              </span>

              <span>
                Routes
                <b>17</b>
              </span>

            </div>

          </section>


          <!-- EXECUTION -->

          <aside class="execute">

            <div class="execute-tabs">

              <span class="active">
                Swap
              </span>

              <span>
                Limit
              </span>

              <span>
                TWAP
              </span>

            </div>


            <div class="order-box">

              <div class="order-label">
                You pay
              </div>


              <div class="order-value">

                <strong>
                  1,000,000
                </strong>

                <span class="token">
                  USDC
                </span>

              </div>

            </div>


            <div class="route">

              <i></i>

              Smart route

              <b>
                7 venues
              </b>

            </div>


            <div class="order-box">

              <div class="order-label">
                You receive
              </div>


              <div class="order-value">

                <strong>
                  217.95
                </strong>

                <span class="token">
                  ETH
                </span>

              </div>

            </div>


            <div class="execution-row">

              <span>
                Estimated slippage
              </span>

              <b>
                0.07%
              </b>

            </div>


            <button class="review-button">
              Review execution ↗
            </button>

          </aside>

        </div>

      </div>

    </section>


    <!-- =======================================================
         WHY LIGHTYEAR
    ======================================================== -->

    <section class="why" id="why">

      <div class="why-heading">

        <div class="why-kicker">
          WHY LIGHTYEAR
        </div>


        <h2>

          The market moves
          <span>fast.</span>

          <br>

          Your execution
          should move
          <span>faster.</span>

        </h2>

      </div>


      <div class="why-grid">


        <article class="why-card">

          <div class="why-no">
            01
          </div>

          <div class="why-title">
            Speed
          </div>

          <h3>
            Execute before the opportunity disappears.
          </h3>

          <p>
            A trading workflow built around speed,
            from discovery to final execution.
          </p>

        </article>


        <article class="why-card">

          <div class="why-no">
            02
          </div>

          <div class="why-title">
            Liquidity
          </div>

          <h3>
            Find the depth your trade actually demands.
          </h3>

          <p>
            Surface fragmented liquidity and turn it
            into one actionable market.
          </p>

        </article>


        <article class="why-card">

          <div class="why-no">
            03
          </div>

          <div class="why-title">
            Intelligence
          </div>

          <h3>
            See where the market is moving before you move.
          </h3>

          <p>
            Market context and execution intelligence
            in the same terminal.
          </p>

        </article>

      </div>

    </section>


    <!-- =======================================================
         STATEMENT
    ======================================================== -->

    <section class="statement">

      <div class="statement-rule"></div>

      <p>

        Built for trades where
        <span>
          every basis point matters.
        </span>

      </p>

    </section>


    <!-- =======================================================
         CTA
    ======================================================== -->

    <section class="cta" id="cta">

      <div class="cta-kicker">
        LIGHTYEAR
      </div>


      <h2>

        Trade at the speed of
        <span>
          opportunity.
        </span>

      </h2>


      <a
        href="/terminal"
        class="button button-primary"
      >
        Get Early Access ↗
      </a>

    </section>

  </main>


  <!-- =========================================================
       FOOTER
    ========================================================== -->

  <footer>

    <div class="footer-brand">

      <span class="brand-mark">

        <span></span>
        <span></span>
        <span></span>

      </span>

      LIGHTYEAR

    </div>


    <div class="footer-copy">
      High-performance infrastructure for serious DeFi traders.
    </div>


    <div class="footer-links">

      <a href="#">
        X
      </a>

      <a href="#">
        Docs
      </a>

      <a href="#">
        Terms
      </a>

    </div>

  </footer>


  <!-- =========================================================
       PALETTE ENGINE
    ========================================================== -->
`;

export default function Home() {
  useEffect(() => {
    const mount = document.getElementById("lightyear-landing-root");
    if (!mount) return;
    mount.innerHTML = LANDING_HTML;

    const palettes = [
      {
        name: "Ice Blue",
        bg: "#0c1014",
        surface: "#13191e",
        surface2: "#192128",
        text: "#e6ebef",
        muted: "#89959f",
        muted2: "#626e78",
        accent: "#8fb6c8",
        accentSoft: "rgba(143,182,200,0.10)",
        accentFaint: "rgba(143,182,200,0.045)",
        line: "rgba(230,235,239,0.09)",
        lineStrong: "rgba(230,235,239,0.16)",
        terminal: "#10171c",
        terminalLine: "rgba(230,235,239,0.07)",
        terminalMuted: "#69757e"
      }
    ];


    const root =
      document.documentElement;

    const paletteName =
      document.getElementById(
        "paletteName"
      );


    function applyPalette(
      palette: any
    ) {

      root.style.setProperty(
        "--bg",
        palette.bg
      );

      root.style.setProperty(
        "--surface",
        palette.surface
      );

      root.style.setProperty(
        "--surface-2",
        palette.surface2
      );


      root.style.setProperty(
        "--text",
        palette.text
      );

      root.style.setProperty(
        "--muted",
        palette.muted
      );

      root.style.setProperty(
        "--muted-2",
        palette.muted2
      );


      root.style.setProperty(
        "--accent",
        palette.accent
      );

      root.style.setProperty(
        "--accent-soft",
        palette.accentSoft
      );

      root.style.setProperty(
        "--accent-faint",
        palette.accentFaint
      );


      root.style.setProperty(
        "--line",
        palette.line
      );

      root.style.setProperty(
        "--line-strong",
        palette.lineStrong
      );


      root.style.setProperty(
        "--terminal",
        palette.terminal
      );

      root.style.setProperty(
        "--terminal-line",
        palette.terminalLine
      );

      root.style.setProperty(
        "--terminal-muted",
        palette.terminalMuted
      );


      paletteName.textContent =
        palette.name;


      updateVelocityColor(
        palette
      );

    }



    /* =========================================================
       VELOCITY FIELD
    ========================================================= */

    const canvas =
      document.getElementById(
        "velocity-field"
      );

    const ctx =
      canvas.getContext(
        "2d"
      );


    let width = 0;
    let height = 0;
    let dpr = 1;

    let center = {
      x: 0,
      y: 0
    };

    let streaks = [];


    let velocityRGB = {
      r: 143,
      g: 182,
      b: 200
    };


    function hexToRgb(
      hex
    ) {

      hex =
        hex.replace(
          "#",
          ""
        );


      return {

        r:
          parseInt(
            hex.substring(0,2),
            16
          ),

        g:
          parseInt(
            hex.substring(2,4),
            16
          ),

        b:
          parseInt(
            hex.substring(4,6),
            16
          )

      };

    }


    function updateVelocityColor(
      palette
    ) {

      velocityRGB =
        hexToRgb(
          palette.accent
        );

    }


    const CONFIG = {

      count: 330,

      minDistance: 75,

      maxDistance: 1550,

      minSpeed: 0.18,

      maxSpeed: 0.95

    };


    function resize() {

      dpr =
        Math.min(
          window.devicePixelRatio || 1,
          2
        );


      width =
        window.innerWidth;

      height =
        window.innerHeight;


      canvas.width =
        width * dpr;

      canvas.height =
        height * dpr;


      canvas.style.width =
        width + "px";

      canvas.style.height =
        height + "px";


      ctx.setTransform(
        dpr,
        0,
        0,
        dpr,
        0,
        0
      );


      center.x =
        width * 0.50;


      /*
        This is deliberately lower
        than the earlier version.

        It puts the velocity source
        behind the headline instead of
        behind the navigation.
      */

      center.y =
        height * 0.46;


      createStreaks();

    }


    function createStreaks() {

      streaks = [];


      for (
        let i = 0;
        i < CONFIG.count;
        i++
      ) {

        const angle =
          Math.random() *
          Math.PI *
          2;


        const distance =
          CONFIG.minDistance +
          Math.random() *
          (
            CONFIG.maxDistance -
            CONFIG.minDistance
          );


        streaks.push({

          angle,

          distance,

          speed:
            CONFIG.minSpeed +
            Math.random() *
            (
              CONFIG.maxSpeed -
              CONFIG.minSpeed
            ),

          length:
            14 +
            Math.random() *
            145,

          thickness:
            .3 +
            Math.random() *
            1.35,

          accent:
            Math.random() <
            0.22,

          alpha:
            .11 +
            Math.random() *
            .38

        });

      }

    }


    function drawStreak(
      streak
    ) {

      const x =
        center.x +
        Math.cos(
          streak.angle
        ) *
        streak.distance;


      const y =
        center.y +
        Math.sin(
          streak.angle
        ) *
        streak.distance;


      const dx =
        Math.cos(
          streak.angle
        );


      const dy =
        Math.sin(
          streak.angle
        );


      const length =
        streak.length *
        (
          .45 +
          Math.min(
            1,
            streak.distance / 900
          )
        );


      const tailX =
        x -
        dx *
        length;


      const tailY =
        y -
        dy *
        length;


      const gradient =
        ctx.createLinearGradient(
          tailX,
          tailY,
          x,
          y
        );


      const c =
        velocityRGB;


      if (
        streak.accent
      ) {

        gradient.addColorStop(
          0,
          `rgba(${c.r},${c.g},${c.b},0)`
        );

        gradient.addColorStop(
          .55,
          `rgba(${c.r},${c.g},${c.b},${
            streak.alpha * .22
          })`
        );

        gradient.addColorStop(
          1,
          `rgba(${Math.min(c.r+25,255)},${Math.min(c.g+25,255)},${Math.min(c.b+25,255)},${
            streak.alpha
          })`
        );

      } else {

        gradient.addColorStop(
          0,
          "rgba(238,229,230,0)"
        );

        gradient.addColorStop(
          .62,
          `rgba(238,229,230,${
            streak.alpha * .10
          })`
        );

        gradient.addColorStop(
          1,
          `rgba(238,229,230,${
            streak.alpha * .44
          })`
        );

      }


      ctx.beginPath();

      ctx.moveTo(
        tailX,
        tailY
      );

      ctx.lineTo(
        x,
        y
      );


      ctx.strokeStyle =
        gradient;


      ctx.lineWidth =
        streak.thickness;


      ctx.stroke();


      /*
        Bright leading point.
      */

      ctx.beginPath();

      ctx.arc(
        x,
        y,
        streak.accent
          ? 1.45
          : .75,
        0,
        Math.PI * 2
      );


      ctx.fillStyle =
        streak.accent

          ? `rgba(${c.r},${c.g},${c.b},.56)`

          : "rgba(238,229,230,.20)";


      ctx.fill();

    }


    function animate(
      time
    ) {

      ctx.clearRect(
        0,
        0,
        width,
        height
      );


      /*
        Main velocity bloom.
      */

      const c =
        velocityRGB;


      const bloom =
        ctx.createRadialGradient(
          center.x,
          center.y,
          0,

          center.x,
          center.y,
          Math.min(
            width,
            height
          ) * .72
        );


      bloom.addColorStop(
        0,
        `rgba(${c.r},${c.g},${c.b},.20)`
      );


      bloom.addColorStop(
        .09,
        `rgba(${c.r},${c.g},${c.b},.10)`
      );


      bloom.addColorStop(
        .28,
        `rgba(${c.r},${c.g},${c.b},.025)`
      );


      bloom.addColorStop(
        1,
        `rgba(${c.r},${c.g},${c.b},0)`
      );


      ctx.fillStyle =
        bloom;


      ctx.fillRect(
        0,
        0,
        width,
        height
      );


      /*
        Draw every streak.
      */

      for (
        const streak of streaks
      ) {

        drawStreak(
          streak
        );


        const acceleration =
          1 +
          Math.min(
            2.2,
            streak.distance /
            800
          );


        streak.distance +=
          streak.speed *
          acceleration;


        if (
          streak.distance >
          Math.max(
            width,
            height
          ) *
          1.18
        ) {

          streak.angle =
            Math.random() *
            Math.PI *
            2;


          streak.distance =
            45 +
            Math.random() *
            170;


          streak.speed =
            CONFIG.minSpeed +
            Math.random() *
            (
              CONFIG.maxSpeed -
              CONFIG.minSpeed
            );

        }

      }


      /*
        Central "light source".
      */

      const pulse =
        (
          Math.sin(
            time * .0012
          ) + 1
        ) * .5;


      ctx.beginPath();

      ctx.arc(
        center.x,
        center.y,
        2.5 +
        pulse * 1.5,
        0,
        Math.PI * 2
      );


      ctx.fillStyle =
        `rgba(${c.r},${c.g},${c.b},${
          .25 + pulse * .12
        })`;


      ctx.fill();


      requestAnimationFrame(
        animate
      );

    }


    window.addEventListener(
      "resize",
      resize
    );


    resize();


    applyPalette(
      palettes[0]
    );


    requestAnimationFrame(
      animate
    );

    return () => {
      mount.innerHTML = "";
    };
  }, []);

  return <div id="lightyear-landing-root" />;
}
