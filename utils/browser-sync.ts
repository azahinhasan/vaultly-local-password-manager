import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { useEffect, useSyncExternalStore } from "react";
import { Platform } from "react-native";
import {
  localAddress,
  onSyncRequest,
  respondSync,
  startSyncServer,
  stopSyncServer,
  syncAvailable,
} from "../modules/vaultly-autofill";
import { mergeVaults, syncable, type Tombstone } from "./sync-merge";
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
} from "./sync-protocol";
import { isValidEntryShape } from "./vault-export";
import {
  loadEncryptedVault,
  loadTombstones,
  saveEncryptedVault,
  saveTombstones,
  type VaultEntry,
} from "./vault-storage";

// Browser sync, phone side. While the vault is unlocked and sync is on, a small
// server answers the paired browser extension on the same Wi-Fi.

const DEVICES_KEY = "syncDevices"; // SecureStore: holds each browser's key
const ENABLED_KEY = "browserSyncOn";
const PHONE_ID_KEY = "syncPhoneId";
const AUTO_KEY = "browserSyncAuto";
/** Manual mode: after Sync now on the phone, the browser has this long to sync. */
const MANUAL_WINDOW_MS = 2 * 60_000;
const PAIRING_MS = 3 * 60_000;
const random = (n: number) => Crypto.getRandomBytes(n);

interface Device {
  id: string;
  name: string;
  key: string;
  /** Highest message counter seen; a message must beat it (no replays). */
  counter: number;
  lastSync: number | null;
}

type Pairing =
  | { stage: "idle" }
  | { stage: "waiting"; expires: number; secretKey: Uint8Array; publicKey: Uint8Array; commit?: string; name?: string }
  | { stage: "confirm"; code: string; name: string; device: Device };

export interface SyncState {
  enabled: boolean;
  /** Off: syncs only after Sync now on the phone (and in the browser). */
  autoSync: boolean;
  /** Manual mode: syncing is allowed until this time (0 = not now). */
  readyUntil: number;
  /** What the browser should connect to, e.g. "192.168.1.5:47321". */
  address: string | null;
  pairing: { stage: "idle" } | { stage: "waiting" } | { stage: "confirm"; code: string; name: string };
  devices: { id: string; name: string; lastSync: number | null }[];
  error: string;
}

// ---- a small store the screens subscribe to ----
let pairing: Pairing = { stage: "idle" };
let state: SyncState = { enabled: false, autoSync: true, readyUntil: 0, address: null, pairing: { stage: "idle" }, devices: [], error: "" };
const listeners = new Set<() => void>();
const vaultListeners = new Set<() => void>();

async function refresh(patch: Partial<SyncState> = {}) {
  const devices = await loadDevices();
  state = {
    ...state,
    ...patch,
    address: localAddress() ? `${localAddress()}:${SYNC_PORT}` : null,
    pairing:
      pairing.stage === "confirm"
        ? { stage: "confirm", code: pairing.code, name: pairing.name }
        : { stage: pairing.stage },
    devices: devices.map(({ id, name, lastSync }) => ({ id, name, lastSync })),
  };
  listeners.forEach((fn) => fn());
}

export function useSyncState(): SyncState {
  useEffect(() => {
    AsyncStorage.multiGet([ENABLED_KEY, AUTO_KEY]).then(([[, on], [, auto]]) =>
      refresh({ enabled: on === "true", autoSync: auto !== "false" }),
    );
  }, []);
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
  );
}

/** Screens showing logins reload when a sync changed them. */
export function onVaultSynced(fn: () => void): () => void {
  vaultListeners.add(fn);
  return () => vaultListeners.delete(fn);
}

async function loadDevices(): Promise<Device[]> {
  try {
    return JSON.parse((await SecureStore.getItemAsync(DEVICES_KEY)) ?? "[]");
  } catch {
    return [];
  }
}
const saveDevices = (devices: Device[]) => SecureStore.setItemAsync(DEVICES_KEY, JSON.stringify(devices));

// ---- what the screens call ----
export async function setSyncEnabled(on: boolean) {
  await AsyncStorage.setItem(ENABLED_KEY, String(on));
  if (!on) pairing = { stage: "idle" };
  await refresh({ enabled: on, error: "" });
}

export async function setAutoSync(on: boolean) {
  await AsyncStorage.setItem(AUTO_KEY, String(on));
  await refresh({ autoSync: on, readyUntil: 0 });
}

/** Manual mode: let the browser sync for the next 2 minutes (it must press Sync now too). */
export function allowSyncNow() {
  refresh({ readyUntil: Date.now() + MANUAL_WINDOW_MS });
}

export function startPairing() {
  pairing = { stage: "waiting", expires: Date.now() + PAIRING_MS, ...newKeyPair(random) };
  refresh({ error: "" });
}

export function cancelPairing() {
  pairing = { stage: "idle" };
  refresh();
}

/** The user saw the same code on both screens. */
export async function confirmPairing() {
  if (pairing.stage !== "confirm") return;
  const device = pairing.device;
  const others = (await loadDevices()).filter((d) => d.id !== device.id);
  await saveDevices([...others, device]);
  pairing = { stage: "idle" };
  await refresh();
}

export async function forgetBrowser(id: string) {
  await saveDevices((await loadDevices()).filter((d) => d.id !== id));
  await refresh();
}

/** Used when the vault is erased, so no browser sends everything back. */
export async function forgetAllBrowsers() {
  await SecureStore.deleteItemAsync(DEVICES_KEY);
  await saveTombstones([]);
  pairing = { stage: "idle" };
  await refresh();
}

