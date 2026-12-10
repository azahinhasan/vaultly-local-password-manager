import { isValidLimit } from "./self-destruct-policy";
import * as Crypto from "expo-crypto";
import { File, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import * as Sharing from "expo-sharing";
import { deriveVaultKey } from "./pin-utils";
import { decryptVault, encryptVault, VaultEntry } from "./vault-storage";

interface EncryptedVaultFile {
  ciphertext: string;
  iv: string;
  salt: string;
}

export function isValidEntryShape(value: unknown): value is VaultEntry {
  if (!value || typeof value !== "object") {
    return false;
  }
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.platform === "string" &&
    typeof entry.password === "string" &&
    (entry.username === undefined || typeof entry.username === "string") &&
    (entry.email === undefined || typeof entry.email === "string") &&
    (entry.phone === undefined || typeof entry.phone === "string") &&
    (entry.requirePin === undefined || typeof entry.requirePin === "boolean") &&
    (entry.noSync === undefined || typeof entry.noSync === "boolean") &&
    (entry.updatedAt === undefined || (typeof entry.updatedAt === "number" && Number.isFinite(entry.updatedAt))) &&
    (entry.deleteAfterWrong === undefined ||
      (typeof entry.deleteAfterWrong === "number" && isValidLimit(entry.deleteAfterWrong))) &&
    (entry.customPin === undefined ||
      (typeof entry.customPin === "object" &&
        entry.customPin !== null &&
        typeof (entry.customPin as Record<string, unknown>).salt === "string" &&
        typeof (entry.customPin as Record<string, unknown>).hash === "string")) &&
    (entry.notes === undefined || typeof entry.notes === "string") &&
    (entry.website === undefined || typeof entry.website === "string") &&
    (entry.color === undefined || typeof entry.color === "string")
  );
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

export async function exportVaultEncrypted(
  entries: VaultEntry[],
  key: Uint8Array,
): Promise<void> {
  // The salt isn't secret (that's the point of a salt) — embedding it lets
  // this file be decrypted with just the PIN later, even after a reinstall
  // regenerates a new salt for the current installation.
  const salt = await SecureStore.getItemAsync("pinSalt");
  if (!salt) {
    throw new Error("PIN salt not found — set up a PIN first.");
  }

  const encrypted = await encryptVault(entries, key);
  const file = new File(
    Paths.cache,
    `vault-export-encrypted-${Date.now()}.json`,
  );
  file.create({ overwrite: true });
  file.write(JSON.stringify({ ...encrypted, salt }, null, 2));
  await shareAndCleanup(file);
}

/** Opens a file picker for a JSON file and returns its text content, or null if cancelled. */
export async function pickJsonFileContent(): Promise<string | null> {
  let picked;
  try {
    picked = await File.pickFileAsync(undefined, "application/json");
  } catch {
    return null;
  }

  const file = Array.isArray(picked) ? picked[0] : picked;
  if (!file) {
    return null;
  }

  return file.text();
}

export interface ParsedImport {
  entries: VaultEntry[];
  /** Entries in the file that couldn't be read (wrong shape). */
  invalid: number;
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
