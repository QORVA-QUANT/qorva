"use client";

import { useEffect, useRef } from "react";
import { clamp01, easeOutCubic, prefersReducedMotion, smoothstep, springStep } from "@/lib/motion";
import { addTri, fitCanvas, lattice } from "@/lib/tri";

// A halftone painting of triangles: each cell of a triangle lattice is drawn bigger or smaller by a
// slowly drifting density field. The middle stays clear for the headline. Two off-palette inks
// (violet, coral) drift slowly through the thin edge of the print; the dense core stays brunswick.
// The pointer lights a soft lens (bigger, emerald triangles); a tap sends one ring out.
// Canvas 2D, one fill per colour.

const INK = [12, 65, 55]; // --brunswick
const LIT = [6, 214, 160]; // --emerald
const STEPS = 4;
const COLORS = Array.from({ length: STEPS + 1 }, (_, i) => {
  const t = i / STEPS;
  return `rgb(${INK.map((a, j) => Math.round(a + (LIT[j] - a) * t)).join(",")})`;
});

/** The drifting accent inks, drawn after the brunswick→emerald steps. */
const ACCENTS = ["#7457f0", "#ff6b4a"];
const VIOLET = STEPS + 1;
const CORAL = STEPS + 2;

const INTRO_MS = 1100;

const hash = (x: number, y: number) => {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return s - Math.floor(s);
};
const RIPPLE_MS = 1500;

type Cell = {
  x: number;
  y: number;
  u: number;
  v: number;
  up: boolean;
  /** distance to the big mass (right) and the small mass (bottom left), 0 at the core, 1 at its rim */
  da: number;
  db: number;
  /** 0 in the clear middle and under the nav, 1 elsewhere */
  room: number;
  /** how strongly the pointer or a tap can light it (never behind the copy) */
  reach: number;
  delay: number;
  /** a fixed random share, to dither the accent inks like a print */
  h: number;
};

