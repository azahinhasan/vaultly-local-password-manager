import { isBiometricAllowed, isBiometricAvailable, isBiometricEnabled } from "@/utils/biometric";
import { getAutofillRequest } from "@/modules/vaultly-autofill";
import { useEffect, useState } from "react";
import { AppState } from "react-native";

/**
 * Asks for the fingerprint by itself, once, when an unlock screen opens. The
 * app and the autofill window share one JS runtime and only one prompt can run
 * at a time, so each waits until its own window is in front. Otherwise the
 * hidden app, locking as autofill opens, takes the fingerprint meant for autofill.
 */
export function useBiometricPrompt(screen: "app" | "autofill", prompt: () => void) {
  const [hasBiometric, setHasBiometric] = useState(false);
  const [pinNote, setPinNote] = useState("");

  useEffect(() => {
    let ready = false;
    const promptIfInFront = () => {
      const front = getAutofillRequest() ? "autofill" : "app";
      if (!ready || AppState.currentState !== "active" || front !== screen) return;
      ready = false;
      prompt();
    };
    const sub = AppState.addEventListener("change", promptIfInFront);
    (async () => {
      if (!((await isBiometricEnabled()) && (await isBiometricAvailable()))) return;
      // Biometrics are only allowed for a while after the last manual PIN entry.
      if (!(await isBiometricAllowed())) {
        setPinNote("For your security, enter your PIN. Biometric unlock resumes after it.");
        return;
      }
      setHasBiometric(true);
      ready = true;
      promptIfInFront();
    })();
    return () => {
      ready = false;
      sub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { hasBiometric, pinNote };
}
