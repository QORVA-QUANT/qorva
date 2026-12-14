import { useId, type ReactNode } from "react";

// QORVA object icons: small chunky "semi-3D" drawings in SVG, all on one recipe so the set stays one
// family. Every object is drawn twice: a deep copy of its colour pushed down and right (its
// thickness), then the face in a three-stop gradient, a soft gloss over its upper left and a contact
// shadow under it. The page itself stays emerald; the icons carry the other colours, one body colour
// per object (emerald, amber, coral, violet, sky), with emerald as the small accent on the others.
// viewBox 0 0 120 120, the object sits inside about 12–108.

export type ObjTone = "emerald" | "amber" | "coral" | "violet" | "sky";

const TONES: Record<
  ObjTone,
  { light: string; mid: string; shade: string; deep: string; deeper: string; door: string; rim: string }
> = {
  emerald: {
    light: "#5ff0c6",
    mid: "#06d6a0",
    shade: "#04a77c",
    deep: "#0c4137",
    deeper: "#072a23",
    door: "#16624f",
    rim: "#9af3d7",
  },
  amber: {
    light: "#ffe596",
    mid: "#f9bd2b",
    shade: "#e39400",
    deep: "#7a4b05",
    deeper: "#4d2e02",
    door: "#a76a0c",
    rim: "#ffe9a8",
  },
  coral: {
    light: "#ffbca6",
    mid: "#ff7c58",
    shade: "#e64a2a",
    deep: "#7c2614",
    deeper: "#4f160a",
    door: "#a8361d",
    rim: "#ffd2c4",
  },
  violet: {
    light: "#cfc2ff",
    mid: "#8f72f7",
    shade: "#6447e0",
    deep: "#2f1f7c",
    deeper: "#1d1252",
    door: "#4a33b0",
    rim: "#ddd3ff",
  },
  sky: {
    light: "#b4ebff",
    mid: "#43b4f0",
    shade: "#1f88d0",
    deep: "#0d3f68",
    deeper: "#082944",
    door: "#1a5f92",
    rim: "#cdeffd",
  },
};

type P = { size?: number; className?: string; title?: string; tone?: ObjTone };