export function TriangleField({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const host = canvas.parentElement ?? canvas;
    const reduced = prefersReducedMotion();
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

    let cells: Cell[] = [];
    let W = 0;
    let H = 0;
    let side = 20;
    let lens = 170;

    const layout = () => {
      const fit = fitCanvas(canvas, ctx);
      const r = fit.rect;
      W = fit.W;
      H = fit.H;

      const narrow = W < 700;
      side = Math.max(17, Math.min(30, W / 50));
      lens = Math.max(120, Math.min(200, W / 7.5));
      // Two masses, like a halftone print: a big one off the right edge, a smaller one off the
      // bottom-left corner. Phones stack them top-right and bottom-left around the copy.
      const A = narrow ? { x: W * 1.08, y: H * 0.16, r: W * 0.95 } : { x: W * 1.03, y: H * 0.4, r: W * 0.46 };
      const B = narrow ? { x: -W * 0.1, y: H * 1.0, r: W * 0.85 } : { x: -W * 0.03, y: H * 0.98, r: W * 0.3 };
      // The clear middle on wide screens: an uneven oval around the copy, so its edge reads painted.
      const rx = Math.min(W * 0.34, 560);
      const ry = H * 0.36;
      const cy = H * 0.48;

      // And on every screen: the real boxes of the copy ([data-clear] in the host; "text" measures
      // each line, so short lines leave their corners to the field), kept clear with a soft margin.
      const boxes: { l: number; t: number; r: number; b: number }[] = [];
      host.querySelectorAll<HTMLElement>("[data-clear]").forEach((el) => {
        let rects: DOMRect[] = [el.getBoundingClientRect()];
        if (el.dataset.clear === "text") {
          const range = document.createRange();
          range.selectNodeContents(el);
          rects = Array.from(range.getClientRects());
        }
        for (const b of rects) {
          if (b.width && b.height)
            boxes.push({ l: b.left - r.left, t: b.top - r.top, r: b.right - r.left, b: b.bottom - r.top });
        }
      });
      const pad = side * 0.6;
      const soft = side * 2.4;

      const field = (x: number, y: number) => {
        const dx = (x - W / 2) / rx;
        const dy = (y - cy) / ry;
        const ang = Math.atan2(dy, dx);
        const d = narrow
          ? 9
          : Math.hypot(dx, dy) * (1 + 0.13 * Math.sin(3 * ang + 0.8) + 0.07 * Math.sin(5 * ang - 0.4));
        let gap = Infinity;
        for (const b of boxes) {
          const ox = Math.max(b.l - x, 0, x - b.r);
          const oy = Math.max(b.t - y, 0, y - b.b);
          gap = Math.min(gap, Math.hypot(ox, oy));
        }
        // Thin out under the nav, around the copy, and into the next section.
        const edge = smoothstep(56, 170, y) * (1 - smoothstep(H * 0.86, H, y)) * smoothstep(pad, pad + soft, gap);
        const da = Math.hypot(x - A.x, y - A.y) / A.r;
        const db = Math.hypot(x - B.x, y - B.y) / B.r;
        return { da, db, d, edge, room: smoothstep(0.78, 1.25, d) * edge };
      };

      cells = lattice(W, H, side).map(({ x, y, up }) => {
        const { da, db, d, edge, room } = field(x, y);
        return {
          x,
          y,
          u: x / W,
          v: y / H,
          up,
          da,
          db,
          room,
          reach: smoothstep(0.74, 1.12, d) * edge,
          delay: 650 * clamp01(Math.min(da, db)),
          h: hash(x, y),
        };
      });
    };

    // Pointer: sprung position and a sprung "presence" so the lens eases in and out.
    const px = { x: 0, v: 0 };
    const py = { x: 0, v: 0 };
    const pres = { x: 0, v: 0 };
    let tx = 0;
    let ty = 0;
    let inside = false;
    let seen = false;
    const ripples: { x: number; y: number; t0: number }[] = [];

    const start = performance.now();
    let last = start;

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
      last = now;
      const ms = now - start;
      const t = reduced ? 0 : ms / 1000;
      const intro = !reduced && ms < INTRO_MS + 700;

      springStep(px, tx, dt, 140);
      springStep(py, ty, dt, 140);
      springStep(pres, inside ? 1 : 0, dt, 40);
      const p = Math.max(0, Math.min(1, pres.x));
      const L2 = lens * lens;

      while (ripples.length && now - ripples[0].t0 > RIPPLE_MS) ripples.shift();

      const paths = [...COLORS, ...ACCENTS].map(() => new Path2D());
      for (const c of cells) {
        let k = 0;
        let ink = 0;
        if (c.room > 0.01 && (c.da < 1.35 || c.db < 1.35)) {
          // A slow wave bends each mass's rim, so the front of the print breathes.
          const n =
            0.55 * Math.sin(c.u * 4.6 + t * 0.17 + 1.3 * Math.sin(c.v * 3.1 - t * 0.12)) +
            0.45 * Math.sin(c.v * 5.7 - c.u * 2.2 - t * 0.1);
          const w = 1 + 0.2 * n;
          const ma = smoothstep(1.02, 0.25, c.da * w);
          const mb = 0.92 * smoothstep(1.02, 0.3, c.db * w);
          k = Math.max(ma, mb) * c.room;
          // the accent inks: two bands drifting across the print, dithered, only in its thin edge
          const f =
            0.5 + 0.5 * Math.sin(c.u * 2.6 - c.v * 1.8 + t * 0.2 + 1.4 * Math.sin(c.v * 2.2 + c.u * 1.1 - t * 0.14));
          const edgeOnly = 1 - smoothstep(0.55, 0.92, k);
          if (c.h < smoothstep(0.56, 0.86, f) * edgeOnly) ink = VIOLET;
          else if (c.h < smoothstep(0.42, 0.14, f) * edgeOnly) ink = CORAL;
        }
        let lit = 0;
        if (p > 0.01) {
          const dx = c.x - px.x;
          const dy = c.y - py.x;
          const g = Math.exp(-(dx * dx + dy * dy) / L2) * p * c.reach;
          k += (1 - k) * g * 0.85;
          lit = g;
        }
        for (const rp of ripples) {
          const age = (now - rp.t0) / RIPPLE_MS;
          const ring = easeOutCubic(age) * lens * 3.2;
          const off = (Math.hypot(c.x - rp.x, c.y - rp.y) - ring) / 46;
          const g = Math.exp(-off * off) * (1 - age) * c.reach;
          k += (1 - k) * g * 0.75;
          if (g > lit) lit = g;
        }
        if (intro) k *= easeOutCubic(clamp01((ms - c.delay) / INTRO_MS));
        if (k < 0.07) continue;

        const step = Math.min(STEPS, Math.round(lit * STEPS * 1.25));
        addTri(paths[ink && step < 2 ? ink : step], c.x, c.y, c.up, side * 0.9 * Math.min(1, k));
      }

      ctx.clearRect(0, 0, W, H);
      paths.forEach((path, i) => {
        ctx.fillStyle = i <= STEPS ? COLORS[i] : ACCENTS[i - STEPS - 1];
        ctx.fill(path);
      });
    };

    // Runs only while the hero is on screen and the tab is in front. Reduced motion draws one still frame.
    let visible = true;
    let raf = 0;
    const loop = (now: number) => {
      draw(now);
      raf = visible && !document.hidden ? requestAnimationFrame(loop) : 0;
    };
    const kick = () => {
      if (reduced) {
        draw(performance.now());
        return;
      }
      if (!raf && visible && !document.hidden) {
        last = performance.now();
        raf = requestAnimationFrame(loop);
      }
    };

    layout();
    kick();

    let live = true;
    const relayout = () => {
      if (!live) return;
      layout();
      if (reduced || !raf) draw(performance.now());
    };
    const ro = new ResizeObserver(relayout);
    ro.observe(canvas);
    // The copy rises in and its fonts swap after the first layout: measure it again once both settle.
    const settle = window.setTimeout(relayout, 1400);
    document.fonts?.ready.then(relayout);

    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      kick();
    });
    io.observe(canvas);

    const onVis = () => kick();
    document.addEventListener("visibilitychange", onVis);

    const local = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const onMove = (e: PointerEvent) => {
      const { x, y } = local(e);
      inside = x >= 0 && y >= 0 && x <= W && y <= H;
      tx = x;
      ty = y;
      // First sighting: start the lens under the cursor instead of sweeping in from a corner.
      if (!seen && inside) {
        seen = true;
        px.x = x;
        py.x = y;
      }
    };
    const onLeave = () => {
      inside = false;
    };
    const onDown = (e: PointerEvent) => {
      if (reduced) return;
      const { x, y } = local(e);
      ripples.push({ x, y, t0: performance.now() });
      if (ripples.length > 3) ripples.shift();
    };

    if (fine && !reduced) {
      window.addEventListener("pointermove", onMove, { passive: true });
      document.documentElement.addEventListener("pointerleave", onLeave);
    }
    host.addEventListener("pointerdown", onDown);

    return () => {
      live = false;
      cancelAnimationFrame(raf);
      window.clearTimeout(settle);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      host.removeEventListener("pointerdown", onDown);
    };
  }, []);

  return <canvas ref={ref} className={className} aria-hidden="true" />;
}
