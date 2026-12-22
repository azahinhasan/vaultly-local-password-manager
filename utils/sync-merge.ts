// Merging logins between the phone and the browser. Shared by the app and the
// extension (no React Native imports).
import { loginKey } from "./import-merge.ts";
import { absorbHistory, type PasswordChange } from "./password-history.ts";
import type { TotpConfig } from "./totp.ts";

export interface SyncEntry {
  id: string;
  platform: string;
  username?: string;
  email?: string;
  phone?: string;
  password: string;
  /** Last change (ms). Logins from before sync existed count as 0 (oldest). */
  updatedAt?: number;
  /** Stays on this device only: never sent, never replaced. */
  noSync?: boolean;
  requirePin?: boolean;
  customPin?: { salt: string; hash: string };
  deleteAfterWrong?: number;
  history?: PasswordChange[];
  totp?: TotpConfig;
  /** True: the 2FA key goes to the other device too. Off (default): it stays on the device that has it. */
  totpSync?: boolean;
}

/** A deleted login, remembered so the deletion reaches the other device. */
export interface Tombstone {
  id: string;
  deletedAt: number;
}

// Kept from the removed copy when the kept one lacks it.
const PROTECTION = ["requirePin", "customPin", "deleteAfterWrong"] as const;
const time = (e: SyncEntry) => e.updatedAt ?? 0;

/** A 2FA key this device keeps to itself. */
const privateKey = (e: SyncEntry) => !!e.totp && !e.totpSync;

/** What may leave this device: no noSync logins, and no 2FA keys that weren't switched on for sync. */
export const syncable = <T extends SyncEntry>(entries: T[]): T[] =>
  entries.filter((e) => !e.noSync).map((e) => (privateKey(e) ? withoutKey(e) : e));

function withoutKey<T extends SyncEntry>(e: T): T {
  const { totp: _key, totpSync: _sync, ...rest } = e;
  return rest as T;
}

/** `to` takes `from`'s 2FA key (and its sync switch) if it has none. A lost key can lock you out. */
function keepKey<T extends SyncEntry>(to: T, from: T | undefined): T {
  if (to.totp || !from?.totp) return to;
  // The switch always comes with the key: `to`'s own switch must never share a private key.
  return { ...to, totp: from.totp, totpSync: from.totpSync ? true : undefined };
}

export function mergeTombstones(a: Tombstone[], b: Tombstone[]): Tombstone[] {
  const byId = new Map<string, number>();
  for (const t of [...a, ...b]) byId.set(t.id, Math.max(byId.get(t.id) ?? 0, t.deletedAt));
  return [...byId].map(([id, deletedAt]) => ({ id, deletedAt }));
}

/**
 * Folds copies of the same account (sameLogin) into one: the newest copy is
 * kept, plus any PIN protection another copy had. noSync logins are left alone.
 */
export function removeDuplicates<T extends SyncEntry>(entries: T[], now: number = Date.now()) {
  const kept: T[] = [];
  const removed: T[] = [];
  const at = new Map<string, number>(); // loginKey -> its place in kept (synced logins only)
  for (const e of entries) {
    const key = e.noSync ? null : loginKey(e);
    const i = key === null ? undefined : at.get(key);
    if (i === undefined) {
      if (key !== null) at.set(key, kept.length);
      kept.push(e);
      continue;
    }
    const twin = kept[i];
    const [win, lose] = time(e) > time(twin) ? [e, twin] : [twin, e];
    // The deleted copy's passwords live on in the kept copy's history.
    const merged: T = absorbHistory({ ...win }, lose, time(lose), true);
    let changed = merged.history !== win.history;
    for (const f of PROTECTION) {
      if (merged[f] === undefined && lose[f] !== undefined) {
        (merged as SyncEntry)[f] = lose[f] as never;
        changed = true;
      }
    }
    if (!merged.totp && lose.totp) {
      Object.assign(merged, keepKey(merged, lose));
      changed = true;
    }
    // A protection copied over is a change: date it so the other device takes it too.
    if (changed) merged.updatedAt = Math.max(now, time(win));
    kept[i] = merged;
    removed.push(lose);
  }
  return { entries: kept, removed };
}

/**
 * Merges the other device's logins into this device's:
 * - per login, the newest change wins; a deletion wins over older changes
 * - the same account saved separately on both devices (different ids) becomes
 *   one login, the newer one, keeping PIN protection either copy had
 * - logins marked noSync here are never touched
 * Running it on both devices with each other's result gives the same logins.
 */
export function mergeVaults<T extends SyncEntry>(
  local: T[],
  localTombstones: Tombstone[],
  remote: T[],
  remoteTombstones: Tombstone[],
  now: number = Date.now(),
): { entries: T[]; tombstones: Tombstone[] } {
  const tombs = new Map(mergeTombstones(localTombstones, remoteTombstones).map((t) => [t.id, t.deletedAt]));

  const byId = new Map<string, T>(local.map((e) => [e.id, e]));
  for (const r of remote) {
    if (r.noSync) continue; // shouldn't arrive; never let it in
    const l = byId.get(r.id);
    if (l?.noSync) continue;
    if (!l) byId.set(r.id, r);
    // Edited on both devices: the older copy's password goes into the newer one's history.
    // A key kept on this device survives the other device's newer copy, which never had it.
    else if (time(r) > time(l)) byId.set(r.id, privateKey(l) ? keepKey(absorbHistory(r, l, time(l)), l) : absorbHistory(r, l, time(l)));
    else byId.set(l.id, absorbHistory(l, r, time(r)));
  }

  const alive = [...byId.values()].filter((e) => {
    const deletedAt = tombs.get(e.id);
    return e.noSync || deletedAt === undefined || deletedAt < time(e);
  });
  const { entries: kept, removed } = removeDuplicates(alive, now);
  for (const lose of removed) tombs.set(lose.id, Math.max(tombs.get(lose.id) ?? 0, now, time(lose)));

  return { entries: kept, tombstones: [...tombs].map(([id, deletedAt]) => ({ id, deletedAt })) };
}
