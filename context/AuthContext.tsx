import * as SecureStore from "expo-secure-store";
import React, {
    createContext,
    ReactNode,
    useContext,
    useEffect,
    useState,
} from "react";
import {
    deriveVaultKey,
    generateSalt,
    getLockoutDelayMs,
    hashPin,
    verifyPin,
} from "../utils/pin-utils";
import {
  disableBiometric,
  isBiometricAllowed,
  markPinEntered,
  unlockWithBiometricKey,
} from "../utils/biometric";
import { loadEncryptedVault, saveEncryptedVault } from "../utils/vault-storage";
import { rekeyBackupCode } from "../utils/backup";
import { AppState } from "react-native";
import {
  applyPendingDeletions,
  onMainPinOk,
  onMainPinWrong,
} from "../utils/self-destruct";
import { forgetVaultKey, keepVaultKey, readKeptVaultKey } from "../utils/keep-unlocked";
import { autoLockOption } from "../utils/pin-policy";
import { useSecurity } from "./SecurityContext";

interface UnlockResult {
  success: boolean;
  lockedUntil: number | null;
}

interface ChangePinResult {
  success: boolean;
  error?: string;
}

interface AuthContextType {
  isAuthenticated: boolean;
  isPinSetup: boolean;
  setupPin: (pin: string) => Promise<void>;
  unlockWithPin: (pin: string) => Promise<UnlockResult>;
  unlockWithBiometric: () => Promise<boolean>;
  verifyCurrentPin: (pin: string) => Promise<boolean>;
  changePin: (currentPin: string, newPin: string) => Promise<ChangePinResult>;
  isLoading: boolean;
  failedAttempts: number;
  lockedUntil: number | null;
  vaultKey: Uint8Array | null;
  /** Forgets the vault key and returns to the PIN screen. */
  lock: () => void;
}

