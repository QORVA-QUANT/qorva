import { useId, type ReactNode } from "react";
import { OBJ_TONES, ObjDefs, type ObjTone } from "./objects";

// QORVA mini icons: the object recipe cut down for a token card's stats and chips (16–28 px). Same
// tones and gradients as objects.tsx, drawn on a 48 grid with fewer, bolder parts so they still read
// at 18 px: a deep copy pushed down and right for thickness, the face in the three-stop gradient, a
// gloss on top and a soft contact shadow. Each one has its own body colour; the triangle (our mark)
// turns up where it fits: on the coin, over the volume bars, as the swap heads and the hourglass.

type P = { size?: number; className?: string; title?: string };

function useInk(tone: ObjTone) {
  const id = useId().replace(/:/g, "");
  return { id, t: OBJ_TONES[tone], u: (n: string) => `url(#${id}-${n})` };
}

function Mini({ size = 18, className, title, children }: P & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      className={className ? `mini ${className}` : "mini"}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {children}
    </svg>
  );
}

const ground = (u: (n: string) => string) => <ellipse cx="25" cy="44.5" rx="17" ry="2.6" fill={u("shadow")} />;

/** Market cap: a stack of three amber coins, an emerald triangle struck on the top one. */
export function MiniCap(props: P) {
  const { id, t, u } = useInk("amber");
  const coin = (top: number, last: boolean) => (
    <g key={top}>
      <ellipse cx="24" cy={top + 6} rx="16" ry="5" fill={t.shade} stroke={t.door} strokeWidth="1.4" />
      <rect x="8" y={top} width="32" height="6" fill={t.shade} />
      <path d={`M8 ${top + 2.4}h32`} stroke={t.mid} strokeWidth="1" opacity="0.6" />
      <ellipse cx="24" cy={top} rx="16" ry="5" fill={u("face")} />
      <ellipse cx="24" cy={top} rx="11.5" ry="3.4" fill="none" stroke={t.rim} strokeWidth="1.2" opacity="0.7" />
      {last ? <path d={`M24 ${top - 2.6}l3.4 4.2h-6.8z`} fill={u("accent")} /> : null}
    </g>
  );
  return (
    <Mini {...props}>
      <ObjDefs id={id} t={t} />
      {ground(u)}
      {coin(32, false)}
      {coin(23, false)}
      {coin(14, true)}
      <ellipse cx="20" cy="12.6" rx="7" ry="1.8" fill="#fff" opacity="0.45" />
    </Mini>
  );
}

/** Volume: three sky bars climbing, an emerald triangle riding the tallest. */
export function MiniVolume(props: P) {
  const { id, t, u } = useInk("sky");
  const bar = (x: number, top: number) => (
    <g key={x}>
      <rect x={x + 2} y={top + 2} width="9" height={40 - top} rx="2.6" fill={t.deep} />
      <rect x={x} y={top} width="9" height={40 - top} rx="2.6" fill={u("face")} />
      <rect x={x} y={top} width="9" height={Math.min(10, 40 - top)} rx="2.6" fill={u("gloss")} />
    </g>
  );
  return (
    <Mini {...props}>
      <ObjDefs id={id} t={t} />
      {ground(u)}
      {bar(6, 27)}
      {bar(18, 19)}
      {bar(30, 12)}
      <path d="M34.5 2.5 40 9.5h-11z" fill={t.deep} transform="translate(1.4 1.4)" />
      <path d="M34.5 2.5 40 9.5h-11z" fill={u("accent")} />
    </Mini>
  );
}

