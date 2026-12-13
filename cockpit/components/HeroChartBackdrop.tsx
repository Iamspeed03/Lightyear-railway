"use client";

import { useEffect, useRef } from "react";

type Candle = {
  open: number;
  close: number;
  high: number;
  low: number;
  volume: number;
};

const ROUTE_TICKS = [
  "Meteora DLMM 70%",
  "Orca 30%",
  "0% beta fee",
  "Slot-verified quote",
  "Non-custodial v0",
] as const;

const CANDLE_SPAWN_MS = 3500;
const GRID_STROKE = "rgba(255, 255, 255, 0.035)";
const MONO_FONT = '500 11px "JetBrains Mono", ui-monospace, monospace';
const PRICE_LINE_DASH = [4, 5];
const EMPTY_DASH: number[] = [];

function seedSeries(count: number, basePrice: number): Candle[] {
  const out: Candle[] = [];
  let s = 4219;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };

  let price = basePrice * 0.965;
  for (let i = 0; i < count; i += 1) {
    const wave = Math.sin(i * 0.24) * 0.0045 + (rnd() - 0.47) * 0.011;
    const open = price;
    const close = Math.max(basePrice * 0.85, open * (1 + wave));
    const spread = Math.abs(close - open) + basePrice * (0.002 + rnd() * 0.005);
    const high = Math.max(open, close) + spread * (0.25 + rnd() * 0.6);
    const low = Math.min(open, close) - spread * (0.25 + rnd() * 0.6);
    const volume = 0.25 + rnd() * 0.75;
    out.push({ open, close, high, low, volume });
    price = close;
  }

  const scale = basePrice / price;
  return out.map((c) => ({
    open: c.open * scale,
    close: c.close * scale,
    high: c.high * scale,
    low: c.low * scale,
    volume: c.volume,
  }));
}

