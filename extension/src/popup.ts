import { PLATFORM_TARGETS } from "../../constants/platforms.ts";
import { rankForTarget } from "../../utils/autofill-match.ts";
import { deleteFileNote, importSummary } from "../../utils/import-merge.ts";
import {
  CHAR_SETS,
  generateCustomPassword,
  generatePassword,
  keepReplaced,
  MAX_LENGTH,
  MIN_LENGTH,
  passwordStrength,
  STRENGTH_LABELS,
  type CharSet,
  type PasswordOptions,
} from "../../utils/password.ts";
import {
  isValidLimit,
  MAX_WRONG_LIMIT,
} from "../../utils/self-destruct-policy.ts";
import { loginOf, targetOf } from "./entries.ts";
import {
  DEFAULT_LOCK,
  KEEP_WARNING,
  LOCK_OPTIONS,
  lockOption,
} from "./lock.ts";
import { send } from "./send.ts";
import { applyTheme, savedTheme, THEMES, type Theme } from "./theme.ts";
import { makeEntryPin, type Entry } from "./vault.ts";
import type { PasswordChange } from "../../utils/password-history.ts";
import {
  ADDRESS_FIELDS,
  addressText,
  cardBrand,
  formatCardNumber,
  ITEM_KINDS,
  itemSummary,
  KIND_LABELS,
  luhnValid,
  validExpiry,
  type AddressData,
  type ItemKind,
} from "../../utils/vault-items.ts";
import { changePasswordUrl, passwordHealth, passwordSince } from "../../utils/password-health.ts";
import { countInRange, splitHash } from "../../utils/pwned-range.ts";
import { groupCode, parseTotp, totpCode } from "../../utils/totp.ts";
import { backupAge } from "../../utils/recovery-kit.ts";

const app = document.getElementById("app")!;

/** Tiny DOM helper. Text always goes in as textContent, never HTML. */
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {},
  ...kids: (Node | string | null | false)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  const { class: cls, ...rest } = props;
  if (cls) e.className = cls;
  Object.assign(e, rest);
  for (const k of kids) if (k) e.append(k);
  return e;
}

const show = (...nodes: (Node | string)[]) => {
  app.replaceChildren(...nodes);
  app.querySelector<HTMLInputElement>("input:not([type=checkbox])")?.focus();
};
const errorLine = () => h("p", { class: "error" });
const fail = (line: HTMLElement) => (e: unknown) => {
  line.textContent = e instanceof Error ? e.message : String(e);
};
const checkbox = (checked: boolean) =>
  h("input", { type: "checkbox", checked });
const option = (box: HTMLInputElement, title: string, hint: string) =>
  h(
    "label",
    { class: "check" },
    box,
    h("span", {}, title, h("small", {}, hint)),
  );

/** "Lock Vaultly" choice; warns when the pick keeps the key on disk. */
function lockPicker(current: string, onChange?: (value: string) => void) {
  const select = h(
    "select",
    {},
    ...LOCK_OPTIONS.map((o) =>
      h("option", { value: o.value, textContent: o.label }),
    ),
  );
  select.value = current;
  const warn = h("p", { class: "hint" });
  const update = () =>
    (warn.textContent = lockOption(select.value).keepMs ? KEEP_WARNING : "");
  select.onchange = () => {
    update();
    onChange?.(select.value);
  };
  update();
  return { select, el: h("label", {}, "Lock Vaultly", select, warn) };
}

const currentLock = () =>
  send<{ lockAfter: string }>({ type: "getLockAfter" }).then(
    (r) => r.lockAfter,
    () => DEFAULT_LOCK,
  );

/**
 * Themed stand-in for confirm()/prompt(). With `value` it shows a text field and
 * resolves to what was typed; otherwise to "" on OK. null means cancelled.
 */
function ask(
  message: string,
  opts: { ok: string; danger?: boolean; value?: string },
): Promise<string | null> {
  return new Promise((resolve) => {
    const field =
      opts.value === undefined ? null : h("input", { value: opts.value });
    const dialog = h("dialog", { class: "ask" });
    const done = (v: string | null) => {
      dialog.close();
      dialog.remove();
      resolve(v);
    };
    const ok = h("button", {
      class: `btn ${opts.danger ? "danger-fill" : "primary"}`,
      textContent: opts.ok,
      onclick: () => done(field ? field.value.trim() : ""),
    });
    if (field)
      field.onkeydown = (e) => {
        if (e.key === "Enter") ok.click();
      };
    dialog.oncancel = (e) => {
      e.preventDefault(); // Esc: close through done() so the promise settles
      done(null);
    };
    dialog.append(
      h("p", {}, message),
      field ?? "",
      h(
        "div",
        { class: "row" },
        h("button", {
          class: "btn",
          textContent: "Cancel",
          onclick: () => done(null),
        }),
        ok,
      ),
    );
    document.body.append(dialog);
    dialog.showModal();
    (field ?? ok).focus();
  });
}

// 24×24 stroke icons (Lucide, ISC: fonts/LICENSE-Lucide.txt).
const ICONS = {
  add: "M5 12h14M12 5v14",
  settings: "M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0",
  eye: "M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0M9 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0",
  eyeOff: "M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.8 10.8 0 0 1-1.444 2.49M14.084 14.158a3 3 0 0 1-4.242-4.242M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143M2 2l20 20",
  shield: "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
  lock: "M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-7a2 2 0 0 1 2 -2zM7 11V7a5 5 0 0 1 10 0v4",
  lockKeyhole: "M11 16a1 1 0 1 0 2 0a1 1 0 1 0 -2 0M5 10h14a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-8a2 2 0 0 1 2 -2zM7 10V7a5 5 0 0 1 10 0v3",
  key: "M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4zM16 7.5a0.5 0.5 0 1 0 1 0a0.5 0.5 0 1 0 -1 0",
  wallet: "M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4",
  clock: "M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0M12 6v6l4 2",
  search: "m21 21-4.34-4.34M3 11a8 8 0 1 0 16 0a8 8 0 1 0 -16 0",
  chevron: "m6 9 6 6 6-6",
  phone: "M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2v-16a2 2 0 0 1 2 -2zM12 18h.01",
  autofill: "M12 20h-1a2 2 0 0 1-2-2 2 2 0 0 1-2 2H6M13 8h7a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-7M5 16H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h1M6 4h1a2 2 0 0 1 2 2 2 2 0 0 1 2-2h1M9 6v12",
  backup: "M12 13v8M5 16.75A7 7 0 1 1 15.71 9h1.79a4.5 4.5 0 0 1 1.5 8.742M9 16l3-3 3 3",
  download: "M12 15V3M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5",
  trash: "M10 11v6M14 11v6M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",
  dices: "M4 10h8a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2v-8a2 2 0 0 1 2 -2zM17.92 14l3.5-3.5a2.24 2.24 0 0 0 0-3l-5-4.92a2.24 2.24 0 0 0-3 0L10 6M6 18h.01M10 14h.01M15 6h.01M18 9h.01",
};

function svgIcon(d: string) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

/** Square icon button; the label is its tooltip and what screen readers say. */
const iconButton = (d: string, label: string, onclick: () => void) => {
  const b = h(
    "button",
    { class: "btn icon", title: label, onclick },
    svgIcon(d),
  );
  b.setAttribute("aria-label", label);
  return b;
};

/** First letter of a name in a rounded square; blurred along with the name. */
const avatar = (name: string) => {
  const a = h("span", { class: "avatar" }, h("span", { class: "secret" }, (Array.from(name.trim())[0] ?? "?").toUpperCase()));
  a.setAttribute("aria-hidden", "true");
  return a;
};
const protectedNote = (text: string) => h("span", { class: "with-icon" }, svgIcon(ICONS.lockKeyhole), text);
/** A search box with its icon, for the top of a list tile. */
const searchRow = (search: HTMLInputElement) => {
  search.ariaLabel ??= search.placeholder;
  return h("label", { class: "search" }, svgIcon(ICONS.search), search);
};

/** Top of a section's tile: what's in it, and the button that adds to that section. */
const listHead = (start: HTMLElement, label: string, onclick: () => void) =>
  h("div", { class: "list-head" }, start, h("button", { class: "mini add", title: label, ariaLabel: label, onclick }, svgIcon(ICONS.add), "Add"));

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function start() {
  const { hasVault, unlocked } = await send<{
    hasVault: boolean;
    unlocked: boolean;
  }>({ type: "status" });
  if (!hasVault) return setupView();
  if (!unlocked) return unlockView();

  // A protected login was clicked on the page: its PIN is asked here, not on the page.
  const tab = await activeTab();
  const pf = await send<{
    has: boolean;
    platform?: string;
    hasCustomPin?: boolean;
    update?: boolean;
  }>({
    type: "getProtectedFill",
    tabId: tab?.id,
  });
  if (pf.has) {
    const filled = await askSecret(
      pf.update ? `Update password for ${pf.platform}` : `Fill ${pf.platform}`,
      !!pf.hasCustomPin,
      async (secret) =>
        (
          await send<{ ok: boolean }>({
            type: "fillProtected",
            tabId: tab?.id,
            secret,
          })
        ).ok,
    );
    if (filled) return window.close();
  }
  listView();
}

