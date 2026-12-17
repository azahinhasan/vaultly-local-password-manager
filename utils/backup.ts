// The phone's side of the emergency kit (see recovery-kit.ts): its backup code,
// stored encrypted with the vault key like the vault itself, so only an
// unlocked app can read it.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { gcm } from "@noble/ciphers/aes.js";
import { bytesToHex, bytesToUtf8, hexToBytes, utf8ToBytes } from "@noble/ciphers/utils.js";
import * as Crypto from "expo-crypto";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { sealBackup } from "./recovery-kit";
import type { VaultEntry } from "./vault-storage";

const CODE_KEY = "backupCode";
const LAST_BACKUP_KEY = "lastBackupAt";

/** null when there's none yet, or it can't be read with this key. */
export async function loadBackupCode(vaultKey: Uint8Array): Promise<string | null> {
  try {
    const raw = await AsyncStorage.getItem(CODE_KEY);
    if (!raw) return null;
    const { iv, data } = JSON.parse(raw);
    return bytesToUtf8(gcm(vaultKey, hexToBytes(iv)).decrypt(hexToBytes(data)));
  } catch {
    return null;
  }
}

export async function saveBackupCode(code: string, vaultKey: Uint8Array): Promise<void> {
  const iv = Crypto.getRandomBytes(12);
  const data = gcm(vaultKey, iv).encrypt(utf8ToBytes(code));
  await AsyncStorage.setItem(CODE_KEY, JSON.stringify({ iv: bytesToHex(iv), data: bytesToHex(data) }));
}

/** After a PIN change, so the code stays readable. */
export async function rekeyBackupCode(oldKey: Uint8Array, newKey: Uint8Array): Promise<void> {
  const code = await loadBackupCode(oldKey);
  if (code) await saveBackupCode(code, newKey);
}

export async function lastBackupAt(): Promise<number | null> {
  const v = Number(await AsyncStorage.getItem(LAST_BACKUP_KEY));
  return v > 0 ? v : null;
}

/** Writes the backup and opens the share sheet (Drive, email, Files…). */
export async function shareBackup(entries: VaultEntry[], code: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing isn't available on this device.");
  const text = sealBackup(entries, code, Crypto.getRandomBytes);
  const file = new File(Paths.cache, `vaultly-backup-${new Date().toISOString().slice(0, 10)}.json`);
  file.create({ overwrite: true });
  file.write(text);
  try {
    await Sharing.shareAsync(file.uri, { mimeType: "application/json", dialogTitle: "Save your Vaultly backup" });
    // shortcut: counts as backed up once the share sheet closes; Android doesn't say whether it was saved.
    await AsyncStorage.setItem(LAST_BACKUP_KEY, String(Date.now()));
  } finally {
    if (file.exists) file.delete();
  }
}