/** Shared gradients for one icon instance (ids must be unique on the page). */
function Defs({ id, t }: { id: string; t: (typeof TONES)[ObjTone] }) {
  return (
    <defs>
      <linearGradient id={`${id}-face`} x1="0" y1="0" x2="0.9" y2="1">
        <stop offset="0" stopColor={t.light} />
        <stop offset="0.5" stopColor={t.mid} />
        <stop offset="1" stopColor={t.shade} />
      </linearGradient>
      <linearGradient id={`${id}-dark`} x1="0" y1="0" x2="0.8" y2="1">
        <stop offset="0" stopColor={t.door} />
        <stop offset="1" stopColor={t.deeper} />
      </linearGradient>
      <linearGradient id={`${id}-accent`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#5ff0c6" />
        <stop offset="1" stopColor="#04a77c" />
      </linearGradient>
      <linearGradient id={`${id}-gloss`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
        <stop offset="1" stopColor="#fff" stopOpacity="0" />
      </linearGradient>
      <radialGradient id={`${id}-shadow`} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="#06241e" stopOpacity="0.28" />
        <stop offset="1" stopColor="#06241e" stopOpacity="0" />
      </radialGradient>
    </defs>
  );
}

function Svg({ size = 96, className, title, children }: P & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      className={className ? `obj ${className}` : "obj"}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {children}
    </svg>
  );
}

/** Master vault: a chunky safe with a round door, a spoked wheel and a glow at the door's seam. */
export function ObjVault({ tone = "emerald", ...props }: P) {
  const t = TONES[tone];
  const id = useId().replace(/:/g, "");
  const u = (n: string) => `url(#${id}-${n})`;
  return (
    <Svg {...props}>
      <Defs id={id} t={t} />
      <ellipse cx="62" cy="106" rx="42" ry="7" fill={u("shadow")} />
      {/* feet */}
      <rect x="26" y="94" width="16" height="10" rx="4" fill={t.deeper} />
      <rect x="80" y="94" width="16" height="10" rx="4" fill={t.deeper} />
      {/* body: thickness, face, gloss */}
      <rect x="22" y="20" width="80" height="78" rx="20" fill={t.deep} />
      <rect x="16" y="14" width="80" height="78" rx="20" fill={u("face")} />
      <rect x="16" y="14" width="80" height="40" rx="20" fill={u("gloss")} />
      {/* door: recess, ring, glow seam */}
      <circle cx="56" cy="53" r="27" fill={t.deep} opacity="0.35" />
      <circle cx="56" cy="53" r="25" fill="none" stroke={t.light} strokeWidth="2" opacity="0.6" />
      <circle cx="54" cy="51" r="22" fill={u("dark")} />
      <circle cx="54" cy="51" r="22" fill="none" stroke={t.rim} strokeWidth="1.5" opacity="0.55" />
      {/* the wheel */}
      <g className="obj-wheel" style={{ transformOrigin: "54px 51px" }}>
        <g stroke={t.light} strokeWidth="4.5" strokeLinecap="round">
          <path d="M54 37v28M41.9 44 66.1 58M41.9 58 66.1 44" />
        </g>
        <circle cx="54" cy="51" r="7" fill={u("face")} stroke={t.deeper} strokeWidth="1.5" />
        <circle cx="52.5" cy="49.5" r="2.2" fill="#fff" opacity="0.7" />
      </g>
      {/* hinge */}
      <rect x="84" y="36" width="6" height="12" rx="3" fill={t.deep} opacity="0.55" />
      <rect x="84" y="58" width="6" height="12" rx="3" fill={t.deep} opacity="0.55" />
    </Svg>
  );
}

/** Fuel Tank: a rounded amber canister with a carry handle, a spout and an emerald gauge, half full. */
export function ObjFuel({ tone = "amber", ...props }: P) {
  const t = TONES[tone];
  const id = useId().replace(/:/g, "");
  const u = (n: string) => `url(#${id}-${n})`;
  const body = "M34 30h40l20 18v44a14 14 0 0 1-14 14H34a14 14 0 0 1-14-14V44a14 14 0 0 1 14-14z";
  return (
    <Svg {...props}>
      <Defs id={id} t={t} />
      <ellipse cx="60" cy="110" rx="40" ry="6" fill={u("shadow")} />
      {/* spout */}
      <path d="M30 30 18 14" stroke={t.deep} strokeWidth="11" strokeLinecap="round" />
      <path d="M28 28 17 13" stroke={u("face")} strokeWidth="8" strokeLinecap="round" />
      <rect x="11" y="6" width="14" height="9" rx="3.5" fill={t.deeper} transform="rotate(-36 18 10.5)" />
      {/* body */}
      <path d={body} fill={t.deep} transform="translate(6 5)" />
      <path d={body} fill={u("face")} />
      <path d="M34 30h40l20 18v8H20V44a14 14 0 0 1 14-14z" fill={u("gloss")} />
      {/* carry handle cut */}
      <rect x="44" y="18" width="34" height="16" rx="8" fill="none" stroke={t.deep} strokeWidth="7" />
      <rect x="42" y="16" width="34" height="16" rx="8" fill="none" stroke={u("face")} strokeWidth="5" />
      {/* embossed X on the side */}
      <path d="M30 60 48 92M48 60 30 92" stroke={t.deep} strokeWidth="3.5" strokeLinecap="round" opacity="0.13" />
      {/* the gauge: window, half full of amber */}
      <rect x="58" y="56" width="24" height="40" rx="9" fill={t.deeper} />
      <clipPath id={`${id}-gauge`}>
        <rect x="61" y="59" width="18" height="34" rx="7" />
      </clipPath>
      <g clipPath={`url(#${id}-gauge)`}>
        <rect x="61" y="59" width="18" height="34" fill={t.door} />
        <path className="obj-fuel-level" d="M58 77c5-2.5 9 2.5 14 0s9-2.5 14 0V96H58z" fill={u("accent")} />
      </g>
      <rect x="62" y="60" width="4" height="12" rx="2" fill="#fff" opacity="0.35" />
    </Svg>
  );
}

/** Private key rebuilt: a coral padlock whose shackle has sprung open, with a crack across the body. */
export function ObjUnlock({ tone = "coral", ...props }: P) {
  const t = TONES[tone];
  const id = useId().replace(/:/g, "");
  const u = (n: string) => `url(#${id}-${n})`;
  return (
    <Svg {...props}>
      <Defs id={id} t={t} />
      <ellipse cx="60" cy="108" rx="38" ry="6.5" fill={u("shadow")} />
      {/* shackle, sprung open and turned out */}
      <g className="obj-shackle" style={{ transformOrigin: "78px 52px" }}>
        <path
          d="M44 52V36a20 20 0 0 1 40-4"
          fill="none"
          stroke={t.deep}
          strokeWidth="13"
          strokeLinecap="round"
          transform="translate(4 -10) rotate(-14 78 52)"
        />
        <path
          d="M42 50V34a20 20 0 0 1 40-4"
          fill="none"
          stroke={u("face")}
          strokeWidth="9"
          strokeLinecap="round"
          transform="translate(4 -10) rotate(-14 78 52)"
        />
      </g>
      {/* body */}
      <rect x="26" y="52" width="76" height="52" rx="16" fill={t.deep} />
      <rect x="20" y="46" width="76" height="52" rx="16" fill={u("face")} />
      <rect x="20" y="46" width="76" height="26" rx="16" fill={u("gloss")} />
      {/* the crack */}
      <path
        className="obj-crack"
        d="M74 47 66 62l9 6-10 14 7 6-6 12"
        fill="none"
        stroke={t.deeper}
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* keyhole */}
      <circle cx="44" cy="68" r="7" fill={t.deeper} />
      <path d="M41.5 70h5l2 12h-9z" fill={t.deeper} />
      <circle cx="42.5" cy="66.5" r="1.8" fill="#fff" opacity="0.35" />
    </Svg>
  );
}