async function setupView() {
  const keep = lockPicker(await currentLock());
  const pw = h("input", {
    type: "password",
    placeholder: "Master password (8+ characters)",
  });
  const again = h("input", { type: "password", placeholder: "Type it again" });
  const err = errorLine();
  const create = h("button", {
    class: "btn primary",
    textContent: "Create vault",
  });
  create.onclick = () => {
    if (pw.value !== again.value)
      return void (err.textContent = "The passwords don't match.");
    send({
      type: "setup",
      password: pw.value,
      lockAfter: keep.select.value,
    }).then(() => listView(), fail(err));
  };
  show(
    h("h1", {}, "Set up Vaultly"),
    h(
      "p",
      { class: "hint" },
      "Your master password encrypts every login in this browser. There is no way to recover it, so pick one you will remember.",
    ),
    pw,
    again,
    keep.el,
    err,
    create,
  );
}

async function unlockView() {
  const keep = lockPicker(await currentLock());
  const pw = h("input", { type: "password", placeholder: "Master password" });
  const err = errorLine();
  const go = h("button", { class: "btn primary", textContent: "Unlock" });
  const unlock = () => {
    go.disabled = true;
    err.textContent = "";
    send({ type: "unlock", password: pw.value, lockAfter: keep.select.value })
      .then(() => start(), fail(err))
      .finally(() => (go.disabled = false));
  };
  go.onclick = unlock;
  // Braces matter: an on* handler that returns false cancels the keypress.
  pw.onkeydown = (e) => {
    if (e.key === "Enter") unlock();
  };
  show(h("h1", {}, "Vaultly is locked"), pw, keep.el, err, go);
}

/**
 * Asks for a login's own PIN or the master password. Resolves true once
 * `verify` accepts it, false on Cancel. Wrong entries are counted by the
 * background (wait between tries, self-destruct) and never say how many are left.
 */
function askSecret(
  title: string,
  hasCustomPin: boolean,
  verify: (secret: string) => Promise<boolean>,
): Promise<boolean> {
  return new Promise((resolve) => {
    const input = h("input", {
      type: "password",
      placeholder: hasCustomPin
        ? "6-digit PIN for this login"
        : "Master password",
      ...(hasCustomPin ? { inputMode: "numeric", maxLength: 6 } : {}),
    });
    const err = errorLine();
    const ok = h("button", { class: "btn primary", textContent: "Continue" });
    const submit = async () => {
      ok.disabled = true;
      err.textContent = "";
      try {
        if (await verify(input.value)) return resolve(true);
        err.textContent = hasCustomPin
          ? "Incorrect PIN."
          : "Wrong master password.";
      } catch (e) {
        fail(err)(e);
      } finally {
        ok.disabled = false;
        input.value = "";
      }
    };
    ok.onclick = submit;
    input.onkeydown = (e) => {
      if (e.key === "Enter") submit();
    };
    show(
      h("h1", {}, title),
      h(
        "p",
        { class: "hint" },
        hasCustomPin
          ? "This login has its own PIN."
          : "Enter your master password to continue.",
      ),
      input,
      err,
      h(
        "div",
        { class: "actions" },
        ok,
        h("button", {
          class: "btn",
          textContent: "Cancel",
          onclick: () => resolve(false),
        }),
      ),
    );
  });
}

const unlockEntry = (e: Entry) =>
  !e.requirePin
    ? Promise.resolve(true)
    : askSecret(
        `${e.platform}: PIN required`,
        !!e.customPin,
        async (secret) =>
          (
            await send<{ ok: boolean }>({
              type: "checkEntry",
              id: e.id,
              secret,
            })
          ).ok,
      );

// Which section and tab the list shows; kept while the popup is open.
type Section = "login" | "wallet" | "codes" | "generator";
let section: Section = "login";
let walletKind: ItemKind = "card";
const TAB_LABELS: Record<ItemKind | "login", string> = { login: "Logins", card: "Cards", address: "Addresses", note: "Notes" };

/** Logins / Wallet (cards, addresses, notes) / Authenticator / Password generator, plus the wallet's own tabs. */
function sectionTabs(everything: Entry[]) {
  const tab = (label: string, selected: boolean, onclick: () => void, icon?: string, name?: string) => {
    const b = h("button", { class: "tab", onclick }, icon ? svgIcon(icon) : "", label);
    b.setAttribute("aria-pressed", String(selected));
    if (name) {
      b.title = name;
      b.setAttribute("aria-label", name);
    }
    return b;
  };
  const go = (s: Section) => () => {
    section = s;
    void listView();
  };
  const count = (n: number) => (n ? ` ${n}` : "");
  const logins = everything.filter((e) => !e.kind);
  const main = h(
    "div",
    { class: "tabs" },
    tab("", section === "login", go("login"), ICONS.key, `Logins${count(logins.length)}`),
    tab("", section === "wallet", go("wallet"), ICONS.wallet, `Wallet${count(everything.length - logins.length)}`),
    tab("", section === "codes", go("codes"), ICONS.clock, `Authenticator${count(logins.filter((e) => e.totp).length)}`),
    tab("", section === "generator", go("generator"), ICONS.dices, "Password generator"),
  );
  if (section !== "wallet") return [main];
  const sub = h(
    "div",
    { class: "tabs subtabs" },
    ...ITEM_KINDS.map((k) =>
      tab(TAB_LABELS[k], k === walletKind, () => {
        walletKind = k;
        void listView();
      }),
    ),
  );
  return [main, sub];
}

async function listView(message = "") {
  const { entries: everything } = await send<{ entries: Entry[] }>({ type: "list" });
  if (section === "codes") return codesView(everything, message);
  if (section === "generator") return generatorView(everything);
  const listKind: ItemKind | "login" = section === "login" ? "login" : walletKind;
  const entries = everything.filter((e) => (e.kind ?? "login") === listKind);
  const tab = await activeTab();
  const url = tab?.url && /^https?:/.test(tab.url) ? tab.url : null;
  // Logins for the open site first.
  const { matches, others } = url
    ? rankForTarget(entries, targetOf(url), PLATFORM_TARGETS)
    : { matches: [] as Entry[], others: entries };
  const sorted = [
    ...matches,
    ...others.sort((a, b) => a.platform.localeCompare(b.platform)),
  ];

  const search = h("input", {
    type: "search",
    placeholder: "Search",
    ariaLabel: `Search ${TAB_LABELS[listKind].toLowerCase()}`,
  });
  const list = h("div", { class: "list" });
  const hero = h("div", { class: "hero" });
  const body = h("div", { class: "stack" });

  // Site names and usernames are blurred until hovered, unless the user turned that off (on by default).
  let showDetails = !!(await chrome.storage.local.get("showDetails"))
    .showDetails;
  const eye = iconButton("", "", () => {
    showDetails = !showDetails;
    void chrome.storage.local.set({ showDetails });
    applyDetails();
  });
  const applyDetails = () => {
    body.classList.toggle("blur", !showDetails);
    const label = showDetails
      ? "Blur sites and usernames until I hover"
      : "Always show sites and usernames";
    eye.title = label;
    eye.setAttribute("aria-label", label);
    eye.setAttribute("aria-pressed", String(!showDetails));
    eye.replaceChildren(svgIcon(showDetails ? ICONS.eye : ICONS.eyeOff));
  };
  applyDetails();
  const status = h("p", { class: "hint", textContent: message });

  // Protected logins ask for their PIN first, then come back to the list.
  const copy = async (e: Entry, label: string, value: string) => {
    if (!(await unlockEntry(e))) return void listView();
    await navigator.clipboard.writeText(value);
    if (e.requirePin) listView(`${label} copied`);
    else status.textContent = `${label} copied`;
  };
  const open = async (e: Entry) =>
    (await unlockEntry(e)) ? (e.kind ? itemView(e, e.kind) : editView(e)) : listView();

  // The open site's first login gets the big tile.
  const top = section === "login" ? matches[0] : undefined;
  if (top) {
    const login = loginOf(top);
    hero.append(
      h(
        "button",
        { class: "hero-main", onclick: () => open(top) },
        h("b", {}, h("span", { class: "secret" }, top.platform)),
        h(
          "span",
          {},
          top.requirePin ? protectedNote("Protected · PIN required") : h("span", { class: "secret" }, login || "No username"),
          ", saved for this site",
          top.noSync ? " · not synced" : "",
        ),
      ),
      h(
        "div",
        { class: "actions" },
        !!login && h("button", { class: "btn paper", textContent: "User", title: "Copy username", onclick: () => copy(top, "Username", login) }),
        h("button", { class: "btn strong", textContent: "Pass", title: "Copy password", onclick: () => copy(top, "Password", top.password) }),
      ),
    );
  }

  const render = () => {
    const q = search.value.trim().toLowerCase();
    hero.hidden = !top || !!q; // while searching, it's an ordinary row
    // Protected logins match by name only, so searching can't reveal their details (as in the app).
    const shown = sorted.filter(
      (e) =>
        (q || e !== top) &&
        (e.requirePin
          ? [e.platform]
          : [e.platform, e.username, e.email, e.phone, e.website]
        ).some((v) => v?.toLowerCase().includes(q)),
    );
    list.replaceChildren(
      ...shown.map((e) => {
        if (e.kind) {
          // Lists show the brand and last 4 digits only; the number is copied, never shown here.
          const copyBtn =
            e.kind === "card" && e.card
              ? h("button", { class: "mini", textContent: "Number", title: "Copy card number", onclick: () => copy(e, "Card number", e.card!.number) })
              : e.kind === "address" && e.address
                ? h("button", { class: "mini", textContent: "Copy", title: "Copy the address", onclick: () => copy(e, "Address", addressText(e.address!)) })
                : null;
          return h(
            "div",
            { class: "entry" },
            avatar(e.platform),
            h(
              "button",
              { class: "entry-main", onclick: () => open(e) },
              h("b", {}, h("span", { class: "secret" }, e.platform)),
              h("span", { class: e.requirePin ? "" : "secret" }, e.requirePin ? protectedNote("Protected · PIN required") : itemSummary(e), e.noSync ? " · not synced" : ""),
            ),
            copyBtn,
          );
        }
        const login = loginOf(e);
        const sub = e.requirePin
          ? protectedNote("Protected · PIN required")
          : login || "No username";
        return h(
          "div",
          { class: "entry" },
          avatar(e.platform),
          h(
            "button",
            { class: "entry-main", onclick: () => open(e) },
            h(
              "b",
              { class: matches.includes(e) ? "wrap" : "" },
              h("span", { class: "secret" }, e.platform),
              matches.includes(e) ? " · this site" : "",
            ),
            h(
              "span",
              { class: e.requirePin ? "" : "secret" },
              sub,
              e.noSync ? " · not synced" : "",
            ),
          ),
          !!login &&
            h("button", {
              class: "mini",
              textContent: "User",
              title: "Copy username",
              onclick: () => copy(e, "Username", login),
            }),
          h("button", {
            class: "mini",
            textContent: "Pass",
            title: "Copy password",
            onclick: () => copy(e, "Password", e.password),
          }),
        );
      }),
      shown.length || (top && !q)
        ? ""
        : h(
            "p",
            { class: "hint" },
            entries.length
              ? "No matches."
              : listKind === "login"
                ? "No logins yet. Add one, or import from your browser in Settings."
                : `No ${TAB_LABELS[listKind].toLowerCase()} yet.`,
          ),
    );
  };
  search.oninput = render;
  render();
  const add = listHead(searchRow(search), listKind === "note" ? "Add note" : `Add ${KIND_LABELS[listKind].toLowerCase()}`, () =>
    listKind === "login" ? editView(null, url) : itemView(null, listKind),
  );
  body.append(hero, status, h("div", { class: "tile" }, add, list));

  show(
    topBar(eye, status),
    ...sectionTabs(everything),
    body,
  );
}

