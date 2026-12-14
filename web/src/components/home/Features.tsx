"use client";

import Link from "next/link";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { IconArrow, IconCheck, IconLock } from "@/components/site/icons";
import { ObjBridge, ObjFuel, ObjLaunch, ObjSwap, ObjTrade } from "@/components/site/objects";
import { appHref, type AppTabId } from "@/lib/appTabs";
import { prefersReducedMotion, springStep } from "@/lib/motion";

const Hype = () => (
  <span className="fc-tok">
    <img src="/logos/hype.svg" alt="" width={16} height={16} />
    HYPE
  </span>
);

const Ely = () => (
  <span className="fc-tok fc-tok-ely">
    <img src="/logos/elysium-mark.svg" alt="" width={16} height={16} />
    Elysium
  </span>
);

interface Feature {
  id: AppTabId;
  name: string;
  title: string;
  object: ReactNode;
  chip: ReactNode;
}

// The chips are drawings of the product, not data: no price, rate or balance is shown.
const FEATURES: Feature[] = [
  {
    id: "trade",
    name: "Trade",
    title: "Trade from the Fuel Tank.",
    object: <ObjTrade size={168} />,
    chip: (
      <>
        <p className="fc-row">
          <b>Buy</b>
          <Hype />
          <span className="fc-ok">
            <IconCheck size={13} />
            Filled
          </span>
        </p>
        <p className="fc-row fc-sub">
          Paid from Fuel Tank
          <i className="fc-meter" />
        </p>
      </>
    ),
  },
  {
    id: "swap",
    name: "Swap",
    title: "Swap without opening the vault.",
    object: <ObjSwap size={168} />,
    chip: (
      <>
        <p className="fc-row">
          <Hype />
          <span className="fc-arrow" aria-hidden="true">
            <IconArrow size={14} />
          </span>
          <span className="fc-tok">Any token</span>
        </p>
        <p className="fc-row fc-sub">
          <IconLock size={13} />
          Vault stays shut
        </p>
      </>
    ),
  },
  {
    id: "bridge",
    name: "Bridge",
    title: "Bring assets over to Elysium.",
    object: <ObjBridge size={168} />,
    chip: (
      <>
        <p className="fc-row">
          <span className="fc-tok">Another chain</span>
          <span className="fc-route" aria-hidden="true">
            <i />
          </span>
          <Ely />
        </p>
        <p className="fc-row fc-sub">One route, one signature</p>
      </>
    ),
  },
  {
    id: "launch",
    name: "Launch",
    title: "Launch a token on Elysium.",
    object: <ObjLaunch size={168} />,
    chip: (
      <>
        <p className="fc-row">
          <span className="fc-coin" aria-hidden="true" />
          <b>Your token</b>
          <span className="fc-live">
            <i />
            Live
          </span>
        </p>
        <p className="fc-row fc-sub">
          Network
          <Ely />
        </p>
      </>
    ),
  },
];

/**
 * Act 3: the four tools, as a row of four emerald panels (two by two on tablets, stacked on phones).
 * Each card: a short white title, a glass chip drawn from the product and one object icon, the only
 * colour that is not emerald. Every card keeps moving (styles in features.css); the object also leans
 * toward the pointer on a spring.
 */
export function Features() {
  const grid = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const list = grid.current;
    if (!list || prefersReducedMotion() || !window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    const lean = Array.from(list.querySelectorAll<HTMLElement>(".fc")).map((card) => ({
      card,
      obj: card.querySelector<HTMLElement>(".fc-obj"),
      x: { x: 0, v: 0 },
      y: { x: 0, v: 0 },
      tx: 0,
      ty: 0,
    }));
    let raf = 0;
    let prev = 0;
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - prev) / 1000 || 0.016);
      prev = now;
      let moving = false;
      for (const l of lean) {
        springStep(l.x, l.tx, dt, 90);
        springStep(l.y, l.ty, dt, 90);
        if (l.obj)
          l.obj.style.transform = `rotateX(${(-l.y.x * 10).toFixed(2)}deg) rotateY(${(l.x.x * 14).toFixed(2)}deg)`;
        if (Math.abs(l.x.x - l.tx) + Math.abs(l.y.x - l.ty) + Math.abs(l.x.v) + Math.abs(l.y.v) > 0.002) moving = true;
      }
      raf = moving ? requestAnimationFrame(step) : 0;
    };
    const kick = () => {
      if (!raf) {
        prev = performance.now();
        raf = requestAnimationFrame(step);
      }
    };
    const handlers = lean.map((l) => {
      const move = (e: PointerEvent) => {
        const b = l.card.getBoundingClientRect();
        l.tx = ((e.clientX - b.left) / b.width) * 2 - 1;
        l.ty = ((e.clientY - b.top) / b.height) * 2 - 1;
        kick();
      };
      const leave = () => {
        l.tx = 0;
        l.ty = 0;
        kick();
      };
      l.card.addEventListener("pointermove", move);
      l.card.addEventListener("pointerleave", leave);
      return { l, move, leave };
    });
    return () => {
      cancelAnimationFrame(raf);
      for (const { l, move, leave } of handlers) {
        l.card.removeEventListener("pointermove", move);
        l.card.removeEventListener("pointerleave", leave);
      }
    };
  }, []);

  return (
    <section className="feat" id="features" aria-labelledby="feat-title">
      <div className="wrap">
        <header className="feat-head" data-reveal="">
          <h2 id="feat-title" className="display h2">
            Use DeFi. Keep the vault shut.
          </h2>
          <p className="feat-fuel">
            <ObjFuel size={46} />
            <span>
              All four can pay from your <b>Fuel Tank</b>. The vault never signs.
            </span>
          </p>
        </header>

        <ol className="feat-grid" ref={grid}>
          {FEATURES.map((f, i) => (
            <li key={f.id} className="fc" data-id={f.id} data-reveal="" style={{ "--d": i } as CSSProperties}>
              <p className="fc-kicker">{f.name}</p>
              <h3 className="fc-title">{f.title}</h3>
              <div className="fc-stage" aria-hidden="true">
                <div className="fc-obj">{f.object}</div>
                <div className="fc-chip">{f.chip}</div>
              </div>
              <Link href={appHref(f.id)} className="fc-link">
                Open {f.name}
                <IconArrow size={16} />
              </Link>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
