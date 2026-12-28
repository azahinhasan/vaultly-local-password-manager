// Reads password files from browsers and other password managers. Shared by the
// app and the extension (no React Native imports).
import { PLATFORM_TARGETS } from "../constants/platforms.ts";
import { guessPlatformName, identifierFields, normalizeSite } from "./autofill-match.ts";
import { isValidEntryShape } from "./entry-shape.ts";
import { parseTotp, type TotpConfig } from "./totp.ts";
import type { AddressData, CardData, ItemKind } from "./vault-items.ts";

/** An entry read from a file; whoever saves it gives it an id. */
export interface ImportedEntry {
  platform: string;
  username?: string;
  email?: string;
  phone?: string;
  password: string;
  website?: string;
  notes?: string;
  totp?: TotpConfig;
  requirePin?: boolean;
  kind?: ItemKind;
  card?: CardData;
  address?: AddressData;
  updatedAt: number;
}

/** CSV rows (RFC 4180: quoted fields, "" escapes, line breaks inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') field += text[i++];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      rows.push([...row, field]);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  return rows.filter((r) => r.some((f) => f !== ""));
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const joined = (parts: string[], by: string) => parts.filter(Boolean).join(by);
/** Drops empty values, so an entry only has the fields the file filled in. */
const filled = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v)) as T;

/** The site a login is for: a domain, or the package of an Android app (androidapp://com.x, android://hash@com.x/). */
function websiteOf(urls: string[]): string | undefined {
  const sites = urls.map((u) => ({
    app: /^android/i.test(u),
    site: normalizeSite(u.replace(/^android(app)?:\/\/([^@/]*@)?/i, "")),
  })).filter(({ site }) => site === "localhost" || /^[^\s.@]+(\.[^\s.@]+)+$/.test(site));
  return (sites.find((s) => !s.app) ?? sites[0])?.site;
}

interface RawLogin {
  title: string;
  urls: string[];
  username: string;
  email?: string;
  password: string;
  totp: string;
  notes: string;
  requirePin: boolean;
}

/** A login, a secure note when there's only text to keep, or null when there's nothing usable. */
function loginOrNote(l: RawLogin): ImportedEntry | null {
  const website = websiteOf(l.urls);
  const base = { updatedAt: Date.now(), ...(l.requirePin ? { requirePin: true } : {}) };
  const parsed = l.totp ? parseTotp(l.totp) : null;
  // A 2FA key in a form Vaultly can't use (e.g. Steam) is kept as text, not lost.
  const notes = joined([l.notes, l.totp && !parsed ? `2FA key: ${l.totp}` : ""], "\n");
  if (!l.password && !parsed) {
    if (!notes) return null;
    const about = joined([l.username, l.email ?? "", l.urls.find((u) => u !== "http://sn") ?? ""], "\n"); // "http://sn" marks a LastPass note
    return { ...base, kind: "note", platform: l.title || website || "Note", password: "", notes: joined([about, notes], "\n") };
  }
  // The user's own title wins (two logins on one site stay apart); a title that's just the address doesn't count.
  const ownTitle = l.title && !websiteOf([l.title]) ? l.title : "";
  const guess = website && guessPlatformName({ webDomain: website, packageName: null }, PLATFORM_TARGETS);
  return {
    ...base,
    platform: ownTitle || guess || l.title || website || "Login",
    ...identifierFields(l.username || l.email || ""),
    ...(l.username && l.email ? { email: l.email } : {}),
    password: l.password,
    ...filled({ website, notes }),
    // parseTotp also returns the link's issuer and account, which aren't part of a saved key.
    ...(parsed ? { totp: filled({ secret: parsed.secret, digits: parsed.digits, period: parsed.period, algorithm: parsed.algorithm }) } : {}),
  };
}

/** What each manager calls a column: browsers, Bitwarden, 1Password, LastPass, Proton Pass, Dashlane, KeePassXC. */
const COLUMNS = {
  title: ["name", "title"],
  url: ["url", "login_uri", "uri"],
  username: ["username", "login_username"],
  email: ["email"],
  password: ["password", "login_password"],
  totp: ["totp", "login_totp", "otpauth", "otpurl", "otpsecret"],
  notes: ["note", "notes", "extra"],
  fields: ["fields"],
  reprompt: ["reprompt"],
};