/** Trade: three candle bars standing on a plate, the shortest one in emerald. */
export function ObjTrade({ tone = "amber", ...props }: P) {
  const t = TONES[tone];
  const em = TONES.emerald;
  const id = useId().replace(/:/g, "");
  const u = (n: string) => `url(#${id}-${n})`;
  const bars: [number, number, number, boolean][] = [
    // x, top, wick top, emerald?
    [24, 52, 44, false],
    [51, 28, 18, false],
    [78, 44, 36, true],
  ];
  return (
    <Svg {...props}>
      <Defs id={id} t={t} />
      <ellipse cx="62" cy="108" rx="44" ry="6.5" fill={u("shadow")} />
      {/* plate */}
      <rect x="18" y="86" width="86" height="16" rx="8" fill={t.deep} />
      <rect x="14" y="82" width="86" height="16" rx="8" fill={u("face")} />
      <rect x="14" y="82" width="86" height="7" rx="3.5" fill={u("gloss")} />
      {/* candles */}
      {bars.map(([x, top, wick, green], i) => (
        <g key={x} className="obj-bar" style={{ transformOrigin: `${x + 9}px 84px`, animationDelay: `${i * 120}ms` }}>
          <rect x={x + 7.5} y={wick} width="4" height={top - wick + 4} rx="2" fill={green ? em.deep : t.deep} />
          <rect x={x + 4} y={top + 4} width="18" height={84 - top - 2} rx="6" fill={green ? em.deep : t.deep} />
          <rect x={x} y={top} width="18" height={84 - top} rx="6" fill={green ? u("accent") : u("face")} />
          <rect
            x={x + 3}
            y={top + 3}
            width="4"
            height={Math.max(8, (84 - top) * 0.45)}
            rx="2"
            fill="#fff"
            opacity="0.45"
          />
        </g>
      ))}
    </Svg>
  );
}

