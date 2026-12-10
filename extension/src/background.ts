import { PLATFORM_TARGETS } from "../../constants/platforms.ts";
import {
  findExistingEntry,
  guessPlatformName,
  matchesTarget,
  normalizeSite,
  pickIdentifier,
  rankForTarget,
  type FieldKind,
} from "../../utils/autofill-match.ts";
import { planImport } from "../../utils/import-merge.ts";
import { buildRegistry, mainPinVictims, type Registry } from "../../utils/self-destruct-policy.ts";
import { loginsFromBrowserCsv } from "./csv.ts";
import { loginOf, newEntry, targetOf } from "./entries.ts";
import {
  createVault,
  exportKey,
  hashEntryPin,
  importKey,
  openVault,
  sealVault,
  throttleMs,
  unlockVault,
  type Entry,
  type StoredVault,
} from "./vault.ts";

// The vault key lives only in chrome.storage.session (memory; gone when the
// browser closes, never readable by content scripts) and auto-locks when idle.
const IDLE_MS = 15 * 60_000;
const PENDING_MS = 2 * 60_000;

// Web pages (content scripts) may only ask for these. Everything else (listing,
// editing, importing) is for the extension's own popup.
const PAGE_ALLOWED = new Set([
  "matches",
  "fill",
  "askProtectedFill",
  "offerSave",
  "pendingSave",
  "confirmSave",
  "dismissSave",
  "neverSave",
]);

type Sender = chrome.runtime.MessageSender;
interface Pending {
  url: string;
  login: string;
  password: string;
  at: number;
}
interface ProtectedFill {
  tabId: number;
  documentId: string;
  url: string;
  id: string;
  kind: FieldKind | null;
  at: number;
}

const stored = async (): Promise<StoredVault | undefined> =>
  (await chrome.storage.local.get("vault")).vault as StoredVault | undefined;

const lock = () => chrome.storage.session.remove(["key", "lastUsed"]);

async function startSession(key: CryptoKey) {
  await chrome.storage.session.set({ key: await exportKey(key), lastUsed: Date.now() });
}

async function getKey(): Promise<CryptoKey | null> {
  const { key, lastUsed } = await chrome.storage.session.get(["key", "lastUsed"]);
  if (typeof key !== "string") return null;
  if (Date.now() - Number(lastUsed) > IDLE_MS) {
    await lock();
    return null;
  }
  await chrome.storage.session.set({ lastUsed: Date.now() });
  return importKey(key);
}

async function needKey(): Promise<CryptoKey> {
  const key = await getKey();
  if (!key) throw new Error("Vaultly is locked.");
  return key;
}

async function load(key: CryptoKey): Promise<Entry[]> {
  const s = await stored();
  return s ? openVault(s, key) : [];
}

async function save(key: CryptoKey, entries: Entry[]) {
  const s = await stored();
  if (!s) throw new Error("No vault yet.");
  await chrome.storage.local.set({ vault: await sealVault(entries, key, s.salt) });
  // Keep the self-destruct list in step with the logins (it's needed while locked).
  const g = await guard();
  g.registry = buildRegistry(entries);
  for (const id of Object.keys(g.entryFails)) if (!entries.some((e) => e.id === id)) delete g.entryFails[id];
  await setGuard(g);
}

// ---- wrong-PIN rules, same as the app ----
// In local storage so restarting the browser doesn't reset them. No secrets:
// only counts, login ids and limits.
interface Guard {
  /** Wrong PINs/passwords in a row at any prompt, for the wait between tries. */
  fails: number;
  lockedUntil: number;
  /** Wrong master passwords in a row, for "delete after wrong PINs". */
  mainFails: number;
  /** Logins to delete at the next unlock (their limit was reached while locked). */
  pending: string[];
  /** Wrong own-PIN entries per login. */
  entryFails: Record<string, number>;
  registry: Registry;
}