/** Holders: a violet figure in front, an emerald one behind. */
export function MiniHolders(props: P) {
  const { id, t, u } = useInk("violet");
  const e = OBJ_TONES.emerald;
  return (
    <Mini {...props}>
      <ObjDefs id={id} t={t} />
      {ground(u)}
      {/* the one behind */}
      <circle cx="32" cy="14" r="6" fill={u("accent")} />
      <path d="M21 36v-5a11 11 0 0 1 22 0v5z" fill={u("accent")} />
      <path d="M21 36v-5a11 11 0 0 1 22 0v5z" fill={e.deep} opacity="0.25" />
      {/* the one in front: thickness, face, gloss */}
      <circle cx="20.5" cy="18.5" r="7.5" fill={t.deep} />
      <path d="M8.5 43v-6a13 13 0 0 1 26 0v6z" fill={t.deep} />
      <circle cx="19" cy="17" r="7.5" fill={u("face")} />
      <path d="M6 41v-6a13 13 0 0 1 26 0v6z" fill={u("face")} />
      <circle cx="17" cy="14.5" r="3" fill="#fff" opacity="0.5" />
      <path d="M9 30a13 13 0 0 1 12-7" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity="0.4" />
    </Mini>
  );
}

/** Swaps: an emerald arrow out (buy) over a coral arrow back (sell), triangle heads. */
export function MiniSwaps(props: P) {
  const g = useInk("emerald");
  const c = OBJ_TONES.coral;
  return (
    <Mini {...props}>
      <ObjDefs id={g.id} t={g.t} />
      <defs>
        <linearGradient id={`${g.id}-coral`} x1="0" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor={c.light} />
          <stop offset="0.5" stopColor={c.mid} />
          <stop offset="1" stopColor={c.shade} />
        </linearGradient>
      </defs>
      {ground(g.u)}
      <g transform="translate(2 2)" fill={g.t.deep}>
        <rect x="6" y="11" width="24" height="7" rx="3.5" />
        <path d="M27 6.5 40 14.5 27 22.5z" />
      </g>
      <rect x="6" y="11" width="24" height="7" rx="3.5" fill={g.u("face")} />
      <path d="M27 6.5 40 14.5 27 22.5z" fill={g.u("face")} />
      <rect x="6" y="11" width="22" height="3" rx="1.5" fill="#fff" opacity="0.35" />
      <g transform="translate(2 2)" fill={c.deep}>
        <rect x="18" y="29" width="24" height="7" rx="3.5" />
        <path d="M21 24.5 8 32.5 21 40.5z" />
      </g>
      <rect x="18" y="29" width="24" height="7" rx="3.5" fill={`url(#${g.id}-coral)`} />
      <path d="M21 24.5 8 32.5 21 40.5z" fill={`url(#${g.id}-coral)`} />
      <rect x="20" y="29" width="20" height="3" rx="1.5" fill="#fff" opacity="0.35" />
    </Mini>
  );
}

/** Age: an hourglass, two glass triangles in a violet frame, amber sand mostly run through. */
export function MiniAge(props: P) {
  const { id, t, u } = useInk("violet");
  const a = OBJ_TONES.amber;
  return (
    <Mini {...props}>
      <ObjDefs id={id} t={t} />
      {ground(u)}
      {/* glass */}
      <path d="M13 10h22L24 24 35 38H13l11-14z" fill="#e9f8ff" stroke={t.rim} strokeWidth="1.4" />
      {/* sand: a little left above, a pile below, the stream between */}
      <path d="M19.5 14.5h9L24 20z" fill={a.mid} />
      <rect x="23.3" y="21" width="1.4" height="9" fill={a.shade} />
      <path d="M24 27.5 32.5 37h-17z" fill={a.mid} />
      <path d="M24 27.5 28 32h-8z" fill={a.light} opacity="0.8" />
      {/* frame: thickness then face, top and bottom */}
      <rect x="10" y="6" width="30" height="6" rx="3" fill={t.deep} />
      <rect x="10" y="38" width="30" height="6" rx="3" fill={t.deep} />
      <rect x="8" y="4" width="30" height="6" rx="3" fill={u("face")} />
      <rect x="8" y="36" width="30" height="6" rx="3" fill={u("face")} />
      <rect x="10" y="5" width="20" height="2" rx="1" fill="#fff" opacity="0.5" />
    </Mini>
  );
}

/** Last trade: a coral bolt. */
export function MiniPulse(props: P) {
  const { id, t, u } = useInk("coral");
  const bolt = "M27 3 10 27h11l-3 17 19-25H26z";
  return (
    <Mini {...props}>
      <ObjDefs id={id} t={t} />
      {ground(u)}
      <path d={bolt} fill={t.deep} transform="translate(2.2 2.2)" />
      <path d={bolt} fill={u("face")} />
      <path d="M27 3 10 27h6z" fill="#fff" opacity="0.35" />
    </Mini>
  );
}

