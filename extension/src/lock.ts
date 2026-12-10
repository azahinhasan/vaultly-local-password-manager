// How long the extension stays unlocked. Idle options keep the key in memory
// only (gone when the browser closes). "keep" options also save it on this
// computer, so Vaultly stays unlocked after the browser restarts.

export interface LockOption {
  value: string;
  label: string;
  /** Locks after this long without use. */
  idleMs?: number;
  /** Locks as soon as the popup closes. */
  onClose?: boolean;
  /** Stays unlocked this long after unlocking, even across restarts (Infinity = never locks). */
  keepMs?: number;
}

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

export const LOCK_OPTIONS: LockOption[] = [
  { value: "close", label: "As soon as I close this popup", onClose: true },
  { value: "15m", label: "After 15 minutes without use", idleMs: 15 * MIN },
  { value: "1h", label: "After 1 hour without use", idleMs: 60 * MIN },
  { value: "8h", label: "After 8 hours without use", idleMs: 8 * 60 * MIN },
  { value: "browser", label: "When I close the browser" },
  { value: "1d", label: "1 day after I unlock", keepMs: DAY },
  { value: "7d", label: "7 days after I unlock", keepMs: 7 * DAY },
  { value: "30d", label: "30 days after I unlock", keepMs: 30 * DAY },
  { value: "never", label: "Never (only when I press Lock)", keepMs: Infinity },
];

export const DEFAULT_LOCK = "15m";

export const lockOption = (value: unknown): LockOption =>
  LOCK_OPTIONS.find((o) => o.value === value) ?? LOCK_OPTIONS.find((o) => o.value === DEFAULT_LOCK)!;

/** When a saved key stops working (null = never). */
export const keepUntil = (o: LockOption, now: number): number | null =>
  o.keepMs === Infinity ? null : now + (o.keepMs ?? 0);

export const KEEP_WARNING =
  "Stays unlocked even after the browser restarts. Until then, anyone who uses this computer, or copies its browser profile, can read your logins without the master password.";
