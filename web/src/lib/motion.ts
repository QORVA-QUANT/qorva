// One shared scroll clock: Lenis (when allowed) drives the page, and every scroll-linked effect
// (parallax, pinned scenes, hero fade) reads the same frame. Effects write `transform`/`opacity` only.

export type ScrollFrame = (scrollY: number, viewportH: number) => void;

const subscribers = new Set<ScrollFrame>();
let lastY = 0;
let lastH = 0;

export function onScrollFrame(fn: ScrollFrame): () => void {
  subscribers.add(fn);
  if (lastH) fn(lastY, lastH);
  return () => {
    subscribers.delete(fn);
  };
}

export function emitScroll(scrollY: number, viewportH: number) {
  lastY = scrollY;
  lastH = viewportH;
  for (const fn of subscribers) fn(scrollY, viewportH);
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

export function smoothstep(a: number, b: number, x: number) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** Strong ease-out for JS-driven values (matches --ease-out in spirit). */
export const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * Critically damped spring step, used for decorative pointer tracking so motion has momentum
 * instead of snapping to the cursor.
 */
export function springStep(state: { x: number; v: number }, target: number, dt: number, stiffness = 60) {
  const damping = 2 * Math.sqrt(stiffness);
  const a = stiffness * (target - state.x) - damping * state.v;
  state.v += a * dt;
  state.x += state.v * dt;
}
