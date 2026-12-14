"use client";

import { useEffect, useRef } from "react";
import { clamp01, onScrollFrame, prefersReducedMotion, smoothstep } from "@/lib/motion";
import { addTri, fitCanvas, lattice } from "@/lib/tri";

// The risk, told by the hero's triangles. While the track scrolls past, the lattice morphs through
// five pictures, each a soft signed-distance drawing turned into triangle sizes:
//   0 a loose halftone patch (the hero's print) → 1 your key, broadcasting → 2 a quantum machine
//   (an atom) → 3 the same key, reversed, in coral → 4 a lens checking the key.
// Each cell picks the colour of its strongest channel: ink (brunswick), lit (emerald), hot (coral).
// The scroll drives the story; time only keeps each picture alive (orbits, ripples, scan line).

const COLORS = ["#0c4137", "#06d6a0", "#ff6b4a"];

/** Scroll share where each picture holds still; morphs fill the gaps. */
const HOLDS: [number, number][] = [
  [0, 0.04],
  [0.14, 0.3],
  [0.4, 0.52],
  [0.62, 0.74],
  [0.84, 1],
];
/** Where the copy shows step 1 (the key taking shape), then each next step (the middle of each morph). */
const STEP_AT = [0.08, 0.35, 0.57, 0.79];
/** The four progress bars under the steps. */
const RAIL: [number, number][] = [
  [0, 0.3],
  [0.3, 0.52],
  [0.52, 0.74],
  [0.74, 0.92],
];

type Mix = [number, number, number]; // ink, lit, hot

function box(x: number, y: number, hx: number, hy: number) {
  const dx = Math.abs(x) - hx;
  const dy = Math.abs(y) - hy;
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0);
}

/** A plain key lying flat, bow on the left, bit pointing right, centred on the origin. */
function keySd(x: number, y: number) {
  x -= 0.08;
  const bow = Math.abs(Math.hypot(x + 0.52, y) - 0.24) - 0.07;
  const shaft = box(x - 0.2, y, 0.46, 0.055);
  const t1 = box(x - 0.5, y - 0.12, 0.05, 0.08);
  const t2 = box(x - 0.32, y - 0.1, 0.04, 0.055);
  return Math.min(bow, shaft, t1, t2);
}

/** Solid inside, with a halftone falloff outside (the print's soft edge). */
function ink(sd: number, halo = 0.4) {
  return Math.max(smoothstep(0.035, -0.02, sd), sd > 0 ? halo * smoothstep(0.24, 0, sd) : 0);
}

function rot(x: number, y: number, a: number): [number, number] {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [x * c - y * s, x * s + y * c];
}

/** Distance to the outline of an ellipse (semi-axes a, b), first-order estimate. */
function ellipseLine(x: number, y: number, a: number, b: number) {
  const L = Math.hypot(x / a, y / b) || 1e-4;
  const g = Math.hypot(x / (a * a * L), y / (b * b * L)) || 1e-4;
  return Math.abs((L - 1) / g);
}

/** `fill` (0–1) grows the opening patch from its middle while the track rises into view. */
function picture(i: number, x: number, y: number, t: number, out: Mix, fill = 1) {
  out[0] = out[1] = out[2] = 0;
  const r = Math.hypot(x, y);
  switch (i) {
    case 0: {
      // the hero's print, gathered into a loose patch
      const ang = Math.atan2(y, x);
      const w = 1 + 0.16 * Math.sin(3 * ang + t * 0.35) + 0.08 * Math.sin(5 * ang - t * 0.25);
      const n = 0.72 + 0.28 * Math.sin(x * 7 + t * 0.4) * Math.sin(y * 6 - t * 0.3);
      const R = 0.15 + fill;
      out[0] = smoothstep(0.98, 0.1, r * w) * n * smoothstep(R, R - 0.3, r);
      break;
    }
    case 1: {
      // your key, its public half going out in rings
      const [kx, ky] = rot(x, y, 0.32);
      out[0] = ink(keySd(kx, ky));
      const d = Math.hypot(kx + 0.44, ky);
      for (let n = 0; n < 3; n++) {
        const f = (t * 0.2 + n / 3) % 1;
        const R = 0.34 + f * 0.7;
        const g = 0.55 * Math.exp(-(((d - R) / 0.045) ** 2)) * (1 - f) * smoothstep(1.05, 0.85, r);
        if (g > out[1]) out[1] = g;
      }
      if (out[0] > 0.5) out[1] = 0;
      break;
    }
    case 2: {
      // the machine: three orbits turning, a coral core, three electrons
      const base = t * 0.1;
      for (let n = 0; n < 3; n++) {
        const a = base + (n * Math.PI) / 3;
        const [ex, ey] = rot(x, y, -a);
        out[0] = Math.max(out[0], ink(ellipseLine(ex, ey, 0.86, 0.3) - 0.03, 0.3));
        const th = t * 0.8 + n * 2.09;
        const [px, py] = rot(0.86 * Math.cos(th), 0.3 * Math.sin(th), a);
        out[1] = Math.max(out[1], smoothstep(0.075, 0.04, Math.hypot(x - px, y - py)));
      }
      out[2] = ink(r - 0.13, 0.5);
      break;
    }
    case 3: {
      // the same key worked backward: mirrored, in coral
      const [kx, ky] = rot(x, y, -0.32);
      out[2] = ink(keySd(-kx, ky), 0.45);
      break;
    }
    case 4: {
      // a lens over your key, a scan line sweeping inside it
      const cx = -0.12;
      const cy = -0.12;
      const R = 0.46;
      const d = Math.hypot(x - cx, y - cy);
      const [hx, hy] = rot(x - cx, y - cy, -Math.PI / 4);
      out[0] = Math.max(ink(Math.abs(d - R) - 0.06, 0.25), ink(box(hx - (R + 0.24), hy, 0.2, 0.075), 0.25));
      if (d < R - 0.07) {
        out[0] = Math.max(out[0], smoothstep(0.03, -0.015, keySd((x - cx) / 0.5, (y - cy) / 0.5) * 0.5));
        const sy = cy + 0.26 * Math.sin(t * 1.1);
        out[1] = (0.16 + 0.74 * Math.exp(-(((y - sy) / 0.07) ** 2))) * smoothstep(R - 0.07, R - 0.16, d);
      }
      break;
    }
  }
}

