// Import rules shared by the app and the browser extension (no React Native imports).

interface Login {
  platform: string;
  username?: string;
  email?: string;
  phone?: string;
  password: string;
}

const norm = (v?: string) => (v ?? "").trim().toLowerCase();
const digits = (v?: string) => (v ?? "").replace(/\D/g, "");

/**
 * The same account: same platform (any case/spacing) and the same username,
 * email and phone. The password doesn't matter, so an old backup can't add a
 * second copy of an account whose password was changed since. Logins with no
 * username/email/phone at all fall back to comparing the password.
 */
export function sameLogin(a: Login, b: Login): boolean {
  if (norm(a.platform) !== norm(b.platform)) return false;
  const idA = [norm(a.username), norm(a.email), digits(a.phone)].join("\n");
  const idB = [norm(b.username), norm(b.email), digits(b.phone)].join("\n");
  if (idA !== idB) return false;
  return idA !== "\n\n" || a.password === b.password;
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
