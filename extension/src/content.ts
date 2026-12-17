import { generatePassword } from "../../utils/password.ts";
import { send } from "./send.ts";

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
  /* Light by default; dark when the system/browser theme is dark (not the site's own theme). */
  .box { --surface: #fff; --text: #111; --sub: #555; --line: #111; --accent: #00E5A0; --on-accent: #111; --soft: #eee; --error: #d93838;
    position: fixed; z-index: 2147483647; font: 14px system-ui, sans-serif; color: var(--text); color-scheme: light;
    background: var(--surface); border: 2px solid var(--line); border-radius: 10px; box-shadow: 4px 4px 0 var(--line); overflow: hidden; }
  @media (prefers-color-scheme: dark) {
    .box { --surface: #272727; --text: #F3EEE4; --sub: #A39E94; --line: #F3EEE4; --on-accent: #00140D; --soft: #3a3a3a; --error: #FF6B5E;
      color-scheme: dark; }
  }
  .row { display: block; width: 100%; padding: 6px 10px; border: 0; background: none; text-align: left;
    cursor: pointer; font: inherit; color: inherit; }
  /* Rows are 42px (6+16+14+6), so 210px shows 5 and the rest scroll. */
  .drop { font-size: 13px; border-radius: 8px; box-shadow: 3px 3px 0 var(--line);
    max-height: 210px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
  .drop .row b { font-size: 13px; line-height: 16px; font-weight: 700; }
  .drop .row span { font-size: 11px; line-height: 14px; }
  .drop .row b, .drop .row span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .drop .note { padding: 8px 10px; font-size: 12px; }
  .row:hover, .row:focus { background: var(--accent); color: var(--on-accent); outline: none; }
  .row:hover span, .row:focus span { color: inherit; }
  .dots { letter-spacing: 1px; }
  .row b { display: block; font-weight: 800; }
  .row span, .note { color: var(--sub); font-size: 12px; }
  .note { padding: 10px 12px; }
  .bar { top: 16px; right: 16px; width: 340px; padding: 14px; animation: slide-in .25s ease-out; }
  .bar.leaving { animation: slide-out .25s ease-in forwards; }
  .warn { left: calc(50% - 190px); right: auto; width: 380px; border-color: var(--error); box-shadow: 4px 4px 0 var(--error); }
  .warn .head p { font-weight: 600; }
  .warn .head p b { display: block; color: var(--error); font-weight: 900; margin-bottom: 4px; }
  .btn.danger { background: var(--error); border-color: var(--error); color: #fff; }
  .head { display: flex; align-items: flex-start; gap: 8px; margin-bottom: 12px; }
  .head p { flex: 1; margin: 0; font-weight: 700; }
  .x { flex: none; width: 26px; height: 26px; margin: -4px -4px 0 0; border: 0; border-radius: 6px; background: none;
    font: 700 18px/1 system-ui; color: var(--sub); cursor: pointer; }
  .x:hover, .x:focus-visible { background: var(--soft); color: var(--text); outline: none; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .btn { padding: 7px 12px; border: 2px solid var(--line); border-radius: 8px; font: 800 13px system-ui;
    background: var(--surface); color: var(--text); cursor: pointer; }
  .btn:active { transform: translate(1px, 1px); }
  .btn.primary { background: var(--accent); color: var(--on-accent); }
  .btn.quiet { border-color: transparent; color: var(--sub); padding-inline: 6px; }
  .done { display: flex; align-items: center; gap: 12px; font-weight: 800; }
  .check { flex: none; width: 34px; height: 34px; border-radius: 50%; background: var(--accent); border: 2px solid var(--line);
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
const mount = () => host.isConnected || document.documentElement.append(host);

// ---- finding login fields ----
const isPassword = (e: unknown): boolean =>
  e instanceof HTMLInputElement && e.type === "password";
const visible = (e: HTMLElement) => e.getClientRects().length > 0;
const scopeOf = (e: Element): ParentNode => (e as HTMLInputElement).form ?? e.closest("form") ?? document;
const passwordIn = (scope: ParentNode) =>
  [...scope.querySelectorAll<HTMLInputElement>("input[type=password]")].find(visible) ?? null;
const ID_TYPES = ["text", "email", "tel"];
const looksLikeLogin = (i: HTMLInputElement) =>
  /user|email|login|phone|mobile|account|identifier/i.test(`${i.autocomplete} ${i.name} ${i.id}`);

const visiblePasswords = (scope: ParentNode) =>
  [...scope.querySelectorAll<HTMLInputElement>("input[type=password]")].filter(visible);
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

/** The username/email/phone field that goes with a password field: the last visible one before it. */
function identifierFor(pw: HTMLInputElement | null, scope: ParentNode) {
  const fields = [...scope.querySelectorAll<HTMLInputElement>("input")].filter(
    (i) => ID_TYPES.includes(i.type) && visible(i),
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
  [/street|address.?(line)?.?1|^address$|addr1/i, "line1"],
  [/city|town|locality/i, "city"],
  [/zip|postal|postcode/i, "postal"],
  [/\bstate\b|province|region|division|county/i, "region"],
  [/country/i, "country"],
];
const CARD_ROLES = new Set<Role>(["ccNumber", "ccName", "ccExp", "ccExpMonth", "ccExpYear", "ccCsc"]);
const ADDRESS_CORE = new Set<Role>(["line1", "line2", "city", "region", "postal", "country"]);

function roleOf(f: Field): Role | null {
  if (f instanceof HTMLInputElement && (f.type === "password" || f.type === "hidden")) return null;
  const tokens = (f.getAttribute("autocomplete") ?? "").toLowerCase().split(/\s+/);
  for (const t of tokens.reverse()) if (AUTOCOMPLETE_ROLES[t]) return AUTOCOMPLETE_ROLES[t];
  const label = `${f.name} ${f.id} ${f.getAttribute("placeholder") ?? ""} ${f.getAttribute("aria-label") ?? ""}`;
  return NAME_ROLES.find(([re]) => re.test(label))?.[1] ?? null;
}

/** What a focused field asks for: a card, an address, or neither. */
function itemKindFor(f: Field): "card" | "address" | null {
  const role = roleOf(f);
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
    const role = roleOf(f);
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

function placeDrop(field: HTMLInputElement) {
  const r = field.getBoundingClientRect();
  Object.assign(drop.style, {
    top: `${r.bottom + 4}px`,
    left: `${r.left}px`,
    width: `${Math.max(r.width, 220)}px`,
  });
  mount();
  drop.hidden = false;
  anchor = field;
}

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
      row.addEventListener("pointerdown", (e) => e.preventDefault()); // keep focus in the field
      row.addEventListener("click", () => (item.protected ? askProtected(field, item.id) : fill(field, item.id)));
      drop.append(row);
    }
  } else if (!offerStrong) return hideDrop();
  placeDrop(field);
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
  lastOffered = login + "\n" + password;
  send({ type: "offerSave", login, password, generated: true }).catch(() => {});
  drop.replaceChildren(
    el("div", "note", "Strong password filled in. Vaultly will offer to save it after you sign up."),
  );
  setTimeout(hideDrop, 4000);
}

/** The login and password fields that go with the field the user picked. */
function fieldsFor(field: HTMLInputElement) {
  const scope = scopeOf(field);
  const onPassword = field.type === "password";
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
addEventListener("scroll", () => anchor && placeDrop(anchor), true);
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
  const scope = scopeOf(from);
  const pw = [...scope.querySelectorAll<HTMLInputElement>("input[type=password]")].find((p) => p.value);
  if (!pw) return;
  const login = identifierFor(pw, scope)?.value.trim() ?? "";
  if (lastOffered === login + "\n" + pw.value) return;
  lastOffered = login + "\n" + pw.value;
  // If the page doesn't navigate (single-page apps), show the bar here; if it
  // does, the next page asks for the pending save on load.
  send<{ lookalike?: string; phished?: boolean }>({ type: "offerSave", login, password: pw.value })
    .then((r) => {
      if (r?.lookalike) return void (r.phished && showWarning(location.hostname, r.lookalike, true));
      setTimeout(showSaveBar, 1500);
    })
    .catch(() => {});
}

const SUBMIT_TEXT = /log\s?in|sign\s?in|sign\s?up|register|create|join|continue|next|submit|verify|save/i;
document.addEventListener("submit", (e) => e.target instanceof Element && capture(e.target), true);
document.addEventListener(
  "click",
  (e) => {
    const b = (e.target as Element | null)?.closest?.("button, input[type=submit], [role=button]");
    if (!b) return;
    const isSubmit =
      (b as HTMLButtonElement).type === "submit" || SUBMIT_TEXT.test(b.textContent || (b as HTMLInputElement).value || "");
    if (isSubmit) capture(b);
  },
  true,
);
document.addEventListener(
  "keydown",
  (e) => e.key === "Enter" && e.target instanceof HTMLInputElement && capture(e.target),
  true,
);

async function showSaveBar() {
  if (!bar.hidden) return;
  const p = await send<{ has: boolean; platform?: string; login?: string }>({ type: "pendingSave" }).catch(() => null);
  if (!p?.has) return;
  const text = el("p", "", `Save ${p.login || "this login"} for ${p.platform} to Vaultly?`);
  const x = el("button", "x", "×");
  x.setAttribute("aria-label", "Close");
  const save = el("button", "btn primary", "Save");
  const later = el("button", "btn", "Not now");
  const never = el("button", "btn quiet", "Never for this site");

  let closing = false;
  const close = () => {
    if (closing) return;
    closing = true;
    bar.classList.add("leaving");
    setTimeout(() => {
      bar.hidden = true;
      bar.classList.remove("leaving");
    }, 250);
  };
  const dismiss = (type: "dismissSave" | "neverSave") => () => {
    send({ type }).catch(() => {});
    close();
  };
  x.onclick = later.onclick = dismiss("dismissSave");
  never.onclick = dismiss("neverSave");

  save.onclick = async () => {
    save.disabled = true;
    const r = await send<{ saved?: boolean; locked?: boolean; updated?: boolean }>({ type: "confirmSave" }).catch(() => null);
    save.disabled = false;
    if (r?.locked) {
      text.textContent = "Vaultly is locked. Unlock it from the toolbar icon, then press Save again.";
      return;
    }
    if (!r?.saved) {
      text.textContent = "Couldn't save. Try again from the Vaultly popup.";
      return;
    }
    const done = el("div", "done");
    done.append(checkmark(), r.updated ? "Password updated in Vaultly" : "Saved to Vaultly");
    bar.replaceChildren(done);
    setTimeout(close, 1800);
  };

  const head = el("div", "head");
  head.append(text, x);
  const actions = el("div", "actions");
  actions.append(save, later, never);
  bar.replaceChildren(head, actions);
  mount();
  bar.hidden = false;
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
if (passwordIn(document)) void checkFakeSite();