/** Swap: two thick coins, one violet and one emerald, with arrows turning around them. */
export function ObjSwap({ tone = "violet", ...props }: P) {
  const t = TONES[tone];
  const em = TONES.emerald;
  const id = useId().replace(/:/g, "");
  const u = (n: string) => `url(#${id}-${n})`;
  const coin = (cx: number, cy: number, r: number, face: string, deep: string, rim: string) => (
    <>
      <circle cx={cx + 5} cy={cy + 5} r={r} fill={deep} />
      <circle cx={cx} cy={cy} r={r} fill={face} />
      <circle cx={cx} cy={cy} r={r - 6} fill="none" stroke={rim} strokeWidth="2.5" opacity="0.7" />
      <path d={`M${cx} ${cy - 9}l9 15h-18z`} fill={deep} opacity="0.55" />
      <ellipse cx={cx - r * 0.35} cy={cy - r * 0.45} rx={r * 0.32} ry={r * 0.18} fill="#fff" opacity="0.45" />
    </>
  );
  return (
    <Svg {...props}>
      <Defs id={id} t={t} />
      <ellipse cx="60" cy="108" rx="40" ry="6" fill={u("shadow")} />
      <g className="obj-coins">
        {coin(76, 48, 22, u("accent"), em.deep, em.rim)}
        {coin(46, 70, 25, u("face"), t.deep, t.rim)}
      </g>
      {/* arrows turning round the pair */}
      <g
        className="obj-turn"
        style={{ transformOrigin: "60px 60px" }}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M22 44a42 42 0 0 1 52-28" stroke={t.deep} strokeWidth="8" />
        <path d="M22 44a42 42 0 0 1 52-28" stroke={u("face")} strokeWidth="5" />
        <path d="M66 10l10 6-8 9" stroke={t.deep} strokeWidth="5" />
        <path d="M98 76a42 42 0 0 1-50 30" stroke={em.deep} strokeWidth="8" />
        <path d="M98 76a42 42 0 0 1-50 30" stroke={u("accent")} strokeWidth="5" />
        <path d="M56 112l-10-6 8-9" stroke={em.deep} strokeWidth="5" />
      </g>
    </Svg>
  );
}

/** Bridge: a sky arch bridge between two emerald cliffs, a traveller crossing its deck. */
export function ObjBridge({ tone = "sky", ...props }: P) {
  const t = TONES[tone];
  const em = TONES.emerald;
  const id = useId().replace(/:/g, "");
  const u = (n: string) => `url(#${id}-${n})`;
  const cliff = (x: number) => (
    <>
      <rect x={x + 4} y="66" width="30" height="40" rx="10" fill={em.deep} />
      <rect x={x} y="62" width="30" height="40" rx="10" fill={u("accent")} />
      <rect x={x + 4} y="65" width="14" height="4" rx="2" fill="#fff" opacity="0.5" />
    </>
  );
  return (
    <Svg {...props}>
      <Defs id={id} t={t} />
      <ellipse cx="60" cy="110" rx="50" ry="6" fill={u("shadow")} />
      {cliff(6)}
      {cliff(84)}
      {/* the arch, under the deck */}
      <path
        d="M28 82C36 44 84 44 92 82"
        fill="none"
        stroke={t.deep}
        strokeWidth="11"
        strokeLinecap="round"
        transform="translate(3 4)"
      />
      <path d="M28 82C36 44 84 44 92 82" fill="none" stroke={u("face")} strokeWidth="8" strokeLinecap="round" />
      {/* struts from the deck down to the arch */}
      <g stroke={t.deep} strokeWidth="4.5" strokeLinecap="round">
        <path d="M42 56v6M78 56v6" />
      </g>
      {/* deck */}
      <rect x="12" y="49" width="100" height="11" rx="5.5" fill={t.deep} />
      <rect x="8" y="45" width="100" height="10" rx="5" fill={u("face")} />
      <rect x="12" y="46.5" width="46" height="3" rx="1.5" fill="#fff" opacity="0.55" />
      {/* a traveller on the deck */}
      <circle className="obj-traveller" cx="30" cy="38" r="6" fill={u("accent")} stroke={em.deep} strokeWidth="1.5" />
    </Svg>
  );
}

