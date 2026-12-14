"use client";

import { useEffect, useRef, useState } from "react";
import { sparkline, type Candle } from "@/lib/montra";

/**
 * A token's last 24 hours as a row of triangles, one per hourly candle: ▲ in emerald when the hour
 * closed up, ▼ in coral when it closed down, each at its close. It fills whatever box CSS gives it
 * (96 × 30 unless a card gives it more; taller boxes get larger triangles) and loads only once the row
 * is on screen. A token with too few candles gets a faint flat row of triangles instead of a chart.
 */
export function TriSpark({ token }: { token: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [candles, setCandles] = useState<Candle[] | null>(null);
  const [box, setBox] = useState({ W: 96, H: 30 });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let live = true;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        sparkline(token)
          .then((c) => live && setCandles(c))
          .catch(() => live && setCandles([]));
      },
      { rootMargin: "120px" },
    );
    io.observe(el);
    const ro = new ResizeObserver(() =>
      setBox({ W: Math.max(40, Math.round(el.clientWidth)), H: Math.max(20, Math.round(el.clientHeight)) }),
    );
    ro.observe(el);
    return () => {
      live = false;
      io.disconnect();
      ro.disconnect();
    };
  }, [token]);

  const { W, H } = box;
  const r = H >= 38 ? 3.8 : 3; // half a triangle's width
  const pts = (candles ?? []).map((c) => ({ o: Number(c.open), c: Number(c.close) })).filter((p) => p.c > 0);
  let tris: { x: number; y: number; up: boolean }[] = [];
  if (pts.length > 1) {
    const lo = Math.min(...pts.map((p) => p.c));
    const hi = Math.max(...pts.map((p) => p.c));
    const span = hi - lo || hi * 0.02 || 1;
    tris = pts.map((p, i) => ({
      x: r + 1 + (i / (pts.length - 1)) * (W - 2 * r - 2),
      y: H - 2 * r - ((p.c - lo) / span) * (H - 4 * r),
      up: p.c >= p.o,
    }));
  }
  const flat = candles && !tris.length ? Array.from({ length: Math.floor((W - 4) / 10) }, (_, i) => 6 + i * 10) : [];

  return (
    <span ref={ref} className="tsp" data-empty={flat.length ? "" : undefined} aria-hidden="true">
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
        {tris.map((t, i) =>
          t.up ? (
            <path key={i} d={`M${t.x} ${t.y - r}l${r} ${r * 1.7}h${-2 * r}z`} fill="#06b98a" />
          ) : (
            <path key={i} d={`M${t.x} ${t.y + r}l${r} ${-r * 1.7}h${-2 * r}z`} fill="#ec5a3c" />
          ),
        )}
        {flat.map((x) => (
          <path key={x} d={`M${x} ${H / 2 - 2}l2.4 4h-4.8z`} fill="#c9ded6" />
        ))}
      </svg>
      {flat.length > 0 && W >= 140 ? (
        <span className="tsp-note">
          <span>Not enough trades yet</span>
        </span>
      ) : null}
    </span>
  );
}