async function guard(): Promise<Guard> {
  const saved = (await chrome.storage.local.get("guard")).guard as Partial<Guard> | undefined;
  return { fails: 0, lockedUntil: 0, mainFails: 0, pending: [], entryFails: {}, registry: {}, ...saved };
}
const setGuard = (g: Guard) => chrome.storage.local.set({ guard: g });

function checkWait(g: Guard) {
  const wait = Math.ceil((g.lockedUntil - Date.now()) / 1000);
  if (wait > 0) throw new Error(`Too many attempts. Try again in ${wait}s.`);
}
function noteWrong(g: Guard) {
  g.fails++;
  g.lockedUntil = Date.now() + throttleMs(g.fails);
}
function noteRight(g: Guard) {
  g.fails = 0;
  g.lockedUntil = 0;
}

async function deleteIds(key: CryptoKey, ids: string[]) {
  if (ids.length === 0) return;
  await save(key, (await load(key)).filter((e) => !ids.includes(e.id)));
}

/**
 * Checks the master password (at unlock, or a protected login without its own
 * PIN). Wrong: counts toward every login's "delete after wrong PINs" limit —
 * deleted now if the vault is open, otherwise at the next unlock. Silent, like the app.
 */
async function checkMaster(password: string, openKey: CryptoKey | null): Promise<CryptoKey | null> {
  const g = await guard();
  checkWait(g);
  const s = await stored();
  if (!s) throw new Error("No vault yet.");
  let key: CryptoKey;
  try {
    key = (await unlockVault(s, password)).key;
  } catch {
    noteWrong(g);
    g.mainFails++;
    const victims = mainPinVictims(g.registry, g.mainFails);
    if (!openKey) g.pending = [...new Set([...g.pending, ...victims])];
    await setGuard(g);
    if (openKey) await deleteIds(openKey, victims);
    return null;
  }
  const due = g.pending;
  noteRight(g);
  g.mainFails = 0;
  g.pending = [];
  await setGuard(g);
  await deleteIds(key, due); // before anything is shown
  return key;
}

/** The login if `secret` opens it (its own PIN, else the master password); null otherwise. */
async function checkEntry(key: CryptoKey, id: string, secret: string): Promise<Entry | null> {
  const entry = (await load(key)).find((e) => e.id === id);
  if (!entry) return null; // e.g. already self-destructed
  if (!entry.requirePin) return entry;
  if (!entry.customPin) return (await checkMaster(secret, key)) ? entry : null;

  const g = await guard();
  checkWait(g);
  if ((await hashEntryPin(secret, entry.customPin.salt)) === entry.customPin.hash) {
    noteRight(g);
    delete g.entryFails[id];
    await setGuard(g);
    return entry;
  }
  noteWrong(g);
  const n = (g.entryFails[id] ?? 0) + 1;
  g.entryFails[id] = n;
  await setGuard(g);
  if (entry.deleteAfterWrong && n >= entry.deleteAfterWrong) await deleteIds(key, [id]);
  return null;
}

// Sites where the user chose "Never for this site". Kept outside the vault so it
// works while locked; it lists sites only, never logins or passwords.
const neverList = async () => ((await chrome.storage.local.get("neverSave")).neverSave as string[] | undefined) ?? [];
const setNeverList = (sites: string[]) => chrome.storage.local.set({ neverSave: sites });
/** "m.facebook.com" is covered by "facebook.com". */
const isNever = (url: string, sites: string[]) => {
  const host = normalizeSite(url);
  return sites.some((s) => host === s || host.endsWith("." + s));
};

const pageUrl = (sender: Sender) => {
  if (!sender.url || !/^https?:/.test(sender.url)) throw new Error("Not a web page.");
  return sender.url;
};
const pendingKey = (sender: Sender) => `pending_${sender.tab?.id}`;

async function getPending(sender: Sender): Promise<Pending | null> {
  const p = (await chrome.storage.session.get(pendingKey(sender)))[pendingKey(sender)] as Pending | undefined;
  return p && Date.now() - p.at < PENDING_MS ? p : null;
}