export function HeroChartBackdrop({
  solPrice,
  backdropRef,
}: {
  solPrice?: number | null;
  backdropRef?: React.RefObject<HTMLDivElement | null>;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const priceTargetRef = useRef<number>(
    solPrice && Number.isFinite(solPrice) && solPrice > 0 ? solPrice : 58.0
  );

  useEffect(() => {
    if (solPrice && Number.isFinite(solPrice) && solPrice > 0) {
      priceTargetRef.current = solPrice;
    }
  }, [solPrice]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observeTarget = canvas.closest("#cover") ?? canvas;

    const reduceQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let candles = seedSeries(window.innerWidth < 768 ? 24 : 58, priceTargetRef.current);
    let lastWidth = window.innerWidth;
    let widthCss = Math.max(1, window.innerWidth);
    let heightCss = Math.max(1, window.innerHeight);
    let rafId = 0;
    let isVisible = true;
    let lastSpawnAt = performance.now();
    let tickPhase = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      widthCss = Math.max(1, rect.width || window.innerWidth);
      heightCss = Math.max(1, rect.height || window.innerHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(widthCss * dpr);
      canvas.height = Math.round(heightCss * dpr);
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const targetCount = window.innerWidth < 768 ? 24 : 58;
      if (
        (lastWidth < 768 && window.innerWidth >= 768) ||
        (lastWidth >= 768 && window.innerWidth < 768)
      ) {
        candles = seedSeries(targetCount, priceTargetRef.current);
      }
      lastWidth = window.innerWidth;
    };

    const drawFrame = (now: number) => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const w = widthCss;
      const h = heightCss;
      ctx.clearRect(0, 0, w, h);

      const elapsed = now - lastSpawnAt;
      const shiftRatio = reduceQuery.matches ? 0 : Math.min(1, elapsed / CANDLE_SPAWN_MS);

      // 1. Subtle Terminal Grid
      ctx.strokeStyle = GRID_STROKE;
      ctx.lineWidth = 1;
      const hRows = 6;
      const vCols = w >= 1024 ? 10 : 5;
      ctx.beginPath();
      for (let r = 1; r < hRows; r += 1) {
        const y = Math.round((h / hRows) * r) + 0.5;
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      for (let c = 1; c < vCols; c += 1) {
        const x = Math.round((w / vCols) * c) + 0.5;
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
      }
      ctx.stroke();

      const chartTop = h * 0.14;
      const chartBottom = h * 0.82;
      const chartHeight = Math.max(80, chartBottom - chartTop);
      const volBottom = h * 0.94;
      const volMaxH = h * 0.11;

      let minP = Infinity;
      let maxP = -Infinity;
      for (let i = 0; i < candles.length; i += 1) {
        const c = candles[i];
        if (c.low < minP) minP = c.low;
        if (c.high > maxP) maxP = c.high;
      }
      const pad = Math.max((maxP - minP) * 0.16, priceTargetRef.current * 0.008);
      minP -= pad;
      maxP += pad;
      const range = Math.max(0.0001, maxP - minP);
      const priceToY = (p: number) => chartBottom - ((p - minP) / range) * chartHeight;

      const leftPad = w >= 1024 ? 28 : 14;
      const rightPad = w >= 1024 ? 86 : 62;
      const plotW = Math.max(120, w - leftPad - rightPad);
      const count = candles.length;
      const step = plotW / Math.max(1, count - 1);
      const bodyW = Math.max(4, Math.min(13, step * 0.54));

      // 2. Volume bars & OHLC Candlesticks
      for (let i = 0; i < count; i += 1) {
        const c = candles[i];
        const x = leftPad + (i - shiftRatio * 0.85) * step;
        if (x < -20 || x > w - 40) continue;

        const bull = c.close >= c.open;
        const yOpen = priceToY(c.open);
        const yClose = priceToY(c.close);
        const yHigh = priceToY(c.high);
        const yLow = priceToY(c.low);
        const top = Math.min(yOpen, yClose);
        const bodyH = Math.max(2, Math.abs(yClose - yOpen));

        const vh = Math.max(3, c.volume * volMaxH);
        ctx.fillStyle = bull ? "rgba(34, 197, 94, 0.10)" : "rgba(239, 68, 68, 0.10)";
        ctx.fillRect(Math.round(x - bodyW / 2), Math.round(volBottom - vh), bodyW, vh);

        ctx.strokeStyle = bull ? "rgba(34, 197, 94, 0.28)" : "rgba(239, 68, 68, 0.26)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        const wx = Math.round(x) + 0.5;
        ctx.moveTo(wx, yHigh);
        ctx.lineTo(wx, yLow);
        ctx.stroke();

        const isLive = i === count - 1;
        ctx.fillStyle = bull
          ? isLive
            ? "rgba(34, 197, 94, 0.30)"
            : "rgba(34, 197, 94, 0.25)"
          : isLive
            ? "rgba(239, 68, 68, 0.28)"
            : "rgba(239, 68, 68, 0.23)";
        ctx.fillRect(Math.round(x - bodyW / 2), Math.round(top), bodyW, bodyH);
      }

      // 3. Subtle Flank Order-Flow Depth & Route Ticks (Desktop >= 1024px)
      if (w >= 1024) {
        const levels = 7;
        for (let l = 0; l < levels; l += 1) {
          const depthWave = 0.55 + 0.45 * Math.sin(tickPhase * 0.7 + l * 1.15);
          const bidW = 24 + depthWave * 64;
          const askW = 22 + (1 - depthWave * 0.4) * 56;
          const yDepth = Math.round(h * 0.28 + l * 22);

          ctx.fillStyle = "rgba(34, 197, 94, 0.13)";
          ctx.fillRect(14, yDepth, bidW, 6);

          ctx.fillStyle = "rgba(239, 68, 68, 0.13)";
          ctx.fillRect(w - 14 - askW, yDepth, askW, 6);
        }

        ctx.font = MONO_FONT;
        ctx.fillStyle = "rgba(174, 182, 189, 0.16)";
        for (let idx = 0; idx < ROUTE_TICKS.length; idx += 1) {
          const drift = (tickPhase * 9 + idx * 54) % 210;
          const onLeft = idx % 2 === 0;
          const tx = onLeft ? 16 : w - 154;
          const ty = h * 0.56 + (drift % 160);
          ctx.fillText(ROUTE_TICKS[idx], tx, ty);
        }
      }

      // 4. Horizontal dashed live-price line & right-edge monospace pill
      const liveClose = candles[count - 1].close;
      const liveY = Math.max(24, Math.min(chartBottom, Math.round(priceToY(liveClose)) + 0.5));
      ctx.strokeStyle = "rgba(41, 151, 255, 0.28)";
      ctx.lineWidth = 1;
      ctx.setLineDash(PRICE_LINE_DASH);
      ctx.beginPath();
      ctx.moveTo(0, liveY);
      ctx.lineTo(w - (w >= 1024 ? 76 : 62), liveY);
      ctx.stroke();
      ctx.setLineDash(EMPTY_DASH);

      const labelText = `$${liveClose.toFixed(2)}`;
      const pillW = w >= 1024 ? 66 : 56;
      const pillH = 20;
      const pillX = w - pillW - 10;
      const pillY = Math.round(liveY - pillH / 2);

      ctx.fillStyle = w >= 768 ? "rgba(9, 9, 11, 0.9)" : "rgba(9, 9, 11, 0.65)";
      ctx.strokeStyle =
        w >= 768 ? "rgba(41, 151, 255, 0.42)" : "rgba(41, 151, 255, 0.24)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle =
        w >= 768 ? "rgba(238, 241, 243, 0.85)" : "rgba(238, 241, 243, 0.48)";
      ctx.font = MONO_FONT;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(labelText, pillX + pillW / 2, pillY + pillH / 2 + 0.5);
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
    };

    const stepTick = (now: number) => {
      rafId = 0;
      if (!isVisible || document.hidden || reduceQuery.matches) {
        canvas.dataset.paused = "true";
        return;
      }
      canvas.dataset.paused = "false";
      tickPhase += 0.025;

      const last = candles[candles.length - 1];
      const anchor = priceTargetRef.current;
      const pull = (anchor - last.close) * 0.04;
      const jitter =
        (Math.sin(tickPhase * 2.1) * 0.00055 + Math.cos(tickPhase * 3.7) * 0.0004) * anchor;
      const nextClose = Math.max(anchor * 0.75, last.close + pull + jitter);
      last.close = nextClose;
      if (nextClose > last.high) last.high = nextClose;
      if (nextClose < last.low) last.low = nextClose;
      last.volume = Math.min(1, Math.max(0.2, last.volume + Math.sin(tickPhase * 1.9) * 0.015));

      if (now - lastSpawnAt >= CANDLE_SPAWN_MS) {
        lastSpawnAt = now;
        const open = nextClose;
        const close = open * (1 + Math.sin(tickPhase) * 0.0018);
        const spread = anchor * 0.002;
        candles.shift();
        candles.push({
          open,
          close,
          high: Math.max(open, close) + spread,
          low: Math.min(open, close) - spread,
          volume: 0.42,
        });
      }

      drawFrame(now);
      rafId = window.requestAnimationFrame(stepTick);
    };

    const startOrStop = () => {
      if (reduceQuery.matches || document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        canvas.dataset.paused = "true";
        if (reduceQuery.matches) drawFrame(performance.now());
        return;
      }
      if (isVisible && !rafId) {
        lastSpawnAt = performance.now();
        rafId = window.requestAnimationFrame(stepTick);
      } else if (!isVisible && rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
        canvas.dataset.paused = "true";
      }
    };

    const io = new IntersectionObserver(
      ([entry]) => {
        isVisible = entry.isIntersecting;
        startOrStop();
      },
      { threshold: 0.02 }
    );
    io.observe(observeTarget);

    const ro = new ResizeObserver(() => {
      resize();
      if (reduceQuery.matches || !isVisible || document.hidden) {
        drawFrame(performance.now());
      }
    });
    ro.observe(canvas);

    resize();
    drawFrame(performance.now());
    startOrStop();

    const onReduceChange = () => startOrStop();
    const onVisibilityChange = () => startOrStop();
    reduceQuery.addEventListener("change", onReduceChange);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      io.disconnect();
      ro.disconnect();
      reduceQuery.removeEventListener("change", onReduceChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div ref={backdropRef} className="ly-hero-backdrop" aria-hidden="true">
      <canvas ref={canvasRef} className="ly-hero-chart-canvas" data-paused="false" />
      <div className="ly-hero-vignette" />
    </div>
  );
}