/** Launch: a coral rocket with an emerald window, lifting off a pad on a puff of exhaust. */
export function ObjLaunch({ tone = "coral", ...props }: P) {
  const t = TONES[tone];
  const em = TONES.emerald;
  const am = TONES.amber;
  const id = useId().replace(/:/g, "");
  const u = (n: string) => `url(#${id}-${n})`;
  const body = "M60 10C76 22 80 42 78 70H42C40 42 44 22 60 10z";
  return (
    <Svg {...props}>
      <Defs id={id} t={t} />
      <ellipse cx="60" cy="108" rx="34" ry="6" fill={u("shadow")} />
      {/* pad */}
      <rect x="30" y="96" width="62" height="10" rx="5" fill={em.deeper} />
      <rect x="28" y="93" width="62" height="9" rx="4.5" fill={u("accent")} />
      {/* exhaust */}
      <g className="obj-puff">
        <circle cx="50" cy="86" r="9" fill={am.light} />
        <circle cx="66" cy="88" r="10" fill="#fff" />
        <circle cx="58" cy="80" r="8" fill={am.mid} />
      </g>
      <g className="obj-rocket">
        {/* fins */}
        <path d="M44 52 28 72l16 2z" fill={t.deep} />
        <path d="M76 52l16 20-16 2z" fill={t.deep} />
        {/* body */}
        <path d={body} fill={t.deep} transform="translate(4 3)" />
        <path d={body} fill={u("face")} />
        <path d="M60 10C70 18 75 30 77 44H43C45 30 50 18 60 10z" fill={u("gloss")} />
        {/* nozzle */}
        <rect x="48" y="69" width="24" height="8" rx="3" fill={t.deeper} />
        {/* window */}
        <circle cx="60" cy="42" r="10" fill={em.deep} />
        <circle cx="59" cy="41" r="7.5" fill={u("accent")} />
        <circle cx="56.5" cy="38.5" r="2.4" fill="#fff" opacity="0.75" />
      </g>
    </Svg>
  );
}

/** You sign once: a stamp pressing an emerald wax seal onto a pale card. */
export function ObjSign({ tone = "emerald", ...props }: P) {
  const t = TONES[tone];
  const id = useId().replace(/:/g, "");
  const u = (n: string) => `url(#${id}-${n})`;
  return (
    <Svg {...props}>
      <Defs id={id} t={t} />
      <ellipse cx="60" cy="108" rx="44" ry="6" fill={u("shadow")} />
      {/* card */}
      <rect x="20" y="88" width="84" height="14" rx="7" fill="#b9e3d5" />
      <rect x="16" y="84" width="84" height="14" rx="7" fill="#f1fbf7" />
      {/* the seal it leaves */}
      <g className="obj-seal" style={{ transformOrigin: "58px 86px" }}>
        <circle cx="58" cy="86" r="15" fill={t.deep} />
        {[0, 1, 2, 3, 4, 5, 6, 7].map((k) => (
          <circle
            key={k}
            cx={58 + Math.cos((k * Math.PI) / 4) * 14}
            cy={86 + Math.sin((k * Math.PI) / 4) * 7}
            r="5"
            fill={u("face")}
          />
        ))}
        <ellipse cx="58" cy="84" rx="13" ry="7" fill={u("face")} />
      </g>
      {/* stamp: base, neck, knob */}
      <g className="obj-stamp">
        <rect x="42" y="62" width="44" height="16" rx="7" fill={t.deep} />
        <rect x="38" y="58" width="44" height="16" rx="7" fill={u("face")} />
        <rect x="52" y="38" width="16" height="24" rx="6" fill={t.deep} transform="translate(3 2)" />
        <rect x="52" y="38" width="16" height="24" rx="6" fill={u("face")} />
        <circle cx="63" cy="31" r="15" fill={t.deep} />
        <circle cx="60" cy="28" r="15" fill={u("face")} />
        <ellipse cx="55" cy="22" rx="6" ry="4" fill="#fff" opacity="0.55" />
        <rect x="41" y="60" width="16" height="4" rx="2" fill="#fff" opacity="0.45" />
      </g>
    </Svg>
  );
}