/** Pool fee: a sky price tag with a percent sign. */
export function MiniFee(props: P) {
  const { id, t, u } = useInk("sky");
  const tag = "M6 12a5 5 0 0 1 5-5h15a4 4 0 0 1 3 1.3L41 22a3 3 0 0 1 0 4L29 39.7a4 4 0 0 1-3 1.3H11a5 5 0 0 1-5-5z";
  return (
    <Mini {...props}>
      <ObjDefs id={id} t={t} />
      {ground(u)}
      <path d={tag} fill={t.deep} transform="translate(2 2)" />
      <path d={tag} fill={u("face")} />
      <path d="M6 12a5 5 0 0 1 5-5h15a4 4 0 0 1 3 1.3L33 13H6z" fill="#fff" opacity="0.3" />
      <circle cx="33" cy="24" r="2.6" fill={t.deep} />
      <g fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round">
        <circle cx="13.5" cy="17" r="2.6" />
        <circle cx="22.5" cy="31" r="2.6" />
        <path d="M24 15 12 33" />
      </g>
    </Mini>
  );
}

/** Liquidity sealed: an emerald shield holding a white drop. */
export function MiniSealed(props: P) {
  const { id, t, u } = useInk("emerald");
  const shield = "M24 4 40 10v12c0 10-7 17.5-16 21C15 39.5 8 32 8 22V10z";
  return (
    <Mini {...props}>
      <ObjDefs id={id} t={t} />
      {ground(u)}
      <path d={shield} fill={t.deep} transform="translate(2 2)" />
      <path d={shield} fill={u("face")} />
      <path d="M24 4 8 10v12c0 3 .6 5.8 1.7 8.3L24 9z" fill="#fff" opacity="0.28" />
      <path d="M24 13.5s-7 8.6-7 13a7 7 0 0 0 14 0c0-4.4-7-13-7-13z" fill="#fff" opacity="0.95" />
      <path d="M21 26.5a3 3 0 0 0 2.4 3" fill="none" stroke={t.mid} strokeWidth="1.6" strokeLinecap="round" />
    </Mini>
  );
}

/** Copy the contract address: two emerald sheets, the front one lined. */
export function MiniCopy(props: P) {
  const { id, t, u } = useInk("emerald");
  return (
    <Mini {...props}>
      <ObjDefs id={id} t={t} />
      {ground(u)}
      <rect x="17" y="5" width="22" height="27" rx="4.5" fill={t.shade} opacity="0.75" />
      <rect x="11" y="15" width="22" height="27" rx="4.5" fill={t.deep} />
      <rect x="9" y="13" width="22" height="27" rx="4.5" fill={u("face")} />
      <rect x="9" y="13" width="22" height="9" rx="4.5" fill={u("gloss")} />
      <g stroke="#fff" strokeWidth="2.4" strokeLinecap="round" opacity="0.85">
        <path d="M14 24h12M14 30h8" />
      </g>
    </Mini>
  );
}

/** Graduation: a violet mortarboard with an emerald tassel. */
export function MiniGrad(props: P) {
  const { id, t, u } = useInk("violet");
  const board = "M24 7 45 17 24 27 3 17z";
  return (
    <Mini {...props}>
      <ObjDefs id={id} t={t} />
      {ground(u)}
      <path d="M12 21v10c0 3.6 5.4 6.5 12 6.5s12-2.9 12-6.5V21l-12 6z" fill={u("dark")} />
      <path d={board} fill={t.deep} transform="translate(0 2.6)" />
      <path d={board} fill={u("face")} />
      <path d="M24 7 3 17l5 2.4L24 11.5z" fill="#fff" opacity="0.35" />
      <circle cx="24" cy="17" r="1.8" fill={u("accent")} />
      <path d="M24 17 39 20v10" fill="none" stroke={u("accent")} strokeWidth="2.2" strokeLinecap="round" />
      <path d="M36.5 29h5L39 36z" fill={u("accent")} />
    </Mini>
  );
}
