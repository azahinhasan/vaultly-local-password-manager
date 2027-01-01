import { looksLikePassword, pickPasswords } from "../../utils/autofill-match.ts";
import { generatePassword } from "../../utils/password.ts";
import { send } from "./send.ts";
import { applyTheme, savedTheme, themeFrom } from "./theme.ts";

// Runs inside web pages: shows the fill dropdown on login fields and the
// "Save to Vaultly?" bar after a login. The UI lives in a closed shadow root so
// the page can't read or restyle it. Passwords are only fetched on a click.

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = "") => {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
};

// Built with createElement/textContent, never innerHTML: sites with Trusted
// Types (Facebook, Google, YouTube) throw on innerHTML, which would stop this script.
const host = document.createElement("vaultly-ui");
const root = host.attachShadow({ mode: "closed" });
const drop = el("div", "box drop");
const bar = el("div", "box bar");
const warn = el("div", "box bar warn");
drop.hidden = bar.hidden = warn.hidden = true;
root.append(
  el(
    "style",
    "",
    `:host { all: initial; }
  /* Light and AMOLED mono, as in popup.css. */
  .box { --bg: light-dark(#EFEFEF, #000000); --text: light-dark(#111111, #FFFFFF); --muted: light-dark(#5C5C5C, #ABABAB); --surface: light-dark(#FFFFFF, #1F1F1F); --accent: light-dark(#D0D0D0, #C9C9C9); --on-accent: #111111; --soft: light-dark(#DEDEDE, #474747); --on-soft: light-dark(#111111, #FFFFFF); --primary: light-dark(#262626, #C9C9C9); --on-primary: light-dark(#FFFFFF, #111111); --chip: light-dark(#EAEAEA, #363636); --danger: light-dark(#A3260B, #FF9C85); --line: light-dark(#A3A3A3, #525252);
    box-sizing: border-box; position: fixed; z-index: 2147483647; font: 500 14px/1.35 system-ui, sans-serif; color: var(--text); color-scheme: light dark;
    /* The ring and thin grey line keep it apart from a page of any colour. */
    background: var(--surface); border: 4px solid var(--bg); box-shadow: 0 0 0 1px var(--line); border-radius: 20px; overflow: hidden; }
  .row { display: block; width: 100%; padding: 4px 10px; border: 0; background: none; text-align: left;
    cursor: pointer; font: inherit; color: inherit; }
  /* Lines up with the field: square, and its outline is inside its width.
     Rows are 44px (4+18+18+4), so 5 show and the rest scroll. */
  .drop { border: 1px solid var(--line); border-radius: 0; box-shadow: none; max-height: 222px; overflow-y: auto; overscroll-behavior: contain; }
  .drop::-webkit-scrollbar { width: 10px; }
  .drop::-webkit-scrollbar-track { background: transparent; }
  .drop::-webkit-scrollbar-thumb { min-height: 40px; border: 3px solid transparent; border-radius: 5px; background: var(--muted) content-box; }
  .drop::-webkit-scrollbar-thumb:hover { background-color: var(--text); }
  .row[hidden] { display: none; }
  .row b, .row span { display: block; line-height: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .row b { font-weight: 700; }
  .row span, .note { color: var(--muted); }
  .row:hover, .row:focus { background: var(--soft); color: var(--on-soft); outline: none; }
  .row:hover span, .row:focus span { color: inherit; }
  .dots { letter-spacing: 1px; }
  .note { padding: 6px 10px; }
  .bar { top: 16px; right: 16px; width: 372px; max-width: calc(100vw - 32px); padding: 14px; animation: slide-in .25s ease-out; }
  .bar.leaving { animation: slide-out .25s ease-in forwards; }
  .warn { left: max(16px, calc(50% - 206px)); right: auto; width: 412px; border-color: var(--danger); }
  .warn .head p { font-weight: 500; }
  .warn .head p b { display: block; color: var(--danger); font-size: 16px; font-weight: 700; margin-bottom: 4px; }
  .head { display: flex; align-items: flex-start; gap: 8px; margin-bottom: 12px; }
  .head:has(.choices) { flex-wrap: wrap; }
  .choices { width: 100%; max-height: 222px; overflow-y: auto; border-radius: 12px; background: var(--chip); }
  .head p { flex: 1; margin: 0; font-size: 15px; font-weight: 700; overflow-wrap: anywhere; }
  .sub { display: block; margin-top: 4px; font-weight: 500; font-size: 14px; color: var(--muted); }
  .x { flex: none; width: 32px; height: 32px; margin: -6px -6px 0 0; border: 0; border-radius: 11px; background: none;
    font: 700 20px/1 system-ui; color: var(--text); cursor: pointer; }
  .x:hover { background: var(--chip); }
  .x:focus-visible, .btn:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .btn { min-height: 40px; padding: 8px 14px; border: 0; border-radius: 15px; font: 700 14px system-ui;
    background: var(--chip); color: var(--text); cursor: pointer; }
  .btn.primary, .btn.danger { background: var(--primary); color: var(--on-primary); }
  .btn.quiet { background: none; color: var(--muted); padding-inline: 6px; }
  .done { display: flex; align-items: center; gap: 12px; font-size: 15px; font-weight: 700; }
  .check { flex: none; width: 36px; height: 36px; border-radius: 14px; background: var(--accent);
    display: grid; place-items: center; animation: pop .35s cubic-bezier(.2, 1.6, .4, 1); }
  .check path { fill: none; stroke: var(--on-accent); stroke-width: 3; stroke-linecap: round; stroke-linejoin: round;
    stroke-dasharray: 24; stroke-dashoffset: 24; animation: draw .3s .2s ease-out forwards; }
  @keyframes slide-in { from { opacity: 0; transform: translateY(-12px); } }
  @keyframes slide-out { to { opacity: 0; transform: translateY(-12px); } }
  @keyframes pop { from { transform: scale(0); } }
  @keyframes draw { to { stroke-dashoffset: 0; } }
  @media (prefers-reduced-motion: reduce) { * { animation-duration: 1ms !important; animation-delay: 0s !important; } }`,
  ),
  drop,
  bar,
  warn,
);
savedTheme().then((t) => applyTheme(t, drop, bar, warn), () => {});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.theme) applyTheme(themeFrom(changes.theme.newValue), drop, bar, warn);
});
const mount = () => host.isConnected || document.documentElement.append(host);