/** A quantum computer: three plates hung on rods, a glowing core under them. */
export function ObjQuantum({ tone = "violet", ...props }: P) {
  const t = TONES[tone];
  const id = useId().replace(/:/g, "");
  const u = (n: string) => `url(#${id}-${n})`;
  const plate = (y: number, half: number) => (
    <>
      <rect x={60 - half + 3} y={y + 4} width={half * 2} height="11" rx="5.5" fill={t.deep} />
      <rect x={60 - half} y={y} width={half * 2} height="11" rx="5.5" fill={u("face")} />
      <rect x={60 - half + 4} y={y + 2} width={half * 0.8} height="3" rx="1.5" fill="#fff" opacity="0.5" />
    </>
  );
  return (
    <Svg {...props}>
      <Defs id={id} t={t} />
      <ellipse cx="60" cy="110" rx="30" ry="5" fill={u("shadow")} />
      <rect x="52" y="4" width="16" height="8" rx="3" fill={t.deeper} />
      <g stroke={t.deep} strokeWidth="4" strokeLinecap="round">
        <path d="M42 18v58M60 12v70M78 18v58" />
      </g>
      {plate(14, 42)}
      {plate(38, 34)}
      {plate(62, 26)}
      {/* the core */}
      <circle className="obj-core-glow" cx="60" cy="92" r="16" fill={t.light} opacity="0.45" />
      <circle cx="60" cy="92" r="9" fill={u("face")} stroke={t.deep} strokeWidth="2" />
      <circle cx="57.5" cy="89.5" r="2.6" fill="#fff" opacity="0.8" />
    </Svg>
  );
}

/** Is yours already public?: a magnifying glass over an emerald key. */
export function ObjScan({ tone = "sky", ...props }: P) {
  const t = TONES[tone];
  const em = TONES.emerald;
  const id = useId().replace(/:/g, "");
  const u = (n: string) => `url(#${id}-${n})`;
  return (
    <Svg {...props}>
      <Defs id={id} t={t} />
      <ellipse cx="60" cy="108" rx="40" ry="6" fill={u("shadow")} />
      {/* the key under the glass */}
      <g transform="rotate(-20 46 62)">
        <circle cx="30" cy="62" r="11" fill={em.deep} />
        <rect x="36" y="58" width="40" height="9" rx="4.5" fill={em.deep} />
        <circle cx="28" cy="60" r="11" fill={u("accent")} />
        <circle cx="28" cy="60" r="4" fill={em.deep} />
        <rect x="34" y="56" width="40" height="8" rx="4" fill={u("accent")} />
        <rect x="62" y="62" width="6" height="9" rx="2" fill={u("accent")} />
      </g>
      {/* handle */}
      <path d="M80 72 102 96" stroke={t.deep} strokeWidth="15" strokeLinecap="round" transform="translate(3 3)" />
      <path d="M80 72 102 96" stroke={u("face")} strokeWidth="12" strokeLinecap="round" />
      {/* lens */}
      <circle cx="61" cy="51" r="29" fill="none" stroke={t.deep} strokeWidth="11" />
      <circle cx="58" cy="48" r="29" fill="#ffffff" opacity="0.28" />
      <circle cx="58" cy="48" r="29" fill="none" stroke={u("face")} strokeWidth="9" />
      <path d="M40 38a22 22 0 0 1 14-10" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity="0.75" />
    </Svg>
  );
}

