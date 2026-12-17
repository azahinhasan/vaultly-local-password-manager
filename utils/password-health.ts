// Password health: weak, reused and old passwords. Shared by the app and the
// extension (no React Native imports). Breaches are checked separately, online.
import { normalizeSite, type Targets } from "./autofill-match.ts";
import { passwordStrength } from "./password.ts";
import type { PasswordChange } from "./password-history.ts";

export const OLD_AFTER_MS = 365 * 24 * 60 * 60 * 1000;

export interface HealthEntry {
  id: string;
  platform: string;
  password: string;
  website?: string;
  requirePin?: boolean;
  updatedAt?: number;
  history?: PasswordChange[];
  kind?: string;
}

export interface HealthReport<T> {
  /** Logins looked at (protected ones are left out). */
  checked: number;
  skippedProtected: number;
  weak: T[];
  /** Groups of logins sharing one password. */
  reused: T[][];
  old: T[];
  /** 0-100: share of checked logins with no problem. */
  score: number;
}

/** When the current password was set: when the one before it was replaced, else the last edit. */
export const passwordSince = (e: HealthEntry): number | undefined => e.history?.[0]?.changedAt ?? (e.updatedAt || undefined);

/**
 * Protected logins are skipped: listing "same password as <protected login>"
 * would give away a protected password to anyone holding the open vault.
 * `breached` (ids) comes from the online check, when it has been run.
 */
export function passwordHealth<T extends HealthEntry>(entries: T[], now: number, breached: Set<string> = new Set()): HealthReport<T> {
  const open = entries.filter((e) => !e.kind && !e.requirePin && e.password);
  const weak = open.filter((e) => passwordStrength(e.password) <= 2);
  const byPassword = new Map<string, T[]>();
  for (const e of open) byPassword.set(e.password, [...(byPassword.get(e.password) ?? []), e]);
  const reused = [...byPassword.values()].filter((g) => g.length > 1);
  const old = open.filter((e) => {
    const since = passwordSince(e);
    return since !== undefined && now - since > OLD_AFTER_MS;
  });
  const bad = new Set([...weak, ...reused.flat(), ...old].map((e) => e.id));
  for (const id of breached) bad.add(id);
  const okCount = open.filter((e) => !bad.has(e.id)).length;
  return {
    checked: open.length,
    skippedProtected: entries.filter((e) => !e.kind && e.requirePin).length,
    weak,
    reused,
    old,
    score: open.length ? Math.round((100 * okCount) / open.length) : 100,
  };
}

/** Looks like a web domain (not an Android package such as com.example.app). */
const isWebDomain = (s: string) => /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(s) && !/^(com|org|net|io|app)\./.test(s);

/**
 * The site's standard "change your password" address (RFC 8615
 * .well-known/change-password); sites without one send you to their home page.
 */
export function changePasswordUrl(e: HealthEntry, platformTargets: Record<string, Targets>): string | null {
  const site = e.website ? normalizeSite(e.website) : "";
  const domain = isWebDomain(site) ? site : platformTargets[e.platform]?.domains[0];
  return domain ? `https://${domain}/.well-known/change-password` : null;
}
