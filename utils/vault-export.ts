import { isValidEntryShape as isValidEntry } from "./entry-shape";
import * as Crypto from "expo-crypto";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { readImportFile } from "./import-file";
import { deriveVaultKey } from "./pin-utils";
import { formatBackupCode, normalizeBackupCode, openBackup } from "./recovery-kit";
import { decryptVault, VaultEntry } from "./vault-storage";

interface EncryptedVaultFile {
  ciphertext: string;
  iv: string;
  salt: string;
}

export function isValidEntryShape(value: unknown): value is VaultEntry {
  return isValidEntry(value);
}

async function shareAndCleanup(file: File): Promise<void> {
  const isAvailable = await Sharing.isAvailableAsync();
  if (!isAvailable) {
    throw new Error("Sharing isn't available on this device.");
  }

  try {
    await Sharing.shareAsync(file.uri);
  } finally {
    if (file.exists) {
      file.delete();
    }
  }
}

export async function exportVaultDecrypted(
  entries: VaultEntry[],
): Promise<void> {
  const file = new File(
    Paths.cache,
    `vault-export-decrypted-${Date.now()}.json`,
  );
  file.create({ overwrite: true });
  file.write(JSON.stringify(entries, null, 2));
  await shareAndCleanup(file);
}

/** Opens a file picker for a file to import and returns its text content, or null if cancelled. */
export async function pickImportFileContent(): Promise<string | null> {
  let picked;
  try {
    picked = await File.pickFileAsync() /* any type: phones label CSV files in many ways */;
  } catch {
    return null;
  }

  const file = Array.isArray(picked) ? picked[0] : picked;
  if (!file) {
    return null;
  }

  if (file.size > 20 * 1024 * 1024) throw new Error("That file is too big to be a password export.");
  return file.text();
}

export interface ParsedImport {
  entries: VaultEntry[];
  /** Entries in the file that couldn't be read (wrong shape). */
  invalid: number;
}

/** A readable export from a browser or another password manager. */
export function parseOtherImport(content: string): ParsedImport {
  const { entries, invalid } = readImportFile(content);
  return { entries: entries.map((entry) => ({ ...entry, id: Crypto.randomUUID() })), invalid };
}

/** Keeps the readable entries (with fresh ids); fails only when none are. */
function readEntries(list: unknown, notAVault: string): ParsedImport {
  if (!Array.isArray(list)) throw new Error(notAVault);
  const entries = list.filter(isValidEntryShape);
  if (list.length > 0 && entries.length === 0) throw new Error(notAVault);
  return {
    entries: entries.map((entry) => ({ ...entry, id: Crypto.randomUUID() })),
    invalid: list.length - entries.length,
  };
}

export function parseDecryptedImport(content: string): ParsedImport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error("That file isn't valid JSON.");
  }

  return readEntries(parsed, "That file doesn't look like a decrypted vault export.");
}

/**
 * Decrypts an encrypted export using the PIN it was exported with (not the
 * current installation's PIN/key) — the salt travels with the file, so the
 * key is derived fresh from `pin` + that salt, regardless of what salt this
 * device currently has.
 */
export async function parseEncryptedImport(
  content: string,
  pin: string,
): Promise<ParsedImport> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error("That file isn't valid JSON.");
  }

  const blob = parsed as Partial<EncryptedVaultFile>;
  if (
    typeof blob.ciphertext !== "string" ||
    typeof blob.iv !== "string" ||
    typeof blob.salt !== "string"
  ) {
    throw new Error("That file doesn't look like an encrypted vault export.");
  }

  const key = deriveVaultKey(pin, blob.salt);

  let decrypted: VaultEntry[];
  try {
    decrypted = await decryptVault(blob.ciphertext, blob.iv, key);
  } catch {
    throw new Error(
      "Couldn't decrypt this file — check you entered the PIN it was exported with.",
    );
  }

  return readEntries(decrypted, "Decrypted content doesn't look like a valid vault.");
}

/** An emergency-kit backup (recovery-kit.ts), opened with its backup code. */
export function parseBackupImport(content: string, code: string): ParsedImport & { code: string } {
  const { entries } = openBackup(content, code);
  return { ...readEntries(entries, "That backup is damaged."), code: formatBackupCode(normalizeBackupCode(code)!) };
}

/** Old PIN-locked exports (before the emergency kit). */
export function isPinLockedExport(content: string): boolean {
  try {
    const f = JSON.parse(content);
    return typeof f?.ciphertext === "string" && typeof f.salt === "string";
  } catch {
    return false;
  }
}
