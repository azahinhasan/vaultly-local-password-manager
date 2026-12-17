// Emergency kit: a backup file locked with a long random backup code that the
// user writes down. Shared by the app and the extension (no React Native
// imports), so a backup from either side restores on the other.
//
// The code is 24 characters of Crockford base32: 120 random bits. That's far
// beyond guessing, so unlike a 6-digit PIN the file is safe wherever it's kept,
// and a fast key derivation (HKDF) is enough.
import { gcm } from "@noble/ciphers/aes.js";
import { bytesToHex, bytesToUtf8, hexToBytes, utf8ToBytes } from "@noble/ciphers/utils.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // no I, L, O, U: nothing to misread
const LENGTH = 24;

type Random = (n: number) => Uint8Array;

/** A new code, shown as XXXX-XXXX-XXXX-XXXX-XXXX-XXXX. */
export function makeBackupCode(random: Random): string {
  // 256 is a multiple of 32, so `& 31` keeps every character equally likely.
  const chars = [...random(LENGTH)].map((b) => ALPHABET[b & 31]).join("");
  return formatBackupCode(chars);
}

export const formatBackupCode = (code: string) => code.match(/.{1,4}/g)!.join("-");

/** Reads a typed code: any case, spaces or dashes, and O/I/L typed for 0/1. null if it can't be one. */
export function normalizeBackupCode(input: string): string | null {
  const code = input
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  return code.length === LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}

const fileKey = (code: string, salt: Uint8Array) => hkdf(sha256, utf8ToBytes(code), salt, utf8ToBytes("vaultly-backup-v1"), 32);

interface BackupFile {
  vaultly: "backup";
  version: 1;
  createdAt: number;
  salt: string;
  iv: string;
  data: string;
}

export function isBackupFile(text: string): boolean {
  try {
    const f = JSON.parse(text);
    return f?.vaultly === "backup" && f.version === 1;
  } catch {
    return false;
  }
}

/** The file's text. `code` may be formatted or not. */
export function sealBackup(entries: unknown[], code: string, random: Random, now: number = Date.now()): string {
  const plain = normalizeBackupCode(code);
  if (!plain) throw new Error("Invalid backup code.");
  const salt = random(16);
  const iv = random(12);
  const data = gcm(fileKey(plain, salt), iv).encrypt(utf8ToBytes(JSON.stringify(entries)));
  const file: BackupFile = { vaultly: "backup", version: 1, createdAt: now, salt: bytesToHex(salt), iv: bytesToHex(iv), data: bytesToHex(data) };
  return JSON.stringify(file);
}

/** The entries inside (check each before use). Throws with a readable message on a wrong code or a damaged file. */
export function openBackup(text: string, code: string): { entries: unknown[]; createdAt: number } {
  if (!isBackupFile(text)) throw new Error("That file isn't a Vaultly backup.");
  const plain = normalizeBackupCode(code);
  if (!plain) throw new Error("A backup code is 24 letters and numbers, like ABCD-1234-…");
  const f = JSON.parse(text) as BackupFile;
  let json: string;
  try {
    json = bytesToUtf8(gcm(fileKey(plain, hexToBytes(f.salt)), hexToBytes(f.iv)).decrypt(hexToBytes(f.data)));
  } catch {
    throw new Error("That code doesn't open this backup. Check it for typos, or try the code from when the backup was made.");
  }
  const entries = JSON.parse(json);
  if (!Array.isArray(entries)) throw new Error("That backup is damaged.");
  return { entries, createdAt: f.createdAt };
}

/** "today", "yesterday", "12 days ago", or "never". */
export function backupAge(lastBackupAt: number | null, now: number = Date.now()): string {
  if (!lastBackupAt) return "never";
  const days = Math.floor((now - lastBackupAt) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}

/** Time for a reminder: there's something to lose and no backup in the last 30 days. */
export const backupDue = (lastBackupAt: number | null, entryCount: number, now: number = Date.now()) =>
  entryCount > 0 && (!lastBackupAt || now - lastBackupAt > 30 * 86_400_000);
