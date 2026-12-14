"use client";

import { useEffect, useRef } from "react";
import { clamp01, easeOutCubic, prefersReducedMotion, smoothstep, springStep } from "@/lib/motion";
import { addTri, fitCanvas, lattice } from "@/lib/tri";

// The hero's triangle print, cut down for a page banner: the left of the banner stays clear for the
// title, the print gathers toward the right and breathes slowly, the same two accent inks (violet,
// coral) drift through its thin edge, and the pointer lights an emerald lens.

const INK = [12, 65, 55];
const LIT = [6, 214, 160];
const STEPS = 4;
const COLORS = Array.from({ length: STEPS + 1 }, (_, i) => {
  const t = i / STEPS;
  return `rgb(${INK.map((a, j) => Math.round(a + (LIT[j] - a) * t)).join(",")})`;
});
const ACCENTS = ["#7457f0", "#ff6b4a"];

const hash = (x: number, y: number) => {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

export function BannerField({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const reduced = prefersReducedMotion();
    let W = 0;
    let H = 0;
    let side = 14;
    let lens = 120;
    let narrow = false;
    let cells: { x: number; y: number; up: boolean; u: number; v: number; room: number; h: number }[] = [];

    const layout = () => {
      ({ W, H } = fitCanvas(canvas, ctx));
      narrow = W < 700;
      side = Math.max(12, Math.min(18, W / 90));
      lens = Math.max(90, Math.min(150, W / 10));
      cells = lattice(W, H, side).map(({ x, y, up }) => {
        const u = x / W;
        const v = y / H;
        // clear on the left for the title (on phones: the print keeps to the strip under the copy)
        const room = narrow ? smoothstep(H - 124, H - 80, y) : smoothstep(0.34, 0.6, u);
        return { x, y, up, u, v, room, h: hash(x, y) };
      });
    };

    const px = { x: 0, v: 0 };
    const py = { x: 0, v: 0 };
    const pres = { x: 0, v: 0 };
    let tx = 0;
    let ty = 0;
    let inside = false;
    const start = performance.now();
    let last = start;

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
      last = now;
      const t = reduced ? 0 : (now - start) / 1000;
      const intro = reduced ? 1 : easeOutCubic(clamp01((now - start) / 1200));
      springStep(px, tx, dt, 140);
      springStep(py, ty, dt, 140);
      springStep(pres, inside ? 1 : 0, dt, 40);
      const p = clamp01(pres.x);
      const L2 = lens * lens;
      const paths = [...COLORS, ...ACCENTS].map(() => new Path2D());

      for (const c of cells) {
        if (c.room < 0.02) continue;
        const n =
          0.5 +
          0.5 *
            (0.55 * Math.sin(c.u * 5.4 + t * 0.18 + 1.2 * Math.sin(c.v * 3.3 - t * 0.12)) +
              0.45 * Math.sin(c.v * 6.2 - c.u * 2.6 - t * 0.1));
        // the print thickens toward the far side, pulled into soft masses by the slow wave
        const depth = narrow ? c.v : c.u;
        let k = smoothstep(0.3, 1, depth) * (0.25 + 0.95 * n) * c.room;
        let lit = 0;
        if (p > 0.01) {
          const dx = c.x - px.x;
          const dy = c.y - py.x;
          const g = Math.exp(-(dx * dx + dy * dy) / L2) * p * c.room;
          k += (1 - k) * g * 0.85;
          lit = g;
        }
        k *= intro;
        if (k < 0.08) continue;
        let ink = 0;
        const f =
          0.5 + 0.5 * Math.sin(c.u * 2.6 - c.v * 1.8 + t * 0.2 + 1.4 * Math.sin(c.v * 2.2 + c.u * 1.1 - t * 0.14));
        const edge = 1 - smoothstep(0.55, 0.92, k);
        if (c.h < smoothstep(0.56, 0.86, f) * edge) ink = STEPS + 1;
        else if (c.h < smoothstep(0.42, 0.14, f) * edge) ink = STEPS + 2;
        const step = Math.min(STEPS, Math.round(lit * STEPS * 1.25));
        addTri(paths[ink && step < 2 ? ink : step], c.x, c.y, c.up, side * 0.9 * Math.min(1, k));
      }
      ctx.clearRect(0, 0, W, H);
      paths.forEach((path, i) => {
        ctx.fillStyle = i <= STEPS ? COLORS[i] : ACCENTS[i - STEPS - 1];
        ctx.fill(path);
      });
    };

    let visible = true;
    let raf = 0;
    const loop = (now: number) => {
      draw(now);
      raf = visible && !document.hidden ? requestAnimationFrame(loop) : 0;
    };
    const kick = () => {
      if (reduced) draw(performance.now());
      else if (!raf && visible && !document.hidden) {
        last = performance.now();
        raf = requestAnimationFrame(loop);
      }
    };

    layout();
    kick();
    const ro = new ResizeObserver(() => {
      layout();
      if (reduced || !raf) draw(performance.now());
    });
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      kick();
    });
    io.observe(canvas);
    const onVis = () => kick();
    document.addEventListener("visibilitychange", onVis);

    const host = canvas.parentElement ?? canvas;
    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      if (!inside) {
        px.x = x;
        py.x = y;
      }
      inside = true;
      tx = x;
      ty = y;
    };
    const onLeave = () => {
      inside = false;
    };
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    if (fine && !reduced) {
      host.addEventListener("pointermove", onMove);
      host.addEventListener("pointerleave", onLeave);
    }

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return <canvas ref={ref} className={className} aria-hidden="true" />;
}
