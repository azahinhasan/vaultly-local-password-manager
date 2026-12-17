import AsyncStorage from "@react-native-async-storage/async-storage";
import { carryHistory, type PasswordChange } from "./password-history";
import type { AddressData, CardData, ItemKind } from "./vault-items";
import type { TotpConfig } from "./totp";
import { gcm } from "@noble/ciphers/aes.js";
import {
  bytesToHex,
  bytesToUtf8,
  hexToBytes,
  utf8ToBytes,
} from "@noble/ciphers/utils.js";
import * as Crypto from "expo-crypto";
import { syncSelfDestructRegistry } from "./self-destruct-registry";
import { mergeTombstones, type Tombstone } from "./sync-merge";

export interface VaultEntry {
  id: string;
  platform: string;
  /** Both are optional. */
  username?: string;
  email?: string;
  /** Needs a manual PIN before the entry can be revealed, copied, opened or autofilled. */
  requirePin?: boolean;
  /** Opt-in: silently delete this entry after this many wrong PIN entries (1-99). */
  deleteAfterWrong?: number;
  /** Optional PIN for just this entry (salted hash), used instead of the main PIN. */
  customPin?: { salt: string; hash: string };
  /** Some sites log in with a phone number instead of (or as well as) a username/email. */
  phone?: string;
  password: string;
  notes?: string;
  /** Website domain or Android app package this login is for, used by autofill. */
  website?: string;
  /** Custom color for a manually-entered platform; ignored for fixed platforms. */
  color?: string;
  /** Last change (ms), set on save. When syncing with the browser, the newest change wins. */
  updatedAt?: number;
  /** True: stays on this phone only, never synced with the browser. */
  noSync?: boolean;
  /** Earlier passwords, newest first (see password-history.ts). */
  history?: PasswordChange[];
  /** 2FA key for this login's 6-digit codes (see totp.ts). */
  totp?: TotpConfig;
  /** True: the 2FA key syncs too. Off by default: it stays on this device. */
  totpSync?: boolean;
  /** Set for cards, addresses and secure notes (password is then ""); unset for logins. */
  kind?: ItemKind;
  card?: CardData;
  address?: AddressData;
}

interface EncryptedVault {
  ciphertext: string;
  iv: string;
}

const VAULT_STORAGE_KEY = "encryptedVault";
const IV_LENGTH = 12;

export async function encryptVault(
  vault: VaultEntry[],
  key: Uint8Array,
): Promise<EncryptedVault> {
  const iv = Crypto.getRandomBytes(IV_LENGTH);
  const plaintext = utf8ToBytes(JSON.stringify(vault));
  const ciphertext = gcm(key, iv).encrypt(plaintext);

  return {
    ciphertext: bytesToHex(ciphertext),
    iv: bytesToHex(iv),
  };
}

export async function decryptVault(
  ciphertext: string,
  iv: string,
  key: Uint8Array,
): Promise<VaultEntry[]> {
  const plaintext = gcm(key, hexToBytes(iv)).decrypt(hexToBytes(ciphertext));
  return JSON.parse(bytesToUtf8(plaintext));
}

const TOMBSTONES_KEY = "vaultTombstones";

/** Deleted login ids (no secrets), so deletions reach the browser on the next sync. */
export async function loadTombstones(): Promise<Tombstone[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(TOMBSTONES_KEY)) ?? "[]");
  } catch {
    return [];
  }
}

export async function saveTombstones(tombstones: Tombstone[]): Promise<void> {
  // shortcut: never pruned; a few bytes per deleted login. Prune old ones if it ever matters.
  await AsyncStorage.setItem(TOMBSTONES_KEY, JSON.stringify(tombstones));
}

/** Same content, ignoring updatedAt and key order. */
const sameContent = (a: VaultEntry, b: VaultEntry) => {
  const canon = (e: VaultEntry) =>
    JSON.stringify(
      Object.entries(e)
        .filter(([k, v]) => k !== "updatedAt" && v !== undefined)
        .sort(([x], [y]) => x.localeCompare(y)),
    );
  return canon(a) === canon(b);
};

interface SaveOptions {
  /** Saving a sync result: keep its times, add no tombstones. */
  fromSync?: boolean;
  /** Erasing the vault: delete here only, not on the browser. */
  localOnly?: boolean;
}

/**
 * Every save goes through here, so this is where changes are dated and
 * deletions remembered for sync: compared with what was stored before.
 */
export async function saveEncryptedVault(
  vault: VaultEntry[],
  key: Uint8Array,
  options: SaveOptions = {},
): Promise<void> {
  if (!options.fromSync) {
    // Unreadable with this key (e.g. while changing the PIN): leave times alone.
    const before = await loadEncryptedVault(key).catch(() => null);
    if (before) {
      const now = Date.now();
      const old = new Map(before.map((e) => [e.id, e]));
      vault = vault.map((next) => {
        const prev = old.get(next.id);
        const e = carryHistory(prev, next, now); // a replaced password goes to history
        const changed = prev ? !sameContent(prev, e) : !e.updatedAt;
        return changed ? { ...e, updatedAt: now } : e;
      });
      const ids = new Set(vault.map((e) => e.id));
      const gone = before.filter((e) => !ids.has(e.id) && !e.noSync);
      if (gone.length > 0 && !options.localOnly) {
        await saveTombstones(
          mergeTombstones(await loadTombstones(), gone.map((e) => ({ id: e.id, deletedAt: now }))),
        );
      }
    }
  }
  const encrypted = await encryptVault(vault, key);
  await AsyncStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(encrypted));
  await syncSelfDestructRegistry(vault);
}

export async function loadEncryptedVault(
  key: Uint8Array,
): Promise<VaultEntry[]> {
  const raw = await AsyncStorage.getItem(VAULT_STORAGE_KEY);
  if (!raw) {
    return [];
  }

  const { ciphertext, iv }: EncryptedVault = JSON.parse(raw);
  return decryptVault(ciphertext, iv, key);
}
