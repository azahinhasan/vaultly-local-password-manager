import { mergeTombstones, mergeVaults, syncable, type Tombstone } from "../../utils/sync-merge.ts";
import {
  bytesToHex,
  commitTo,
  derivePairing,
  hexToBytes,
  newKeyPair,
  open,
  seal,
  SYNC_PORT,
  type Sealed,
} from "../../utils/sync-protocol.ts";
import { prefixOf, scan, type Found, type Probe } from "./scan.ts";
import { isValidEntryShape } from "../../utils/entry-shape.ts";
import { openVault, sealVault, type Entry, type StoredVault } from "./vault.ts";

// Browser side of sync: the extension connects to the phone's address on the
// same Wi-Fi. The pairing key is kept encrypted with the vault key.

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

interface SyncConfig {
  address: string;
  /** The phone's own id, to recognise it after its address changes. */
  phoneId?: string;
  deviceId: string;
  key: string;
  /** Goes up with every message, so the phone rejects replays. */
  counter: number;
  lastSync: number | null;
}

export interface VaultAccess {
  load(key: CryptoKey): Promise<Entry[]>;
  /** fromSync: save a merge result as-is (no tombstones, no new sync). */
  save(key: CryptoKey, entries: Entry[], options?: { fromSync?: boolean }): Promise<void>;
}

// ---- deleted logins (ids only), so deletions reach the phone ----
export const tombstones = async (): Promise<Tombstone[]> =>
  ((await chrome.storage.local.get("tombstones")).tombstones as Tombstone[] | undefined) ?? [];
const setTombstones = (t: Tombstone[]) => chrome.storage.local.set({ tombstones: t });
export async function addTombstones(ids: string[]) {
  if (ids.length === 0) return;
  const now = Date.now();
  await setTombstones(mergeTombstones(await tombstones(), ids.map((id) => ({ id, deletedAt: now }))));
}

// ---- pairing settings (encrypted with the vault key) ----
async function loadConfig(key: CryptoKey): Promise<SyncConfig | null> {
  const s = (await chrome.storage.local.get("syncConfig")).syncConfig as StoredVault | undefined;
  return s ? openVault<SyncConfig>(s, key) : null;
}
const saveConfig = async (key: CryptoKey, cfg: SyncConfig) =>
  chrome.storage.local.set({ syncConfig: await sealVault(cfg, key, "") });

export const unpair = () => chrome.storage.local.remove("syncConfig");

/** "192.168.1.5" or "http://192.168.1.5:47321/" -> "192.168.1.5:47321". */
export function normalizeAddress(input: string): string {
  let a = input.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  if (!a) throw new Error("Type the address shown on your phone.");
  if (!/:\d+$/.test(a)) a += `:${SYNC_PORT}`;
  return a;
}

/** Nothing answered at that address (as opposed to the phone answering with an error). */
class Unreachable extends Error {}

async function post<T>(address: string, path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`http://${address}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Unreachable(
      `Can't reach your phone at ${address}. Check that Vaultly is open and unlocked there, Browser sync is on, and both are on the same Wi-Fi.`,
    );
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Your phone answered with an error (${res.status}).`);
  return data;
}

function deviceName() {
  const ua = (navigator as Navigator & { userAgentData?: { brands: { brand: string }[]; platform: string } })
    .userAgentData;
  const brand = ua?.brands.find((b) => /Brave|Edge|Opera|Chrome/.test(b.brand))?.brand.replace("Google ", "") ?? "Browser";
  return ua?.platform ? `${brand} on ${ua.platform}` : brand;
}

// ---- finding the phone ----
const probe: Probe = async (address, timeoutMs) => {
  const start = Date.now();
  try {
    const res = await fetch(`http://${address}/hello`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await res.json().catch(() => null);
    return data?.vaultly === 1 && typeof data.phoneId === "string"
      ? { name: String(data.name ?? "Phone").slice(0, 60), phoneId: data.phoneId }
      : "alive";
  } catch {
    // Refused quickly = a device is there; ran out of time = probably nothing.
    return Date.now() - start < timeoutMs - 50 ? "alive" : null;
  }
};

/** Vaultly phones (sync on, unlocked) on this network. */
export const scanForPhones = (): Promise<Found[]> => scan(probe, SYNC_PORT);

/**
 * The paired phone's new address, if it moved. Looks in the same range first.
 * In the background at most every 10 minutes, so a closed app doesn't cause constant scans.
 */
async function findMovedPhone(cfg: SyncConfig, manual: boolean): Promise<string | null> {
  if (!cfg.phoneId) return null;
  const { lastRescan } = await chrome.storage.session.get("lastRescan");
  if (!manual && Date.now() - Number(lastRescan ?? 0) < 10 * 60_000) return null;
  await chrome.storage.session.set({ lastRescan: Date.now() });
  const near = await scan(probe, SYNC_PORT, { prefixes: [prefixOf(cfg.address)] });
  const all = near.some((f) => f.phoneId === cfg.phoneId) || !manual ? near : await scanForPhones();
  return all.find((f) => f.phoneId === cfg.phoneId)?.address ?? null;
}

