// The QORVA mark (Q-Key) as ONE closed outline plus one hole, in SVG units (y down, 256 box).
// Ring and tail are a true union: the tail's edges start exactly on the ring's outer circle, so
// nothing overlaps when the shape is extruded in 3D (overlapping pieces caused the seam glitch).

export type Pt = readonly [number, number];

export const RING = { cx: 88, cy: 104, outer: 68, inner: 34 };

// Tail edges are 45° lines y = x + k (upper edge k = 22, lower edge k = 58), then the key bit.
const TAIL_UPPER_K = 22;
const TAIL_LOWER_K = 58;

/** Tail and bit, from the end of the upper edge round to the start of the lower edge. */
const TAIL_PATH: Pt[] = [
  [176, 198],
  [236, 198],
  [236, 232],
  [222, 232],
  [222, 220],
  [206, 220],
  [206, 240],
  [190, 240],
  [190, 226],
  [168, 226],
];

/** Where the line y = x + k meets the outer circle on the tail side (bottom right). */
function circleHit(k: number): Pt {
  const { cx, cy, outer: r } = RING;
  // (x - cx)^2 + (x + k - cy)^2 = r^2  ->  2x^2 + 2x(k - cy - cx) + (cx^2 + (k - cy)^2 - r^2) = 0
  const a = 2;
  const b = 2 * (k - cy - cx);
  const c = cx * cx + (k - cy) * (k - cy) - r * r;
  const x = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a); // larger root = bottom-right side
  return [x, x + k];
}

const angleOf = ([x, y]: Pt) => Math.atan2(y - RING.cy, x - RING.cx);

/** Outer contour, clockwise on screen, as a polyline. `arcSteps` controls the circle smoothness. */
export function outerContour(arcSteps = 160): Pt[] {
  const a = circleHit(TAIL_UPPER_K);
  const b = circleHit(TAIL_LOWER_K);
  const pts: Pt[] = [a, ...TAIL_PATH, b];
  // Long way round the ring from b back to a (the short way would run through the tail).
  const start = angleOf(b);
  let end = angleOf(a);
  while (end <= start) end += Math.PI * 2;
  for (let i = 1; i < arcSteps; i++) {
    const t = start + ((end - start) * i) / arcSteps;
    pts.push([RING.cx + Math.cos(t) * RING.outer, RING.cy + Math.sin(t) * RING.outer]);
  }
  return pts;
}

export function innerHole(steps = 96): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    pts.push([RING.cx + Math.cos(t) * RING.inner, RING.cy + Math.sin(t) * RING.inner]);
  }
  return pts;
}

/** Path data of the mark (one outline + one hole; use fill-rule="evenodd"). */
export function qkeyPathD(): string {
  const a = circleHit(TAIL_UPPER_K);
  const b = circleHit(TAIL_LOWER_K);
  const { cx, cy, outer, inner } = RING;
  const f = (n: number) => n.toFixed(2);
  const tail = TAIL_PATH.map(([x, y]) => `L${f(x)},${f(y)}`).join(" ");
  return (
    `M${f(a[0])},${f(a[1])} ${tail} L${f(b[0])},${f(b[1])} ` +
    `A${outer},${outer} 0 1,1 ${f(a[0])},${f(a[1])} Z ` +
    `M${cx - inner},${cy} a${inner},${inner} 0 1,0 ${2 * inner},0 a${inner},${inner} 0 1,0 ${-2 * inner},0 Z`
  );
}

/** Flat SVG of the mark. */
export function qkeySvg(fill = "#000"): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path fill="${fill}" fill-rule="evenodd" d="${qkeyPathD()}"/></svg>
`;
}
