/** How long a manual PIN entry keeps biometric unlock allowed. */
export const PIN_EVERY_OPTIONS = [
  { hours: 24, label: "24 hours" },
  { hours: 48, label: "48 hours" },
  { hours: 72, label: "72 hours" },
  { hours: Infinity, label: "Never" },
] as const;

export const DEFAULT_PIN_EVERY_HOURS = 24;

export const isPinEveryHours = (n: number): boolean =>
  PIN_EVERY_OPTIONS.some((o) => o.hours === n);

/**
 * True while the last manual PIN entry is within `hours`. A missing timestamp
 * (never entered, or data from before this feature) and a timestamp in the
 * future (clock set back) both count as "not recent", so the PIN is required.
 */
export function isPinRecent(
  lastPinAt: number | null,
  hours: number,
  now: number = Date.now(),
): boolean {
  if (lastPinAt === null || Number.isNaN(lastPinAt)) return false;
  const age = now - lastPinAt;
  return age >= 0 && age < hours * 3_600_000;
}

export type AutoLock =
  | "immediately" | "1min" | "5min"
  | "30m" | "1h" | "2h" | "1d" | "7d" | "30d" | "never";

export interface AutoLockOption {
  value: AutoLock;
  label: string;
  /** Locks after this long in the background (and whenever the app restarts). */
  ms?: number;
  /** Stays unlocked this long after unlocking, even across restarts (Infinity = until Lock now). */
  keepHours?: number;
}

export const AUTO_LOCK_OPTIONS: AutoLockOption[] = [
  { value: "immediately", label: "Immediately", ms: 0 },
  { value: "1min", label: "1 min", ms: 60_000 },
  { value: "5min", label: "5 min", ms: 300_000 },
  { value: "30m", label: "30 min", keepHours: 0.5 },
  { value: "1h", label: "1 hour", keepHours: 1 },
  { value: "2h", label: "2 hours", keepHours: 2 },
  { value: "1d", label: "1 day", keepHours: 24 },
  { value: "7d", label: "7 days", keepHours: 7 * 24 },
  { value: "30d", label: "1 month", keepHours: 30 * 24 },
  { value: "never", label: "Never", keepHours: Infinity },
];

export const DEFAULT_AUTO_LOCK: AutoLock = "1min";

/** Unknown or missing values fall back to the default. */
export const autoLockOption = (value: unknown): AutoLockOption =>
  AUTO_LOCK_OPTIONS.find((o) => o.value === value) ??
  AUTO_LOCK_OPTIONS.find((o) => o.value === DEFAULT_AUTO_LOCK)!;