async function getProtectedFill(tabId: unknown): Promise<ProtectedFill | null> {
  const p = (await chrome.storage.session.get("protectedFill")).protectedFill as ProtectedFill | undefined;
  return p && p.tabId === tabId && Date.now() - p.at < PENDING_MS ? p : null;
}

async function handle(msg: Record<string, any>, sender: Sender): Promise<unknown> { // eslint-disable-line @typescript-eslint/no-explicit-any
  switch (msg.type) {
    // ---- popup ----
    case "status":
      return { hasVault: !!(await stored()), unlocked: !!(await getKey()) };

    case "setup": {
      if (await stored()) throw new Error("A vault already exists.");
      if (String(msg.password).length < 10) throw new Error("Use at least 10 characters.");
      const { key, stored: vault } = await createVault(msg.password);
      await chrome.storage.local.set({ vault });
      await startSession(key);
      return {};
    }

    case "unlock": {
      const key = await checkMaster(String(msg.password), null);
      if (!key) throw new Error("Wrong master password.");
      await startSession(key);
      return {};
    }

    case "lock":
      await lock();
      return {};

    case "list":
      return { entries: await load(await needKey()) };

    case "checkEntry":
      return { ok: !!(await checkEntry(await needKey(), String(msg.id), String(msg.secret))) };

    case "upsert": {
      const key = await needKey();
      const entries = await load(key);
      const entry: Entry = { ...msg.entry, updatedAt: Date.now() };
      const i = entries.findIndex((e) => e.id === entry.id);
      if (i >= 0) entries[i] = entry;
      else entries.push(entry);
      await save(key, entries);
      const g = await guard();
      delete g.entryFails[entry.id]; // a saved edit starts the wrong-PIN count over (as in the app)
      await setGuard(g);
      return {};
    }

    case "remove":
      await deleteIds(await needKey(), [String(msg.id)]);
      return {};

    case "wipe": {
      const key = await checkMaster(String(msg.password), await needKey());
      if (!key) throw new Error("Wrong master password.");
      await save(key, []);
      return {};
    }

    case "import": {
      const key = await needKey();
      const entries = await load(key);
      const { logins, invalid } = loginsFromBrowserCsv(String(msg.csv));
      const { toAdd, duplicates } = planImport(
        entries,
        logins.map((l) => newEntry(l.url, l.username, l.password, l.name)),
      );
      if (toAdd.length > 0) await save(key, [...entries, ...toAdd]);
      return { added: toAdd.length, duplicates, invalid };
    }

    case "getBrowserSaving": {
      const d = await chrome.privacy.services.passwordSavingEnabled.get({});
      return {
        enabled: d.value,
        canChange: d.levelOfControl.endsWith("by_this_extension"),
      };
    }

    case "setBrowserSaving":
      await chrome.privacy.services.passwordSavingEnabled.set({ value: !!msg.enabled });
      return {};

    case "listNeverSave":
      return { sites: await neverList() };

    case "removeNeverSave":
      await setNeverList((await neverList()).filter((s) => s !== msg.site));
      return {};

    case "getProtectedFill": {
      const p = await getProtectedFill(msg.tabId);
      if (!p) return { has: false };
      const entry = (await load(await needKey())).find((e) => e.id === p.id);
      return entry
        ? { has: true, platform: entry.platform, hasCustomPin: !!entry.customPin }
        : { has: false };
    }

    case "fillProtected": {
      const p = await getProtectedFill(msg.tabId);
      if (!p) throw new Error("That page is gone. Click the login on the page again.");
      const entry = await checkEntry(await needKey(), p.id, String(msg.secret));
      if (!entry) return { ok: false };
      if (!matchesTarget(entry, targetOf(p.url), PLATFORM_TARGETS)) throw new Error("Not a login for this site.");
      await chrome.storage.session.remove("protectedFill");
      // Only to the exact page that asked, so a page loaded since can't receive it.
      await chrome.tabs.sendMessage(
        p.tabId,
        { type: "vaultlyFill", login: pickIdentifier(entry, p.kind), password: entry.password },
        { documentId: p.documentId },
      );
      return { ok: true };
    }

    // ---- web pages ----
    case "matches": {
      const key = await getKey();
      if (!key) return { locked: true };
      const { matches } = rankForTarget(await load(key), targetOf(pageUrl(sender)), PLATFORM_TARGETS);
      return {
        items: matches.map((e) => ({
          id: e.id,
          platform: e.platform,
          login: e.requirePin ? "" : loginOf(e), // protected: nothing shown before the PIN
          protected: !!e.requirePin,
        })),
      };
    }

    case "fill": {
      const entry = (await load(await needKey())).find((e) => e.id === msg.id);
      // Re-checked here so a page can only ever get its own logins.
      if (!entry || !matchesTarget(entry, targetOf(pageUrl(sender)), PLATFORM_TARGETS)) {
        throw new Error("Not a login for this site.");
      }
      if (entry.requirePin) throw new Error("This login needs its PIN.");
      return { login: pickIdentifier(entry, (msg.kind ?? null) as FieldKind | null), password: entry.password };
    }

    case "askProtectedFill": {
      // The PIN is typed in the extension's popup, never on the page (pages can see keystrokes).
      const fill: ProtectedFill = {
        tabId: sender.tab!.id!,
        documentId: sender.documentId!,
        url: pageUrl(sender),
        id: String(msg.id),
        kind: (msg.kind ?? null) as FieldKind | null,
        at: Date.now(),
      };
      await chrome.storage.session.set({ protectedFill: fill });
      const opened = await chrome.action.openPopup().then(
        () => true,
        () => false,
      );
      return { opened };
    }

    case "offerSave": {
      const url = pageUrl(sender);
      if (!msg.password || isNever(url, await neverList())) return {};
      const key = await getKey();
      if (key) {
        const existing = findExistingEntry(await load(key), targetOf(url), String(msg.login), PLATFORM_TARGETS);
        if (existing?.password === msg.password) return {}; // already saved
      }
      const pending: Pending = { url, login: String(msg.login), password: String(msg.password), at: Date.now() };
      await chrome.storage.session.set({ [pendingKey(sender)]: pending });
      return {};
    }

    case "pendingSave": {
      const p = await getPending(sender);
      if (!p) return { has: false };
      const name = guessPlatformName(targetOf(p.url), PLATFORM_TARGETS) || normalizeSite(p.url);
      return { has: true, platform: name, login: p.login };
    }

    case "confirmSave": {
      const p = await getPending(sender);
      if (!p) return { saved: false };
      const key = await getKey();
      if (!key) return { locked: true };
      const entries = await load(key);
      const existing = findExistingEntry(entries, targetOf(p.url), p.login, PLATFORM_TARGETS);
      if (existing) Object.assign(existing, { password: p.password, updatedAt: Date.now() });
      else entries.push(newEntry(p.url, p.login, p.password));
      await save(key, entries);
      await chrome.storage.session.remove(pendingKey(sender));
      return { saved: true, updated: !!existing };
    }

    case "neverSave": {
      const p = await getPending(sender);
      if (p) {
        const site = normalizeSite(p.url);
        const sites = await neverList();
        if (!sites.includes(site)) await setNeverList([...sites, site].sort());
      }
      await chrome.storage.session.remove(pendingKey(sender));
      return {};
    }

    case "dismissSave":
      await chrome.storage.session.remove(pendingKey(sender));
      return {};
  }
  throw new Error(`Unknown message: ${msg.type}`);
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const fromPage = !!sender.tab;
  if (sender.id !== chrome.runtime.id || (fromPage && !PAGE_ALLOWED.has(msg?.type))) return false;
  handle(msg, sender).then(sendResponse, (e) =>
    sendResponse({ error: e instanceof Error ? e.message : String(e) }),
  );
  return true; // async response
});

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove(`pending_${tabId}`);
});
