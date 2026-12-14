// The vault's 256 one-time keys, as the site shows them. Layout facts match QorvaVault.sol:
// 0–239 regular, 240–252 panic (sweep to the backup address), 253–255 rotation (load a fresh set).

export const KEY_COUNT = 256;
export const LAST_REGULAR = 239;
export const LAST_PANIC = 252;

/** Example state used across the page: the first 25 keys are spent, #025 is next. */
export const EXAMPLE_USED = 25;

export type KeyKind = "regular" | "panic" | "rotate";

export function keyKind(i: number): KeyKind {
  return i <= LAST_REGULAR ? "regular" : i <= LAST_PANIC ? "panic" : "rotate";
}

export const keyLabel = (i: number) => `#${String(i).padStart(3, "0")}`;
