export interface FillTarget {
  /** Android package of the app asking for a login (also set for browsers). */
  packageName: string | null;
  /** Website domain when the request comes from a browser page. */
  webDomain: string | null;
}

export interface Targets {
  domains: string[];
  packages: string[];
}

interface Matchable {
  platform: string;
  website?: string;
  /** Cards, addresses and notes (see vault-items.ts): never offered as logins. */
  kind?: string;
}

/** "https://www.Instagram.com/login" -> "instagram.com"; a package name passes through lowercased. */
export function normalizeSite(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#:]/)[0];
}

const isDomainOf = (host: string, domain: string) =>
  host === domain || host.endsWith("." + domain);

/**
 * True when the entry belongs to the site/app asking for a login. Matches on
 * the entry's own `website` (a domain or an app package) and on the built-in
 * domains/packages of its platform. Domains match exact or as a subdomain
 * (login.instagram.com -> instagram.com), never as a lookalike
 * (instagram.com.evil.io does not match).
 */
export function matchesTarget(
  entry: Matchable,
  target: FillTarget,
  platformTargets: Record<string, Targets>,
): boolean {
  if (entry.kind) return false;
  const host = target.webDomain ? normalizeSite(target.webDomain) : null;
  const pkg = target.packageName?.toLowerCase() ?? null;

  const known =
    platformTargets[entry.platform] ??
    Object.entries(platformTargets).find(
      ([name]) => name.toLowerCase() === entry.platform.toLowerCase(),
    )?.[1];
  const domains = [...(known?.domains ?? [])];
  const packages = [...(known?.packages ?? [])].map((p) => p.toLowerCase());

  if (entry.website?.trim()) {
    const site = normalizeSite(entry.website);
    domains.push(site);
    packages.push(site); // a package name has no scheme/path, so it survives normalizing
  }

  if (host && domains.some((d) => isDomainOf(host, d))) return true;
  if (pkg && packages.includes(pkg)) return true;
  return false;
}

/** Entries for this target first (stable order), everything else after. */
export function rankForTarget<T extends Matchable>(
  entries: T[],
  target: FillTarget,
  platformTargets: Record<string, Targets>,
): { matches: T[]; others: T[] } {
  const matches: T[] = [];
  const others: T[] = [];
  for (const e of entries) {
    (matchesTarget(e, target, platformTargets) ? matches : others).push(e);
  }
  return { matches, others };
}

const GENERIC_PACKAGE_PARTS = new Set(["com", "org", "net", "io", "android", "app", "mobile", "www"]);
const SECOND_LEVEL = new Set(["co", "com", "org", "net", "gov", "ac", "edu"]);

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * A readable platform name for a login being saved: a built-in platform when
 * the site/app is known, otherwise derived from the domain ("m.example.com" ->
 * "Example") or package ("com.corp.app" -> "Corp").
 */
export function guessPlatformName(
  target: FillTarget,
  platformTargets: Record<string, Targets>,
): string {
  const known = Object.keys(platformTargets).find((name) =>
    matchesTarget({ platform: name }, target, platformTargets),
  );
  if (known) return known;

  if (target.webDomain) {
    const parts = normalizeSite(target.webDomain).split(".");
    let i = parts.length - 2; // the label before the TLD
    if (parts.length >= 3 && SECOND_LEVEL.has(parts[i]) && parts[parts.length - 1].length === 2) i--; // example.co.uk
    if (parts[i]) return capitalize(parts[i]);
  }
  if (target.packageName) {
    const part = target.packageName.split(".").find((p) => !GENERIC_PACKAGE_PARTS.has(p.toLowerCase()));
    if (part) return capitalize(part);
  }
  return "";
}

/**
 * The saved login (if any) for this site/app and username. Lets the save
 * screen say "already saved" or offer to update the password instead of
 * adding a duplicate.
 */
export function findExistingEntry<
  T extends Matchable & { username?: string; email?: string; phone?: string },
>(
  entries: T[],
  target: FillTarget,
  username: string,
  platformTargets: Record<string, Targets>,
): T | undefined {
  const u = username.trim().toLowerCase();
  if (!u) return undefined; // a blank username never "matches" an entry that has none
  const digits = (v: string) => v.replace(/\D/g, "");
  const isPhone = classifyIdentifier(u) === "phone";
  return entries.find(
    (e) =>
      matchesTarget(e, target, platformTargets) &&
      ((e.username ?? "").toLowerCase() === u ||
        (e.email ?? "").toLowerCase() === u ||
        (isPhone && !!e.phone && digits(e.phone) === digits(u))),
  );
}

const PASSWORD_WORD = /pass.?(word|wd|phrase)|pwd/i;
const IDENTIFIER_WORD = /e.?mail|user|login|phone|mobile|account|hint|question/i;

