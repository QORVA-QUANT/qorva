import { MARK_HEX, MARK_HEX_SMALL, MARK_TAIL, MARK_TAIL_SMALL, MARK_VIEWBOX } from "@/lib/qorvaMark";

/**
 * The QORVA mark: six lattice triangles in the current text colour make the O, the emerald seventh is the
 * Q's tail. `--mark-tail` overrides the tail's colour (the footer's faint watermark keeps it one colour).
 * At 20 px and under it switches to the small cut, so the gaps and the tail survive.
 */
export function LogoMark({ size = 26, title }: { size?: number; title?: string }) {
  const small = size <= 20;
  return (
    <svg
      width={size}
      height={size}
      viewBox={MARK_VIEWBOX}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
    >
      {title ? <title>{title}</title> : null}
      <path fill="currentColor" d={small ? MARK_HEX_SMALL : MARK_HEX} />
      <path style={{ fill: "var(--mark-tail, var(--emerald, #06d6a0))" }} d={small ? MARK_TAIL_SMALL : MARK_TAIL} />
    </svg>
  );
}