/** The list screens' header: name, the given buttons, then health/settings/lock. */
function topBar(eye: HTMLElement, status: HTMLElement) {
  return h(
    "div",
    { class: "top" },
    h("h1", {}, "Vaultly"),
    eye,
    iconButton(ICONS.shield, "Password health", () => void healthView().catch(fail(status))),
    iconButton(ICONS.settings, "Settings", () => void settingsView().catch(fail(status))),
    iconButton(ICONS.lock, "Lock", () => void send({ type: "lock" }).then(unlockView)),
  );
}

/**
 * Authenticator: the current 2FA code of every login that has a key, updated
 * every second. Protected logins show their code only after the PIN.
 */
async function codesView(everything: Entry[], message = "") {
  const withCode = everything.filter((e) => !e.kind && e.totp).sort((a, b) => a.platform.localeCompare(b.platform));
  const list = h("div", { class: "list" });
  const status = h("p", { class: "hint", textContent: message });
  const showDetails = !!(await chrome.storage.local.get("showDetails")).showDetails;
  list.classList.toggle("blur", !showDetails);
  const unlocked = new Set<string>(); // protected logins opened with their PIN while this screen is up

  const rows = withCode.map((e) => {
    const code = h("span", { class: "code mono" });
    const left = h("span", { class: "left" });
    const copy = h("button", { class: "mini", textContent: "Copy", title: "Copy the code" });
    copy.onclick = async () => {
      if (e.requirePin && !unlocked.has(e.id)) {
        if (!(await unlockEntry(e))) return void listView();
        unlocked.add(e.id);
        // askSecret replaced the screen; come back with this login unlocked.
        show(...screen);
        tick();
      }
      await navigator.clipboard.writeText(totpCode(e.totp!).code);
      status.textContent = `${e.platform} code copied`;
    };
    const row = h(
      "div",
      { class: "entry" },
      avatar(e.platform),
      h(
        "button",
        { class: "entry-main", onclick: async () => ((await unlockEntry(e)) ? editView(e) : listView()) },
        h("b", {}, h("span", { class: "secret" }, e.platform)),
        h("span", { class: e.requirePin ? "" : "secret" }, e.requirePin ? protectedNote("Protected") : loginOf(e) || "No username", e.totpSync ? " · from phone" : " · this browser only"),
      ),
      h("div", { class: "code-box" }, code, left),
      copy,
    );
    return { e, code, left, row };
  });

  const tick = () => {
    if (!list.isConnected) return clearInterval(timer);
    for (const r of rows) {
      const { code, secondsLeft } = totpCode(r.e.totp!);
      const hidden = r.e.requirePin && !unlocked.has(r.e.id);
      r.code.textContent = hidden ? "••• •••" : groupCode(code);
      r.code.classList.toggle("secret", !hidden);
      r.left.textContent = `${secondsLeft}s`;
      r.left.classList.toggle("soon", secondsLeft <= 5);
    }
  };
  const timer = setInterval(tick, 1000);

  list.replaceChildren(
    ...rows.map((r) => r.row),
    rows.length
      ? ""
      : h("p", { class: "hint" }, "No 2FA codes yet. Press Add and pick a login, then paste the setup key the site gives you."),
  );
  const screen: (Node | string)[] = [
    topBar(h("span"), status),
    ...sectionTabs(everything),
    status,
    h("div", { class: "tile" }, listHead(h("b", {}, "2FA codes"), "Add 2FA code", () => pickLoginForCode(everything)), list),
  ];
  show(...screen);
  tick();
}

const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const SET_LABELS: Record<CharSet, string> = {
  upper: "Capital letters (A-Z)",
  lower: "Small letters (a-z)",
  digits: "Numbers (0-9)",
  symbols: `Symbols (${CHAR_SETS.symbols})`,
};

/** Makes a password to copy. Only the choices are remembered, never the password. */
async function generatorView(everything: Entry[]) {
  const saved = (await chrome.storage.local.get("generator")).generator as Partial<PasswordOptions> | undefined;
  const length = h("input", { type: "range", min: String(MIN_LENGTH), max: String(MAX_LENGTH), value: String(saved?.length ?? 20) });
  const lengthNow = h("span");
  const sets = (Object.keys(SET_LABELS) as CharSet[]).map((id) => ({ id, box: checkbox(saved?.sets?.includes(id) ?? true) }));
  if (!sets.some((s) => s.box.checked)) sets[0].box.checked = true;
  const avoid = checkbox(saved?.avoidLookalikes ?? true);
  const output = h("output", { class: "generated mono" });
  const strength = h("span");
  const status = h("p", { class: "hint ok" });
  status.setAttribute("role", "status");

  const make = () => {
    const chosen = sets.filter((s) => s.box.checked);
    // The last kind left can't be switched off.
    for (const s of sets) s.box.disabled = chosen.length === 1 && s.box.checked;
    const options: PasswordOptions = { length: Number(length.value), sets: chosen.map((s) => s.id), avoidLookalikes: avoid.checked };
    lengthNow.textContent = length.value;
    output.textContent = generateCustomPassword(randomBytes, options);
    strength.textContent = STRENGTH_LABELS[passwordStrength(output.textContent)];
    status.textContent = "";
    void chrome.storage.local.set({ generator: options });
  };
  for (const box of [length, avoid, ...sets.map((s) => s.box)]) box.oninput = make;
  make();

  const again = h("button", { class: "btn strong", title: "Make another password", onclick: make }, svgIcon(ICONS.dices));
  again.setAttribute("aria-label", "Make another password");
  const copy = h("button", { class: "btn paper", textContent: "Copy" });
  copy.onclick = () => navigator.clipboard.writeText(output.textContent!).then(() => void (status.textContent = "Password copied"), fail(status));

  show(
    topBar(h("span"), status),
    ...sectionTabs(everything),
    h("div", { class: "hero" }, output, h("div", { class: "actions" }, copy, again)),
    status,
    h(
      "div",
      { class: "tile stack" },
      h("label", {}, h("span", { class: "length" }, "Length", lengthNow), length),
      h("div", { class: "length hint" }, "Strength", strength),
    ),
    h(
      "div",
      { class: "tile stack" },
      ...sets.map((s) => h("label", { class: "check" }, s.box, h("span", {}, SET_LABELS[s.id]))),
      option(avoid, "Avoid look-alikes", "Leaves out 0 O o and 1 l I i."),
    ),
    h("p", { class: "hint" }, "Not saved anywhere. Copy it before you close Vaultly."),
  );
}