/** Harvest now, decrypt later: a woven basket filling with emerald data cubes. */
export function ObjHarvest({ tone = "amber", ...props }: P) {
  const t = TONES[tone];
  const em = TONES.emerald;
  const id = useId().replace(/:/g, "");
  const u = (n: string) => `url(#${id}-${n})`;
  const cube = (x: number, y: number, r: number) => (
    <g transform={`rotate(${r} ${x + 8} ${y + 8})`}>
      <rect x={x + 3} y={y + 3} width="17" height="17" rx="4.5" fill={em.deep} />
      <rect x={x} y={y} width="17" height="17" rx="4.5" fill={u("accent")} />
      <rect x={x + 3} y={y + 3} width="6" height="3" rx="1.5" fill="#fff" opacity="0.6" />
    </g>
  );
  const body = "M22 56h76l-9 38a12 12 0 0 1-12 9H43a12 12 0 0 1-12-9z";
  return (
    <Svg {...props}>
      <Defs id={id} t={t} />
      <ellipse cx="60" cy="110" rx="40" ry="6" fill={u("shadow")} />
      <g className="obj-drop">{cube(66, 8, 22)}</g>
      {cube(34, 40, -8)}
      {cube(52, 36, 10)}
      {cube(70, 42, -4)}
      <path d={body} fill={t.deep} transform="translate(4 4)" />
      <path d={body} fill={u("face")} />
      <g stroke={t.deep} strokeWidth="2.5" opacity="0.35">
        <path d="M30 72h60M33 86h54" />
        <path d="M46 58v44M60 58v45M74 58v44" />
      </g>
      <rect x="19" y="51" width="82" height="11" rx="5.5" fill={t.deep} transform="translate(2 3)" />
      <rect x="17" y="49" width="82" height="11" rx="5.5" fill={u("face")} />
      <rect x="21" y="51" width="34" height="3" rx="1.5" fill="#fff" opacity="0.55" />
    </Svg>
  );
}

/** A key: a round bow, a shaft with two teeth, and a small emerald tag on the bow. */
export function ObjKey({ tone = "violet", ...props }: P) {
  const t = TONES[tone];
  const em = TONES.emerald;
  const id = useId().replace(/:/g, "");
  const u = (n: string) => `url(#${id}-${n})`;
  return (
    <Svg {...props}>
      <Defs id={id} t={t} />
      <ellipse cx="62" cy="106" rx="42" ry="6" fill={u("shadow")} />
      <g transform="rotate(-24 60 60)">
        {/* thickness */}
        <circle cx="38" cy="62" r="22" fill={t.deep} />
        <rect x="54" y="57" width="52" height="13" rx="6.5" fill={t.deep} />
        <rect x="86" y="66" width="9" height="14" rx="3" fill={t.deep} />
        {/* face */}
        <circle cx="35" cy="59" r="22" fill={u("face")} />
        <circle cx="35" cy="59" r="8.5" fill={t.deep} />
        <rect x="51" y="54" width="52" height="13" rx="6.5" fill={u("face")} />
        <rect x="83" y="63" width="9" height="14" rx="3" fill={u("face")} />
        <rect x="95" y="63" width="8" height="9" rx="3" fill={u("face")} />
        <ellipse cx="27" cy="48" rx="7" ry="4" fill="#fff" opacity="0.5" />
        <rect x="55" y="56" width="26" height="3" rx="1.5" fill="#fff" opacity="0.5" />
      </g>
      {/* tag */}
      <path d="M24 74 16 92" stroke={em.deep} strokeWidth="2.5" strokeLinecap="round" />
      <rect x="6" y="88" width="22" height="16" rx="5" fill={em.deep} transform="rotate(-12 17 96) translate(2 2)" />
      <rect x="6" y="88" width="22" height="16" rx="5" fill={u("accent")} transform="rotate(-12 17 96)" />
    </Svg>
  );
}

