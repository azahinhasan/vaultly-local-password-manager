import { PLATFORM_TARGETS } from "../../constants/platforms.ts";
import {
  loginToUpdate,
  guessPlatformName,
  matchesTarget,
  normalizeSite,
  pickIdentifier,
  rankForTarget,
  type FieldKind,
} from "../../utils/autofill-match.ts";
import { planImport } from "../../utils/import-merge.ts";
import { removeDuplicates } from "../../utils/sync-merge.ts";
import { carryHistory } from "../../utils/password-history.ts";
import { lookalikeOf, registrable } from "../../utils/phishing.ts";
import { addressFromPage, itemSummary, sameAddress, type AddressData } from "../../utils/vault-items.ts";
import { totpCode } from "../../utils/totp.ts";
import { formatBackupCode, makeBackupCode, normalizeBackupCode, openBackup, sealBackup } from "../../utils/recovery-kit.ts";
import { isValidEntryShape } from "../../utils/entry-shape.ts";
import { buildRegistry, mainPinVictims, type Registry } from "../../utils/self-destruct-policy.ts";
import { readImportFile } from "../../utils/import-file.ts";
import { DEFAULT_LOCK, keepUntil, lockOption } from "./lock.ts";
import {
  addTombstones,
  pairCancel,
  pairConfirm,
  pairStart,
  scanForPhones,
  resealConfig,
  setAddress,
  syncInfo,
  syncNow,
  unpair,
  type VaultAccess,
} from "./sync.ts";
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

// The vault key lives in chrome.storage.session (memory; gone when the browser
// closes, never readable by content scripts). How long it stays is the user's
// "Lock Vaultly" choice (lock.ts); only the day/never choices also save it to
// local storage so it survives a restart.
const PENDING_MS = 2 * 60_000;

// Web pages (content scripts) may only ask for these. Everything else (listing,
// editing, importing) is for the extension's own popup.
const PAGE_ALLOWED = new Set([
  "matches",
  "fill",
  "askProtectedFill",
  "offerSave",
  "offerAddress",
  "pendingSave",
  "confirmSave",
  "dismissSave",
  "confirmAddress",
  "dismissAddress",
  "neverSave",
  "phishCheck",
  "trustSite",
  "itemsFor",
  "fillItem",
  "fillCode",
]);

type Sender = chrome.runtime.MessageSender;
interface Pending {
  url: string;
  login: string;
  password: string;
  /** The password it replaces, from a change-password form. */
  current?: string;
  /** Made by Vaultly, so the user has no other copy: its question never closes by itself. */
  generated?: boolean;
  at: number;
}
/** A typed address, kept apart from a login: one sign-up form can have both. */
interface PendingAddress {
  url: string;
  address: AddressData;
  at: number;
}
interface ProtectedFill {
  tabId: number;
  documentId: string;
  url: string;
  id: string;
  kind: FieldKind | null;
  /** Set: not a fill, but this new password to save in the login. */
  update?: string;
  at: number;
}

const stored = async (): Promise<StoredVault | undefined> =>
  (await chrome.storage.local.get("vault")).vault as StoredVault | undefined;

interface Remembered {
  key: string;
  /** null = never locks */
  until: number | null;
}

const currentLock = async () => lockOption((await chrome.storage.local.get("lockAfter")).lockAfter ?? DEFAULT_LOCK);

async function lock() {
  await chrome.storage.session.remove(["key", "lastUsed"]);
  await chrome.storage.local.remove("remembered");
}

/** Saves (or forgets) the key on disk to match the "Lock Vaultly" choice. */
async function applyLockChoice(rawKey: string) {
  const o = await currentLock();
  if (o.keepMs) {
    const remembered: Remembered = { key: rawKey, until: keepUntil(o, Date.now()) };
    await chrome.storage.local.set({ remembered });
  } else {
    await chrome.storage.local.remove("remembered");
  }
}

async function startSession(key: CryptoKey) {
  const raw = await exportKey(key);
  await chrome.storage.session.set({ key: raw, lastUsed: Date.now() });
  await applyLockChoice(raw);
}