function fromCsv(content: string): (ImportedEntry | null)[] {
  const [header = [], ...rows] = parseCsv(content);
  const names = header.map((h) => h.trim().toLowerCase());
  const has = (k: keyof typeof COLUMNS) => COLUMNS[k].some((c) => names.includes(c));
  if (!(has("password") && (has("url") || has("title"))) && !(has("title") && has("notes"))) {
    throw new Error("Vaultly can't read this file. Use a CSV export from a browser or password manager, or a Bitwarden JSON export.");
  }
  return rows.map((row) => {
    // Several columns can hold the same thing (Dashlane's otpSecret and otpUrl): the first filled one is used.
    const get = (k: keyof typeof COLUMNS) => COLUMNS[k].map((c) => row[names.indexOf(c)]?.trim()).find(Boolean) ?? "";
    // Passwords are kept exactly as they are: spaces can be part of them.
    const password = COLUMNS.password.map((c) => row[names.indexOf(c)]).find(Boolean) ?? "";
    return loginOrNote({
      title: get("title"),
      urls: get("url").split(",").map((u) => u.trim()).filter(Boolean),
      username: get("username"),
      email: get("email"),
      password,
      totp: get("totp"),
      notes: joined([get("notes"), get("fields")], "\n"),
      requirePin: get("reprompt") === "1",
    });
  });
}

type Json = Record<string, unknown>;
const object = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.map(object) : []);

/** One item of a Bitwarden JSON export. type: 1 login, 2 note, 3 card, 4 identity. */
function fromBitwarden(item: Json): ImportedEntry | null {
  const title = text(item.name);
  const requirePin = item.reprompt === 1;
  const custom = list(item.fields).filter((f) => text(f.value)).map((f) => `${text(f.name)}: ${text(f.value)}`);
  const notes = joined([text(item.notes), ...custom], "\n");
  const base = { password: "", updatedAt: Date.now(), ...(requirePin ? { requirePin: true } : {}) };

  if (item.type === 1) {
    const l = object(item.login);
    return loginOrNote({
      title,
      urls: list(l.uris).map((u) => text(u.uri)).filter(Boolean),
      username: text(l.username),
      password: typeof l.password === "string" ? l.password : "",
      totp: text(l.totp),
      notes,
      requirePin,
    });
  }
  if (item.type === 3) {
    const c = object(item.card);
    const number = text(c.number).replace(/\D/g, "");
    if (number) {
      const year = text(c.expYear);
      const card = filled({
        holder: text(c.cardholderName),
        number,
        expMonth: text(c.expMonth) && text(c.expMonth).padStart(2, "0"),
        expYear: year.length === 2 ? `20${year}` : year,
        cvv: text(c.code),
      });
      return { ...base, kind: "card", platform: title || "Card", card, ...filled({ notes }) };
    }
  }
  if (item.type === 4) {
    const i = object(item.identity);
    const address: AddressData = filled({
      fullName: joined([text(i.firstName), text(i.middleName), text(i.lastName)], " "),
      line1: text(i.address1),
      line2: joined([text(i.address2), text(i.address3)], ", "),
      city: text(i.city),
      region: text(i.state),
      postalCode: text(i.postalCode),
      country: text(i.country),
      phone: text(i.phone),
      email: text(i.email),
    });
    // Vaultly addresses have no field for these, so they go in the notes.
    const extra = ([["Company", i.company], ["Username", i.username], ["SSN", i.ssn], ["Passport", i.passportNumber], ["Licence", i.licenseNumber]] as const)
      .filter(([, v]) => text(v))
      .map(([k, v]) => `${k}: ${text(v)}`);
    const all = joined([notes, ...extra], "\n");
    if (Object.keys(address).length > 0) return { ...base, kind: "address", platform: title || "Address", address, ...filled({ notes: all }) };
    return all ? { ...base, kind: "note", platform: title || "Note", notes: all } : null;
  }
  return notes ? { ...base, kind: "note", platform: title || "Note", notes } : null;
}

/** Everything usable in an exported password file, and how many items weren't. */
export function readImportFile(file: string): { entries: ImportedEntry[]; invalid: number } {
  const content = file.replace(/^\uFEFF/, "").trimStart();
  if (content.startsWith("PK\u0003")) {
    throw new Error("That's a zipped export (like 1Password's .1pux). Export as CSV instead.");
  }
  let found: (ImportedEntry | null)[];
  if (content.startsWith("{")) {
    let data: Json;
    try {
      data = object(JSON.parse(content));
    } catch {
      throw new Error("That file isn't valid JSON.");
    }
    if (data.encrypted === true) {
      throw new Error("That Bitwarden export is encrypted. In Bitwarden, export again with the plain .json format.");
    }
    if (!Array.isArray(data.items)) throw new Error("Vaultly can't read this file. From Bitwarden use .json or .csv, from other managers use CSV.");
    found = list(data.items).map(fromBitwarden);
  } else {
    found = fromCsv(content);
  }
  const entries = found.filter((e): e is ImportedEntry => isValidEntryShape(e));
  return { entries, invalid: found.length - entries.length };
}
