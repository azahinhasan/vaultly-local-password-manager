// Earlier passwords of a login, so a changed or overwritten password can be got
// back. Shared by the app and the extension (no React Native imports).

export interface PasswordChange {
  password: string;
  /** When this password stopped being the current one (ms). */
  changedAt: number;
}

export const HISTORY_LIMIT = 5;

interface WithHistory {
  password: string;
  history?: PasswordChange[];
}

/** Newest first, one record per password, never the current password, at most HISTORY_LIMIT. */
export function tidyHistory(list: PasswordChange[], current: string): PasswordChange[] {
  const seen = new Set([current]);
  const out: PasswordChange[] = [];
  for (const h of [...list].sort((a, b) => b.changedAt - a.changedAt)) {
    if (!h.password || seen.has(h.password)) continue;
    seen.add(h.password);
    out.push(h);
  }
  return out.slice(0, HISTORY_LIMIT);
}

/**
 * Applied on every local save. A changed password moves the old one into the
 * history. An edit that left `history` out keeps the saved one; `history: []`
 * clears it on purpose.
 */
export function carryHistory<T extends WithHistory>(prev: T | undefined, next: T, now: number): T {
  const base = next.history ?? prev?.history;
  if (!prev?.password || prev.password === next.password) {
    return base && base !== next.history ? { ...next, history: base } : next;
  }
  return { ...next, history: tidyHistory([{ password: prev.password, changedAt: now }, ...(base ?? [])], next.password) };
}

/**
 * When one copy of a login replaces another (sync, merging duplicates), the
 * losing copy's password goes into the winner's history instead of being lost.
 * withHistory: also take the loser's own history (it's about to be deleted).
 */
export function absorbHistory<T extends WithHistory>(win: T, lose: T, loseTime: number, withHistory = false): T {
  const extra: PasswordChange[] = withHistory ? [...(lose.history ?? [])] : [];
  if (lose.password && lose.password !== win.password) extra.push({ password: lose.password, changedAt: loseTime });
  if (extra.length === 0) return win;
  const history = tidyHistory([...(win.history ?? []), ...extra], win.password);
  const same = JSON.stringify(history) === JSON.stringify(win.history ?? []);
  return same ? win : { ...win, history };
}

export const isValidHistory = (v: unknown): v is PasswordChange[] =>
  Array.isArray(v) &&
  v.length <= HISTORY_LIMIT &&
  v.every(
    (h) =>
      !!h &&
      typeof h === "object" &&
      typeof (h as PasswordChange).password === "string" &&
      typeof (h as PasswordChange).changedAt === "number" &&
      Number.isFinite((h as PasswordChange).changedAt),
  );