// ---- finding login fields ----
// A password the site is showing as text ("eye" button) is still a password box,
// never the username box before the next one.
const shownPasswords = new WeakSet<Node>();
new MutationObserver((changes) => {
  for (const c of changes) if (c.oldValue === "password") shownPasswords.add(c.target);
}).observe(document, { subtree: true, attributeFilter: ["type"], attributeOldValue: true });
const isPassword = (e: unknown): boolean =>
  e instanceof HTMLInputElement &&
  (e.type === "password" || (e.type === "text" && (shownPasswords.has(e) || looksLikePassword(fieldNames(e)))));
const passwordsIn = (scope: ParentNode) => [...scope.querySelectorAll("input")].filter(isPassword);
const visible = (e: HTMLElement) => e.getClientRects().length > 0;
const scopeOf = (e: Element): ParentNode => (e as HTMLInputElement).form ?? e.closest("form") ?? document;
const passwordIn = (scope: ParentNode) => passwordsIn(scope).find(visible) ?? null;
const ID_TYPES = ["text", "email", "tel"];
const looksLikeLogin = (i: HTMLInputElement) =>
  /user|email|login|phone|mobile|account|identifier/i.test(`${i.autocomplete} ${i.name} ${i.id}`);

const visiblePasswords = (scope: ParentNode) => passwordsIn(scope).filter(visible);
const NEW_PASSWORD_HINT = /new|confirm|create|regist|sign.?up|repeat|retype|again/i;

/**
 * A field for choosing a password (sign-up, change password), not for logging in.
 * Two password fields = password + confirm; three = current + new + confirm.
 */
function isNewPassword(pw: HTMLInputElement): boolean {
  if (/new-password/i.test(pw.autocomplete)) return true;
  if (/current-password/i.test(pw.autocomplete)) return false;
  const all = visiblePasswords(scopeOf(pw));
  if (all.length >= 3) return all.indexOf(pw) > 0;
  if (all.length === 2) return true;
  const form = pw.form;
  return NEW_PASSWORD_HINT.test(
    `${pw.name} ${pw.id} ${pw.placeholder} ${pw.getAttribute("aria-label") ?? ""} ${form?.id ?? ""} ${form?.getAttribute("action") ?? ""}`,
  );
}

/** The password to save from this form, and the one it replaces on a change-password form. */
const typedPasswords = (scope: ParentNode) =>
  pickPasswords(
    passwordsIn(scope).map((p) => ({
      value: p.value,
      hint: /new-password/i.test(p.autocomplete) ? "new" : /current-password/i.test(p.autocomplete) ? "current" : null,
    })),
  );

/** The username/email/phone field that goes with a password field: the last visible one before it. */
function identifierFor(pw: HTMLInputElement | null, scope: ParentNode) {
  const fields = [...scope.querySelectorAll<HTMLInputElement>("input")].filter(
    (i) => ID_TYPES.includes(i.type) && !isPassword(i) && visible(i),
  );
  if (!pw) return fields.find(looksLikeLogin) ?? null;
  const before = fields.filter((i) => i.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING);
  return before.at(-1) ?? null;
}

/** Sets a value so React/Vue/Angular pages notice it too. */
function setValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

// ---- card and address fields ----
type Role =
  | "ccNumber" | "ccName" | "ccExp" | "ccExpMonth" | "ccExpYear" | "ccCsc"
  | "name" | "givenName" | "familyName" | "line1" | "line2" | "city" | "region" | "postal" | "country" | "tel" | "email";
type Field = HTMLInputElement | HTMLSelectElement;

