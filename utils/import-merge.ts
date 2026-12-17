// Import rules shared by the app and the browser extension (no React Native imports).

import { sameItem, type AddressData, type CardData, type ItemKind } from "./vault-items.ts";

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
  // Cards, addresses and notes have their own rule; they never equal a login.
  if (a.kind || b.kind) return sameItem(a, b);
  if (platformKey(a.platform) !== platformKey(b.platform)) return false;
  const idA = ids(a);
  if (idA !== ids(b)) return false;
  return idA !== "" || a.password === b.password;
}

/** Splits imported logins into new ones and ones already saved (in the vault or earlier in the file). */
export function planImport<T extends Login>(existing: T[], incoming: T[]) {
  const toAdd: T[] = [];
  let duplicates = 0;
  for (const login of incoming) {
    if (existing.some((e) => sameLogin(e, login)) || toAdd.some((e) => sameLogin(e, login))) {
      duplicates++;
    } else {
      toAdd.push(login);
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