/** Scroll position → the two pictures on screen and how far the morph between them has gone. */
function locate(p: number) {
  for (let i = 0; i < HOLDS.length; i++) {
    if (p <= HOLDS[i][1]) {
      if (p >= HOLDS[i][0] || i === 0) return { a: i, b: i, m: 0 };
      const from = HOLDS[i - 1][1];
      return { a: i - 1, b: i, m: (p - from) / (HOLDS[i][0] - from) };
    }
  }
  return { a: HOLDS.length - 1, b: HOLDS.length - 1, m: 0 };
}

const hash = (x: number, y: number) => {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

/**
 * The canvas for the risk scene. `track` is the tall scrolling box: its progress drives the picture
 * (and its .risk-stage gets --land and --band for the copy and the ticker),
 * its `data-step` (0–4; 0 = none yet) tells the copy which step to show, and its [data-rail] bars fill as it goes.
 */
export function RiskScene({ track, className }: { track: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    const root = document.querySelector<HTMLElement>(track);
    if (!canvas || !ctx || !root) return;
    const reduced = prefersReducedMotion();
    const rails = Array.from(root.querySelectorAll<HTMLElement>("[data-rail]"));
    const stage = root.querySelector<HTMLElement>(".risk-stage");

    let cells: { x: number; y: number; up: boolean; nx: number; ny: number; o: number }[] = [];
    let W = 0;
    let H = 0;
    let side = 14;

    const layout = () => {
      ({ W, H } = fitCanvas(canvas, ctx));
      side = Math.max(9, Math.min(17, W / 36));
      const U = Math.min(W, H) * 0.47;
      cells = lattice(W, H, side).map((c) => ({
        ...c,
        nx: (c.x - W / 2) / U,
        ny: (c.y - H / 2) / U,
        // morphs sweep left to right, a little ragged
        o: 0.6 * (c.x / W) + 0.4 * hash(c.x, c.y),
      }));
    };

    let progress = 0;
    let arrive = reduced ? 1 : 0;
    let step = -1;
    const A: Mix = [0, 0, 0];
    const B: Mix = [0, 0, 0];
    const start = performance.now();

    const draw = (now: number) => {
      const t = reduced ? 0 : (now - start) / 1000;
      const { a, b, m } = locate(progress);
      const paths = COLORS.map(() => new Path2D());
      for (const c of cells) {
        if (c.nx * c.nx + c.ny * c.ny > 1.4) continue;
        picture(a, c.nx, c.ny, t, A, arrive);
        if (a !== b) {
          picture(b, c.nx, c.ny, t, B, arrive);
          const l = smoothstep(0, 1, clamp01(m * 1.6 - c.o * 0.6));
          for (let j = 0; j < 3; j++) A[j] += (B[j] - A[j]) * l;
        }
        const tone = A[0] >= A[1] && A[0] >= A[2] ? 0 : A[1] >= A[2] ? 1 : 2;
        const k = A[tone];
        if (k < 0.08) continue;
        addTri(paths[tone], c.x, c.y, c.up, side * 0.92 * Math.min(1, k));
      }
      ctx.clearRect(0, 0, W, H);
      paths.forEach((path, i) => {
        ctx.fillStyle = COLORS[i];
        ctx.fill(path);
      });
    };

    let visible = false;
    let raf = 0;
    const loop = (now: number) => {
      draw(now);
      raf = visible && !document.hidden ? requestAnimationFrame(loop) : 0;
    };
    const kick = () => {
      if (reduced) draw(performance.now());
      else if (!raf && visible && !document.hidden) raf = requestAnimationFrame(loop);
    };

    const off = onScrollFrame((_, vh) => {
      const r = root.getBoundingClientRect();
      visible = r.bottom > 0 && r.top < vh;
      progress = clamp01(-r.top / Math.max(1, r.height - vh));
      // While the track's top rises from the bottom of the screen the patch grows and the copy builds
      // up (--land); then the ticker fades in (--band), and out again at the very end of the track.
      if (!reduced) {
        const b = (vh - r.top) / vh;
        arrive = smoothstep(0.45, 1, b);
        const land = clamp01((b - 0.45) / 0.55);
        stage?.style.setProperty("--land", land.toFixed(3));
        stage?.style.setProperty(
          "--band",
          Math.min(smoothstep(0.86, 1, land), 1 - smoothstep(0.95, 1, progress)).toFixed(3),
        );
      }
      const s = STEP_AT.filter((at) => progress >= at).length;
      if (s !== step) {
        step = s;
        root.dataset.step = String(s);
      }
      rails.forEach((el, i) => {
        el.style.transform = `scaleX(${clamp01((progress - RAIL[i][0]) / (RAIL[i][1] - RAIL[i][0])).toFixed(3)})`;
      });
      kick();
    });

    layout();
    const ro = new ResizeObserver(() => {
      layout();
      draw(performance.now());
    });
    ro.observe(canvas);
    const onVis = () => kick();
    document.addEventListener("visibilitychange", onVis);

    return () => {
      off();
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [track]);

  return <canvas ref={ref} className={className} aria-hidden="true" />;
}
