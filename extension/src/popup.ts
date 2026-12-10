import { PLATFORM_TARGETS } from "../../constants/platforms.ts";
import { rankForTarget } from "../../utils/autofill-match.ts";
import { importSummary } from "../../utils/import-merge.ts";
import { generatePassword } from "../../utils/password.ts";
import { isValidLimit, MAX_WRONG_LIMIT } from "../../utils/self-destruct-policy.ts";
import { loginOf, targetOf } from "./entries.ts";
import { send } from "./send.ts";
import { makeEntryPin, type Entry } from "./vault.ts";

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

const show = (...nodes: Node[]) => {
  app.replaceChildren(...nodes);
  app.querySelector<HTMLInputElement>("input:not([type=checkbox])")?.focus();
};
const errorLine = () => h("p", { class: "error" });
const fail = (line: HTMLElement) => (e: unknown) => {
  line.textContent = e instanceof Error ? e.message : String(e);
};
const checkbox = (checked: boolean) => h("input", { type: "checkbox", checked });
const option = (box: HTMLInputElement, title: string, hint: string) =>
  h("label", { class: "check" }, box, h("span", {}, title, h("small", {}, hint)));

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function start() {
  const { hasVault, unlocked } = await send<{ hasVault: boolean; unlocked: boolean }>({ type: "status" });
  if (!hasVault) return setupView();
  if (!unlocked) return unlockView();

  // A protected login was clicked on the page: its PIN is asked here, not on the page.
  const tab = await activeTab();
  const pf = await send<{ has: boolean; platform?: string; hasCustomPin?: boolean }>({
    type: "getProtectedFill",
    tabId: tab?.id,
  });
  if (pf.has) {
    const filled = await askSecret(`Fill ${pf.platform}`, !!pf.hasCustomPin, async (secret) =>
      (await send<{ ok: boolean }>({ type: "fillProtected", tabId: tab?.id, secret })).ok,
    );
    if (filled) return window.close();
  }
  listView();
}

function setupView() {
  const pw = h("input", { type: "password", placeholder: "Master password (10+ characters)" });
  const again = h("input", { type: "password", placeholder: "Type it again" });
  const err = errorLine();
  const create = h("button", { class: "btn primary", textContent: "Create vault" });
  create.onclick = () => {
    if (pw.value !== again.value) return void (err.textContent = "The passwords don't match.");
    send({ type: "setup", password: pw.value }).then(() => listView(), fail(err));
  };
  show(
    h("h1", {}, "Set up Vaultly"),
    h("p", { class: "hint" }, "Your master password encrypts every login in this browser. There is no way to recover it, so pick one you will remember."),
    pw,
    again,
    err,
    create,
  );
}

function unlockView() {
  const pw = h("input", { type: "password", placeholder: "Master password" });
  const err = errorLine();
  const go = h("button", { class: "btn primary", textContent: "Unlock" });
  const unlock = () => {
    go.disabled = true;
    err.textContent = "";
    send({ type: "unlock", password: pw.value })
      .then(() => start(), fail(err))
      .finally(() => (go.disabled = false));
  };
  go.onclick = unlock;
  // Braces matter: an on* handler that returns false cancels the keypress.
  pw.onkeydown = (e) => {
    if (e.key === "Enter") unlock();
  };
  show(h("h1", {}, "Vaultly is locked"), pw, err, go);
}

/**
 * Asks for a login's own PIN or the master password. Resolves true once
 * `verify` accepts it, false on Cancel. Wrong entries are counted by the
 * background (wait between tries, self-destruct) and never say how many are left.
 */
