// The browser's encrypted vault: AES-GCM, key derived from the master password
// with PBKDF2-SHA256. A browser has no hardware key store like the phone, so
// the password (not a short PIN) and the high iteration count are the defence
// against someone who copies the browser profile.

import type { PasswordChange } from "../../utils/password-history.ts";
import type { AddressData, CardData, ItemKind } from "../../utils/vault-items.ts";
import type { TotpConfig } from "../../utils/totp.ts";

export interface Entry {
  id: string;
  platform: string;
  username?: string;
  email?: string;
  phone?: string;
  password: string;
  notes?: string;
  /** Website domain this login is for, used by autofill. */
  website?: string;
  /** Last change (ms). When syncing with the phone, the newest change wins. */
  updatedAt: number;
  /** True: this login stays on the device it was saved on and is never synced. */
  noSync?: boolean;
  // The three below mean the same as in the app, in the same format, so they sync as-is.
  /** Needs a PIN (or the master password) before it can be shown, copied, opened or filled. */
  requirePin?: boolean;
  /** Its own 6-digit PIN, used instead of the master password (salted hash). */
  customPin?: { salt: string; hash: string };
  /** Silently delete after this many wrong PINs in a row (1-99). */
  deleteAfterWrong?: number;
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

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Same as the app's hashPin: PBKDF2-SHA256, 10,000 rounds, the hex salt used as text. */
export async function hashEntryPin(pin: string, salt: string): Promise<string> {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 10_000 },
    base,
    256,
  );
  return hex(new Uint8Array(bits));
}

export async function makeEntryPin(pin: string): Promise<{ salt: string; hash: string }> {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return { salt, hash: await hashEntryPin(pin, salt) };
}

/** After 5 wrong PINs in a row, wait 30 s, then 60 s… up to 5 min (same as the app's PIN prompts). */
export const throttleMs = (fails: number) => (fails < 5 ? 0 : Math.min(300, 30 * (fails - 4)) * 1000);

export interface StoredVault {
  salt: string;
  iv: string;
  data: string;
}

const ITERATIONS = 600_000;

const toB64 = (bytes: Uint8Array): string => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS },
    base,
    { name: "AES-GCM", length: 256 },
    true, // exported into chrome.storage.session (memory only) while unlocked
    ["encrypt", "decrypt"],
  );
}

/** Encrypts the logins (or any JSON, e.g. the sync settings) with the vault key. */
export async function sealVault(entries: unknown, key: CryptoKey, salt: string): Promise<StoredVault> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(JSON.stringify(entries)),
  );
  return { salt, iv: toB64(iv), data: toB64(new Uint8Array(data)) };
}

/** Throws when the key is wrong (AES-GCM authentication fails). */
export async function openVault<T = Entry[]>(stored: StoredVault, key: CryptoKey): Promise<T> {
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromB64(stored.iv) },
    key,
    fromB64(stored.data),
  );
  return JSON.parse(new TextDecoder().decode(plain));
}

export async function createVault(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(password, salt);
  return { key, stored: await sealVault([], key, toB64(salt)) };
}

/** Throws on a wrong password. */
export async function unlockVault(stored: StoredVault, password: string) {
  const key = await deriveKey(password, fromB64(stored.salt));
  return { key, entries: await openVault(stored, key) };
}

export const exportKey = async (key: CryptoKey) =>
  toB64(new Uint8Array(await crypto.subtle.exportKey("raw", key)));

export const importKey = (raw: string) =>
  crypto.subtle.importKey("raw", fromB64(raw), "AES-GCM", true, ["encrypt", "decrypt"]);
