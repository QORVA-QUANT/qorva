"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { onScrollFrame, prefersReducedMotion } from "@/lib/motion";

/**
 * Moves its content by `speed` × (distance of the wrapper's centre from the viewport centre).
 * The wrapper itself never moves, so measuring it cannot feed back into the effect.
 */
export function Parallax({
  speed,
  className,
  style,
  children,
  ...rest
}: {
  speed: number;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  [data: `data-${string}`]: string | boolean | undefined;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return;
    const anchor = el.parentElement ?? el;
    return onScrollFrame((_, vh) => {
      const r = anchor.getBoundingClientRect();
      if (r.bottom < -vh || r.top > 2 * vh) return;
      const offset = (r.top + r.height / 2 - vh / 2) * speed;
      el.style.transform = `translate3d(0, ${offset.toFixed(1)}px, 0)`;
    });
  }, [speed]);
  return (
    <div ref={ref} className={className} style={style} {...rest}>
      {children}
    </div>
  );
}
