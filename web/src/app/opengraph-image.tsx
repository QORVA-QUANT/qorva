import { ImageResponse } from "next/og";
import { MARK_HEX, MARK_TAIL, MARK_VIEWBOX } from "@/lib/qorvaMark";

// The picture a shared QORVA link shows (X, Telegram, Discord…): the name, one line, and a corner of the
// triangle print the home page is built on.

export const alt = "QORVA: a post-quantum vault on Elysium";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const COLS = 14;
const ROWS = 9;
const S = 46; // triangle side

function triangles() {
  const out: { points: string; fill: string }[] = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      // denser towards the bottom right, fading out to the left and up
      const weight = (c / COLS) * 0.7 + (r / ROWS) * 0.5;
      if ((c * 7 + r * 13) % 10 > weight * 12) continue;
      const x = c * (S / 2);
      const y = r * S * 0.87;
      const up = (c + r) % 2 === 0;
      const points = up
        ? `${x},${y + S * 0.87} ${x + S / 2},${y} ${x + S},${y + S * 0.87}`
        : `${x},${y} ${x + S},${y} ${x + S / 2},${y + S * 0.87}`;
      const accent = (c * 3 + r * 5) % 17 === 0;
      out.push({ points, fill: accent ? "#ff6b4a" : (c + r) % 5 === 0 ? "#7457f0" : "#06d6a0" });
    }
  }
  return out;
}

export default function Image() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        position: "relative",
        background: "linear-gradient(160deg, #0f4d40 0%, #0a382f 55%, #062720 100%)",
        color: "#ffffff",
        fontFamily: "serif",
      }}
    >
      <svg
        width={COLS * (S / 2) + S}
        height={ROWS * S * 0.87}
        style={{ position: "absolute", right: 0, bottom: 0, opacity: 0.85 }}
      >
        {triangles().map((t, i) => (
          <polygon key={i} points={t.points} fill={t.fill} fillOpacity={0.55} />
        ))}
      </svg>
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 34, letterSpacing: 6, fontFamily: "sans-serif" }}>
          <svg width={52} height={52} viewBox={MARK_VIEWBOX}>
            <path fill="#e9fbf5" d={MARK_HEX} />
            <path fill="#06d6a0" d={MARK_TAIL} />
          </svg>
          QORVA
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ display: "flex", fontSize: 76, lineHeight: 1.05, maxWidth: 760 }}>
            A post-quantum vault on Elysium.
          </div>
          <div style={{ display: "flex", fontSize: 30, color: "rgba(233,251,245,0.78)", fontFamily: "sans-serif" }}>
            Vault · Trade · Swap · Bridge · Launch
          </div>
        </div>
      </div>
    </div>,
    size,
  );
}
