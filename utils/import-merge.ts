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

/** Splits imported logins into new ones and ones already saved (in the vault or earlier in the file). */
export function planImport<T extends Login>(existing: T[], incoming: T[]) {
  const toAdd: T[] = [];
  let duplicates = 0;
  const seen = new Set(existing.map(loginKey));
  for (const login of incoming) {
    const key = loginKey(login);
    if (key !== null && seen.has(key)) {
      duplicates++;
    } else {
      toAdd.push(login);
      seen.add(key);
    }
  }
  return { toAdd, duplicates };
}

/** "Imported 3 · Already saved 2 · Not imported 1 (unreadable)" — zero parts left out except imported. */
export function importSummary(added: number, duplicates: number, invalid: number): string {
  return [
    `Imported ${added}`,
    duplicates > 0 && `Already saved ${duplicates}`,
    invalid > 0 && `Not imported ${invalid} (unreadable)`,
  ]
    .filter(Boolean)
    .join(" · ");
}