/** "Add 2FA code" on the Authenticator tab: choose which login gets a 2FA key. */
function pickLoginForCode(everything: Entry[]) {
  const logins = everything.filter((e) => !e.kind && !e.totp).sort((a, b) => a.platform.localeCompare(b.platform));
  const search = h("input", { type: "search", placeholder: `Search ${logins.length} logins` });
  const list = h("div", { class: "list" });
  const render = () => {
    const q = search.value.trim().toLowerCase();
    const shown = logins.filter((e) =>
      (e.requirePin ? [e.platform] : [e.platform, loginOf(e), e.website]).some((v) => v?.toLowerCase().includes(q)),
    );
    list.replaceChildren(
      ...shown.map((e) =>
        h(
          "div",
          { class: "entry" },
          avatar(e.platform),
          h(
            "button",
            { class: "entry-main", onclick: async () => ((await unlockEntry(e)) ? editView(e, null, true) : listView()) },
            h("b", {}, e.platform),
            h("span", {}, e.requirePin ? protectedNote("Protected") : loginOf(e) || "No username"),
          ),
        ),
      ),
      shown.length ? "" : h("p", { class: "hint" }, logins.length ? "No matches." : "Every login already has a 2FA code."),
    );
  };
  search.oninput = render;
  render();
  show(
    h("h1", {}, "Add a 2FA code"),
    h("p", { class: "hint" }, "Which login is it for? Not saved yet? Add the login first."),
    h("div", { class: "tile" }, searchRow(search), list),
    h("div", { class: "actions" }, h("button", { class: "btn", textContent: "Cancel", onclick: () => listView() })),
  );
}

/** Add or edit a card, address or secure note (opened only after its PIN, if it has one). */
function itemView(entry: Entry | null, kind: ItemKind) {
  const field = (label: string, input: HTMLElement) => h("label", {}, h("span", {}, label), input);
  const title = h("input", {
    value: entry?.platform ?? "",
    placeholder: kind === "card" ? "e.g. Salary card" : kind === "address" ? "e.g. Home" : "e.g. Wi-Fi password",
  });
  const notes = h("textarea", { value: entry?.notes ?? "" });
  if (kind === "note") notes.rows = 6;
  const sync = checkbox(!entry?.noSync);
  const requirePin = checkbox(!!entry?.requirePin);
  const err = errorLine();

  // ---- card ----
  const number = h("input", { type: "password", inputMode: "numeric", autocomplete: "off", value: entry?.card ? formatCardNumber(entry.card.number) : "" });
  number.oninput = () => (number.value = formatCardNumber(number.value));
  const holder = h("input", { value: entry?.card?.holder ?? "", autocomplete: "off" });
  const month = h("input", { inputMode: "numeric", maxLength: 2, placeholder: "MM", value: entry?.card?.expMonth ?? "" });
  const year = h("input", { inputMode: "numeric", maxLength: 4, placeholder: "YYYY", value: entry?.card?.expYear ?? "" });
  const cvv = h("input", { type: "password", inputMode: "numeric", maxLength: 4, autocomplete: "off", value: entry?.card?.cvv ?? "" });
  const reveal = h("button", { class: "mini", textContent: "Show" });
  reveal.onclick = () => {
    const hidden = number.type === "password";
    number.type = cvv.type = hidden ? "text" : "password";
    reveal.textContent = hidden ? "Hide" : "Show";
  };
  if (!entry) number.type = cvv.type = "text"; // a new card is typed in the open

  // ---- address ----
  const ADDRESS_LABELS: Record<keyof AddressData, string> = {
    fullName: "Full name", line1: "Street address", line2: "Apartment, floor", city: "City", region: "State / division",
    postalCode: "Postal code", country: "Country", phone: "Phone", email: "Email",
  };
  const addressInputs = Object.fromEntries(
    ADDRESS_FIELDS.map((k) => [k, h("input", { value: entry?.address?.[k] ?? "" })]),
  ) as Record<keyof AddressData, HTMLInputElement>;

  const save = h("button", { class: "btn primary", textContent: "Save" });
  save.onclick = () => {
    err.textContent = "";
    const opt = (v: string) => v.trim() || undefined;
    const digits = number.value.replace(/\D/g, "");
    if (kind === "card") {
      if (!luhnValid(digits)) return void (err.textContent = "That card number doesn't look right. Check it for typos.");
      if (!validExpiry(month.value.trim(), year.value.trim()))
        return void (err.textContent = "Enter a valid expiry (month 1-12) that hasn't passed.");
      if (cvv.value && !/^\d{3,4}$/.test(cvv.value)) return void (err.textContent = "The security code is 3 or 4 digits.");
    } else if (kind === "address") {
      if (!ADDRESS_FIELDS.some((k) => addressInputs[k].value.trim())) return void (err.textContent = "Fill in at least one field.");
    } else if (!title.value.trim() || !notes.value.trim()) {
      return void (err.textContent = "A secure note needs a title and some text.");
    }
    const y = year.value.trim();
    const address = Object.fromEntries(ADDRESS_FIELDS.flatMap((k) => (opt(addressInputs[k].value) ? [[k, opt(addressInputs[k].value)]] : [])));
    const updated: Entry = {
      ...(entry ?? {}),
      id: entry?.id ?? crypto.randomUUID(),
      kind,
      platform:
        opt(title.value) ?? (kind === "card" ? cardBrand(digits) : kind === "address" ? (address.fullName ?? "Address") : ""),
      password: "",
      notes: opt(notes.value),
      card:
        kind === "card"
          ? {
              number: digits,
              holder: opt(holder.value),
              expMonth: opt(month.value)?.padStart(2, "0"),
              expYear: y ? (y.length === 2 ? `20${y}` : y) : undefined,
              cvv: opt(cvv.value),
            }
          : undefined,
      address: kind === "address" ? address : undefined,
      updatedAt: Date.now(),
      noSync: sync.checked ? undefined : true,
      requirePin: requirePin.checked || undefined,
      customPin: requirePin.checked ? entry?.customPin : undefined,
    };
    send({ type: "upsert", entry: updated }).then(() => listView(), fail(err));
  };

  const del =
    entry &&
    h("button", {
      class: "btn danger",
      textContent: "Delete",
      onclick: async () => {
        if ((await ask(`Delete ${entry.platform}?`, { ok: "Delete", danger: true })) !== null)
          send({ type: "remove", id: entry.id }).then(() => listView(), fail(err));
      },
    });

  const body: (Node | string)[] =
    kind === "card"
      ? [
          field("Name (optional)", title),
          h("label", {}, h("span", {}, "Card number"), h("div", { class: "pw" }, number, reveal)),
          field("Name on card", holder),
          h("div", { class: "pw" }, field("Expiry month", month), field("Expiry year", year), field("CVV", cvv)),
          field("Notes", notes),
        ]
      : kind === "address"
        ? [field("Name (optional)", title), ...ADDRESS_FIELDS.map((k) => field(ADDRESS_LABELS[k], addressInputs[k])), field("Notes", notes)]
        : [field("Title", title), field("Note", notes)];

  show(
    h("h1", {}, entry ? KIND_LABELS[kind] : `Add ${KIND_LABELS[kind].toLowerCase()}`),
    ...body,
    option(sync, "Sync with my phone", "Off: stays only in this browser."),
    option(requirePin, "Require PIN to view or use", "Asks for the master password (or its own PIN) before opening or filling it."),
    err,
    h("div", { class: "actions" }, save, h("button", { class: "btn", textContent: "Cancel", onclick: () => listView() }), del),
  );
}