/** touch=false: background syncing doesn't count as use, so idle auto-lock still happens. */
async function getKey(touch = true): Promise<CryptoKey | null> {
  const o = await currentLock();
  const now = Date.now();
  let { key } = await chrome.storage.session.get("key");
  const { lastUsed } = await chrome.storage.session.get("lastUsed");
  if (o.keepMs) {
    // Day/never choices: the saved key decides, also after a browser restart.
    const r = (await chrome.storage.local.get("remembered")).remembered as Remembered | undefined;
    if (!r || (r.until !== null && now > r.until)) {
      await lock();
      return null;
    }
    if (typeof key !== "string") {
      key = r.key;
      await chrome.storage.session.set({ key, lastUsed: now });
    }
  } else {
    if (typeof key !== "string") return null;
    if (o.idleMs && now - Number(lastUsed) > o.idleMs) {
      await lock();
      return null;
    }
  }
  if (touch) await chrome.storage.session.set({ lastUsed: now });
  return importKey(key as string);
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

interface SaveOptions {
  /** A sync result: saved as-is, no tombstones, no new sync. */
  fromSync?: boolean;
  /** "Delete all logins": here only, not on the phone. */
  localOnly?: boolean;
}

async function save(key: CryptoKey, entries: Entry[], options: SaveOptions = {}) {
  const s = await stored();
  if (!s) throw new Error("No vault yet.");
  if (!options.fromSync) {
    const before = await load(key);
    const old = new Map(before.map((e) => [e.id, e]));
    const now = Date.now();
    entries = entries.map((e) => carryHistory(old.get(e.id), e, now)); // a replaced password goes to history
    if (!options.localOnly) {
      // Remember deletions so they reach the phone.
      const ids = new Set(entries.map((e) => e.id));
      await addTombstones(before.filter((e) => !ids.has(e.id) && !e.noSync).map((e) => e.id));
    }
  }
  await chrome.storage.local.set({ vault: await sealVault(entries, key, s.salt) });
  // Keep the self-destruct list in step with the logins (it's needed while locked).
  const g = await guard();
  g.registry = buildRegistry(entries);
  for (const id of Object.keys(g.entryFails)) if (!entries.some((e) => e.id === id)) delete g.entryFails[id];
  await setGuard(g);
  if (!options.fromSync) scheduleSync();
}

// ---- sync with the phone: shortly after each change, every minute, and on demand ----
const vaultAccess: VaultAccess = { load, save };
let syncTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(backgroundSync, 1500);
}

/** Automatic sync is on unless turned off in Settings (then only Sync now syncs). */
const autoSyncOn = async () => (await chrome.storage.local.get("autoSync")).autoSync !== false;

/** Quietly, when unlocked, paired and automatic; problems show in Settings. */
async function backgroundSync() {
  const key = await getKey(false);
  if (!key || !(await autoSyncOn()) || !(await chrome.storage.local.get("syncConfig")).syncConfig) return;
  await syncNow(key, vaultAccess).catch(() => {});
}

chrome.alarms.create("sync", { periodInMinutes: 1 });
// "As soon as I close this popup": the popup holds a port open; it drops when the popup closes.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "popup") return;
  port.onDisconnect.addListener(async () => {
    if ((await currentLock()).onClose) await lock();
  });
});

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "sync") backgroundSync();
});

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
// ---- emergency kit (recovery-kit.ts): the backup code is kept sealed with the vault key ----
async function loadBackupCode(key: CryptoKey): Promise<string | null> {
  const { backupCode } = await chrome.storage.local.get<{ backupCode?: StoredVault }>("backupCode");
  return backupCode ? openVault<string>(backupCode, key).catch(() => null) : null;
}

async function saveBackupCode(key: CryptoKey, code: string) {
  await chrome.storage.local.set({ backupCode: await sealVault(code, key, "") });
}

const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));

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
const pendingAddressKey = (sender: Sender) => `pendingAddress_${sender.tab?.id}`;

// ---- fake-site warning ----
const KNOWN_DOMAINS = Object.values(PLATFORM_TARGETS).flatMap((t) => t.domains);
const trustedSites = async () => ((await chrome.storage.local.get("trustedSites")).trustedSites ?? []) as string[];

/**
 * The real site this page imitates, or null. Compared with the built-in
 * platforms and, only while unlocked, the user's saved sites (they're never
 * stored unencrypted just for this). Sites the user said to trust are skipped.
 */
