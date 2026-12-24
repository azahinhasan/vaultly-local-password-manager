import { bytesToHex, hexToBytes } from "@noble/ciphers/utils.js";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { autoLockOption, DEFAULT_AUTO_LOCK, isPinRecent, type AutoLock } from "./pin-policy";

// The "after unlocking" auto-lock choices: the vault key is saved in the phone's
// secure storage so the app opens without the PIN until the time is up.

const KEY = "keptVaultKey";
export const AUTO_LOCK_KEY = "autoLock"; // also used by SecurityContext
// Never leaves this phone, not even in a device backup (iOS; Android's key can't be exported).
const OPTS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

// Reads the setting itself so it never races the settings context loading.
const currentOption = async () => autoLockOption(await AsyncStorage.getItem(AUTO_LOCK_KEY));

/** Without a screen lock, anyone holding the phone could open the vault. */
const hasScreenLock = async () =>
  (await LocalAuthentication.getEnrolledLevelAsync()) !== LocalAuthentication.SecurityLevel.NONE;

export const forgetVaultKey = (): Promise<void> => SecureStore.deleteItemAsync(KEY, OPTS);

/**
 * Call on every unlock: saves (or forgets) the key to match the auto-lock choice.
 * Returns the choice in force: the default if the key can't be kept safely.
 */
export async function keepVaultKey(vaultKey: Uint8Array): Promise<AutoLock> {
  const option = await currentOption();
  try {
    if (option.keepHours && (await hasScreenLock())) {
      await SecureStore.setItemAsync(KEY, JSON.stringify({ key: bytesToHex(vaultKey), at: Date.now() }), OPTS);
      return option.value;
    }
  } catch {
    // Not saved: fall through and lock the usual way.
  }
  await forgetVaultKey().catch(() => {});
  return option.keepHours ? DEFAULT_AUTO_LOCK : option.value;
}

/** The kept key while its time isn't up, otherwise null. Any doubt means locked. */
export async function readKeptVaultKey(): Promise<Uint8Array | null> {
  try {
    const { keepHours } = await currentOption();
    const raw = await SecureStore.getItemAsync(KEY, OPTS);
    if (!keepHours || !raw || !(await hasScreenLock())) return null;
    const { key, at } = JSON.parse(raw);
    return isPinRecent(at, keepHours) ? hexToBytes(key) : null;
  } catch {
    return null;
  }
}