function editView(entry: Entry | null, url: string | null = null, focusCode = false) {
  const field = (
    label: string,
    input: HTMLInputElement | HTMLTextAreaElement,
  ) => h("label", {}, h("span", {}, label), input);
  const site = url ? new URL(url).hostname.replace(/^www\./, "") : "";
  const platform = h("input", { value: entry?.platform ?? "" });
  const username = h("input", { value: entry?.username ?? "" });
  const email = h("input", { type: "email", value: entry?.email ?? "" });
  const phone = h("input", { type: "tel", value: entry?.phone ?? "" });
  const password = h("input", {
    type: "password",
    value: entry?.password ?? "",
  });
  const website = h("input", {
    value: entry?.website ?? site,
    placeholder: "example.com",
  });
  const notes = h("textarea", { value: entry?.notes ?? "" });
  const sync = checkbox(!entry?.noSync);
  const err = errorLine();

  const gen = h("button", { class: "mini icon", title: "Generate password" }, svgIcon(ICONS.dices));
  gen.setAttribute("aria-label", "Generate password");
  // What Generate replaced, so a click by mistake can be undone.
  let replaced: string[] = [];
  let lastGenerated = "";
  const undo = h("button", { class: "mini", textContent: "Undo" });
  const undoRow = h("div", { class: "undo", hidden: true }, h("span", {}, "Your password was replaced with a new one."), undo);
  undoRow.setAttribute("role", "status");
  gen.onclick = () => {
    replaced = keepReplaced(replaced, password.value, lastGenerated);
    password.value = lastGenerated = generatePassword(randomBytes);
    password.type = "text";
    undoRow.hidden = !replaced.length;
  };
  undo.onclick = () => {
    password.value = replaced.pop()!;
    password.type = "password";
    undoRow.hidden = !replaced.length;
  };
  const reveal = h("button", { class: "mini", textContent: "Show" });
  reveal.onclick = () =>
    (password.type = password.type === "password" ? "text" : "password");

  // ---- protection (same options as the app) ----
  const requirePin = checkbox(!!entry?.requirePin);
  let customPin = entry?.customPin ?? null;
  const pinState = h("small");
  const newPin = h("input", {
    type: "password",
    inputMode: "numeric",
    maxLength: 6,
    placeholder: "New 6-digit PIN (optional)",
  });
  const newPin2 = h("input", {
    type: "password",
    inputMode: "numeric",
    maxLength: 6,
    placeholder: "Same PIN again",
  });
  const removePin = h("button", {
    class: "mini",
    textContent: "Remove its PIN",
  });
  const pinBox = h(
    "div",
    { class: "sub" },
    pinState,
    newPin,
    newPin2,
    removePin,
  );
  const refreshPin = () => {
    pinBox.hidden = !requirePin.checked;
    removePin.hidden = !customPin;
    pinState.textContent = customPin
      ? "Has its own PIN. Only that PIN opens it; if you forget it, the login stays locked. Type a new one to change it."
      : "Uses your master password. Set a 6-digit PIN to use that instead.";
  };
  removePin.onclick = () => {
    customPin = null;
    refreshPin();
  };
  requirePin.onchange = refreshPin;
  refreshPin();

  const selfDestruct = checkbox(!!entry?.deleteAfterWrong);
  const limit = h("input", {
    type: "number",
    min: "1",
    max: String(MAX_WRONG_LIMIT),
    value: String(entry?.deleteAfterWrong ?? 5),
  });
  const limitWarn = h("small", { class: "error" });
  const limitBox = h(
    "div",
    { class: "sub" },
    h("small", {}, "Wrong PINs before it is deleted"),
    limit,
    limitWarn,
  );
  const refreshLimit = () => {
    limitBox.hidden = !selfDestruct.checked;
    const n = Number(limit.value);
    limitWarn.textContent =
      n > 0 && n <= 2 ? "Careful: a typo could delete this login." : "";
  };
  selfDestruct.onchange = limit.oninput = refreshLimit;
  refreshLimit();

  // ---- 2FA code ----
  let totp = entry?.totp;
  // Switched on for sync on the phone: managed there. Removing or replacing it here
  // would also delete it from the phone on the next sync.
  const fromPhone = !!entry?.totp && !!entry.totpSync;
  const totpKey = h("input", { autocomplete: "off", spellcheck: false, placeholder: "Paste the setup key or otpauth:// link" });
  const totpKeyField = h("label", {}, h("span", {}, "2FA key (optional)"), totpKey);
  totpKeyField.hidden = fromPhone;
  const codeNow = h("span", { class: "code mono" });
  const codeLeft = h("span", { class: "left" });
  const totpBox = h("div", { class: "sub flat" });
  const renderTotp = () => {
    if (!totp) {
      totpBox.replaceChildren(
        h(
          "small",
          {},
          "On the site, turn on two-factor login with an authenticator app and choose “can't scan?” to see the key. A key added here stays in this browser. To have it on both, add it on your phone and turn on “Show in browser extension”.",
        ),
      );
      return;
    }
    totpKey.placeholder = "Paste a new key to replace it";
    const config = totp;
    const tick = () => {
      const { code, secondsLeft } = totpCode(config);
      codeNow.textContent = groupCode(code);
      codeLeft.textContent = `${secondsLeft}s`;
    };
    tick();
    // Stops once the screen is left or the key removed.
    const timer = setInterval(() => (codeNow.isConnected && totp === config ? tick() : clearInterval(timer)), 1000);
    totpBox.replaceChildren(
      h(
        "div",
        { class: "entry" },
        h("div", { class: "entry-main" }, h("span", {}, "Current code"), h("div", { class: "code-box" }, codeNow, codeLeft)),
        h("button", {
          class: "mini",
          textContent: "Copy",
          onclick: () => navigator.clipboard.writeText(totpCode(config).code).then(() => (err.textContent = ""), fail(err)),
        }),
        !fromPhone &&
          h("button", {
          class: "mini danger-text",
          textContent: "Remove",
          onclick: async () => {
            const ok = await ask("Remove this login's 2FA key? Turn 2FA off on the site first, or keep the key somewhere else, or you may get locked out.", { ok: "Remove", danger: true });
            if (ok === null) return;
            totp = undefined;
            renderTotp();
          },
        }),
      ),
      h(
        "small",
        {},
        fromPhone
          ? "From your phone. To stop showing it here, turn off “Show in browser extension” for this login on the phone."
          : "Stays in this browser only.",
      ),
    );
  };
  renderTotp();

  const save = h("button", { class: "btn primary", textContent: "Save" });
  save.onclick = async () => {
    if (!platform.value.trim()) return void (err.textContent = "Enter a name.");
    if (!password.value) return void (err.textContent = "Enter a password.");
    if (totpKey.value.trim()) {
      const parsed = parseTotp(totpKey.value);
      if (!parsed) return void (err.textContent = "That 2FA key doesn't look right. Copy the whole key, or the otpauth:// link.");
      const { issuer: _issuer, account: _account, ...config } = parsed;
      totp = config;
    }
    const wrongLimit = Number(limit.value);
    if (selfDestruct.checked && !isValidLimit(wrongLimit)) {
      return void (err.textContent = `Enter how many wrong PINs before deleting (1 to ${MAX_WRONG_LIMIT}).`);
    }
    if (requirePin.checked && newPin.value) {
      if (!/^\d{6}$/.test(newPin.value))
        return void (err.textContent = "The login's PIN must be 6 digits.");
      if (newPin.value !== newPin2.value)
        return void (err.textContent = "The PINs don't match.");
      customPin = await makeEntryPin(newPin.value);
    }
    const opt = (v: string) => v.trim() || undefined;
    const updated: Entry = {
      id: entry?.id ?? crypto.randomUUID(),
      platform: platform.value.trim(),
      username: opt(username.value),
      email: opt(email.value),
      phone: opt(phone.value),
      password: password.value,
      website: opt(website.value),
      notes: opt(notes.value),
      ...(totp ? { totp } : {}),
      ...(fromPhone && totp === entry?.totp ? { totpSync: true } : {}),
      updatedAt: Date.now(),
      ...(sync.checked ? {} : { noSync: true }),
      ...(requirePin.checked
        ? { requirePin: true, ...(customPin ? { customPin } : {}) }
        : {}),
      ...(selfDestruct.checked ? { deleteAfterWrong: wrongLimit } : {}),
    };
    send({ type: "upsert", entry: updated }).then(() => listView(), fail(err));
  };

  // Earlier passwords (the login was opened, so its PIN was already asked for).
  const historyBox = h("div", { class: "sub flat" });
  const renderHistory = (list: PasswordChange[]) => {
    if (!entry || list.length === 0) return void historyBox.replaceChildren();
    const clear = h("button", { class: "mini danger-text", textContent: "Clear" });
    clear.onclick = async () => {
      if ((await ask("Delete the earlier passwords of this login?", { ok: "Clear", danger: true })) === null) return;
      send({ type: "clearHistory", id: entry.id }).then(() => renderHistory([]), fail(err));
    };
    historyBox.replaceChildren(
      h("div", { class: "top" }, h("h3", {}, "Password history"), clear),
      ...list.map((old) => {
        const text = h("span", { class: "site mono", textContent: "••••••••••" });
        const showBtn = h("button", { class: "mini", textContent: "Show" });
        showBtn.onclick = () => {
          const hidden = text.textContent === "••••••••••";
          text.textContent = hidden ? old.password : "••••••••••";
          showBtn.textContent = hidden ? "Hide" : "Show";
        };
        return h(
          "div",
          { class: "entry" },
          h("div", { class: "entry-main" }, text, h("span", {}, `Replaced ${new Date(old.changedAt).toLocaleDateString()}`)),
          showBtn,
          h("button", {
            class: "mini",
            textContent: "Copy",
            onclick: () => navigator.clipboard.writeText(old.password).then(() => (err.textContent = ""), fail(err)),
          }),
        );
      }),
    );
  };
  renderHistory(entry?.history ?? []);

  const del =
    entry &&
    h("button", {
      class: "btn danger",
      textContent: "Delete",
      onclick: async () => {
        if (
          (await ask(`Delete ${entry.platform}?`, {
            ok: "Delete",
            danger: true,
          })) !== null
        )
          send({ type: "remove", id: entry.id }).then(
            () => listView(),
            fail(err),
          );
      },
    });

  show(
    h("h1", {}, entry ? "Edit login" : "Add login"),
    field("Name", platform),
    field("Username", username),
    field("Email", email),
    field("Phone", phone),
    h(
      "label",
      {},
      h("span", {}, "Password"),
      h("div", { class: "pw" }, password, reveal, gen),
      undoRow,
    ),
    historyBox,
    totpKeyField,
    totpBox,
    field("Website", website),
    field("Notes", notes),
    option(
      sync,
      "Sync with my phone",
      "Off: this login stays only in this browser and is never synced.",
    ),
    option(
      requirePin,
      "Require PIN to view or use",
      "Asks before showing, copying, opening or filling this login.",
    ),
    pinBox,
    option(
      selfDestruct,
      "Delete after wrong PINs",
      "Silently deletes this login with no warning. Counts wrong master passwords and, if set, this login's own PIN.",
    ),
    limitBox,
    err,
    h(
      "div",
      { class: "actions" },
      save,
      h("button", {
        class: "btn",
        textContent: "Cancel",
        onclick: () => listView(),
      }),
      del,
    ),
  );
  if (focusCode) totpKey.focus();
}

