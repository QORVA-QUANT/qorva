import type { MarketTab } from "@/lib/montra";

// One glyph per stage of a Montra token, white on the stage's own colour (trade.css, [data-stage]):
// Trending a flame, New a spark, About to graduate a rocket, Graduated a mortarboard.
const GLYPHS: Record<MarketTab, React.ReactNode> = {
  trending: (
    <>
      <path d="M12.6 2.5c.4 3-1.2 4.6-2.6 6.1-1.3 1.4-2.5 2.8-2.5 5.1 0 2.9 2.2 5.3 5 5.3s5-2.2 5-5.1c0-1.8-.8-3.2-1.7-4.3-.2 1.3-.9 2.2-1.9 2.6.6-3.2-.2-6.5-1.3-9.7z" />
      <path d="M12.2 13.2c-1.3 1.1-2 2-2 3.2 0 1.3 1 2.3 2.2 2.3s2.2-1 2.2-2.3c0-1.1-.7-2.1-2.4-3.2z" opacity=".45" />
    </>
  ),
  new: (
    <>
      <path d="M12 2.5c.5 4.4 2.1 6.4 7.5 7.5-5.4 1.1-7 3.1-7.5 7.5-.5-4.4-2.1-6.4-7.5-7.5 5.4-1.1 7-3.1 7.5-7.5z" />
      <path
        d="M18.5 15.5c.2 1.6.8 2.3 2.5 2.6-1.7.3-2.3 1-2.5 2.6-.2-1.6-.8-2.3-2.5-2.6 1.7-.3 2.3-1 2.5-2.6z"
        opacity=".7"
      />
    </>
  ),
  graduating: (
    <>
      <path d="M14.8 3.2c2.9-.7 5.3-.6 6 .1.7.7.8 3.1.1 6-.6 2.4-2.1 4.8-4.4 6.9l.2 3.3-3.1 2.3-1-3.3-3.6-3.6-3.3-1 2.3-3.1 3.3.2c2.1-2.3 4.5-3.8 6.9-4.4z" />
      <circle cx="16.3" cy="7.7" r="1.7" opacity=".45" />
      <path d="M6.6 14.6c-1.6.4-2.7 1.9-3.1 5.9 4-.4 5.5-1.5 5.9-3.1l-2.8-2.8z" opacity=".7" />
    </>
  ),
  graduated: (
    <>
      <path d="M12 4 1.8 8.8 12 13.6l10.2-4.8L12 4z" />
      <path d="M6.2 11.6v4.2c1.4 1.5 3.4 2.4 5.8 2.4s4.4-.9 5.8-2.4v-4.2L12 14.4l-5.8-2.8z" opacity=".75" />
      <path d="M20.6 9.7v5.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </>
  ),
};

/** A stage's mark: a small rounded tile in the stage's colour with its glyph. */
export function StageIcon({ stage, size = 40 }: { stage: MarketTab; size?: number }) {
  return (
    <span className="st-ico" data-stage={stage} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="currentColor">
        {GLYPHS[stage]}
      </svg>
    </span>
  );
}
