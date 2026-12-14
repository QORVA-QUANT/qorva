// A token with no logo gets a mark of its own, drawn from its address: a small mirrored lattice of
// triangles (QORVA's motif) in one of the five object-icon tones. The same address always draws the
// same mark, so a token stays recognisable from list to list.

const TONES = [
  { bg: "#e3f8ef", deep: "#0c4137", lit: "#06d6a0" },
  { bg: "#efeaff", deep: "#2f1f7c", lit: "#8f72f7" },
  { bg: "#ffece5", deep: "#7c2614", lit: "#ff7c58" },
  { bg: "#fff3d6", deep: "#7a4b05", lit: "#f9bd2b" },
  { bg: "#e6f6fe", deep: "#0d3f68", lit: "#43b4f0" },
];

const ROWS = 5;
const COLS = 8; // mirrored: the right half repeats the left
const SIDE = 13;
const H = SIDE * 0.866;

/** FNV-1a, then a small generator: cheap, stable and well spread for this. */
function random(seed: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function TriMark({ seed, size }: { seed: string; size: number }) {
  const rnd = random(seed.toLowerCase());
  const tone = TONES[Math.floor(rnd() * TONES.length)];
  // the left half spans L; the right half is its mirror image about x = L
  const L = (COLS / 2 + 1) * (SIDE / 2);
  const box = L * 2;
  const left: { d: string; fill: string }[] = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS / 2; c++) {
      const on = rnd();
      if (on < 0.45) continue;
      const up = (r + c) % 2 === 0;
      const x = c * (SIDE / 2) + SIDE / 2;
      const y = r * H;
      const d = up
        ? `M${x - SIDE / 2} ${y + H}L${x} ${y}L${x + SIDE / 2} ${y + H}Z`
        : `M${x - SIDE / 2} ${y}L${x + SIDE / 2} ${y}L${x} ${y + H}Z`;
      left.push({ d, fill: on > 0.82 ? tone.lit : tone.deep });
    }
  }
  const top = (box - ROWS * H) / 2;
  const pad = box * 0.2; // room inside the round frame so no triangle is cut by it
  const full = box + pad * 2;
  return (
    <svg width={size} height={size} viewBox={`${-pad} ${-pad} ${full} ${full}`} aria-hidden="true">
      <rect x={-pad} y={-pad} width={full} height={full} fill={tone.bg} />
      <g transform={`translate(0 ${top})`}>
        {left.map((t, i) => (
          <path key={i} d={t.d} fill={t.fill} />
        ))}
        <g transform={`translate(${box} 0) scale(-1 1)`}>
          {left.map((t, i) => (
            <path key={i} d={t.d} fill={t.fill} />
          ))}
        </g>
      </g>
    </svg>
  );
}