// ---- emergency kit ----

/** Shows a backup code to write down. No copy button on purpose: it belongs on paper. */
function backupCodeView(code: string, isNew: boolean, onDone: () => void) {
  const actions: HTMLElement[] = isNew
    ? [
        h("button", { class: "btn primary", textContent: "I've written it down", onclick: onDone }),
        h("button", { class: "btn", textContent: "Cancel", onclick: () => void settingsView() }),
      ]
    : [
        h("button", { class: "btn primary", textContent: "Done", onclick: onDone }),
        h("button", { class: "btn", textContent: "Use a code I already have", onclick: () => void useExistingCode() }),
        h("button", {
          class: "btn",
          textContent: "Make a new code",
          onclick: async () => {
            const ok = await ask("Make a new backup code? Backups you already made still need the old code, so make a fresh backup straight after.", { ok: "Make a new code" });
            if (ok !== null) void startNewCode(true);
          },
        }),
      ];
  show(
    h("h1", {}, isNew ? "Write down your backup code" : "Your backup code"),
    h("p", { class: "backup-code mono" }, code.split("-").join("  ")),
    h(
      "p",
      { class: "hint" },
      isNew
        ? "You need it to restore a backup on a new computer or phone. Write it on paper and keep it away from the backup file: anyone with both can open your vault."
        : "Every backup from this browser opens with this code.",
    ),
    h("div", { class: "actions" }, ...actions),
  );
}

/** Asks the master password, makes a code, and keeps it once it's written down. */
async function startNewCode(backUpAfter: boolean) {
  let code = "";
  const ok = await askSecret("Confirm it's you", false, async (password) => {
    code = (await send<{ code: string }>({ type: "newBackupCode", password })).code;
    return true;
  }).catch(() => false);
  if (!ok) return void settingsView();
  backupCodeView(code, true, async () => {
    await send({ type: "saveBackupCode", code });
    if (backUpAfter) await downloadBackup().catch(() => {});
    void settingsView("Backup code saved.");
  });
}

async function useExistingCode() {
  const code = await ask("Type the backup code from your phone (or an older one), so one code opens backups from both.", { ok: "Use this code", value: "" });
  if (code === null) return void settingsView();
  await send({ type: "saveBackupCode", code }).then(
    () => settingsView("Backup code saved. New backups use it."),
    (e) => settingsView(e instanceof Error ? e.message : String(e)),
  );
}