/** A random id for this phone, so a paired browser can find it again after its address changes. */
async function phoneId(): Promise<string> {
  let id = await AsyncStorage.getItem(PHONE_ID_KEY);
  if (!id) {
    id = bytesToHex(random(8));
    await AsyncStorage.setItem(PHONE_ID_KEY, id);
  }
  return id;
}
const phoneName = () => (Platform.constants as { Model?: string }).Model || "Android phone";

// ---- answering the browser ----
type Answer = { status: number; body: unknown };
const fail = (status: number, error: string): Answer => ({ status, body: { error } });

async function answer(path: string, raw: string, vaultKey: Uint8Array): Promise<Answer> {
  let req: Record<string, unknown>;
  try {
    req = JSON.parse(raw);
  } catch {
    return fail(400, "bad request");
  }

  // The extension's network scan: "is a Vaultly phone here?" No secrets, only
  // answered while sync is on and the vault unlocked (the server isn't running otherwise).
  if (path === "/hello") {
    return { status: 200, body: { vaultly: 1, name: phoneName(), phoneId: await phoneId() } };
  }

  if (path === "/pair/start") {
    if (pairing.stage !== "waiting" || Date.now() > pairing.expires) {
      return fail(403, "On your phone, open Settings → Browser sync and tap Pair a browser.");
    }
    if (typeof req.commit !== "string") return fail(400, "bad request");
    // One commit per pairing. Accepting a second would let someone who saw this phone's
    // public key try keys until the 6-digit codes match, defeating the commit.
    if (pairing.commit) {
      pairing = { stage: "idle" };
      refresh({ error: "Another device tried to pair at the same time, so pairing was stopped. Tap Pair a browser to try again." });
      return fail(409, "Pairing was interrupted. On your phone, tap Pair a browser again.");
    }
    pairing = { ...pairing, commit: req.commit, name: String(req.name ?? "Browser").slice(0, 60) };
    return { status: 200, body: { phonePublic: bytesToHex(pairing.publicKey), phoneId: await phoneId() } };
  }

  if (path === "/pair/finish") {
    if (pairing.stage !== "waiting" || Date.now() > pairing.expires || !pairing.commit || typeof req.browserPublic !== "string") {
      return fail(403, "Start pairing again.");
    }
    const browserPublic = hexToBytes(req.browserPublic);
    if (commitTo(browserPublic) !== pairing.commit) {
      pairing = { stage: "idle" };
      refresh();
      return fail(400, "Pairing failed. Start again.");
    }
    const { key, code, deviceId } = derivePairing(pairing.secretKey, browserPublic, browserPublic, pairing.publicKey);
    const name = pairing.name ?? "Browser";
    pairing = { stage: "confirm", code, name, device: { id: deviceId, name, key: bytesToHex(key), counter: 0, lastSync: null } };
    refresh();
    return { status: 200, body: {} };
  }

  if (path === "/sync") {
    const devices = await loadDevices();
    const device = devices.find((d) => d.id === req.device);
    if (!device) return fail(401, "This browser isn't paired. Check the code on your phone, or pair again.");
    const key = hexToBytes(device.key);
    let msg: { counter: number; entries: unknown[]; tombstones: Tombstone[] };
    try {
      msg = open(key, req as unknown as Sealed);
    } catch {
      return fail(400, "Couldn't read the message. Pair again.");
    }
    if (!(msg.counter > device.counter)) return fail(409, "Old message.");
    if (!state.autoSync && Date.now() > state.readyUntil) {
      return fail(423, "Sync is set to manual on your phone. Tap Sync now on the phone, then press Sync now here.");
    }

    // Trust boundary: only well-formed logins and tombstones get in.
    const remote = (Array.isArray(msg.entries) ? msg.entries : []).filter(isValidEntryShape) as VaultEntry[];
    const remoteTombs = (Array.isArray(msg.tombstones) ? msg.tombstones : []).filter(
      (t) => t && typeof t.id === "string" && typeof t.deletedAt === "number",
    );
    const merged = mergeVaults(await loadEncryptedVault(vaultKey), await loadTombstones(), remote, remoteTombs);
    await saveEncryptedVault(merged.entries, vaultKey, { fromSync: true });
    await saveTombstones(merged.tombstones);

    await saveDevices(devices.map((d) => (d.id === device.id ? { ...d, counter: msg.counter, lastSync: Date.now() } : d)));
    vaultListeners.forEach((fn) => fn());
    refresh({ readyUntil: 0 }); // manual mode: one sync per Sync now
    const reply = { counter: msg.counter, entries: syncable(merged.entries), tombstones: merged.tombstones };
    return { status: 200, body: seal(key, reply, random) };
  }

  return fail(404, "not found");
}

/**
 * Runs the sync server while the vault is unlocked and sync is on. Mounted
 * once at the root; locking the vault stops it.
 */
export function useBrowserSyncServer(vaultKey: Uint8Array | null) {
  const { enabled } = useSyncState();
  useEffect(() => {
    if (!syncAvailable || !enabled || !vaultKey) return;
    const sub = onSyncRequest(({ id, path, body }) => {
      answer(path, body, vaultKey)
        .catch(() => fail(500, "Something went wrong on the phone."))
        .then((a) => respondSync(id, a.status, JSON.stringify(a.body)));
    });
    try {
      startSyncServer(SYNC_PORT);
      refresh({ error: "" });
    } catch {
      refresh({ error: `Couldn't start sync (port ${SYNC_PORT} is busy).` });
    }
    return () => {
      sub.remove();
      stopSyncServer();
    };
  }, [enabled, vaultKey]);
}
