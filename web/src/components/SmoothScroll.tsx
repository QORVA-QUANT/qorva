"use client";

import Lenis from "lenis";
import { useEffect } from "react";
import { emitScroll, prefersReducedMotion } from "@/lib/motion";

/**
 * Starts Lenis (skipped for reduced motion) and the shared scroll clock. Renders nothing.
 * Coming back to the home page always starts at the hero: the browser's own scroll restore (animated
 * by the smooth scrolling) would otherwise glide down to wherever the visitor left it.
 */
export function SmoothScroll() {
  useEffect(() => {
    const hash = window.location.hash.length > 1;
    const before = history.scrollRestoration;
    if (!hash) {
      history.scrollRestoration = "manual";
      window.scrollTo({ top: 0, behavior: "instant" });
    }

    const lenis = prefersReducedMotion() ? null : new Lenis({ autoRaf: false, lerp: 0.12, anchors: true });

    // A late restore (the router's, a frame or two after this) is undone too, unless the visitor has
    // started scrolling by then.
    let moved = false;
    const mark = () => (moved = true);
    const toTop = () => {
      if (hash || moved || window.scrollY === 0) return;
      lenis?.scrollTo(0, { immediate: true, force: true });
      window.scrollTo({ top: 0, behavior: "instant" });
    };
    const inputs = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
    inputs.forEach((ev) => window.addEventListener(ev, mark, { passive: true, once: true }));
    const r1 = requestAnimationFrame(() => {
      toTop();
      requestAnimationFrame(toTop);
    });
    const t1 = window.setTimeout(toTop, 120);
    const t2 = window.setTimeout(toTop, 400);

    let raf = 0;
    let lastY = -1;
    let lastH = -1;
    const frame = (time: number) => {
      raf = requestAnimationFrame(frame);
      lenis?.raf(time);
      const y = window.scrollY;
      const h = window.innerHeight;
      if (y !== lastY || h !== lastH) {
        lastY = y;
        lastH = h;
        emitScroll(y, h);
      }
    };
    raf = requestAnimationFrame(frame);

    // A link from another page (/#vault) lands on its section. The nav offset is `scroll-padding-top`.
    const land = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      const el = id ? document.getElementById(id) : null;
      if (!el || window.scrollY > 2) return;
      if (lenis) lenis.scrollTo(el, { immediate: true });
      else el.scrollIntoView();
    };
    if (document.readyState === "complete") land();
    else window.addEventListener("load", land, { once: true });

    return () => {
      window.removeEventListener("load", land);
      inputs.forEach((ev) => window.removeEventListener(ev, mark));
      cancelAnimationFrame(r1);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      cancelAnimationFrame(raf);
      lenis?.destroy();
      history.scrollRestoration = before;
    };
  }, []);
  return null;
}