const AUTOCOMPLETE_ROLES: Record<string, Role> = {
  "cc-number": "ccNumber", "cc-name": "ccName", "cc-exp": "ccExp", "cc-exp-month": "ccExpMonth", "cc-exp-year": "ccExpYear",
  "cc-csc": "ccCsc", name: "name", "given-name": "givenName", "family-name": "familyName", "street-address": "line1",
  "address-line1": "line1", "address-line2": "line2", "address-level2": "city", "address-level1": "region",
  "postal-code": "postal", country: "country", "country-name": "country", tel: "tel", email: "email",
};
// By name/id/label when the page gives no autocomplete hint. Name, phone and
// email are left out on purpose: they'd also match login forms.
const NAME_ROLES: [RegExp, Role][] = [
  [/card.?num|cc.?num|cardnumber|acct.?num/i, "ccNumber"],
  [/cvv|cvc|csc|security.?code|card.?code/i, "ccCsc"],
  [/exp.{0,8}month|cc.?month|expmonth/i, "ccExpMonth"],
  [/exp.{0,8}year|cc.?year|expyear/i, "ccExpYear"],
  [/expir|exp.?date|mm.?.?yy/i, "ccExp"],
  [/name.?on.?card|card.?holder|cc.?name|holder.?name/i, "ccName"],
  [/address.?(line)?.?2|apartment|suite|\bapt\b/i, "line2"],
  [/street|address.?(line)?.?1|^((home|full|shipping|billing|mailing|delivery) )?address$|addr1/i, "line1"],
  [/city|town|locality/i, "city"],
  [/zip|postal|postcode/i, "postal"],
  [/\bstate\b|province|region|division|county/i, "region"],
  [/country/i, "country"],
];
// Trusted only in a form that also asks for an address: login and contact forms have these too.
const CONTACT_ROLES: [RegExp, Role][] = [
  [/^(first|given) ?name$/i, "givenName"],
  [/^(last|family) ?name$|^surname$/i, "familyName"],
  [/^((full|your|shipping|billing|recipient) ?)?name$/i, "name"],
  [/^((shipping|billing|contact) )?(tele)?phone( ?number)?$|^mobile( ?number)?$|^tel$/i, "tel"],
  [/^((shipping|billing|contact|your) )?e ?mail( address)?$/i, "email"],
];
const CARD_ROLES = new Set<Role>(["ccNumber", "ccName", "ccExp", "ccExpMonth", "ccExpYear", "ccCsc"]);
const ADDRESS_CORE = new Set<Role>(["line1", "line2", "city", "region", "postal", "country"]);

