"use client";

import { useEffect, useRef, useState } from "react";
import { smallNumber, tokenCandles, type Candle } from "@/lib/montra";

const INTERVALS = ["5m", "1h", "4h", "1d"] as const;
type Interval = (typeof INTERVALS)[number];

const UP = "#06b98a";
const DOWN = "#ec5a3c";
const MAX_BARS = 120;
const AXIS = 76; // room on the right for the price labels
const FOOT = 24; // room at the bottom for the times

type Bar = { t: number; o: number; h: number; l: number; c: number };

/**
 * The token's price in dollars as candles: one per interval, body from open to close (emerald when
 * it closed up, coral when down), the wick from low to high. Prices on the right, times along the
 * bottom, a dashed line at the last price. The pointer picks a candle and the header shows its open,
 * high, low and close. Drawn on a canvas, no chart library.
 */
export function PriceChart({ token }: { token: string }) {
  const [interval, setInterval_] = useState<Interval>("1h");
  const [candles, setCandles] = useState<Candle[] | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let live = true;
    setCandles(null);
    setHover(null);
    tokenCandles(token, interval)
      .then((d) => live && setCandles(d.candles))
      .catch(() => live && setCandles([]));
    return () => {
      live = false;
    };
  }, [token, interval]);

  const bars: Bar[] = (candles ?? [])
    .map((k) => {
      const q = k.quoteUsd ?? 0;
      const o = Number(k.open) * q;
      const c = Number(k.close) * q;
      const h = Math.max(Number(k.high) * q, o, c);
      const low = Number(k.low) * q;
      return { t: k.t, o, h, l: low > 0 ? Math.min(low, o, c) : Math.min(o, c), c };
    })
    .filter((b) => b.c > 0 && b.o > 0)
    .slice(-MAX_BARS);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const draw = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, r.width, r.height);
      if (bars.length < 2) return;

      const plotW = r.width - AXIS;
      const plotH = r.height - FOOT;
      const lo = Math.min(...bars.map((b) => b.l));
      const hi = Math.max(...bars.map((b) => b.h));
      const pad = (hi - lo) * 0.08 || hi * 0.05;
      const top = hi + pad;
      const span = hi - lo + pad * 2;
      const y = (v: number) => 6 + ((top - v) / span) * (plotH - 12);
      const step = plotW / bars.length;
      const body = Math.max(1.5, Math.min(14, step * 0.64));
      const x = (i: number) => i * step + step / 2;

      ctx.font = "500 11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textBaseline = "middle";

      // price grid: four levels, labels on the right
      for (let k = 0; k <= 4; k++) {
        const v = top - (span * (k + 0.5)) / 5;
        const yy = Math.round(y(v)) + 0.5;
        ctx.strokeStyle = "rgba(12, 65, 55, 0.07)";
        ctx.lineWidth = 1;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(0, yy);
        ctx.lineTo(plotW, yy);
        ctx.stroke();
        ctx.fillStyle = "rgba(12, 65, 55, 0.5)";
        ctx.textAlign = "left";
        ctx.fillText(`$${smallNumber(v)}`, plotW + 8, yy);
      }

      // times along the bottom
      const ticks = Math.min(5, bars.length);
      ctx.textAlign = "center";
      ctx.fillStyle = "rgba(12, 65, 55, 0.5)";
      for (let k = 0; k < ticks; k++) {
        const i = Math.round(((k + 0.5) / ticks) * (bars.length - 1));
        ctx.fillText(timeLabel(bars[i].t, interval), x(i), plotH + FOOT / 2 + 2);
      }

      // the candle under the pointer gets a soft column
      if (hover != null && bars[hover]) {
        ctx.fillStyle = "rgba(6, 214, 160, 0.08)";
        ctx.fillRect(x(hover) - step / 2, 0, step, plotH);
      }

      // candles: wick, then body
      bars.forEach((b, i) => {
        const up = b.c >= b.o;
        const cx = Math.round(x(i)) + 0.5;
        ctx.strokeStyle = up ? UP : DOWN;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx, y(b.h));
        ctx.lineTo(cx, y(b.l));
        ctx.stroke();
        const y1 = y(Math.max(b.o, b.c));
        const y2 = y(Math.min(b.o, b.c));
        ctx.fillStyle = up ? UP : DOWN;
        ctx.fillRect(cx - body / 2, y1, body, Math.max(1.2, y2 - y1));
      });

      // the last price: a dashed line across and a pill on the axis
      const last = bars[bars.length - 1];
      const ly = Math.round(y(last.c)) + 0.5;
      const lastUp = last.c >= last.o;
      ctx.strokeStyle = lastUp ? UP : DOWN;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(0, ly);
      ctx.lineTo(plotW, ly);
      ctx.stroke();
      ctx.setLineDash([]);
      const label = `$${smallNumber(last.c)}`;
      const w = ctx.measureText(label).width + 12;
      ctx.fillStyle = lastUp ? UP : DOWN;
      ctx.beginPath();
      ctx.roundRect(plotW + 3, ly - 10, Math.min(w, AXIS - 4), 20, 6);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.textAlign = "left";
      ctx.fillText(label, plotW + 9, ly + 0.5);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [bars, hover, interval]);

  const shown = hover != null ? bars[hover] : bars[bars.length - 1];
  const first = bars[0];
  const change = shown && first ? ((shown.c - first.o) / first.o) * 100 : null;

  return (
    <div className="pc">
      <div className="pc-top">
        <div className="pc-head">
          <p className="pc-value">
            {shown ? `$${smallNumber(shown.c)}` : "—"}
            {change != null ? (
              <small data-dir={change >= 0 ? "up" : "down"}>
                {change >= 0 ? "+" : ""}
                {change.toFixed(1)}%
              </small>
            ) : null}
          </p>
          {shown ? (
            <p className="pc-ohlc">
              <span>
                O <b>{smallNumber(shown.o)}</b>
              </span>
              <span>
                H <b>{smallNumber(shown.h)}</b>
              </span>
              <span>
                L <b>{smallNumber(shown.l)}</b>
              </span>
              <span>
                C <b data-dir={shown.c >= shown.o ? "up" : "down"}>{smallNumber(shown.c)}</b>
              </span>
            </p>
          ) : null}
        </div>
        <div className="pc-tabs" role="tablist" aria-label="Candle interval">
          {INTERVALS.map((i) => (
            <button key={i} type="button" role="tab" aria-selected={interval === i} onClick={() => setInterval_(i)}>
              {i}
            </button>
          ))}
        </div>
      </div>
      <canvas
        ref={ref}
        className="pc-canvas"
        aria-label={`Price candles, ${interval} each`}
        role="img"
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const i = Math.floor(((e.clientX - r.left) / (r.width - AXIS)) * bars.length);
          setHover(i >= 0 && i < bars.length ? i : null);
        }}
        onPointerLeave={() => setHover(null)}
      />
      {candles && bars.length < 2 ? <p className="pc-empty">Not enough trades to draw candles yet.</p> : null}
      {shown ? (
        <p className="pc-time">
          {new Date(shown.t).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
        </p>
      ) : null}
    </div>
  );
}

function timeLabel(t: number, interval: Interval) {
  const d = new Date(t);
  return interval === "4h" || interval === "1d"
    ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" })
    : d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
}