function askSecret(title: string, hasCustomPin: boolean, verify: (secret: string) => Promise<boolean>): Promise<boolean> {
  return new Promise((resolve) => {
    const input = h("input", {
      type: "password",
      placeholder: hasCustomPin ? "6-digit PIN for this login" : "Master password",
      ...(hasCustomPin ? { inputMode: "numeric", maxLength: 6 } : {}),
    });
    const err = errorLine();
    const ok = h("button", { class: "btn primary", textContent: "Continue" });
    const submit = async () => {
      ok.disabled = true;
      err.textContent = "";
      try {
        if (await verify(input.value)) return resolve(true);
        err.textContent = hasCustomPin ? "Incorrect PIN." : "Wrong master password.";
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
      h("p", { class: "hint" }, hasCustomPin ? "This login has its own PIN." : "Enter your master password to continue."),
      input,
      err,
      h("div", { class: "actions" }, ok, h("button", { class: "btn", textContent: "Cancel", onclick: () => resolve(false) })),
    );
  });
}

const unlockEntry = (e: Entry) =>
  !e.requirePin
    ? Promise.resolve(true)
    : askSecret(`${e.platform}: PIN required`, !!e.customPin, async (secret) =>
        (await send<{ ok: boolean }>({ type: "checkEntry", id: e.id, secret })).ok,
      );

async function listView(message = "") {
  const { entries } = await send<{ entries: Entry[] }>({ type: "list" });
  const tab = await activeTab();
  const url = tab?.url && /^https?:/.test(tab.url) ? tab.url : null;
  // Logins for the open site first.
  const { matches, others } = url
    ? rankForTarget(entries, targetOf(url), PLATFORM_TARGETS)
    : { matches: [] as Entry[], others: entries };
  const sorted = [...matches, ...others.sort((a, b) => a.platform.localeCompare(b.platform))];

  const search = h("input", { type: "search", placeholder: `Search ${entries.length} logins` });
  const list = h("div", { class: "list" });
  const status = h("p", { class: "hint", textContent: message });

  // Protected logins ask for their PIN first, then come back to the list.
  const copy = async (e: Entry, label: string, value: string) => {
    if (!(await unlockEntry(e))) return void listView();
    await navigator.clipboard.writeText(value);
    if (e.requirePin) listView(`${label} copied`);
    else status.textContent = `${label} copied`;
  };
  const open = async (e: Entry) => ((await unlockEntry(e)) ? editView(e) : listView());

  const render = () => {
    const q = search.value.trim().toLowerCase();
    // Protected logins match by name only, so searching can't reveal their details (as in the app).
    const shown = sorted.filter((e) =>
      (e.requirePin ? [e.platform] : [e.platform, e.username, e.email, e.phone, e.website]).some((v) =>
        v?.toLowerCase().includes(q),
      ),
    );
    list.replaceChildren(
      ...shown.map((e) => {
        const login = loginOf(e);
        const sub = e.requirePin ? "🔒 Protected · PIN required" : login || "No username";
        return h(
          "div",
          { class: "entry" },
          h(
            "button",
            { class: "entry-main", onclick: () => open(e) },
            h("b", {}, e.platform, matches.includes(e) ? " · this site" : ""),
            h("span", {}, sub, e.noSync ? " · not synced" : ""),
          ),
          !!login && h("button", { class: "mini", textContent: "User", title: "Copy username", onclick: () => copy(e, "Username", login) }),
          h("button", { class: "mini", textContent: "Pass", title: "Copy password", onclick: () => copy(e, "Password", e.password) }),
        );
      }),
      shown.length ? "" : h("p", { class: "hint" }, entries.length ? "No matches." : "No logins yet. Add one, or import from your browser in Settings."),
    );
  };
  search.oninput = render;
  render();

  show(
    h(
      "div",
      { class: "top" },
      h("h1", {}, "Vaultly"),
      h("button", { class: "btn", textContent: "+ Add", onclick: () => editView(null, url) }),
      h("button", { class: "btn", textContent: "Settings", onclick: settingsView }),
      h("button", { class: "btn", textContent: "Lock", onclick: () => send({ type: "lock" }).then(unlockView) }),
    ),
    search,
    status,
    list,
  );
}

function editView(entry: Entry | null, url: string | null = null) {
  const field = (label: string, input: HTMLInputElement | HTMLTextAreaElement) =>
    h("label", {}, h("span", {}, label), input);
  const site = url ? new URL(url).hostname.replace(/^www\./, "") : "";
  const platform = h("input", { value: entry?.platform ?? "" });
  const username = h("input", { value: entry?.username ?? "" });
  const email = h("input", { type: "email", value: entry?.email ?? "" });
  const phone = h("input", { type: "tel", value: entry?.phone ?? "" });
  const password = h("input", { type: "password", value: entry?.password ?? "" });
  const website = h("input", { value: entry?.website ?? site, placeholder: "example.com" });
  const notes = h("textarea", { value: entry?.notes ?? "" });
  const sync = checkbox(!entry?.noSync);
  const err = errorLine();

  const gen = h("button", { class: "mini", textContent: "Generate" });
  gen.onclick = () => {
    password.value = generatePassword((n) => crypto.getRandomValues(new Uint8Array(n)));
    password.type = "text";
  };
  const reveal = h("button", { class: "mini", textContent: "Show" });
  reveal.onclick = () => (password.type = password.type === "password" ? "text" : "password");

  // ---- protection (same options as the app) ----
  const requirePin = checkbox(!!entry?.requirePin);
  let customPin = entry?.customPin ?? null;
  const pinState = h("small");
  const newPin = h("input", { type: "password", inputMode: "numeric", maxLength: 6, placeholder: "New 6-digit PIN (optional)" });
  const newPin2 = h("input", { type: "password", inputMode: "numeric", maxLength: 6, placeholder: "Same PIN again" });
  const removePin = h("button", { class: "mini", textContent: "Remove its PIN" });
  const pinBox = h("div", { class: "sub" }, pinState, newPin, newPin2, removePin);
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
  const limit = h("input", { type: "number", min: "1", max: String(MAX_WRONG_LIMIT), value: String(entry?.deleteAfterWrong ?? 5) });
  const limitWarn = h("small", { class: "error" });
  const limitBox = h("div", { class: "sub" }, h("small", {}, "Wrong PINs before it is deleted"), limit, limitWarn);
  const refreshLimit = () => {
    limitBox.hidden = !selfDestruct.checked;
    const n = Number(limit.value);
    limitWarn.textContent = n > 0 && n <= 2 ? "Careful: a typo could delete this login." : "";
  };
  selfDestruct.onchange = limit.oninput = refreshLimit;
  refreshLimit();

  const save = h("button", { class: "btn primary", textContent: "Save" });
  save.onclick = async () => {
    if (!platform.value.trim()) return void (err.textContent = "Enter a name.");
    if (!password.value) return void (err.textContent = "Enter a password.");
    const wrongLimit = Number(limit.value);
    if (selfDestruct.checked && !isValidLimit(wrongLimit)) {
      return void (err.textContent = `Enter how many wrong PINs before deleting (1 to ${MAX_WRONG_LIMIT}).`);
    }
    if (requirePin.checked && newPin.value) {
      if (!/^\d{6}$/.test(newPin.value)) return void (err.textContent = "The login's PIN must be 6 digits.");
      if (newPin.value !== newPin2.value) return void (err.textContent = "The PINs don't match.");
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
      updatedAt: Date.now(),
      ...(sync.checked ? {} : { noSync: true }),
      ...(requirePin.checked ? { requirePin: true, ...(customPin ? { customPin } : {}) } : {}),
      ...(selfDestruct.checked ? { deleteAfterWrong: wrongLimit } : {}),
    };
    send({ type: "upsert", entry: updated }).then(() => listView(), fail(err));
  };

  const del =
    entry &&
    h("button", {
      class: "btn danger",
      textContent: "Delete",
      onclick: () => {
        if (confirm(`Delete ${entry.platform}?`)) send({ type: "remove", id: entry.id }).then(() => listView(), fail(err));
      },
    });

  show(
    h("h1", {}, entry ? "Edit login" : "Add login"),
    field("Name", platform),
    field("Username", username),
    field("Email", email),
    field("Phone", phone),
    h("label", {}, h("span", {}, "Password"), h("div", { class: "pw" }, password, reveal, gen)),
    field("Website", website),
    field("Notes", notes),
    option(sync, "Sync with my phone", "Off: this login stays only in this browser and is never synced."),
    option(requirePin, "Require PIN to view or use", "Asks before showing, copying, opening or filling this login."),
    pinBox,
    option(
      selfDestruct,
      "Delete after wrong PINs",
      "Silently deletes this login with no warning. Counts wrong master passwords and, if set, this login's own PIN.",
    ),
    limitBox,
    err,
    h("div", { class: "actions" }, save, h("button", { class: "btn", textContent: "Cancel", onclick: () => listView() }), del),
  );
}

async function settingsView() {
  const status = h("p", { class: "hint" });

  // Turning off the browser's own "Save password?" so Vaultly is the one asking.
  const saving = await send<{ enabled: boolean; canChange: boolean }>({ type: "getBrowserSaving" });
  const stopBrowser = checkbox(!saving.enabled);
  stopBrowser.disabled = !saving.canChange;
  stopBrowser.onchange = () =>
    send({ type: "setBrowserSaving", enabled: !stopBrowser.checked }).catch(fail(status));
  // chrome:// pages open in Brave too (it maps them to brave://).
  const openPage = (path: string) => () => chrome.tabs.create({ url: `chrome://password-manager/${path}` });

  const file = h("input", { type: "file", accept: ".csv,text/csv" });
  file.onchange = async () => {
    const f = file.files?.[0];
    if (!f) return;
    status.textContent = "Importing…";
    send<{ added: number; duplicates: number; invalid: number }>({ type: "import", csv: await f.text() }).then(
      (r) =>
        (status.textContent = `${importSummary(r.added, r.duplicates, r.invalid)}. Now delete the CSV file: it isn't encrypted.`),
      fail(status),
    );
    file.value = ""; // picking the same file again re-runs the import
  };

  // Sites set to "Never for this site" on the save bar; removing one turns the offer back on.
  const neverBox = h("div", { class: "list" });
  const renderNever = async () => {
    const { sites } = await send<{ sites: string[] }>({ type: "listNeverSave" });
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
            onclick: () => send({ type: "removeNeverSave", site }).then(renderNever),
          }),
        ),
      ),
      sites.length ? "" : h("p", { class: "hint" }, "None. Sites you pick \"Never for this site\" on show up here."),
    );
  };
  await renderNever();

  const wipePassword = h("input", { type: "password", placeholder: "Master password" });
  const wipeErr = errorLine();
  const wipe = h("button", { class: "btn danger-fill", textContent: "Delete all logins" });
  wipe.onclick = () => {
    wipeErr.textContent = "";
    if (!confirm("Delete every login in this browser? This can't be undone.")) return;
    send({ type: "wipe", password: wipePassword.value }).then(() => listView("All logins deleted."), fail(wipeErr));
    wipePassword.value = "";
  };

  show(
    h("div", { class: "top" }, h("h1", {}, "Settings"), h("button", { class: "btn", textContent: "Back", onclick: () => listView() })),

    h("h2", {}, "Use Vaultly instead of the browser"),
    option(
      stopBrowser,
      "Stop the browser asking to save passwords",
      saving.canChange
        ? "Also stops its \"suggested strong password\". Vaultly offers to save instead."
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
      h("li", {}, "Check that Vaultly fills your logins (import them below first)."),
      h("li", {}, "Delete the passwords saved in the browser.", " ", h("button", { class: "mini", textContent: "Open saved passwords", onclick: openPage("passwords") })),
      h("li", {}, "Turn off \"Offer to save passwords\" and \"Sign in automatically\".", " ", h("button", { class: "mini", textContent: "Open password settings", onclick: openPage("settings") })),
    ),

    h("h2", {}, "Never offer to save on"),
    neverBox,

    h("h2", {}, "Import from Chrome or Brave"),
    h(
      "p",
      { class: "hint" },
      "In the browser's password settings choose Export passwords, then pick the CSV file here. Logins you already have are skipped.",
    ),
    file,
    status,

    h("h2", {}, "Delete all logins"),
    h("p", { class: "hint" }, "Removes every login from this browser. It can't be undone. Your master password stays the same."),
    wipePassword,
    wipeErr,
    wipe,

    h("p", { class: "hint" }, "Vaultly locks after 15 minutes without use and when the browser closes."),
  );
}

start().catch((e) => show(h("p", { class: "error" }, String(e))));
