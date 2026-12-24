import { T } from "@/components/Bento";
import { PinBoxInput } from "@/components/PinBoxInput";
import { useAuth } from "@/context/AuthContext";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const PIN_LENGTH = 6;

export default function PinSetupScreen() {
  const { setupPin } = useAuth();
  const router = useRouter();
  const colors = useThemeColors();

  const [stage, setStage] = useState<"create" | "confirm">("create");
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const reset = () => {
    setStage("create");
    setPin("");
    setConfirmPin("");
  };

  const handleCreateChange = (value: string) => {
    setError("");
    setPin(value);
    if (value.length === PIN_LENGTH) {
      setStage("confirm");
    }
  };

  const performSetup = async (confirmedPin: string) => {
    try {
      await setupPin(confirmedPin);
      router.replace("/vault");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to set up PIN.");
      reset();
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmChange = (value: string) => {
    setError("");
    setConfirmPin(value);

    if (value.length !== PIN_LENGTH) {
      return;
    }

    if (value !== pin) {
      setError("PINs don't match. Try again.");
      reset();
      return;
    }

    // Let the filled-in last digit (and the spinner below) actually paint
    // before setupPin's PBKDF2 work blocks the JS thread.
    setIsSaving(true);
    setTimeout(() => performSetup(pin), 0);
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.bg }]}
    >
      <View style={styles.inner}>
        <PinBoxInput
          fullScreen
          key={stage}
          length={PIN_LENGTH}
          value={stage === "create" ? pin : confirmPin}
          onChangeText={
            stage === "create" ? handleCreateChange : handleConfirmChange
          }
          editable={!isSaving}
          header={
            <>
              <T type="title" style={styles.center} accessibilityRole="header">
                {stage === "create" ? "Create a PIN" : "Confirm your PIN"}
              </T>
              <T color="muted" style={styles.center}>
                {stage === "create"
                  ? `Choose a ${PIN_LENGTH}-character PIN to protect your vault`
                  : "Enter your PIN again to confirm"}
              </T>
            </>
          }
          footer={
            <>
              {isSaving && (
                <ActivityIndicator
                  style={styles.spinner}
                  color={colors.text}
                />
              )}
              {!!error && (
                <T type="label" color="danger" style={styles.center} accessibilityRole="alert">
                  {error}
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
});
