// Small marks for the docs: a glyph, white on a rounded tile in its group's tone (docs.css, [data-tone]);
// the cut-outs (.cf fills, .cs strokes) take the tone's dark ink so they show on the white shape.
// The large object icons stay for the quick-start cards; at menu size these simple shapes stay sharp.

export type DocTone = "vault" | "fuel" | "scan" | "trade" | "swap" | "bridge" | "launch" | "trust";

const GLYPHS = {
  overview: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm3.6 5.4-2 5.1-5.2 2.1 2-5.1 5.2-2.1z" />,
  vault: (
    <>
      <path d="M5 4h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-1v1.5h-2V19H8v1.5H6V19H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" />
      <circle cx="12" cy="11.5" r="3.6" className="cf" opacity=".55" />
      <circle cx="12" cy="11.5" r="1.4" />
    </>
  ),
  fuel: (
    <>
      <path d="M7 3h7l3 3v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
      <path d="M8 10h7v6H8z" className="cf" opacity=".5" />
      <path
        d="M17 8h1.5a1.5 1.5 0 0 1 1.5 1.5V15a1 1 0 0 0 2 0V9"
        stroke="currentColor"
        strokeWidth="1.5"
        fill="none"
      />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="12" r="4.5" />
      <path d="M11.5 11h9.5v2.5h-2V16h-2.2v-2.5h-5.3z" />
      <circle cx="8" cy="12" r="1.6" className="cf" opacity=".6" />
    </>
  ),
  file: (
    <>
      <path d="M6 2.5h8l5 5V20a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20V4a1.5 1.5 0 0 1 1-1.5z" />
      <path d="M8.5 12h7M8.5 15.5h7M8.5 8.5h3.5" className="cs" strokeWidth="1.5" strokeLinecap="round" opacity=".7" />
    </>
  ),
  list: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M7 9h10M7 12.5h10M7 16h6" className="cs" strokeWidth="1.6" strokeLinecap="round" opacity=".75" />
    </>
  ),
  alert: (
    <>
      <path d="M12 2.8 22 20H2L12 2.8z" />
      <path d="M12 9v5.2" className="cs" strokeWidth="2" strokeLinecap="round" />
      <circle cx="12" cy="17.2" r="1.2" className="cf" />
    </>
  ),
  scan: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <circle cx="10.5" cy="10.5" r="3.6" className="cf" opacity=".5" />
      <path d="m15.5 15.5 5 5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    </>
  ),
  trade: (
    <>
      <rect x="4" y="9" width="4" height="9" rx="1" />
      <rect x="10" y="5" width="4" height="10" rx="1" opacity=".8" />
      <rect x="16" y="7" width="4" height="7" rx="1" />
      <path d="M6 5v4M6 18v2.5M12 3v2M12 15v3M18 4.5V7M18 14v3" stroke="currentColor" strokeWidth="1.5" />
    </>
  ),
  swap: (
    <>
      <path d="M4 8h12.5l-3-3 1.4-1.4L20.3 9l-5.4 5.4-1.4-1.4 3-3H4z" />
      <path d="M20 16H7.5l3 3-1.4 1.4L3.7 15l5.4-5.4 1.4 1.4-3 3H20z" opacity=".75" />
    </>
  ),
  bridge: (
    <>
      <path d="M2 17h20v2.5H2z" />
      <path d="M3 17V12c4-.2 7-3 9-6 2 3 5 5.8 9 6v5h-2.2v-3.5c-2.6-.6-4.6-2.4-6.8-4.9-2.2 2.5-4.2 4.3-6.8 4.9V17z" />
    </>
  ),
  launch: (
    <>
      <path d="M14.8 3.2c2.9-.7 5.3-.6 6 .1.7.7.8 3.1.1 6-.6 2.4-2.1 4.8-4.4 6.9l.2 3.3-3.1 2.3-1-3.3-3.6-3.6-3.3-1 2.3-3.1 3.3.2c2.1-2.3 4.5-3.8 6.9-4.4z" />
      <circle cx="16.3" cy="7.7" r="1.7" className="cf" opacity=".6" />
    </>
  ),
  tag: (
    <>
      <path d="M3 4.5A1.5 1.5 0 0 1 4.5 3h7.4l9.1 9.1-8.9 8.9L3 11.9z" />
      <circle cx="8" cy="8" r="1.8" className="cf" opacity=".7" />
    </>
  ),
  stack: (
    <>
      <path d="m12 3 9 4.5-9 4.5-9-4.5z" />
      <path d="m3 12 9 4.5 9-4.5" stroke="currentColor" strokeWidth="1.8" fill="none" opacity=".8" />
      <path d="m3 16.5 9 4.5 9-4.5" stroke="currentColor" strokeWidth="1.8" fill="none" opacity=".6" />
    </>
  ),
  shield: (
    <>
      <path d="M12 2.5 20 5.5v6c0 5-3.5 8.6-8 10-4.5-1.4-8-5-8-10v-6z" />
      <path
        d="m8.5 12 2.4 2.4 4.8-4.8"
        className="cs"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  check: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path
        d="m7.8 12.3 2.8 2.8 5.6-5.6"
        className="cs"
        strokeWidth="2.2"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  doc: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2.5" />
      <path d="M8 8h8M8 11.5h8M8 15h5" className="cs" strokeWidth="1.6" strokeLinecap="round" opacity=".75" />
    </>
  ),
};

export type GlyphName = keyof typeof GLYPHS;

export function DocGlyph({ glyph, tone, size = 40 }: { glyph: GlyphName; tone: DocTone; size?: number }) {
  return (
    <span className="dg" data-tone={tone} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="currentColor">
        {GLYPHS[glyph]}
      </svg>
    </span>
  );
}
