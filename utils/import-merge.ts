// Import rules shared by the app and the browser extension (no React Native imports).

import { itemKey, type AddressData, type CardData, type ItemKind } from "./vault-items.ts";

interface Login {
  kind?: ItemKind;
  card?: CardData;
  address?: AddressData;
  notes?: string;
  platform: string;
  username?: string;
  email?: string;
  phone?: string;
  password: string;
  website?: string;
  totp?: unknown;
}

const norm = (v?: string) => (v ?? "").trim().toLowerCase();
/** "Epic Games", "epicgames", "Epic-Games" are one platform. */
const platformKey = (v: string) => norm(v).replace(/[\s\p{P}]/gu, "");
/** A phone number compares by its digits, anything else by its text. */
const idKey = (v?: string) => {
  const t = norm(v);
  return /^\+?[\d\s().-]+$/.test(t) && /\d/.test(t) ? t.replace(/\D/g, "") : t;
};
/**
 * Which field holds a value doesn't matter: the phone may keep "a@x.com" as a
 * username where the browser keeps it as an email.
 */
const ids = (l: Login) =>
  [...new Set([l.username, l.email, l.phone].map(idKey).filter(Boolean))].sort().join("\n");

/**
 * The same account: same platform (ignoring case, spaces, punctuation) and the
 * same username/email/phone values, in whichever fields. The password doesn't
 * matter, so an old backup can't add a second copy of an account whose password
 * was changed since. Logins with no username/email/phone at all fall back to
 * comparing the password.
 */
export function sameLogin(a: Login, b: Login): boolean {
  const key = loginKey(a);
  return key !== null && key === loginKey(b);
}

/**
 * sameLogin as a key, so duplicates are found with a lookup instead of comparing
 * every pair (thousands of logins on every sync). Cards, addresses and notes
 * have their own rule (itemKey) and never equal a login.
 */
export function loginKey(l: Login): string | null {
  if (l.kind) return itemKey(l);
  const id = ids(l);
  return `login\0${platformKey(l.platform)}\0${id}${id ? "" : `\0${l.password}`}`;
}

/** The same login under another name: same site, same username/email/phone and same password. */
const twinKey = (l: Login) => (!l.kind && l.website && ids(l) ? `twin\0${norm(l.website)}\0${ids(l)}\0${l.password}` : null);

/**
 * Splits imported logins into new ones and ones already saved (in the vault or
 * earlier in the file). `different` counts the skipped ones whose file copy has
 * a password, 2FA key or note the saved one doesn't: the user should check
 * those before deleting the file.
 */
export function planImport<T extends Login>(existing: T[], incoming: T[]) {
  const toAdd: T[] = [];
  let duplicates = 0;
  let different = 0;
  const seen = new Map<string, T>();
  const remember = (l: T) => {
    for (const k of [loginKey(l), twinKey(l)]) if (k !== null && !seen.has(k)) seen.set(k, l);
  };
  existing.forEach(remember);
  for (const login of incoming) {
    const saved = seen.get(loginKey(login) ?? "") ?? seen.get(twinKey(login) ?? "");
    if (saved) {
      duplicates++;
      if (saved.password !== login.password || (login.totp && !saved.totp) || (login.notes && !saved.notes)) different++;
    } else {
      toAdd.push(login);
      remember(login);
    }
  }
  return { toAdd, duplicates, different };
}

/** What to do with a readable export file once it's imported. */
export const deleteFileNote = (different: number) =>
  different > 0
    ? "Vaultly kept its own copy of the ones that differ (password, 2FA key or notes). Check them, then delete the file: it isn't encrypted."
    : "Now delete the file: it isn't encrypted.";

/** "Imported 3 · Already saved 2 (1 differs in the file) · Not imported 1 (unreadable)" — zero parts left out except imported. */
export function importSummary(added: number, duplicates: number, invalid: number, different = 0): string {
  return [
    `Imported ${added}`,
    duplicates > 0 && `Already saved ${duplicates}${different > 0 ? ` (${different} differ${different === 1 ? "s" : ""} in the file)` : ""}`,
    invalid > 0 && `Not imported ${invalid} (unreadable)`,
  ]
    .filter(Boolean)
    .join(" · ");
}
