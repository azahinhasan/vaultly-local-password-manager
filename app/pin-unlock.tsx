import { T } from "@/components/Bento";
import { PinBoxInput } from "@/components/PinBoxInput";
import { THEME_ICONS } from "@/constants/theme-icons";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { useBiometricPrompt } from "@/hooks/use-biometric-prompt";
import { useThemeColors } from "@/hooks/use-theme-colors";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Image, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const PIN_LENGTH = 6;

export default function PinUnlockScreen() {
  const {
    unlockWithPin,
    unlockWithBiometric,
    lockedUntil: contextLockedUntil,
  } = useAuth();
  const router = useRouter();
  const colors = useThemeColors();
  const { themeId } = useTheme();

  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [isChecking, setIsChecking] = useState(false);
  const [lockedUntil, setLockedUntil] = useState<number | null>(
    contextLockedUntil,
  );
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [shakeSignal, setShakeSignal] = useState(0);

  useEffect(() => {
    if (!lockedUntil) {
      setRemainingSeconds(0);
      return;
    }

    const tick = () => {
      const secondsLeft = Math.ceil((lockedUntil - Date.now()) / 1000);
      if (secondsLeft <= 0) {
        setLockedUntil(null);
        setRemainingSeconds(0);
      } else {
        setRemainingSeconds(secondsLeft);
      }
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [lockedUntil]);

  const tryBiometric = async () => {
    if (await unlockWithBiometric()) {
      router.replace("/vault");
    }
  };
  const { hasBiometric, pinNote } = useBiometricPrompt("app", tryBiometric);

  const isLocked = remainingSeconds > 0;

  const performUnlock = async (value: string) => {
    const result = await unlockWithPin(value);
    setIsChecking(false);

    if (result.success) {
      router.replace("/vault");
      return;
    }

    setPin("");
    setShakeSignal((n) => n + 1);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    if (result.lockedUntil) {
      setLockedUntil(result.lockedUntil);
    } else {
      setError("Incorrect PIN. Try again.");
    }
  };

  const handleChange = (value: string) => {
    setPin(value);
    setError("");

    if (value.length !== PIN_LENGTH) {
      return;
    }

    // Let the filled-in last digit (and the spinner below) actually paint
    // before the PIN verification's PBKDF2 work blocks the JS thread.
    setIsChecking(true);
    setTimeout(() => performUnlock(value), 0);
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.bg }]}
    >
      <View style={styles.inner}>
        <PinBoxInput
          fullScreen
          length={PIN_LENGTH}
          value={pin}
          onChangeText={handleChange}
          editable={!isChecking && !isLocked}
          onBiometric={hasBiometric ? tryBiometric : undefined}
          shakeSignal={shakeSignal}
          header={
            <>
              <Image source={THEME_ICONS[themeId]} style={styles.badge} />
              <T type="title" style={styles.center} accessibilityRole="header">
                Enter your PIN
              </T>
              <T color="muted" style={styles.center}>
                Your vault never leaves this device
              </T>
            </>
          }
          footer={
            <>
              {isChecking && (
                <ActivityIndicator
                  style={styles.spinner}
                  color={colors.text}
                />
              )}
              {isLocked ? (
                <T type="label" color="danger" style={styles.center} accessibilityRole="alert">
                  Too many attempts. Try again in {remainingSeconds}s.
                </T>
              ) : (
                !!error && (
                  <T type="label" color="danger" style={styles.center} accessibilityRole="alert">
                    {error}
                  </T>
                )
              )}
              {!isLocked && !error && !!pinNote && (
                <T color="muted" style={styles.center}>
                  {pinNote}
                </T>
              )}
            </>
          }
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  inner: { flex: 1 },
  center: { textAlign: "center" },
  spinner: { marginTop: 8 },
  badge: { width: 84, height: 84, borderRadius: 20, marginBottom: 12 },
});