/** What the page calls a field, one name each, in plain words: "shippingState" and "shipping_state" are "shipping State/state". */
const fieldNames = (f: Field) =>
  [f.name, f.id, f.getAttribute("placeholder"), f.getAttribute("aria-label")]
    .map((n) => (n ?? "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_\-.[\]\s]+/g, " ").replace(/[*:]/g, "").trim())
    .filter(Boolean);
const labelText = (f: Field) => {
  const l = f.labels?.[0];
  // Only the label's own words: a label around a <select> also contains its options.
  const text = l ? [...l.childNodes].filter((n) => !(n instanceof HTMLSelectElement)).map((n) => n.textContent).join(" ") : "";
  return text.replace(/[*:]/g, "").replace(/\s+/g, " ").trim();
};
const contactRole = (f: Field) => (f.type === "password" ? null : roleIn(CONTACT_ROLES, [...fieldNames(f), labelText(f)]));
const roleIn = (roles: [RegExp, Role][], names: string[]) => roles.find(([re]) => names.some((n) => re.test(n)))?.[1] ?? null;

function roleOf(f: Field): Role | null {
  if (f instanceof HTMLInputElement && (f.type === "password" || f.type === "hidden")) return null;
  const tokens = (f.getAttribute("autocomplete") ?? "").toLowerCase().split(/\s+/);
  for (const t of tokens.reverse()) if (AUTOCOMPLETE_ROLES[t]) return AUTOCOMPLETE_ROLES[t];
  const role = roleIn(NAME_ROLES, fieldNames(f));
  if (role) return role;
  // The visible label counts for addresses only: "Security code" is as often a 2FA code as a card's.
  const label = labelText(f);
  const byLabel = label.length <= 40 ? roleIn(NAME_ROLES, [label]) : null;
  return byLabel && ADDRESS_CORE.has(byLabel) ? byLabel : null;
}

/** What a focused field asks for: a card, an address, or neither. */
function itemKindFor(f: Field): "card" | "address" | null {
  // With a password in the form it's a sign-up: its email field is for the login.
  const role = roleOf(f) ?? (passwordIn(scopeOf(f)) ? null : contactRole(f));
  if (!role) return null;
  if (CARD_ROLES.has(role)) return "card";
  if (ADDRESS_CORE.has(role)) return "address";
  // Name/phone/email count as address fields only in a form that also asks for an address.
  const scope = scopeOf(f);
  const others = [...scope.querySelectorAll<Field>("input, select")].map(roleOf);
  return others.some((r) => r && ADDRESS_CORE.has(r)) ? "address" : null;
}

function setSelect(sel: HTMLSelectElement, wanted: string[]): void {
  const w = wanted.filter(Boolean).map((v) => v.toLowerCase());
  const opt = [...sel.options].find((o) => w.includes(o.value.toLowerCase()) || w.includes(o.text.trim().toLowerCase()));
  if (!opt) return;
  sel.value = opt.value;
  sel.dispatchEvent(new Event("input", { bubbles: true }));
  sel.dispatchEvent(new Event("change", { bubbles: true }));
}

function setField(f: Field, value: string, selectChoices: string[] = [value]) {
  if (!value) return;
  if (f instanceof HTMLSelectElement) setSelect(f, selectChoices);
  else setValue(f, value);
}

interface CardFill { number: string; holder?: string; expMonth?: string; expYear?: string; cvv?: string }
type AddressFill = Partial<Record<"fullName" | "line1" | "line2" | "city" | "region" | "postalCode" | "country" | "phone" | "email", string>>;

/** Fills only visible fields in the same form: hidden ones are a known trick to harvest card data. */
function fillItemFields(from: Field, data: { card?: CardFill; address?: AddressFill }) {
  const fields = [...scopeOf(from).querySelectorAll<Field>("input, select")].filter((f) => visible(f) && !f.disabled);
  const c = data.card;
  const a = data.address;
  for (const f of fields) {
    const role = roleOf(f) ?? (a ? contactRole(f) : null);
    if (c && role && CARD_ROLES.has(role)) {
      const mm = (c.expMonth ?? "").padStart(2, "0");
      const yyyy = c.expYear ?? "";
      if (role === "ccNumber") setField(f, c.number);
      else if (role === "ccName") setField(f, c.holder ?? "");
      else if (role === "ccCsc") setField(f, c.cvv ?? "");
      else if (role === "ccExpMonth") setField(f, mm, [mm, String(Number(mm))]);
      else if (role === "ccExpYear") {
        const short = f instanceof HTMLInputElement && (f.maxLength === 2 || /^yy$/i.test(f.placeholder));
        setField(f, short ? yyyy.slice(-2) : yyyy, [yyyy, yyyy.slice(-2)]);
      } else if (role === "ccExp" && mm && yyyy) {
        const long = f instanceof HTMLInputElement && /yyyy/i.test(f.placeholder);
        setField(f, `${mm}/${long ? yyyy : yyyy.slice(-2)}`);
      }
    }
    if (a && role && !CARD_ROLES.has(role)) {
      const [first, ...rest] = (a.fullName ?? "").split(" ");
      const value: Partial<Record<Role, string | undefined>> = {
        name: a.fullName, givenName: first, familyName: rest.join(" "), line1: a.line1, line2: a.line2, city: a.city,
        region: a.region, postal: a.postalCode, country: a.country, tel: a.phone, email: a.email,
      };
      setField(f, value[role] ?? "");
    }
  }
}

async function showItemDrop(field: HTMLInputElement, kind: "card" | "address") {
  const res = await send<{ locked?: boolean; insecure?: boolean; items?: { id: string; label: string; sub: string }[] }>({
    type: "itemsFor",
    kind,
  }).catch(() => null);
  if (!res || document.activeElement !== field) return;
  drop.replaceChildren();
  if (res.locked) drop.append(el("div", "note", "Vaultly is locked. Click the Vaultly icon in the toolbar to unlock."));
  else if (res.insecure) drop.append(el("div", "note", "Vaultly only fills cards on secure (https) pages."));
  else if (res.items?.length) {
    for (const item of res.items) {
      const row = el("button", "row");
      row.append(el("b", "", item.label), el("span", "", item.sub));
      row.addEventListener("pointerdown", (e) => e.preventDefault()); // keep focus in the field
      row.addEventListener("click", async () => {
        hideDrop();
        const data = await send<{ card?: CardFill; address?: AddressFill }>({ type: "fillItem", id: item.id }).catch(() => null);
        if (data) fillItemFields(field, data);
      });
      drop.append(row);
    }
  } else return hideDrop();
  placeDrop(field);
}

// ---- fill dropdown ----
let anchor: HTMLInputElement | null = null;
const hideDrop = () => {
  drop.hidden = true;
  anchor = null;
};

/** The box the user sees as the field: often a bordered wrapper around a borderless input. */
function fieldBox(field: HTMLInputElement): DOMRect {
  const r = field.getBoundingClientRect();
  const bordered = (e: Element) => parseFloat(getComputedStyle(e).borderBottomWidth) > 0;
  let e: Element | null = field;
  for (let i = 0; i < 4 && e; i++, e = e.parentElement) {
    const box = e.getBoundingClientRect();
    if (box.height > r.height + 40) break; // a form or card, not the field
    if (bordered(e)) return box;
  }
  return r;
}

function placeDrop(field: HTMLInputElement) {
  const r = fieldBox(field);
  Object.assign(drop.style, {
    top: `${r.bottom}px`,
    left: `${r.left}px`,
    width: `${r.width < 120 ? 220 : r.width}px`, // one-digit code boxes are too narrow to match
  });
  mount();
  drop.hidden = false;
  anchor = field;
}

// What the user has typed since the suggestions were asked for. Only real key
// presses count: a page could otherwise try letters and watch the box to guess a saved login.
let typed = "";

/** Leaves the logins that start with what was typed. Protected ones stay: which login they are isn't known here. */
function filterDrop() {
  const rows = [...drop.children] as HTMLElement[];
  for (const row of rows) row.hidden = row.dataset.login !== undefined && !row.dataset.login.startsWith(typed);
  drop.hidden = rows.every((row) => row.hidden);
}

document.addEventListener(
  "input",
  (e) => {
    if (!e.isTrusted || !(e.target instanceof HTMLInputElement) || isPassword(e.target)) return;
    typed = e.target.value.trim().toLowerCase();
    if (e.target === anchor) filterDrop();
  },
  true,
);

interface Item {
  id: string;
  platform: string;
  login: string;
  protected: boolean;
  hasCode?: boolean;
}

// ---- 2FA code fields ----
// Loose on purpose: the dropdown only appears if this site has a login with a 2FA key.
const CODE_HINT = /one.?time|otp|2fa|mfa|two.?factor|verif|auth.{0,12}code|security.?code|\bcode\b|token/i;
const NOT_CODE = /promo|coupon|voucher|gift|zip|postal|country|referr?al/i;
const isCodeField = (f: HTMLInputElement) => {
  if (!["text", "tel", "number", ""].includes(f.type)) return false;
  if (/one-time-code/i.test(f.autocomplete)) return true;
  if (f.maxLength === 1) {
    // A row of one-digit boxes, often unnamed.
    const n = [...scopeOf(f).querySelectorAll<HTMLInputElement>("input")].filter((i) => i.maxLength === 1 && visible(i)).length;
    return n >= 4 && n <= 8;
  }
  const label = `${f.name} ${f.id} ${f.placeholder} ${f.getAttribute("aria-label") ?? ""}`;
  return CODE_HINT.test(label) && !NOT_CODE.test(label);
};

async function showCodeDrop(field: HTMLInputElement) {
  const res = await send<{ items?: Item[] }>({ type: "matches" }).catch(() => null);
  // Locked or no keys: say nothing, since most code fields are SMS or email codes.
  const items = res?.items?.filter((i) => i.hasCode && !i.protected) ?? [];
  if (!items.length || document.activeElement !== field) return hideDrop();
  drop.replaceChildren();
  for (const item of items) {
    const row = el("button", "row");
    row.append(el("b", "", "🔢 Fill 2FA code"), el("span", "", item.login || item.platform));
    row.addEventListener("pointerdown", (e) => e.preventDefault()); // keep focus in the field
    row.addEventListener("click", async () => {
      hideDrop();
      const r = await send<{ code: string }>({ type: "fillCode", id: item.id }).catch(() => null);
      if (r) putCode(field, r.code);
    });
    drop.append(row);
  }
  placeDrop(field);
}

/** One box, or a row of one-digit boxes (a digit each). */
function putCode(field: HTMLInputElement, code: string) {
  if (field.maxLength !== 1) return setValue(field, code);
  const boxes = [...scopeOf(field).querySelectorAll<HTMLInputElement>("input")].filter(
    (i) => i.maxLength === 1 && visible(i) && !i.disabled,
  );
  const start = boxes.indexOf(field);
  [...code].forEach((digit, n) => boxes[start + n] && setValue(boxes[start + n], digit));
}

async function showDrop(field: HTMLInputElement) {
  const res = await send<{ locked?: boolean; items?: Item[] }>({ type: "matches" }).catch(() => null);
  const offerStrong = isPassword(field) && isNewPassword(field);
  if ((!res && !offerStrong) || document.activeElement !== field) return;
  drop.replaceChildren();
  if (offerStrong) {
    const row = el("button", "row");
    row.append(el("b", "", "🔑 Use a strong password"), el("span", "", "20 random characters, saved to Vaultly"));
    row.addEventListener("pointerdown", (e) => e.preventDefault()); // keep focus in the field
    row.addEventListener("click", () => useStrongPassword(field));
    drop.append(row);
    if (!res?.items?.length) return placeDrop(field); // a sign-up page: no "locked" nag
  }
  if (!res) return placeDrop(field);
  if (res.locked) {
    drop.append(el("div", "note", "Vaultly is locked. Click the Vaultly icon in the toolbar to unlock."));
  } else if (res.items?.length) {
    for (const item of res.items) {
      const row = el("button", "row");
      // Fixed dots: the page never learns the password, not even its length.
      row.append(
        el("b", "", item.protected ? "🔒 Protected login" : item.login || "No username"),
        el("span", item.protected ? "" : "dots", item.protected ? "PIN required" : "••••••••••"),
      );
      row.title = item.platform;
      if (!item.protected && !isPassword(field)) row.dataset.login = item.login.toLowerCase();
      row.addEventListener("pointerdown", (e) => e.preventDefault()); // keep focus in the field
      row.addEventListener("click", () => (item.protected ? askProtected(field, item.id) : fill(field, item.id)));
      drop.append(row);
    }
  } else if (!offerStrong) return hideDrop();
  placeDrop(field);
  filterDrop(); // the user may have typed while the logins were being fetched
}

/**
 * Fills the new-password fields (password and confirm) with one generated
 * password. It's made here, never shown on the page, and handed to Vaultly at
 * once as a pending save, so it isn't lost if the sign-up button isn't spotted.
 */
function useStrongPassword(field: HTMLInputElement) {
  const password = generatePassword((n) => crypto.getRandomValues(new Uint8Array(n)), 20);
  const scope = scopeOf(field);
  const targets = visiblePasswords(scope).filter((p) => p === field || isNewPassword(p));
  for (const p of targets) setValue(p, password);
  const login = identifierFor(targets[0] ?? field, scope)?.value.trim() ?? "";
  const current = typedPasswords(scope)?.current;
  send({ type: "offerSave", login, password, current, generated: true }).catch(() => {});
  drop.replaceChildren(
    el("div", "note", "Strong password filled in. Vaultly will offer to save it after you sign up."),
  );
  setTimeout(hideDrop, 4000);
}

/** The login and password fields that go with the field the user picked. */
function fieldsFor(field: HTMLInputElement) {
  const scope = scopeOf(field);
  const onPassword = isPassword(field);
  const pw = onPassword ? field : passwordIn(scope);
  const idField = onPassword ? identifierFor(pw, scope) : field;
  const kind = idField?.type === "email" ? "email" : idField?.type === "tel" ? "phone" : null;
  return { pw, idField, kind };
}

function put(field: HTMLInputElement, login: string, password: string) {
  const { pw, idField } = fieldsFor(field);
  if (idField && login) setValue(idField, login);
  if (pw) setValue(pw, password);
}

async function fill(field: HTMLInputElement, id: string) {
  hideDrop();
  const res = await send<{ login: string; password: string }>({ type: "fill", id, kind: fieldsFor(field).kind }).catch(
    () => null,
  );
  if (res) put(field, res.login, res.password);
}

// Protected login: the PIN is typed in Vaultly's popup; the background sends the
// login back to this page only after the PIN is right.
let protectedField: HTMLInputElement | null = null;

async function askProtected(field: HTMLInputElement, id: string) {
  protectedField = field;
  const res = await send<{ opened: boolean }>({ type: "askProtectedFill", id, kind: fieldsFor(field).kind }).catch(
    () => null,
  );
  drop.replaceChildren(
    el(
      "div",
      "note",
      res?.opened
        ? "Enter the PIN in the Vaultly popup."
        : "Click the Vaultly icon in the toolbar and enter the PIN to fill this login.",
    ),
  );
  setTimeout(hideDrop, 5000);
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (sender.id !== chrome.runtime.id || msg?.type !== "vaultlyFill" || !protectedField) return;
  put(protectedField, msg.login, msg.password);
  protectedField = null;
});

function maybeShow(f: EventTarget | null) {
  if (!(f instanceof HTMLInputElement) || f === anchor) return;
  typed = ""; // a field that is already filled in still shows every login
  if (isPassword(f)) {
    void checkFakeSite();
    return void showDrop(f);
  }
  const itemKind = itemKindFor(f);
  if (itemKind) return void showItemDrop(f, itemKind);
  if (isCodeField(f)) return void showCodeDrop(f);
  if (!ID_TYPES.includes(f.type)) return;
  // A username field: the one before a password field, or (two-step logins) one named like a login.
  const pw = passwordIn(scopeOf(f));
  if (pw ? identifierFor(pw, scopeOf(f)) === f : looksLikeLogin(f)) showDrop(f);
}
document.addEventListener("focusin", (e) => maybeShow(e.target), true);
// Clicking a field that already has focus (pages often autofocus the email box) fires no focusin.
document.addEventListener("click", (e) => maybeShow(e.target), true);
maybeShow(document.activeElement);
document.addEventListener("focusout", (e) => e.target === anchor && hideDrop(), true);
document.addEventListener("keydown", (e) => e.key === "Escape" && hideDrop(), true);
addEventListener("scroll", () => anchor && !drop.hidden && placeDrop(anchor), true);
addEventListener("resize", hideDrop);

// ---- fake-site warning (once per page, only where a password can be typed) ----
let fakeChecked = false;

async function checkFakeSite() {
  if (fakeChecked || window !== window.top) return;
  fakeChecked = true;
  const r = await send<{ lookalike?: string; site?: string }>({ type: "phishCheck" }).catch(() => null);
  if (r?.lookalike) showWarning(r.site ?? location.hostname, r.lookalike, false);
}

/** Shown in full words: on a lookalike address, the address bar itself may not look wrong. */
function showWarning(site: string, real: string, typed: boolean) {
  const text = el("p", "");
  text.append(
    el("b", "", typed ? "You may have just given your password to a fake site" : "This may be a fake site"),
    typed
      ? `${site} only looks like ${real}. Change your ${real} password now, from the real site.`
      : `You're on ${site}, which looks like ${real}. Check the address before you type a password. Vaultly won't fill your ${real} login here.`,
  );
  const x = el("button", "x", "×");
  x.setAttribute("aria-label", "Close");
  const go = el("button", typed ? "btn danger" : "btn primary", typed ? `Change it on ${real}` : `Go to ${real}`);
  const trust = el("button", "btn quiet", "I trust this site");
  const close = () => (warn.hidden = true);
  x.onclick = close;
  go.onclick = () => {
    // The real site's standard change-password address (sites without it send you to their home page).
    if (typed) window.open(`https://${real}/.well-known/change-password`, "_blank", "noopener");
    else location.href = `https://${real}/`;
  };
  trust.onclick = () => {
    send({ type: "trustSite" }).catch(() => {});
    close();
  };
  const head = el("div", "head");
  head.append(text, x);
  const actions = el("div", "actions");
  actions.append(go);
  if (!typed) actions.append(trust);
  warn.replaceChildren(head, actions);
  warn.setAttribute("role", "alert");
  mount();
  warn.hidden = false;
}

// ---- offer to save after a login ----
let lastOffered = "";

function capture(from: Element) {
  // A button that isn't in the password's form (or is in an empty one of its own) still sends it.
  const own = scopeOf(from);
  const scope = passwordsIn(own).length > 0 || from instanceof HTMLFormElement ? own : document;
  const pw = passwordsIn(scope).find((p) => p.value);
  if (!pw) return;
  const typed = typedPasswords(scope);
  if (!typed) return;
  const login = identifierFor(pw, scope)?.value.trim() ?? "";
  const key = [login, typed.password, typed.current].join("\n");
  if (lastOffered === key) return;
  lastOffered = key;
  // If the page doesn't navigate (single-page apps), show the bar here; if it
  // does, the next page asks for the pending save on load.
  send<{ lookalike?: string; phished?: boolean }>({ type: "offerSave", login, ...typed })
    .then((r) => {
      if (r?.lookalike) return void (r.phished && showWarning(location.hostname, r.lookalike, true));
      setTimeout(() => {
        bar.hidden = true; // one still open from an earlier try asks about the old password
        void showSaveBar();
      }, 1500);
    })
    .catch(() => {});
}

let lastAddress = "";

/** Offers to save a typed address. Card and password fields are never read. */
function captureAddress(from: Element) {
  const scope = scopeOf(from);
  const typed: Partial<Record<Role, string>> = {};
  let streets = 0;
  for (const f of scope.querySelectorAll<Field>("input, select")) {
    if (!visible(f) || f.disabled) continue;
    const role = roleOf(f) ?? contactRole(f);
    if (!role || CARD_ROLES.has(role)) continue;
    if (role === "line1" && ++streets > 1) break; // a second address (billing) starts here: don't mix the two
    // A list's text ("Illinois") says more than its value ("IL"); no value means nothing was chosen.
    const value = f instanceof HTMLSelectElement ? f.value && (f.selectedOptions[0]?.text ?? "") : f.value;
    typed[role] ||= value.trim();
  }
  if (!typed.line1 || !(typed.city || typed.postal)) return;
  const address: AddressFill = {
    fullName: typed.name || [typed.givenName, typed.familyName].filter(Boolean).join(" "),
    line1: typed.line1, line2: typed.line2, city: typed.city, region: typed.region,
    postalCode: typed.postal, country: typed.country, phone: typed.tel, email: typed.email,
  };
  const key = JSON.stringify(address);
  if (lastAddress === key) return;
  lastAddress = key;
  send({ type: "offerAddress", address })
    .then(() => setTimeout(showSaveBar, 1500))
    .catch(() => {});
}

const ADDRESS_SUBMIT_TEXT = /place.?order|\bpay\b|\bship|deliver|check\s?out|use this/i;
const SUBMIT_TEXT = /log\s?in|sign\s?in|sign\s?up|register|create|join|continue|next|submit|verify|save|change|update|reset|confirm|done|proceed|apply|finish|\b(set|ok|go|send)\b/i;

/** The button a click landed on. Some sites use a link that goes nowhere, or plain text with a hand cursor. */
function buttonAt(target: Element | null): Element | null {
  const b = target?.closest?.("button, input[type=submit], input[type=button], input[type=image], [role=button], a, label");
  if (b) return b.matches("label") || (b.matches("a[href]") && !/^(#|javascript:)/i.test(b.getAttribute("href")!)) ? null : b;
  const isText = target && !target.matches("input, select, textarea") && (target.textContent ?? "").trim().length <= 30;
  return isText && getComputedStyle(target).cursor === "pointer" ? target : null;
}

document.addEventListener(
  "submit",
  (e) => {
    if (!(e.target instanceof Element)) return;
    capture(e.target);
    captureAddress(e.target);
  },
  true,
);
document.addEventListener(
  "click",
  (e) => {
    const b = buttonAt(e.target as Element | null);
    if (!b) return;
    const label = b.textContent || (b as HTMLInputElement).value || "";
    const isSubmit = (b as HTMLButtonElement).type === "submit" || SUBMIT_TEXT.test(label);
    if (isSubmit && (SUBMIT_TEXT.test(label) || passwordsIn(scopeOf(b)).length > 0)) capture(b);
    // A form the browser will refuse to send isn't finished yet.
    const form = scopeOf(b);
    const unfinished = form instanceof HTMLFormElement && !form.noValidate && form.matches(":invalid");
    if ((isSubmit || ADDRESS_SUBMIT_TEXT.test(label)) && !unfinished) captureAddress(b);
  },
  true,
);
document.addEventListener(
  "keydown",
  (e) => e.key === "Enter" && e.target instanceof HTMLInputElement && capture(e.target),
  true,
);

// The bar closes by itself, as "Not now", after this long without the mouse or focus on it.
const BAR_SECONDS = 8;
let secondsLeft = 0;
let barTimer = 0;

interface Choice { id: string; platform: string; login: string }

async function showSaveBar() {
  if (!bar.hidden) return;
  const p = await send<{ has: boolean; platform?: string; login?: string; update?: boolean; keepOpen?: boolean; choices?: Choice[]; address?: string }>({
    type: "pendingSave",
  }).catch(() => null);
  if (!p?.has) return;
  const isAddress = p.address !== undefined;
  const choices = p.choices ?? [];
  const text = el(
    "p",
    "",
    isAddress
      ? "Save this address to Vaultly?"
      : p.update
        ? `Update the password for ${p.login} on ${p.platform}?`
        : choices.length > 0
          ? `New password for ${p.platform}. Which login is it for?`
          : `Save ${p.login || "this login"} for ${p.platform} to Vaultly?`,
  );
  if (isAddress) text.append(el("span", "sub", p.address));
  const x = el("button", "x", "×");
  x.setAttribute("aria-label", "Close");
  const save = el("button", "btn primary", p.update ? "Update" : "Save");
  const later = el("button", "btn", "Not now");
  const never = el("button", "btn quiet", "Never for this site");

  let closing = false;
  const close = () => {
    if (closing) return;
    closing = true;
    clearInterval(barTimer);
    bar.classList.add("leaving");
    setTimeout(() => {
      bar.hidden = true;
      bar.classList.remove("leaving");
      void showSaveBar(); // one form can have both a login and an address
    }, 250);
  };
  const dismiss = (type: "dismissSave" | "neverSave" | "dismissAddress") => () => {
    send({ type }).catch(() => {});
    close();
  };
  x.onclick = later.onclick = dismiss(isAddress ? "dismissAddress" : "dismissSave");
  never.onclick = dismiss("neverSave");

  /** id: the login the user chose, or "new"; only when there was a choice. */
  const confirm = async (id?: string) => {
    clearInterval(barTimer); // answered: what follows (unlock, PIN) can take longer
    save.disabled = true;
    const r = await send<{ saved?: boolean; locked?: boolean; updated?: boolean; ask?: boolean; needsPin?: boolean; opened?: boolean }>({
      type: isAddress ? "confirmAddress" : "confirmSave",
      id,
    }).catch(() => null);
    save.disabled = false;
    if (r?.locked) {
      text.textContent = "Vaultly is locked. Unlock it from the toolbar icon, then press the button again.";
      return;
    }
    if (r?.ask) {
      bar.hidden = true;
      return void showSaveBar(); // unlocked now, so it can say which logins there are
    }
    if (r?.needsPin) {
      const where = r.opened ? "Enter its PIN in the Vaultly popup" : "Click the Vaultly icon in the toolbar and enter its PIN";
      bar.replaceChildren(el("div", "done", `${where} to update this login.`));
      return void setTimeout(close, 5000);
    }
    if (!r?.saved) {
      text.textContent = "Couldn't save. Try again from the Vaultly popup.";
      return;
    }
    const done = el("div", "done");
    done.append(checkmark(), r.updated ? "Password updated in Vaultly" : isAddress ? "Address saved to Vaultly" : "Saved to Vaultly");
    bar.replaceChildren(done);
    setTimeout(close, 1800);
  };

  save.onclick = () => confirm();

  const head = el("div", "head");
  head.append(text, x);
  const actions = el("div", "actions");
  if (choices.length > 0) {
    const list = el("div", "choices");
    for (const c of [...choices, { id: "new", platform: "Save as a new login", login: p.login || "" }]) {
      const row = el("button", "row");
      row.append(el("b", "", c.platform), el("span", "", c.login));
      row.onclick = () => confirm(c.id);
      list.append(row);
    }
    head.append(list);
  } else actions.append(save);
  actions.append(later);
  // "Never" would also stop this site's logins from being offered, so it's only on the login question.
  if (!isAddress) actions.append(never);
  bar.replaceChildren(head, actions);
  mount();
  bar.hidden = false;

  clearInterval(barTimer);
  if (p.keepOpen) return;
  secondsLeft = BAR_SECONDS;
  barTimer = window.setInterval(() => {
    if (document.hidden || bar.matches(":hover, :focus-within")) secondsLeft = BAR_SECONDS;
    else if (--secondsLeft <= 0) later.click();
  }, 1000);
}

/** An animated tick (SVG built without innerHTML; see the Trusted Types note above). */
function checkmark() {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "20");
  svg.setAttribute("height", "20");
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", "M5 12.5l4.5 4.5L19 7.5");
  svg.append(path);
  const circle = el("div", "check");
  circle.append(svg);
  return circle;
}

showSaveBar();
// Again a moment later: a page that loads very fast asks before the offer is stored.
setTimeout(showSaveBar, 1500);
if (passwordIn(document)) void checkFakeSite();