/**
 * True when a plain text box is really a password box: sites show the typed
 * password this way. Without this it would pass for the username box before the
 * next password. "userPassword" is one; "passwordResetEmail" and "username" aren't.
 * The phone's autofill service has the same rule (looksLikePassword).
 */
export function looksLikePassword(names: string[]): boolean {
  const after = (n: string) => n.slice(n.search(PASSWORD_WORD));
  return (
    names.some((n) => PASSWORD_WORD.test(n)) &&
    !names.some((n) => IDENTIFIER_WORD.test(PASSWORD_WORD.test(n) ? after(n) : n))
  );
}

/** A filled-in password box; hint: what the page says it's for, if it says. */
export interface PasswordField {
  value: string;
  hint: "new" | "current" | null;
}

/**
 * Which typed password is the one to save. On a change-password form that's the
 * new one, and `current` is the one it replaces. null when the new password and
 * its repeat differ: the site will refuse that, so there's nothing to save yet.
 */
export function pickPasswords(fields: PasswordField[]): { password: string; current?: string } | null {
  const typed = fields.filter((f) => f.value);
  const v = typed.map((f) => f.value);
  if (v.length === 0) return null;
  const fresh = typed.filter((f) => f.hint === "new").map((f) => f.value);
  if (fresh.length > 0 && fresh.length < v.length) {
    if (fresh.some((x) => x !== fresh[0])) return null;
    const current = typed.find((f) => f.hint === "current") ?? (typed[0].hint === null ? typed[0] : undefined);
    return current && current.value !== fresh[0] ? { password: fresh[0], current: current.value } : { password: fresh[0] };
  }
  // No useful hints: go by order (current, new, repeat).
  if (v.every((x) => x === v[0])) return { password: v[0] };
  if (v.length === 2) return { password: v[1], current: v[0] };
  if (v[1] === v[2]) return { password: v[1], current: v[0] };
  return v[0] === v[1] ? { password: v[0] } : null;
}

/**
 * The saved login a submitted password belongs to. Change-password pages often
 * don't show the username, so the current password identifies the login too.
 * `choices`: it could be any of these, ask the user. Neither: it's a new login.
 */
export function loginToUpdate<
  T extends Matchable & { username?: string; email?: string; phone?: string; password: string },
>(
  entries: T[],
  target: FillTarget,
  typed: { username: string; password: string; current?: string },
  platformTargets: Record<string, Targets>,
): { entry?: T; choices: T[] } {
  const named = findExistingEntry(entries, target, typed.username, platformTargets);
  if (named) return { entry: named, choices: [] };
  const onSite = entries.filter((e) => matchesTarget(e, target, platformTargets));
  if (typed.current !== undefined) {
    const same = onSite.filter((e) => e.password === typed.current);
    return same.length === 1 ? { entry: same[0], choices: [] } : { choices: same.length > 0 ? same : onSite };
  }
  if (typed.username.trim()) return { choices: [] };
  const saved = onSite.find((e) => e.password === typed.password);
  return saved ? { entry: saved, choices: [] } : { choices: onSite };
}

export type IdentifierKind = "phone" | "email" | "username";

/** What kind of login identifier a typed value is: an email, a phone number, or a username. */
export function classifyIdentifier(value: string): IdentifierKind {
  const v = value.trim();
  if (v.includes("@")) return "email";
  if (/^\+?[\d\s().-]{6,}$/.test(v) && v.replace(/\D/g, "").length >= 6) return "phone";
  return "username";
}

/** "abc@x.com" -> { email }, "+8801…" -> { phone }, otherwise { username }. */
export function identifierFields(login: string): { username?: string; email?: string; phone?: string } {
  const v = login.trim();
  if (!v) return {};
  const kind = classifyIdentifier(v);
  return kind === "email" ? { email: v } : kind === "phone" ? { phone: v } : { username: v };
}

/** What a login form's identifier field asks for ("any" = e.g. "Mobile number or email"). */
export type FieldKind = IdentifierKind | "any";

/**
 * The value to put in the identifier field: the entry's phone for a phone
 * field, its email for an email field, otherwise username, then email, then
 * phone. Falls back to whatever the entry has so the field is never empty
 * when something usable is saved.
 */
export function pickIdentifier(
  entry: { username?: string; email?: string; phone?: string },
  kind: FieldKind | null,
): string {
  const order: ("username" | "email" | "phone")[] =
    kind === "phone"
      ? ["phone", "username", "email"]
      : kind === "email"
        ? ["email", "username", "phone"]
        : ["username", "email", "phone"];
  for (const key of order) {
    const v = entry[key]?.trim();
    if (v) return v;
  }
  return "";
}
