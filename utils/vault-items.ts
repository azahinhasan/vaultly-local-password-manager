// Cards, addresses and secure notes. They live in the vault next to logins
// (same encryption, sync, PIN protection), marked by `kind`; a login has none.
// Shared by the app and the extension (no React Native imports).

export type ItemKind = "card" | "address" | "note";
export const ITEM_KINDS: ItemKind[] = ["card", "address", "note"];

export interface CardData {
  holder?: string;
  number: string;
  /** "01"-"12" */
  expMonth?: string;
  /** Four digits, e.g. "2027" */
  expYear?: string;
  cvv?: string;
}

export interface AddressData {
  fullName?: string;
  line1?: string;
  line2?: string;
  city?: string;
  region?: string;
  postalCode?: string;
  country?: string;
  phone?: string;
  email?: string;
}

export const ADDRESS_FIELDS: (keyof AddressData)[] = [
  "fullName", "line1", "line2", "city", "region", "postalCode", "country", "phone", "email",
];

export const KIND_LABELS: Record<ItemKind | "login", string> = {
  login: "Login",
  card: "Card",
  address: "Address",
  note: "Secure note",
};

interface Item {
  kind?: ItemKind;
  platform: string;
  card?: CardData;
  address?: AddressData;
  notes?: string;
}

export const isLogin = (e: { kind?: string }) => !e.kind;
const digits = (v?: string) => (v ?? "").replace(/\D/g, "");

/** Brand from the number's first digits (enough to show the right label). */
export function cardBrand(number: string): string {
  const n = digits(number);
  if (/^4/.test(n)) return "Visa";
  if (/^(5[1-5]|2(2[2-9]|[3-6]\d|7[01]|720))/.test(n)) return "Mastercard";
  if (/^3[47]/.test(n)) return "Amex";
  if (/^(6011|65|64[4-9])/.test(n)) return "Discover";
  if (/^35(2[89]|[3-8])/.test(n)) return "JCB";
  if (/^62/.test(n)) return "UnionPay";
  return "Card";
}

/** The checksum every real card number passes; catches most typos. */
export function luhnValid(number: string): boolean {
  const n = digits(number);
  if (n.length < 12 || n.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < n.length; i++) {
    let d = Number(n[n.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

/** "4111 1111 1111 1111"; Amex "3782 822463 10005". */
export function formatCardNumber(number: string): string {
  const n = digits(number).slice(0, 19);
  const groups = cardBrand(n) === "Amex" ? [4, 6, 5] : [4, 4, 4, 4, 3];
  const out: string[] = [];
  let i = 0;
  for (const g of groups) {
    if (i >= n.length) break;
    out.push(n.slice(i, i + g));
    i += g;
  }
  return out.join(" ");
}

export const lastFour = (number: string) => digits(number).slice(-4);

/** "08/27", or "" when unset. */
export const expiryText = (c: CardData) =>
  c.expMonth && c.expYear ? `${c.expMonth.padStart(2, "0")}/${c.expYear.slice(-2)}` : "";

/** True when month/year are both empty or form a real, not-yet-past expiry. */
export function validExpiry(month: string, year: string, now = new Date()): boolean {
  if (!month && !year) return true;
  const m = Number(month);
  const y = Number(year.length === 2 ? `20${year}` : year);
  if (!Number.isInteger(m) || m < 1 || m > 12 || !Number.isInteger(y) || y < 2000 || y > 2100) return false;
  return y > now.getFullYear() || (y === now.getFullYear() && m >= now.getMonth() + 1);
}

/** One line for lists. Never shows the full card number or the note's text. */
export function itemSummary(e: Item): string {
  if (e.kind === "card" && e.card) {
    return [cardBrand(e.card.number), `•••• ${lastFour(e.card.number)}`, expiryText(e.card)].filter(Boolean).join(" · ");
  }
  if (e.kind === "address" && e.address) {
    return [e.address.line1, e.address.city, e.address.country].filter(Boolean).join(", ") || "Address";
  }
  return "Secure note";
}

/** The address as one block of text, for copying. */
export const addressText = (a: AddressData) =>
  [a.fullName, a.line1, a.line2, [a.city, a.region, a.postalCode].filter(Boolean).join(" "), a.country, a.phone, a.email]
    .filter(Boolean)
    .join("\n");

/**
 * Equal keys = the same thing saved twice. A card without a number has no key,
 * so it never matches anything.
 */
export function itemKey(a: Item): string | null {
  const norm = (v?: string) => (v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (a.kind === "card") return digits(a.card?.number) ? `card\0${digits(a.card?.number)}` : null;
  if (a.kind === "address") return ["address", ...ADDRESS_FIELDS.map((f) => norm(a.address?.[f]))].join("\0");
  return `${a.kind}\0${norm(a.platform)}\0${norm(a.notes)}`;
}

/**
 * The same place for the same person, even if one copy has gaps or writes the
 * state or country another way ("IL" / "Illinois"). Looser than itemKey: used to
 * not offer an address that's already saved, never to delete one.
 */
export function sameAddress(a: AddressData, b: AddressData): boolean {
  const norm = (v?: string) => (v ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const agree = (f: keyof AddressData) => !norm(a[f]) || !norm(b[f]) || norm(a[f]) === norm(b[f]);
  return !!norm(a.line1) && norm(a.line1) === norm(b.line1) && (["fullName", "line2", "city", "postalCode"] as const).every(agree);
}

/** An address read from a web page, cleaned up; null unless it has a street and a city or postcode. */
export function addressFromPage(v: unknown): AddressData | null {
  const raw = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const address: AddressData = {};
  for (const f of ADDRESS_FIELDS) {
    const value = raw[f];
    if (typeof value === "string" && value.trim()) address[f] = value.trim().slice(0, 200);
  }
  return address.line1 && (address.city || address.postalCode) ? address : null;
}

const strings = (v: unknown, required: string[] = []) =>
  !!v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  Object.values(v).every((x) => x === undefined || typeof x === "string") &&
  required.every((k) => typeof (v as Record<string, unknown>)[k] === "string");

/** The kind-specific parts of an entry from a file or the other device. */
export function isValidItemShape(e: Record<string, unknown>): boolean {
  if (e.kind === undefined) return e.card === undefined && e.address === undefined;
  if (!ITEM_KINDS.includes(e.kind as ItemKind)) return false;
  if (e.kind === "card") return strings(e.card, ["number"]) && e.address === undefined;
  if (e.kind === "address") return strings(e.address) && e.card === undefined;
  return e.card === undefined && e.address === undefined;
}
