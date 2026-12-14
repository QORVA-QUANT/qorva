// One small family of line icons, drawn on the same 24 grid with the same weight, so a row of them
// reads as one set. They take the colour of the text around them.

interface P {
  size?: number;
}

const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
});

/** The vault's own motif: four of the 256 key squares. */
export function IconTiles({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <rect x="3.6" y="3.6" width="7.2" height="7.2" rx="1.8" />
      <rect x="13.2" y="3.6" width="7.2" height="7.2" rx="1.8" />
      <rect x="3.6" y="13.2" width="7.2" height="7.2" rx="1.8" />
      <rect x="13.2" y="13.2" width="7.2" height="7.2" rx="1.8" />
    </svg>
  );
}

export function IconKey({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <circle cx="9" cy="9" r="4.4" />
      <path d="M12.2 12.2 20 20" />
      <path d="M16.5 16.5 14.6 18.4" />
      <path d="M18.3 18.3 16.4 20.2" />
    </svg>
  );
}

export function IconGauge({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <path d="M4.3 17.6a8 8 0 1 1 15.4 0" />
      <path d="M12 17.6 15.7 11.9" />
      <path d="M4.3 17.6h3.1M16.6 17.6h3.1" />
    </svg>
  );
}

export function IconNo({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <circle cx="12" cy="12" r="8.2" />
      <path d="M6.2 17.8 17.8 6.2" />
    </svg>
  );
}

export function IconShield({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <path d="M12 3.3 18.5 5.7v5.1c0 4-2.6 7.6-6.5 9.1-3.9-1.5-6.5-5.1-6.5-9.1V5.7z" />
      <path d="m9.1 12.1 2.1 2.1 3.9-4.3" />
    </svg>
  );
}

export function IconPulse({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <path d="M3.4 12h3.1l2-5.2 3.6 10.4 2.4-6.8 1.6 1.6h4.5" />
    </svg>
  );
}

export function IconLock({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <rect x="4.7" y="10.3" width="14.6" height="9.4" rx="2.8" />
      <path d="M8.4 10.3V8a3.6 3.6 0 0 1 7.2 0v2.3" />
    </svg>
  );
}

export function IconArrow({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <path d="M4.5 12h14" />
      <path d="m12.8 6.3 5.7 5.7-5.7 5.7" />
    </svg>
  );
}

