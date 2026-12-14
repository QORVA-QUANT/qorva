import type { ReactNode } from "react";
import { LogoMark } from "@/components/site/LogoMark";

/**
 * The QORVA device frame: a dark emerald bezel with the brand bar on top and, under its right
 * corner, the teeth of the Q-Key (the same profile as the bit in the logo). Product pictures on the
 * site sit in this frame the way a screenshot sits in a phone.
 */
export function QorvaFrame({
  title,
  meta,
  tone = "light",
  className = "",
  children,
}: {
  title: string;
  meta?: ReactNode;
  tone?: "light" | "dark";
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`qframe ${className}`} data-tone={tone}>
      <div className="qframe-bar">
        <span className="qframe-brand">
          <span className="qframe-logo">
            <LogoMark size={17} />
          </span>
          <b>QORVA</b>
          <span className="qframe-title">{title}</span>
        </span>
        {meta ? <span className="qframe-meta">{meta}</span> : null}
      </div>
      <div className="qframe-body">{children}</div>
      <svg className="qframe-bit" viewBox="0 0 46 22" aria-hidden="true">
        <rect x="0" y="-8" width="14" height="23" rx="3.5" />
        <rect x="14" y="-8" width="11" height="30" rx="3.5" />
        <rect x="25" y="-8" width="11" height="20" rx="3.5" />
        <rect x="36" y="-8" width="10" height="26" rx="3.5" />
      </svg>
    </div>
  );
}