/** How often to check whether the "after unlocking" time is up while the app is open. */
const KEEP_CHECK_MS = 30_000;

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isPinSetup, setIsPinSetup] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [vaultKey, setVaultKey] = useState<Uint8Array | null>(null);

  const { autoLock, setAutoLock } = useSecurity();

  const lock = () => {
    setVaultKey(null);
    setIsAuthenticated(false);
    forgetVaultKey().catch(() => {});
  };

  /** Every unlock ends here. The key is kept first, so the expiry check never finds it missing. */
  const openVault = async (key: Uint8Array) => {
    await setAutoLock(await keepVaultKey(key));
    setVaultKey(key);
    setIsAuthenticated(true);
  };

  // Auto-lock: once the time since unlocking is up, or once the app has been
  // in the background for the chosen time.
  useEffect(() => {
    const { ms: delay = 0, keepHours } = autoLockOption(autoLock);
    if (keepHours) {
      const check = async () => {
        if (!(await readKeptVaultKey())) lock();
      };
      const timer = setInterval(check, KEEP_CHECK_MS);
      const sub = AppState.addEventListener("change", (state) => {
        if (state === "active") check(); // timers may not run in the background
      });
      return () => {
        clearInterval(timer);
        sub.remove();
      };
    }
    let backgroundedAt: number | null = null;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") {
        backgroundedAt = Date.now();
      } else if (state === "active" && backgroundedAt !== null) {
        if (Date.now() - backgroundedAt >= delay) lock();
        backgroundedAt = null;
      }
    });
    return () => sub.remove();
  }, [autoLock]);

  // Check if PIN is already set up, and restore any active lockout, on app launch
  useEffect(() => {
    checkPinSetup();
  }, []);

  const checkPinSetup = async () => {
    try {
      const pinHash = await SecureStore.getItemAsync("pinHash");
      const pinSalt = await SecureStore.getItemAsync("pinSalt");
      setIsPinSetup(!!(pinHash && pinSalt));

      const storedAttempts = await SecureStore.getItemAsync(
        "pinFailedAttempts",
      );
      const storedLockedUntil = await SecureStore.getItemAsync(
        "pinLockedUntil",
      );
      setFailedAttempts(storedAttempts ? parseInt(storedAttempts, 10) : 0);
      setLockedUntil(
        storedLockedUntil ? parseInt(storedLockedUntil, 10) : null,
      );

      // Still within the chosen time after the last unlock: no PIN needed.
      const kept = pinHash && pinSalt ? await readKeptVaultKey() : null;
      if (kept) {
        await applyPendingDeletions(kept);
        setVaultKey(kept);
        setIsAuthenticated(true);
      } else {
        await forgetVaultKey();
      }
    } catch (error) {
      if (__DEV__) console.error("Error checking PIN setup:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const setupPin = async (pin: string) => {
    try {
      if (pin.length < 6) {
        throw new Error("PIN must be at least 6 digits");
      }

      // Generate salt
      const salt = generateSalt();

      // Hash the PIN
      const hash = hashPin(pin, salt);

      // Store hash and salt in secure storage
      await SecureStore.setItemAsync("pinHash", hash);
      await SecureStore.setItemAsync("pinSalt", salt);

      // Derive the vault encryption key and seed an empty encrypted vault
      const key = deriveVaultKey(pin, salt);
      await saveEncryptedVault([], key);
      await markPinEntered();

      await openVault(key);
      setIsPinSetup(true);
    } catch (error) {
      if (__DEV__) console.error("Error setting up PIN:", error);
      throw error;
    }
  };

  const unlockWithPin = async (pin: string): Promise<UnlockResult> => {
    const now = Date.now();
    if (lockedUntil && now < lockedUntil) {
      return { success: false, lockedUntil };
    }

    try {
      const pinHash = await SecureStore.getItemAsync("pinHash");
      const pinSalt = await SecureStore.getItemAsync("pinSalt");

      if (!pinHash || !pinSalt) {
        throw new Error("PIN not set up");
      }

      const isValid = verifyPin(pin, pinSalt, pinHash);

      if (isValid) {
        const key = deriveVaultKey(pin, pinSalt);
        await openVault(key);
        setFailedAttempts(0);
        setLockedUntil(null);
        await SecureStore.deleteItemAsync("pinFailedAttempts");
        await SecureStore.deleteItemAsync("pinLockedUntil");
        await markPinEntered();
        await onMainPinOk(key);
        return { success: true, lockedUntil: null };
      }

      await onMainPinWrong(null);

      const nextAttempts = failedAttempts + 1;
      const delayMs = getLockoutDelayMs(nextAttempts);
      const nextLockedUntil = delayMs > 0 ? Date.now() + delayMs : null;

      setFailedAttempts(nextAttempts);
      setLockedUntil(nextLockedUntil);
      await SecureStore.setItemAsync(
        "pinFailedAttempts",
        String(nextAttempts),
      );
      if (nextLockedUntil) {
        await SecureStore.setItemAsync(
          "pinLockedUntil",
          String(nextLockedUntil),
        );
      } else {
        await SecureStore.deleteItemAsync("pinLockedUntil");
      }

      return { success: false, lockedUntil: nextLockedUntil };
    } catch (error) {
      if (__DEV__) console.error("Error unlocking with PIN:", error);
      return { success: false, lockedUntil: null };
    }
  };

  const unlockWithBiometric = async (): Promise<boolean> => {
    if (!(await isBiometricAllowed())) {
      return false; // time to type the PIN again
    }
    const key = await unlockWithBiometricKey();
    if (!key) {
      return false;
    }
    await applyPendingDeletions(key);
    await openVault(key);
    return true;
  };

  const verifyCurrentPin = async (pin: string): Promise<boolean> => {
    const pinHash = await SecureStore.getItemAsync("pinHash");
    const pinSalt = await SecureStore.getItemAsync("pinSalt");
    if (!pinHash || !pinSalt) {
      return false;
    }
    const ok = verifyPin(pin, pinSalt, pinHash);
    if (ok) {
      await markPinEntered();
      if (vaultKey) await onMainPinOk(vaultKey);
    } else {
      await onMainPinWrong(vaultKey);
    }
    return ok;
  };

  const changePin = async (
    currentPin: string,
    newPin: string,
  ): Promise<ChangePinResult> => {
    if (!vaultKey) {
      return { success: false, error: "Not unlocked." };
    }

    try {
      const pinHash = await SecureStore.getItemAsync("pinHash");
      const pinSalt = await SecureStore.getItemAsync("pinSalt");
      if (!pinHash || !pinSalt) {
        throw new Error("PIN not set up");
      }

      if (!verifyPin(currentPin, pinSalt, pinHash)) {
        return { success: false, error: "Current PIN is incorrect." };
      }

      if (newPin.length < 6) {
        return { success: false, error: "PIN must be at least 6 digits." };
      }

      // Decrypt under the current key, then re-encrypt under a freshly
      // derived key so the vault stays readable under the new PIN.
      const currentVault = await loadEncryptedVault(vaultKey);

      const newSalt = generateSalt();
      const newHash = hashPin(newPin, newSalt);
      const newKey = deriveVaultKey(newPin, newSalt);

      await forgetVaultKey(); // the old key stops working here
      await saveEncryptedVault(currentVault, newKey);
      await rekeyBackupCode(vaultKey, newKey); // the emergency kit's code is locked with the vault key too
      await SecureStore.setItemAsync("pinHash", newHash);
      await SecureStore.setItemAsync("pinSalt", newSalt);
      await SecureStore.deleteItemAsync("pinFailedAttempts");
      await SecureStore.deleteItemAsync("pinLockedUntil");
      // The stored biometric key is the old vault key; user re-enables in Settings.
      await disableBiometric();
      await markPinEntered();

      await openVault(newKey);
      setFailedAttempts(0);
      setLockedUntil(null);

      return { success: true };
    } catch (error) {
      if (__DEV__) console.error("Error changing PIN:", error);
      return {
        success: false,
        error: error instanceof Error ? error.message : "Failed to change PIN.",
      };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated,
        isPinSetup,
        setupPin,
        unlockWithPin,
        unlockWithBiometric,
        verifyCurrentPin,
        changePin,
        isLoading,
        failedAttempts,
        lockedUntil,
        vaultKey,
        lock,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
}