async function lookalikeFor(url: string, key: CryptoKey | null): Promise<string | null> {
  const host = new URL(url).hostname;
  if ((await trustedSites()).includes(registrable(host).domain)) return null;
  const saved = key ? (await load(key)).flatMap((e) => (e.website ? [normalizeSite(e.website)] : [])) : [];
  return lookalikeOf(host, [...KNOWN_DOMAINS, ...saved]);
}

async function getPending(sender: Sender): Promise<Pending | null> {
  const p = (await chrome.storage.session.get(pendingKey(sender)))[pendingKey(sender)] as Pending | undefined;
  return p && Date.now() - p.at < PENDING_MS ? p : null;
}

const loginFor = (entries: Entry[], p: Pending) =>
  loginToUpdate(entries, targetOf(p.url), { username: p.login, password: p.password, current: p.current }, PLATFORM_TARGETS);

async function getPendingAddress(sender: Sender): Promise<PendingAddress | null> {
  const k = pendingAddressKey(sender);
  const p = (await chrome.storage.session.get(k))[k] as PendingAddress | undefined;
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
      if (msg.lockAfter) await chrome.storage.local.set({ lockAfter: lockOption(msg.lockAfter).value });
      if (String(msg.password).length < 8) throw new Error("Use at least 8 characters.");
      const { key, stored: vault } = await createVault(msg.password);
      await chrome.storage.local.set({ vault });
      await startSession(key);
      return {};
    }

    case "unlock": {
      const key = await checkMaster(String(msg.password), null);
      if (!key) throw new Error("Wrong master password.");
      if (msg.lockAfter) await chrome.storage.local.set({ lockAfter: lockOption(msg.lockAfter).value });
      await startSession(key);
      scheduleSync();
      return {};
    }

    case "lock":
      await lock();
      return {};

    case "getLockAfter":
      return { lockAfter: (await currentLock()).value };

    case "setLockAfter": {
      // Changing it while unlocked applies now: saves or forgets the key on disk.
      const key = await needKey();
      await chrome.storage.local.set({ lockAfter: lockOption(msg.lockAfter).value });
      await applyLockChoice(await exportKey(key));
      await chrome.storage.session.set({ lastUsed: Date.now() });
      return {};
    }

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

    case "clearHistory": {
      const key = await needKey();
      const entries = await load(key);
      const e = entries.find((x) => x.id === msg.id);
      if (!e) throw new Error("That login no longer exists.");
      e.history = [];
      e.updatedAt = Date.now(); // so the phone clears it too
      await save(key, entries);
      return {};
    }

    case "changeMaster": {
      // Same check as unlock: wrong guesses count toward throttling and self-destruct.
      const old = await checkMaster(String(msg.current), await needKey());
      if (!old) throw new Error("The current master password is wrong.");
      const next = String(msg.next);
      if (next.length < 8) throw new Error("Use at least 8 characters.");
      const { key, stored: fresh } = await createVault(next); // new salt, new key
      const syncConfig = await resealConfig(old, key); // also waits for a running sync
      const vault = await sealVault(await load(old), key, fresh.salt);
      const code = await loadBackupCode(old);
      // One write, so the logins, pairing and backup code never end up under different passwords.
      await chrome.storage.local.set<Record<string, unknown>>({
        vault,
        ...(syncConfig ? { syncConfig } : {}),
        ...(code ? { backupCode: await sealVault(code, key, "") } : {}),
      });
      await startSession(key); // also replaces a key kept for "1 day…never"
      return {};
    }

    case "wipe": {
      const key = await checkMaster(String(msg.password), await needKey());
      if (!key) throw new Error("Wrong master password.");
      await save(key, [], { localOnly: true });
      await unpair(); // or the phone would send everything back on the next sync
      return {};
    }

    case "backupInfo": {
      const key = await needKey();
      const { lastBackupAt } = await chrome.storage.local.get<{ lastBackupAt?: number }>("lastBackupAt");
      return { hasCode: !!(await loadBackupCode(key)), lastBackupAt: lastBackupAt ?? null };
    }

    // Seeing or making a code needs the master password, as the phone asks for its PIN.
    case "showBackupCode": {
      const key = await checkMaster(String(msg.password), await needKey());
      if (!key) throw new Error("Wrong master password.");
      return { code: await loadBackupCode(key) };
    }

    case "newBackupCode": {
      const key = await checkMaster(String(msg.password), await needKey());
      if (!key) throw new Error("Wrong master password.");
      return { code: makeBackupCode(randomBytes) }; // kept only once the user has written it down
    }

    case "saveBackupCode": {
      const code = normalizeBackupCode(String(msg.code));
      if (!code) throw new Error("A backup code is 24 letters and numbers, like ABCD-1234-…");
      await saveBackupCode(await needKey(), formatBackupCode(code));
      return {};
    }

    case "makeBackup": {
      const key = await needKey();
      const code = await loadBackupCode(key);
      if (!code) throw new Error("Make a backup code first.");
      const entries = await load(key);
      if (!entries.length) throw new Error("Your vault is empty.");
      await chrome.storage.local.set({ lastBackupAt: Date.now() });
      return { file: sealBackup(entries, code, randomBytes) };
    }

    // Opens with the typed code, else this browser's own. Restored items get new ids, so a
    // deletion remembered for sync can't remove them, and items already here are skipped.
    case "restoreBackup": {
      const key = await needKey();
      const typed = msg.code ? String(msg.code) : null;
      const code = typed ?? (await loadBackupCode(key));
      if (!code) return { needCode: true };
      let opened;
      try {
        opened = openBackup(String(msg.file), code);
      } catch (e) {
        if (!typed && /doesn't open/.test(String(e))) return { needCode: true };
        throw e;
      }
      const valid = opened.entries.filter(isValidEntryShape) as Entry[];
      const now = Date.now();
      const incoming = valid.map((e) => ({ ...e, id: crypto.randomUUID(), updatedAt: e.updatedAt ?? now }));
      const entries = await load(key);
      const { toAdd, duplicates } = planImport(entries, incoming);
      if (toAdd.length) await save(key, [...entries, ...toAdd]);
      // A new browser takes the code it was restored with, so the same paper keeps working.
      if (typed && !(await loadBackupCode(key))) await saveBackupCode(key, formatBackupCode(normalizeBackupCode(typed)!));
      return { added: toAdd.length, duplicates, invalid: opened.entries.length - valid.length };
    }

    case "removeDuplicates": {
      // apply=false only counts, so the popup can ask first.
      const key = await needKey();
      const { entries, removed } = removeDuplicates(await load(key));
      if (msg.apply && removed.length) await save(key, entries); // deletions sync to the phone
      return { count: removed.length };
    }

    case "import": {
      const key = await needKey();
      const entries = await load(key);
      const file = readImportFile(String(msg.text));
      const incoming: Entry[] = file.entries.map((e) => ({ ...e, id: crypto.randomUUID() }));
      const { toAdd, duplicates, different } = planImport(entries, incoming);
      if (toAdd.length > 0) await save(key, [...entries, ...toAdd]);
      return { added: toAdd.length, duplicates, different, invalid: file.invalid };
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

    case "listTrusted":
      return { sites: await trustedSites() };

    case "removeTrusted":
      await chrome.storage.local.set({ trustedSites: (await trustedSites()).filter((s) => s !== msg.site) });
      return {};

    case "syncInfo":
      return { ...(await syncInfo(await needKey())), autoSync: await autoSyncOn() };

    case "setAutoSync":
      await chrome.storage.local.set({ autoSync: !!msg.on });
      if (msg.on) scheduleSync();
      return {};

    case "pairStart":
      await needKey();
      return pairStart(String(msg.address));

    case "pairConfirm": {
      const key = await needKey();
      await pairConfirm(key);
      // The phone may not have pressed "Codes match" yet; that error shows in Settings.
      return syncNow(key, vaultAccess).then(
        (r) => ({ synced: true, ...r }),
        (e) => ({ synced: false, problem: e instanceof Error ? e.message : String(e) }),
      );
    }

    case "pairCancel":
      await pairCancel();
      return {};

    case "syncNow":
      return syncNow(await needKey(), vaultAccess, true);

    case "scanPhones":
      await needKey();
      return { phones: await scanForPhones() };

    case "setSyncAddress":
      await setAddress(await needKey(), String(msg.address));
      return {};

    case "unpair":
      await needKey();
      await unpair();
      return {};

    case "getProtectedFill": {
      const p = await getProtectedFill(msg.tabId);
      if (!p) return { has: false };
      const entry = (await load(await needKey())).find((e) => e.id === p.id);
      return entry
        ? { has: true, platform: entry.platform, hasCustomPin: !!entry.customPin, update: p.update !== undefined }
        : { has: false };
    }

    case "fillProtected": {
      const p = await getProtectedFill(msg.tabId);
      if (!p) throw new Error("That page is gone. Click the login on the page again.");
      const entry = await checkEntry(await needKey(), p.id, String(msg.secret));
      if (!entry) return { ok: false };
      if (!matchesTarget(entry, targetOf(p.url), PLATFORM_TARGETS)) throw new Error("Not a login for this site.");
      await chrome.storage.session.remove("protectedFill");
      if (p.update !== undefined) {
        const key = await needKey();
        const { id, update } = p;
        await save(key, (await load(key)).map((e) => (e.id === id ? { ...e, password: update, updatedAt: Date.now() } : e)));
        return { ok: true };
      }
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
          hasCode: !!e.totp,
        })),
      };
    }

    case "fillCode": {
      // A 2FA code, never the key. Same checks as "fill": this site's own login, no PIN needed.
      const entry = (await load(await needKey())).find((e) => e.id === msg.id);
      if (!entry?.totp || !matchesTarget(entry, targetOf(pageUrl(sender)), PLATFORM_TARGETS)) {
        throw new Error("No 2FA code for this site.");
      }
      if (entry.requirePin) throw new Error("This login needs its PIN.");
      return { code: totpCode(entry.totp).code };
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

    case "phishCheck": {
      const url = pageUrl(sender);
      const real = await lookalikeFor(url, await getKey(false)); // a check isn't "use": no idle reset
      return real ? { lookalike: real, site: registrable(new URL(url).hostname).domain } : {};
    }

    // Cards and addresses for a checkout form. Cards only on https pages; never on
    // a suspected fake site; protected items only through the popup.
    case "itemsFor": {
      const key = await getKey();
      if (!key) return { locked: true };
      const url = pageUrl(sender);
      const kind = msg.kind === "card" ? "card" : "address";
      if (kind === "card" && !url.startsWith("https:")) return { insecure: true };
      if (await lookalikeFor(url, key)) return { items: [] };
      const items = (await load(key))
        .filter((e) => e.kind === kind && !e.requirePin)
        .map((e) => ({ id: e.id, label: e.platform, sub: itemSummary(e) }));
      return { items };
    }

    case "fillItem": {
      const key = await getKey();
      if (!key) throw new Error("Vaultly is locked.");
      const url = pageUrl(sender);
      const e = (await load(key)).find((x) => x.id === msg.id);
      // Re-checked here: the page only names an id, it can't choose what it gets.
      if (!e || e.requirePin || (e.kind !== "card" && e.kind !== "address")) throw new Error("Not available here.");
      if (e.kind === "card" && !url.startsWith("https:")) throw new Error("Cards are only filled on https pages.");
      if (await lookalikeFor(url, key)) throw new Error("Not filled on a suspected fake site.");
      return e.kind === "card" ? { card: e.card } : { address: e.address };
    }

    case "trustSite": {
      const site = registrable(new URL(pageUrl(sender)).hostname).domain;
      const sites = await trustedSites();
      if (!sites.includes(site)) await chrome.storage.local.set({ trustedSites: [...sites, site].sort() });
      return {};
    }

    case "offerSave": {
      const url = pageUrl(sender);
      if (!msg.generated) {
        // On a fake site: never offer to save, and warn if a real password was just typed.
        const key = await getKey(false);
        const real = await lookalikeFor(url, key);
        if (real) {
          const typedReal =
            !!key &&
            (await load(key)).some(
              (e) => [msg.password, msg.current].includes(e.password) && matchesTarget(e, { webDomain: real, packageName: null }, PLATFORM_TARGETS),
            );
          return { lookalike: real, phished: typedReal };
        }
      }
      // A password Vaultly just generated is always offered: losing it would lock the user out.
      if (!msg.password || (!msg.generated && isNever(url, await neverList()))) return {};
      const before = await getPending(sender);
      const pending: Pending = {
        url,
        login: String(msg.login),
        password: String(msg.password),
        ...(msg.current ? { current: String(msg.current) } : {}),
        // Offered again when the form is sent, then without the mark.
        generated: !!msg.generated || (!!before?.generated && before.password === msg.password),
        at: Date.now(),
      };
      const key = await getKey();
      if (key && loginFor(await load(key), pending).entry?.password === pending.password) return {}; // already saved
      await chrome.storage.session.set({ [pendingKey(sender)]: pending });
      return {};
    }

    case "offerAddress": {
      const url = pageUrl(sender);
      const address = addressFromPage(msg.address);
      if (!address || isNever(url, await neverList())) return {};
      const key = await getKey(false);
      if (await lookalikeFor(url, key)) return {};
      if (key && (await load(key)).some((e) => e.address && sameAddress(e.address, address))) return {}; // already saved
      const pending: PendingAddress = { url, address, at: Date.now() };
      await chrome.storage.session.set({ [pendingAddressKey(sender)]: pending });
      return {};
    }

    case "confirmAddress": {
      const p = await getPendingAddress(sender);
      if (!p) return { saved: false };
      const key = await getKey();
      if (!key) return { locked: true };
      const entries = await load(key);
      // Checked again: it couldn't be compared if Vaultly was locked when it was typed.
      if (!entries.some((e) => e.address && sameAddress(e.address, p.address))) {
        const platform = p.address.fullName || "Address";
        entries.push({ id: crypto.randomUUID(), kind: "address", platform, password: "", address: p.address, updatedAt: Date.now() });
        await save(key, entries);
      }
      await chrome.storage.session.remove(pendingAddressKey(sender));
      return { saved: true };
    }

    case "dismissAddress":
      await chrome.storage.session.remove(pendingAddressKey(sender));
      return {};

    case "pendingSave": {
      const p = await getPending(sender);
      if (!p) {
        const a = await getPendingAddress(sender);
        return a ? { has: true, address: itemSummary({ kind: "address", platform: "", address: a.address }) } : { has: false };
      }
      const name = guessPlatformName(targetOf(p.url), PLATFORM_TARGETS) || normalizeSite(p.url);
      const key = await getKey(false);
      const { entry, choices } = key ? loginFor(await load(key), p) : { choices: [] };
      const label = (e: Entry) => (e.requirePin ? "Protected login" : loginOf(e) || "No username");
      return {
        has: true,
        platform: entry?.platform ?? name,
        login: entry ? label(entry) : p.login,
        update: !!entry,
        keepOpen: !!p.generated,
        choices: choices.map((e) => ({ id: e.id, platform: e.platform, login: label(e) })),
      };
    }

    case "confirmSave": {
      const p = await getPending(sender);
      if (!p) return { saved: false };
      const key = await getKey();
      if (!key) return { locked: true };
      const entries = await load(key);
      // Worked out again here: the page's answer only counts for one of this site's own logins.
      const { entry, choices } = loginFor(entries, p);
      if (!entry && choices.length > 0 && msg.id === undefined) return { ask: true }; // was locked when first shown
      const existing = entry ?? choices.find((e) => e.id === msg.id);
      if (!existing && msg.id !== undefined && msg.id !== "new") return { saved: false };
      if (existing?.requirePin) {
        // Its PIN is typed in the popup, never on the page (as in askProtectedFill).
        const fill: ProtectedFill = {
          tabId: sender.tab!.id!,
          documentId: sender.documentId!,
          url: p.url,
          id: existing.id,
          kind: null,
          update: p.password,
          at: Date.now(),
        };
        await chrome.storage.session.set({ protectedFill: fill });
        await chrome.storage.session.remove(pendingKey(sender));
        const opened = await chrome.action.openPopup().then(
          () => true,
          () => false,
        );
        return { needsPin: true, opened };
      }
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
  chrome.storage.session.remove([`pending_${tabId}`, `pendingAddress_${tabId}`]);
});
