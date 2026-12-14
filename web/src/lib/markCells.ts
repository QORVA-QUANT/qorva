// The Q-Key mark rebuilt from square cells: the signature of the site (256 one-time keys).
// Pure math, so it runs the same on the server (SVG figures) and in the canvas hero.

import { outerContour, RING, type Pt } from "./qkeyShape";

/** Bounding box of the mark in its own SVG units (same box as LogoMark's viewBox). */
export const MARK_BOX = { x: 16, y: 30, w: 228, h: 220 };

export type MarkCell = {
  /** Cell centre, 0..1 across the box width (v uses the same unit, so cells stay square). */
  u: number;
  v: number;
  /** Rank from the key bit: 0 = the outermost cell of the bit. Used to pick the 16 reserve keys. */
  tip: number;
};

export type MarkGrid = { cells: MarkCell[]; pitch: number; cols: number };

function insideOutline(poly: Pt[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const cache = new Map<number, MarkGrid>();

/** Exactly `count` square cells that together draw the mark, in reading order. */
export function markGrid(count = 256): MarkGrid {
  const hit = cache.get(count);
  if (hit) return hit;

  const poly = outerContour(120);
  const r2 = RING.inner * RING.inner;
  const S = 4; // samples per side when measuring how much of a cell the mark covers
  let best: MarkGrid | null = null;

  for (let cols = 8; cols < 120 && !best; cols++) {
    const pitch = MARK_BOX.w / cols;
    const rows = Math.ceil(MARK_BOX.h / pitch);
    const found: { c: number; r: number; cover: number }[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let n = 0;
        for (let sy = 0; sy < S; sy++) {
          for (let sx = 0; sx < S; sx++) {
            const x = MARK_BOX.x + (c + (sx + 0.5) / S) * pitch;
            const y = MARK_BOX.y + (r + (sy + 0.5) / S) * pitch;
            const dx = x - RING.cx;
            const dy = y - RING.cy;
            if (dx * dx + dy * dy >= r2 && insideOutline(poly, x, y)) n++;
          }
        }
        const cover = n / (S * S);
        if (cover >= 0.5) found.push({ c, r, cover });
      }
    }
    if (found.length < count) continue;

    // Drop the thinnest edge cells until exactly `count` remain, then restore reading order.
    found.sort((a, b) => b.cover - a.cover || a.r - b.r || a.c - b.c);
    const kept = found.slice(0, count).sort((a, b) => a.r - b.r || a.c - b.c);
    const byTip = [...kept].sort((a, b) => b.c + b.r - (a.c + a.r) || b.c - a.c);
    const tip = new Map(byTip.map((k, i) => [k, i]));
    best = {
      cols,
      pitch: 1 / cols,
      cells: kept.map((k) => ({ u: (k.c + 0.5) / cols, v: (k.r + 0.5) / cols, tip: tip.get(k) ?? 0 })),
    };
  }

  const grid = best ?? { cells: [], pitch: 1, cols: 1 };
  cache.set(count, grid);
  return grid;
}