/** Q-Day has no date: a desk calendar with a blank page and an emerald question mark. */
export function ObjCalendar({ tone = "coral", ...props }: P) {
  const t = TONES[tone];
  const em = TONES.emerald;
  const id = useId().replace(/:/g, "");
  const u = (n: string) => `url(#${id}-${n})`;
  return (
    <Svg {...props}>
      <Defs id={id} t={t} />
      <ellipse cx="60" cy="108" rx="40" ry="6" fill={u("shadow")} />
      <rect x="24" y="26" width="80" height="78" rx="16" fill={t.deep} />
      <rect x="18" y="20" width="80" height="78" rx="16" fill="#fff8f5" />
      {/* header band */}
      <path d="M18 36a16 16 0 0 1 16-16h48a16 16 0 0 1 16 16v8H18z" fill={u("face")} />
      <path
        d="M22 34a12 12 0 0 1 12-11h30"
        stroke="#fff"
        strokeWidth="3"
        strokeLinecap="round"
        opacity="0.5"
        fill="none"
      />
      {/* rings */}
      <rect x="36" y="12" width="9" height="18" rx="4.5" fill={t.deeper} />
      <rect x="71" y="12" width="9" height="18" rx="4.5" fill={t.deeper} />
      {/* the question */}
      <g className="obj-ask" style={{ transformOrigin: "58px 74px" }}>
        <path
          d="M47 64a11 11 0 1 1 16 10c-3 1.8-5 3.4-5 7"
          fill="none"
          stroke={em.deep}
          strokeWidth="9"
          strokeLinecap="round"
          transform="translate(2 2)"
        />
        <path
          d="M47 64a11 11 0 1 1 16 10c-3 1.8-5 3.4-5 7"
          fill="none"
          stroke={u("accent")}
          strokeWidth="7"
          strokeLinecap="round"
        />
        <circle cx="58" cy="90" r="4.5" fill={u("accent")} stroke={em.deep} strokeWidth="1.5" />
      </g>
    </Svg>
  );
}

/** On-chain means forever: three chunky links in a curve, the middle one emerald. */
export function ObjChain({ tone = "sky", ...props }: P) {
  const t = TONES[tone];
  const em = TONES.emerald;
  const id = useId().replace(/:/g, "");
  const u = (n: string) => `url(#${id}-${n})`;
  const link = (cx: number, cy: number, green: boolean) => (
    <g transform={`rotate(-38 ${cx} ${cy})`}>
      <rect
        x={cx - 21}
        y={cy - 11}
        width="42"
        height="24"
        rx="12"
        fill="none"
        stroke={green ? em.deep : t.deep}
        strokeWidth="11"
        transform="translate(3 3)"
      />
      <rect
        x={cx - 21}
        y={cy - 11}
        width="42"
        height="24"
        rx="12"
        fill="none"
        stroke={green ? u("accent") : u("face")}
        strokeWidth="8.5"
      />
      <path d={`M${cx - 14} ${cy - 9}h14`} stroke="#fff" strokeWidth="2.5" strokeLinecap="round" opacity="0.55" />
    </g>
  );
  return (
    <Svg {...props}>
      <Defs id={id} t={t} />
      <ellipse cx="60" cy="108" rx="40" ry="6" fill={u("shadow")} />
      {link(32, 80, false)}
      {link(86, 38, false)}
      {link(59, 59, true)}
    </Svg>
  );
}

// The small stat icons (minis.tsx) are drawn on the same tones and gradients.
export { TONES as OBJ_TONES, Defs as ObjDefs };