// ---- pairing ----
interface PendingPair {
  address: string;
  phoneId?: string;
  key: string;
  deviceId: string;
}

/** Talks to the phone and returns the 6-digit code to compare. */
export async function pairStart(input: string): Promise<{ code: string }> {
  const address = normalizeAddress(input);
  const mine = newKeyPair(random);
  const { phonePublic, phoneId } = await post<{ phonePublic: string; phoneId?: string }>(address, "/pair/start", {
    commit: commitTo(mine.publicKey),
    name: deviceName(),
  });
  const theirs = hexToBytes(phonePublic);
  await post(address, "/pair/finish", { browserPublic: bytesToHex(mine.publicKey) });
  const { key, code, deviceId } = derivePairing(mine.secretKey, theirs, mine.publicKey, theirs);
  const pending: PendingPair = { address, phoneId, key: bytesToHex(key), deviceId };
  await chrome.storage.session.set({ pendingPair: pending });
  return { code };
}

export async function pairConfirm(vaultKey: CryptoKey) {
  const p = (await chrome.storage.session.get("pendingPair")).pendingPair as PendingPair | undefined;
  if (!p) throw new Error("Start pairing again.");
  await saveConfig(vaultKey, { ...p, counter: 0, lastSync: null });
  await chrome.storage.session.remove("pendingPair");
}

export const pairCancel = () => chrome.storage.session.remove("pendingPair");

export async function setAddress(vaultKey: CryptoKey, input: string) {
  const cfg = await loadConfig(vaultKey);
  if (!cfg) throw new Error("Not paired with a phone.");
  await saveConfig(vaultKey, { ...cfg, address: normalizeAddress(input) });
}

export async function syncInfo(vaultKey: CryptoKey) {
  const cfg = await loadConfig(vaultKey);
  const { syncError } = await chrome.storage.session.get("syncError");
  return cfg
    ? { paired: true, address: cfg.address, lastSync: cfg.lastSync, lastError: String(syncError ?? "") }
    : { paired: false };
}

// ---- syncing ----
let running: Promise<{ changed: number }> | null = null;

/** One sync at a time (the alarm and the Sync button could overlap). */
export function syncNow(vaultKey: CryptoKey, vault: VaultAccess, manual = false): Promise<{ changed: number }> {
  running ??= doSync(vaultKey, vault, manual)
    .then(
      async (r) => {
        await chrome.storage.session.set({ syncError: "" });
        return r;
      },
      async (e) => {
        await chrome.storage.session.set({ syncError: e instanceof Error ? e.message : String(e) });
        throw e;
      },
    )
    .finally(() => (running = null));
  return running;
}

/**
 * For a master password change: waits out a sync in progress (it holds the old
 * key), then returns the pairing settings sealed with the new key (null if unpaired).
 */
export async function resealConfig(oldKey: CryptoKey, newKey: CryptoKey): Promise<StoredVault | null> {
  await running?.catch(() => {});
  const cfg = await loadConfig(oldKey);
  return cfg ? sealVault(cfg, newKey, "") : null;
}

async function doSync(vaultKey: CryptoKey, vault: VaultAccess, manual: boolean): Promise<{ changed: number }> {
  const cfg = await loadConfig(vaultKey);
  if (!cfg) throw new Error("Not paired with a phone.");
  const key = hexToBytes(cfg.key);
  // Saved before sending, so a lost answer never reuses the number.
  cfg.counter += 1;
  await saveConfig(vaultKey, cfg);

  const before = await vault.load(vaultKey);
  const sent = seal(key, { counter: cfg.counter, entries: syncable(before), tombstones: await tombstones() }, random);
  let reply: Sealed;
  try {
    reply = await post<Sealed>(cfg.address, "/sync", { device: cfg.deviceId, ...sent });
  } catch (e) {
    // The router may have given the phone a new address: find it and try once more.
    const moved = e instanceof Unreachable ? await findMovedPhone(cfg, manual) : null;
    if (!moved) throw e;
    cfg.address = moved;
    await saveConfig(vaultKey, cfg);
    reply = await post<Sealed>(moved, "/sync", { device: cfg.deviceId, ...sent });
  }
  const msg = open<{ counter: number; entries: Entry[]; tombstones: Tombstone[] }>(key, reply);
  if (msg.counter !== cfg.counter) throw new Error("Unexpected answer from the phone. Try again.");

  // Same checks as the phone applies to what this browser sends.
  const valid = (Array.isArray(msg.entries) ? msg.entries : []).filter(
    (e) => isValidEntryShape(e) && typeof e.id === "string",
  );
  // Merge with the vault as it is now (it may have changed while waiting).
  const merged = mergeVaults(await vault.load(vaultKey), await tombstones(), valid, msg.tombstones ?? []);
  await vault.save(vaultKey, merged.entries, { fromSync: true });
  await setTombstones(merged.tombstones);
  await saveConfig(vaultKey, { ...cfg, lastSync: Date.now() });

  const was = new Map(before.map((e) => [e.id, JSON.stringify(e)]));
  const changed =
    merged.entries.filter((e) => was.get(e.id) !== JSON.stringify(e)).length +
    before.filter((e) => !merged.entries.some((m) => m.id === e.id)).length;
  return { changed };
}