async function downloadBackup() {
  const { file } = await send<{ file: string }>({ type: "makeBackup" });
  const a = h("a", {
    href: URL.createObjectURL(new Blob([file], { type: "application/json" })),
    download: `vaultly-backup-${new Date().toISOString().slice(0, 10)}.json`,
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** The Backup card in Settings. */
async function backupGroup(message: string) {
  const info = await send<{ hasCode: boolean; lastBackupAt: number | null }>({ type: "backupInfo" });
  const msg = h("p", { class: "hint", textContent: message });
  const backUp = h("button", { class: "btn primary", textContent: "Back up now" });
  backUp.onclick = () =>
    info.hasCode
      ? void downloadBackup().then(() => settingsView("Backup saved to your downloads. Keep it somewhere safe, like a USB stick or your cloud drive."), fail(msg))
      : void startNewCode(true);
  const showCode = h("button", {
    class: "btn",
    textContent: info.hasCode ? "Show backup code" : "Use a code I already have",
    onclick: async () => {
      if (!info.hasCode) return void useExistingCode();
      let code: string | null = null;
      const ok = await askSecret("Confirm it's you", false, async (password) => {
        code = (await send<{ code: string | null }>({ type: "showBackupCode", password })).code;
        return true;
      }).catch(() => false);
      if (ok && code) backupCodeView(code, false, () => void settingsView());
      else void settingsView();
    },
  });

  const file = h("input", { type: "file", accept: ".json,application/json" });
  file.onchange = async () => {
    const f = file.files?.[0];
    if (!f) return;
    const text = await f.text();
    msg.textContent = "Restoring…";
    type Result = { needCode?: boolean; added?: number; duplicates?: number; invalid?: number };
    try {
      let r = await send<Result>({ type: "restoreBackup", file: text });
      if (r.needCode) {
        const code = await ask("Enter the backup code you wrote down when this backup was made.", { ok: "Restore", value: "" });
        if (code === null) return void (msg.textContent = "");
        r = await send<Result>({ type: "restoreBackup", file: text, code });
      }
      void settingsView(importSummary(r.added ?? 0, r.duplicates ?? 0, r.invalid ?? 0));
    } catch (e) {
      fail(msg)(e);
    } finally {
      file.value = "";
    }
  };

  const card = group(
    ICONS.backup,
    "Backup",
    `Last backup: ${backupAge(info.lastBackupAt)}`,
    h(
      "p",
      { class: "hint" },
      "A backup file locked with your backup code. Keep the file anywhere (USB stick, cloud drive) and the code on paper. It restores here or on the phone.",
    ),
    h("div", { class: "actions" }, backUp, showCode),
    h("h3", {}, "Restore from a backup"),
    file,
    msg,
  );
  if (!info.lastBackupAt) card.classList.add("accent");
  return card;
}

/**
 * A collapsible Settings card. They share a name, so opening one closes the
 * others (Chrome 120+); older browsers just let several stay open.
 */
function group(icon: string, title: string, summary: string, ...body: (Node | string)[]) {
  const d = h(
    "details",
    { class: "group" },
    h("summary", {}, svgIcon(icon), h("span", {}, title, h("small", {}, summary)), svgIcon(ICONS.chevron)),
    h("div", { class: "body" }, ...body),
  );
  d.setAttribute("name", "settings");
  return d;
}

/**
 * Online breach check (HIBP k-anonymity): only the first 5 characters of the
 * password's SHA-1 leave the browser; the match is made here.
 */
async function isBreached(password: string): Promise<boolean> {
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(password));
  const { prefix, suffix } = splitHash([...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join(""));
  const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, { headers: { "Add-Padding": "true" } });
  if (!res.ok) throw new Error(`The breach service answered ${res.status}.`);
  return countInRange(await res.text(), suffix) > 0;
}

// Kept while the popup is open, so going to edit a login and back doesn't redo the online check.
let breachedIds: Set<string> | null = null;

async function healthView() {
  const { entries } = await send<{ entries: Entry[] }>({ type: "list" });
  const report = passwordHealth(entries, Date.now(), breachedIds ?? undefined);
  const status = h("p", { class: "hint" });

  const row = (e: Entry, note?: string) => {
    const url = changePasswordUrl(e, PLATFORM_TARGETS);
    return h(
      "div",
      { class: "entry" },
      h("button", { class: "entry-main", onclick: () => editView(e) }, h("b", {}, e.platform), h("span", {}, note ?? (loginOf(e) || "No username"))),
      url && h("button", { class: "mini", textContent: "Change", title: `Change it on ${new URL(url).hostname}`, onclick: () => void chrome.tabs.create({ url }) }),
    );
  };
  const section = (title: string, why: string, items: Entry[], note?: (e: Entry) => string) =>
    items.length
      ? h("div", { class: "sub flat" }, h("h3", {}, `${title} · ${items.length}`), h("p", { class: "hint" }, why), h("div", { class: "list" }, ...items.map((e) => row(e, note?.(e)))))
      : "";

  const breached = breachedIds ? entries.filter((e) => breachedIds!.has(e.id)) : [];
  const issues = report.weak.length + report.reused.length + report.old.length + breached.length;

  const check = h("button", { class: breachedIds ? "btn" : "btn primary", textContent: breachedIds ? "Check breaches again" : "Check for breaches" });
  check.onclick = async () => {
    const open = entries.filter((e) => !e.requirePin && e.password); // protected ones are left out, as above
    check.disabled = true;
    try {
      const found = new Set<string>();
      for (const [i, e] of open.entries()) {
        check.textContent = `Checking ${i + 1} of ${open.length}…`;
        if (await isBreached(e.password)) found.add(e.id);
      }
      breachedIds = found;
      await healthView();
    } catch (e) {
      check.disabled = false;
      check.textContent = "Check for breaches";
      fail(status)(e instanceof TypeError ? new Error("The breach service couldn't be reached. Check your connection.") : e);
      status.className = "error";
    }
  };

  show(
    h("div", { class: "top" }, h("h1", {}, "Password health"), h("button", { class: "btn strong", textContent: "Back", onclick: () => listView() })),
    h(
      "div",
      { class: "score-card" },
      h("span", { class: "score" }, String(report.score)),
      h(
        "div",
        {},
        h("b", {}, issues ? "Some passwords need attention" : "Everything looks good"),
        h("small", {}, `${report.checked} logins checked${report.skippedProtected ? ` · ${report.skippedProtected} protected left out` : ""}`),
      ),
    ),
    h(
      "p",
      { class: "hint" },
      breachedIds
        ? `Breach check done: ${breached.length} found in known data breaches.`
        : "Check online whether a password was in a data breach. Only the first 5 characters of each password's SHA-1 fingerprint are sent, never the password.",
    ),
    check,
    status,
    section("Breached", "Found in leaked password lists attackers try first. Change these first.", breached),
    report.reused.length
      ? h(
          "div",
          { class: "sub flat" },
          h("h3", {}, `Reused · ${report.reused.flat().length}`),
          h("p", { class: "hint" }, "One leak opens every login that shares the password. Give each its own."),
          ...report.reused.map((g) => h("div", { class: "list group-box" }, h("small", {}, `Same password on ${g.length} logins`), ...g.map((e) => row(e)))),
        )
      : "",
    section("Weak", "Short or simple: easy to guess. Open it and press Generate.", report.weak),
    section("Old", "Not changed in over a year.", report.old, (e) => `Last changed ${new Date(passwordSince(e) ?? 0).toLocaleDateString()}`),
  );
}

/** Applies at once, here and on open web pages. */
function themePicker(current: Theme) {
  const label = { system: "System", light: "Light", dark: "Dark" };
  const tabs = THEMES.map((t) => h("button", { class: "tab", textContent: label[t], onclick: () => pick(t) }));
  const mark = (theme: Theme) => tabs.forEach((b, i) => b.setAttribute("aria-pressed", String(THEMES[i] === theme)));
  const pick = (theme: Theme) => {
    applyTheme(theme, document.documentElement);
    mark(theme);
    void chrome.storage.local.set({ theme });
  };
  mark(current);
  return h("div", { class: "tile theme" }, h("b", {}, "Theme"), h("div", { class: "tabs" }, ...tabs));
}

async function settingsView(backupMessage = "") {
  const status = h("p", { class: "hint" });

  // Turning off the browser's own "Save password?" so Vaultly is the one asking.
  const saving = await send<{ enabled: boolean; canChange: boolean }>({
    type: "getBrowserSaving",
  });
  const stopBrowser = checkbox(!saving.enabled);
  stopBrowser.disabled = !saving.canChange;
  stopBrowser.onchange = () =>
    send({ type: "setBrowserSaving", enabled: !stopBrowser.checked }).catch(
      fail(status),
    );
  // chrome:// pages open in Brave too (it maps them to brave://).
  const openPage = (path: string) => () =>
    chrome.tabs.create({ url: `chrome://password-manager/${path}` });

  const file = h("input", { type: "file", accept: ".csv,.json,text/csv,application/json" });
  file.onchange = async () => {
    const f = file.files?.[0];
    if (!f) return;
    status.textContent = "Importing…";
    send<{ added: number; duplicates: number; different: number; invalid: number }>({
      type: "import",
      text: await f.text(),
    }).then(
      (r) =>
        (status.textContent = `${importSummary(r.added, r.duplicates, r.invalid, r.different)}. ${deleteFileNote(r.different)}`),
      fail(status),
    );
    file.value = ""; // picking the same file again re-runs the import
  };

  const keep = lockPicker(await currentLock(), (value) =>
    send({ type: "setLockAfter", lockAfter: value }).catch(fail(status)),
  );

  const dedupeMsg = h("p", { class: "hint" });
  const dedupeBtn = h("button", { class: "btn", textContent: "Find duplicates" });
  dedupeBtn.onclick = async () => {
    dedupeMsg.className = "hint";
    try {
      const { count } = await send<{ count: number }>({ type: "removeDuplicates", apply: false });
      if (!count) return void (dedupeMsg.textContent = "No duplicates found.");
      const go = await ask(
        `Found ${count} duplicate ${count === 1 ? "copy" : "copies"}. Keep the newest copy of each login and delete the rest?`,
        { ok: "Remove duplicates", danger: true },
      );
      if (go === null) return;
      const r = await send<{ count: number }>({ type: "removeDuplicates", apply: true });
      dedupeMsg.className = "hint ok";
      dedupeMsg.textContent = `Removed ${r.count} duplicate ${r.count === 1 ? "copy" : "copies"}.`;
    } catch (e) {
      fail(dedupeMsg)(e);
      dedupeMsg.className = "error";
    }
  };

  const syncBox = h("div", { class: "sub flat" });
  await renderSync(syncBox);

  // Sites set to "Never for this site" on the save bar; removing one turns the offer back on.
  const neverBox = h("div", { class: "list" });
  const renderNever = async () => {
    const { sites } = await send<{ sites: string[] }>({
      type: "listNeverSave",
    });
    neverBox.replaceChildren(
      ...sites.map((site) =>
        h(
          "div",
          { class: "entry" },
          h("span", { class: "site" }, site),
          h("button", {
            class: "mini",
            textContent: "Ask again",
            title: `Offer to save logins on ${site} again`,
            onclick: () =>
              send({ type: "removeNeverSave", site }).then(renderNever),
          }),
        ),
      ),
      sites.length
        ? ""
        : h(
            "p",
            { class: "hint" },
            'None. Sites you pick "Never for this site" on show up here.',
          ),
    );
  };
  await renderNever();

  // Lookalike sites the user said to trust; removing one brings the fake-site warning back.
  const trustedBox = h("div", { class: "list" });
  const renderTrusted = async () => {
    const { sites } = await send<{ sites: string[] }>({ type: "listTrusted" });
    trustedBox.replaceChildren(
      ...sites.map((site) =>
        h(
          "div",
          { class: "entry" },
          h("span", { class: "site" }, site),
          h("button", {
            class: "mini",
            textContent: "Warn again",
            title: `Warn again when ${site} looks like another site`,
            onclick: () => send({ type: "removeTrusted", site }).then(renderTrusted),
          }),
        ),
      ),
      sites.length ? "" : h("p", { class: "hint" }, 'None. Sites you pick "I trust this site" on show up here.'),
    );
  };
  await renderTrusted();

  const curPw = h("input", {
    type: "password",
    placeholder: "Current master password",
  });
  const newPw = h("input", {
    type: "password",
    placeholder: "New master password (8+ characters)",
  });
  const newPw2 = h("input", {
    type: "password",
    placeholder: "Type the new one again",
  });
  const pwMsg = errorLine();
  const changePw = h("button", {
    class: "btn primary",
    textContent: "Change master password",
  });
  changePw.onclick = () => {
    pwMsg.className = "error";
    if (newPw.value !== newPw2.value)
      return void (pwMsg.textContent = "The new passwords don't match.");
    changePw.disabled = true;
    send({ type: "changeMaster", current: curPw.value, next: newPw.value })
      .then(() => {
        for (const i of [curPw, newPw, newPw2]) i.value = "";
        pwMsg.className = "hint ok";
        pwMsg.textContent =
          "Master password changed. Use the new one from now on.";
      }, fail(pwMsg))
      .finally(() => (changePw.disabled = false));
  };

  const wipePassword = h("input", {
    type: "password",
    placeholder: "Master password",
  });
  const wipeErr = errorLine();
  const wipe = h("button", {
    class: "btn danger-fill",
    textContent: "Delete all logins",
  });
  wipe.onclick = async () => {
    wipeErr.textContent = "";
    if (
      (await ask("Delete every login in this browser? This can't be undone.", {
        ok: "Delete all",
        danger: true,
      })) === null
    )
      return;
    send({ type: "wipe", password: wipePassword.value }).then(
      () => listView("All logins deleted."),
      fail(wipeErr),
    );
    wipePassword.value = "";
  };

  const danger = group(
    ICONS.trash,
    "Delete all logins",
    "Removes every login from this browser",
    h(
      "p",
      { class: "hint" },
      "Removes every login from this browser and unpairs your phone, so they don't sync back. Logins on your phone are not touched. It can't be undone.",
    ),
    wipePassword,
    wipeErr,
    wipe,
  );
  danger.classList.add("danger-zone");
  const backup = await backupGroup(backupMessage);
  if (backupMessage) backup.open = true; // coming back from a backup step: show its result

  show(
    h(
      "div",
      { class: "top" },
      h("h1", {}, "Settings"),
      h("button", {
        class: "btn strong",
        textContent: "Back",
        onclick: () => listView(),
      }),
    ),
    themePicker(await savedTheme()),

    group(
      ICONS.lock,
      "Security",
      "When Vaultly locks, master password",
      keep.el,
      h(
        "p",
        { class: "hint" },
        "The lock button on the main screen locks straight away, whatever you pick.",
      ),
      h("h3", {}, "Change master password"),
      h(
        "p",
        { class: "hint" },
        "Your logins are re-encrypted with the new password. Your phone's PIN and sync pairing don't change.",
      ),
      curPw,
      newPw,
      newPw2,
      pwMsg,
      changePw,
    ),

    group(
      ICONS.phone,
      "Sync with your phone",
      "Pair, sync now, automatic or manual",
      syncBox,
    ),

    group(
      ICONS.autofill,
      "Autofill & saving",
      "Use Vaultly instead of the browser, sites never to save",
      option(
        stopBrowser,
        "Stop the browser asking to save passwords",
        saving.canChange
          ? 'Also stops its "suggested strong password". Vaultly offers to save instead.'
          : "Another extension or a policy controls this setting.",
      ),
      h(
        "p",
        { class: "hint" },
        "The browser still lists passwords it already saved, on top of Vaultly's list, and no extension can hide that. To get rid of it:",
      ),
      h(
        "ol",
        { class: "steps" },
        h(
          "li",
          {},
          "Check that Vaultly fills your logins (import them first).",
        ),
        h(
          "li",
          {},
          "Delete the passwords saved in the browser.",
          " ",
          h("button", {
            class: "mini",
            textContent: "Open saved passwords",
            onclick: openPage("passwords"),
          }),
        ),
        h(
          "li",
          {},
          'Turn off "Offer to save passwords" and "Sign in automatically".',
          " ",
          h("button", {
            class: "mini",
            textContent: "Open password settings",
            onclick: openPage("settings"),
          }),
        ),
      ),
      h("h3", {}, "Never offer to save on"),
      neverBox,
      h("h3", {}, "Fake-site warning"),
      h(
        "p",
        { class: "hint" },
        "Vaultly warns when a site's address imitates a real one (faceb00k.com, paypal-login.com). Sites you said to trust:",
      ),
      trustedBox,
    ),

    backup,

    group(
      ICONS.download,
      "Import & clean up",
      "From a browser or another password manager, remove duplicates",
      h(
        "p",
        { class: "hint" },
        "Export your passwords from the browser or the other manager, then pick the file here: CSV from Chrome, Brave, Edge, 1Password, LastPass, Proton Pass, Dashlane or KeePassXC, JSON or CSV from Bitwarden (JSON also has cards and addresses). Logins you already have are skipped.",
      ),
      file,
      status,
      h("h3", {}, "Remove duplicates"),
      h(
        "p",
        { class: "hint" },
        "Finds logins saved more than once (same site and same username or email) and keeps the newest copy of each.",
      ),
      dedupeBtn,
      dedupeMsg,
    ),

    danger,
  );
}

const since = (t: number | null) => {
  if (!t) return "Not synced yet.";
  const min = Math.round((Date.now() - t) / 60_000);
  return min < 1
    ? "Synced just now."
    : min < 60
      ? `Synced ${min} min ago.`
      : `Synced ${new Date(t).toLocaleString()}.`;
};

/** The "Sync with your phone" part of Settings: pairing, status, sync now, unpair. */
async function renderSync(box: HTMLElement) {
  const info = await send<{
    paired: boolean;
    autoSync: boolean;
    address?: string;
    lastSync?: number | null;
    lastError?: string;
  }>({
    type: "syncInfo",
  });
  const err = errorLine();
  const rerender = () => renderSync(box);

  if (!info.paired) {
    const pairWith = async (addr: string, button: HTMLButtonElement) => {
      const label = button.textContent;
      button.disabled = true;
      button.textContent = "Connecting…";
      err.textContent = "";
      try {
        const { code } = await send<{ code: string }>({
          type: "pairStart",
          address: addr,
        });
        showCode(code);
      } catch (e) {
        fail(err)(e);
        button.disabled = false;
        button.textContent = label;
      }
    };

    // Find the phone on the network, then pick it.
    const results = h("div", { class: "list" });
    const scanBtn = h("button", {
      class: "btn primary",
      textContent: "Scan for my phone",
    });
    scanBtn.onclick = async () => {
      scanBtn.disabled = true;
      scanBtn.textContent = "Searching your network…";
      err.textContent = "";
      results.replaceChildren(
        h("p", { class: "hint" }, "This takes up to about 15 seconds."),
      );
      const r = await send<{ phones: { address: string; name: string }[] }>({
        type: "scanPhones",
      }).catch((e) => {
        fail(err)(e);
        return { phones: [] };
      });
      scanBtn.disabled = false;
      scanBtn.textContent = "Scan again";
      results.replaceChildren(
        ...r.phones.map((p) => {
          const pick = h("button", { class: "mini", textContent: "Pair" });
          pick.onclick = () => pairWith(p.address, pick);
          return h(
            "div",
            { class: "entry" },
            h(
              "span",
              { class: "site" },
              `${p.name} · ${p.address.split(":")[0]}`,
            ),
            pick,
          );
        }),
        r.phones.length
          ? ""
          : h(
              "p",
              { class: "hint" },
              "No phone found. Check Vaultly is open and unlocked on your phone, Browser sync is on, and both are on the same Wi-Fi. Or type the address below.",
            ),
      );
    };

    const address = h("input", {
      placeholder: "Or type the address, e.g. 192.168.1.5:47321",
    });
    const pair = h("button", { class: "btn", textContent: "Pair" });
    pair.onclick = () => pairWith(address.value, pair);
    const showCode = (code: string) => {
      const yes = h("button", {
        class: "btn primary",
        textContent: "Codes match",
      });
      yes.onclick = async () => {
        yes.disabled = true;
        const r = await send<{ synced: boolean; problem?: string }>({
          type: "pairConfirm",
        }).catch((e) => ({
          synced: false,
          problem: String(e),
        }));
        await rerender();
        if (!r.synced && r.problem)
          box.append(h("p", { class: "error" }, r.problem));
      };
      box.replaceChildren(
        h("p", { class: "hint" }, "Your phone should show the same code:"),
        h("p", { class: "pair-code" }, `${code.slice(0, 3)} ${code.slice(3)}`),
        h(
          "p",
          { class: "hint" },
          "If it matches, press Codes match here and on your phone. If not, cancel: someone may be on your network.",
        ),
        h(
          "div",
          { class: "actions" },
          yes,
          h("button", {
            class: "btn",
            textContent: "Cancel",
            onclick: () => send({ type: "pairCancel" }).then(rerender),
          }),
        ),
      );
    };
    box.replaceChildren(
      h(
        "p",
        { class: "hint" },
        "On your phone: Settings → Browser sync, turn it on and tap Pair a browser. Then:",
      ),
      scanBtn,
      results,
      h("div", { class: "pw" }, address, pair),
      err,
    );
    return;
  }

  const now = h("button", { class: "btn primary", textContent: "Sync now" });
  now.onclick = async () => {
    now.disabled = true;
    now.textContent = "Syncing…";
    const r = await send<{ changed: number }>({ type: "syncNow" }).catch(
      () => null,
    );
    await rerender();
    if (r)
      box.prepend(
        h(
          "p",
          { class: "hint ok" },
          r.changed
            ? `${r.changed} logins updated.`
            : "Everything was already in sync.",
        ),
      );
  };
  const change = h("button", {
    class: "btn",
    textContent: "Change address",
    onclick: async () => {
      const a = await ask(
        "Your phone's address (shown in Vaultly → Settings → Browser sync):",
        { ok: "Save", value: info.address },
      );
      if (a)
        send({ type: "setSyncAddress", address: a }).then(rerender, fail(err));
    },
  });
  const unpairBtn = h("button", {
    class: "btn danger",
    textContent: "Unpair",
    onclick: async () => {
      if (
        (await ask(
          "Stop syncing with your phone? Logins stay in this browser.",
          { ok: "Unpair", danger: true },
        )) !== null
      )
        send({ type: "unpair" }).then(rerender);
    },
  });
  const auto = checkbox(info.autoSync);
  auto.onchange = () =>
    send({ type: "setAutoSync", on: auto.checked }).then(rerender, fail(err));
  box.replaceChildren(
    h(
      "p",
      { class: "hint" },
      `Paired with your phone at ${info.address}. ${since(info.lastSync ?? null)}`,
    ),
    option(
      auto,
      "Sync automatically",
      info.autoSync
        ? "Every minute and right after changes, while Vaultly is open on your phone."
        : "Off: only when you press Sync now. If your phone is also set to manual, tap Sync now there first.",
    ),
    info.lastError ? h("p", { class: "error" }, info.lastError) : "",
    err,
    h("div", { class: "actions" }, now, change, unpairBtn),
  );
}

// Lets the background notice the popup closing ("As soon as I close this popup").
// Reconnects if the background restarts, so it still sees the close.
const holdPort = (): void =>
  chrome.runtime.connect({ name: "popup" }).onDisconnect.addListener(holdPort);
holdPort();
savedTheme()
  .then((t) => applyTheme(t, document.documentElement))
  .then(start)
  .catch((e) => show(h("p", { class: "error" }, String(e))));