export function IconAtom({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <ellipse cx="12" cy="12" rx="9" ry="3.7" />
      <ellipse cx="12" cy="12" rx="9" ry="3.7" transform="rotate(60 12 12)" />
      <ellipse cx="12" cy="12" rx="9" ry="3.7" transform="rotate(120 12 12)" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconCheck({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <path d="m5.2 12.6 4.3 4.3 9.3-9.8" />
    </svg>
  );
}

export function IconDown({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <path d="M12 4.5v14" />
      <path d="m6.3 12.8 5.7 5.7 5.7-5.7" />
    </svg>
  );
}

export function IconUp({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <path d="M12 19.5v-14" />
      <path d="m6.3 11.2 5.7-5.7 5.7 5.7" />
    </svg>
  );
}

export function IconSnow({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <path d="M12 3.5v17M4.6 7.8l14.8 8.4M19.4 7.8 4.6 16.2" />
      <path d="m9.6 4.9 2.4 2.2 2.4-2.2M9.6 19.1l2.4-2.2 2.4 2.2" />
    </svg>
  );
}

export function IconScan({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <path d="M4 8.2V6.4A2.4 2.4 0 0 1 6.4 4h1.8M15.8 4h1.8A2.4 2.4 0 0 1 20 6.4v1.8M20 15.8v1.8a2.4 2.4 0 0 1-2.4 2.4h-1.8M8.2 20H6.4A2.4 2.4 0 0 1 4 17.6v-1.8" />
      <path d="M7.5 12h9" />
    </svg>
  );
}

export function IconBot({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <rect x="4.6" y="8.2" width="14.8" height="10.6" rx="3" />
      <path d="M12 8.2V4.8" />
      <circle cx="12" cy="4.2" r="1" />
      <path d="M9.2 12.6v1.8M14.8 12.6v1.8" />
    </svg>
  );
}

export function IconEye({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <path d="M2.8 12s3.4-6.2 9.2-6.2 9.2 6.2 9.2 6.2-3.4 6.2-9.2 6.2S2.8 12 2.8 12z" />
      <circle cx="12" cy="12" r="2.7" />
    </svg>
  );
}

export function IconUnlock({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <rect x="4.7" y="10.3" width="14.6" height="9.4" rx="2.8" />
      <path d="M8.4 10.3V8a3.6 3.6 0 0 1 6.9-1.4" />
    </svg>
  );
}

export function IconDots({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <circle cx="6" cy="12" r="1.1" fill="currentColor" />
      <circle cx="12" cy="12" r="1.1" fill="currentColor" />
      <circle cx="18" cy="12" r="1.1" fill="currentColor" />
    </svg>
  );
}

export function IconSend({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <path d="M6.5 17.5 17.5 6.5" />
      <path d="M9 6.5h8.5V15" />
    </svg>
  );
}

export function IconTrade({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <path d="M6 4v3M6 15v4M12 6v3M12 17v2.5M18 3.5v3M18 12.5v5" />
      <rect x="4.2" y="7" width="3.6" height="8" rx="1.1" />
      <rect x="10.2" y="9" width="3.6" height="8" rx="1.1" />
      <rect x="16.2" y="6.5" width="3.6" height="6" rx="1.1" />
    </svg>
  );
}

export function IconSwap({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <path d="M4 8.5h14M14.5 5L18 8.5 14.5 12M20 15.5H6M9.5 12L6 15.5 9.5 19" />
    </svg>
  );
}

export function IconBridge({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <path d="M3 17h18M5.5 19V8M18.5 19V8M5.5 8.5c2.1 4.6 10.9 4.6 13 0M9.6 17v-5M14.4 17v-5" />
    </svg>
  );
}

export function IconLaunch({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <path d="M12 3c3 2.4 4.4 5.8 4.4 9.4L14.6 16H9.4l-1.8-3.6C7.6 8.8 9 5.4 12 3z" />
      <circle cx="12" cy="9.6" r="1.6" />
      <path d="M10 19.2c.5 1 1.2 1.6 2 1.8.8-.2 1.5-.8 2-1.8" />
    </svg>
  );
}

/** "Harvest now": a tray with data dropping into it. */
export function IconHarvest({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <path d="M12 3.6v9.2" />
      <path d="m8.3 9.3 3.7 3.7 3.7-3.7" />
      <path d="M4 14.2v3.4a2.6 2.6 0 0 0 2.6 2.6h10.8a2.6 2.6 0 0 0 2.6-2.6v-3.4" />
    </svg>
  );
}

/** "Q-Day has no date": a calendar page with a question mark. */
export function IconCalendar({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <rect x="3.8" y="5.2" width="16.4" height="15" rx="3" />
      <path d="M3.8 9.6h16.4M8.4 3.4v3.4M15.6 3.4v3.4" />
      <path d="M10.4 13.2a1.7 1.7 0 1 1 2.4 1.5c-.5.3-.8.6-.8 1.2" />
      <circle cx="12" cy="18" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** "On-chain": two links of a chain. */
export function IconChain({ size = 20 }: P) {
  return (
    <svg {...base(size)}>
      <path d="M10.3 13.7a3.6 3.6 0 0 0 5.1 0l3.1-3.1a3.6 3.6 0 0 0-5.1-5.1l-1.2 1.2" />
      <path d="M13.7 10.3a3.6 3.6 0 0 0-5.1 0l-3.1 3.1a3.6 3.6 0 0 0 5.1 5.1l1.2-1.2" />
    </svg>
  );
}
