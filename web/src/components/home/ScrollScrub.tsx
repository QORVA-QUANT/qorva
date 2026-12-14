"use client";

import { useEffect } from "react";
import { clamp01, onScrollFrame, prefersReducedMotion } from "@/lib/motion";

/**
 * Scroll-scrubbed progress. Every [data-k] element in `target` (the target itself included) gets
 * `--k`, running 0 to 1 while its top edge travels from `from` to `to` (in viewport heights from the
 * top). `data-lag` holds an element back by that share of the travel, but only while the elements sit
 * side by side; once they stack, their own positions already stagger them.
 * Without JS, and for reduced motion, CSS keeps --k at 1 (the finished state). Renders nothing.
 */
export function ScrollScrub({ target, from = 0.92, to = 0.4 }: { target: string; from?: number; to?: number }) {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>(target);
    if (!root || prefersReducedMotion()) return;
    const els = [
      ...(root.hasAttribute("data-k") ? [root] : []),
      ...Array.from(root.querySelectorAll<HTMLElement>("[data-k]")),
    ];
    const items = els.map((el) => ({ el, lag: Number(el.dataset.lag) || 0, k: -1 }));
    let row = true;

    const measure = () => {
      if (items.length < 2) return;
      const a = items[0].el.getBoundingClientRect();
      const b = items[items.length - 1].el.getBoundingClientRect();
      row = Math.abs(a.top - b.top) < Math.max(a.height, b.height);
    };
    measure();
    window.addEventListener("resize", measure);

    const off = onScrollFrame((_, vh) => {
      const rootRect = root.getBoundingClientRect();
      if (rootRect.bottom < -vh || rootRect.top > vh * 2) return;
      for (const it of items) {
        const top = it.el.getBoundingClientRect().top;
        const k = clamp01((vh * from - top) / (vh * (from - to)) - (row ? it.lag : 0));
        if (Math.abs(k - it.k) > 0.002 || (k !== it.k && (k === 0 || k === 1))) {
          it.k = k;
          it.el.style.setProperty("--k", k.toFixed(3));
        }
      }
    });
    return () => {
      off();
      window.removeEventListener("resize", measure);
    };
  }, [target, from, to]);
  return null;
}
