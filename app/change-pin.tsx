import { Button, T } from "@/components/Bento";
import { PinBoxInput } from "@/components/PinBoxInput";
import { useAuth } from "@/context/AuthContext";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const PIN_LENGTH = 6;

type Stage = "current" | "create" | "confirm";

export default function ChangePinScreen() {
  const { vaultKey, verifyCurrentPin, changePin } = useAuth();
  const router = useRouter();
  const colors = useThemeColors();

  const [stage, setStage] = useState<Stage>("current");
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [error, setError] = useState("");
  const [isChecking, setIsChecking] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  if (!vaultKey) {
    return <Redirect href="/" />;
  }

  const resetToStart = () => {
    setStage("current");
    setCurrentPin("");
    setNewPin("");
    setConfirmPin("");
  };

  const performVerifyCurrent = async (value: string) => {
    const isValid = await verifyCurrentPin(value);
    setIsChecking(false);

    if (isValid) {
      setStage("create");
    } else {
      setError("Incorrect PIN. Try again.");
      setCurrentPin("");
    }
  };

  const handleCurrentChange = (value: string) => {
    setError("");
    setCurrentPin(value);

    if (value.length !== PIN_LENGTH) {
      return;
    }

    // Let the filled-in last digit (and the spinner below) actually paint
    // before PIN verification's PBKDF2 work blocks the JS thread.
    setIsChecking(true);
    setTimeout(() => performVerifyCurrent(value), 0);
  };

  const handleCreateChange = (value: string) => {
    setError("");
    setNewPin(value);
    if (value.length === PIN_LENGTH) {
      setStage("confirm");
    }
  };

  const performChangePin = async (confirmedNewPin: string) => {
    const result = await changePin(currentPin, confirmedNewPin);
    setIsSaving(false);

    if (result.success) {
      router.back();
    } else {
      setError(result.error ?? "Failed to change PIN.");
      resetToStart();
    }
  };

  const handleConfirmChange = (value: string) => {
    setError("");
    setConfirmPin(value);

    if (value.length !== PIN_LENGTH) {
      return;
    }

    if (value !== newPin) {
      setError("PINs don't match. Try again.");
      setNewPin("");
      setConfirmPin("");
      setStage("create");
      return;
    }

    // Let the filled-in last digit (and the spinner below) actually paint
    // before changePin's PBKDF2 work blocks the JS thread.
    setIsSaving(true);
    setTimeout(() => performChangePin(newPin), 0);
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.bg }]}
    >
      <View style={styles.inner}>
        <View style={styles.cancel}>
          <Button label="Cancel" kind="plain" onPress={() => router.back()} />
        </View>

        <PinBoxInput
          fullScreen
          key={stage}
          length={PIN_LENGTH}
          value={
            stage === "current"
              ? currentPin
              : stage === "create"
                ? newPin
                : confirmPin
          }
          onChangeText={
            stage === "current"
              ? handleCurrentChange
              : stage === "create"
                ? handleCreateChange
                : handleConfirmChange
          }
          editable={stage === "current" ? !isChecking : !isSaving}
          header={
            <>
              <T type="title" style={styles.center} accessibilityRole="header">
                {stage === "current"
                  ? "Enter current PIN"
                  : stage === "create"
                    ? "Create a new PIN"
                    : "Confirm new PIN"}
              </T>
              <T color="muted" style={styles.center}>
                {stage === "current"
                  ? "Verify it's you before changing your PIN"
                  : stage === "create"
                    ? `Choose a new ${PIN_LENGTH}-character PIN`
                    : "Enter your new PIN again to confirm"}
              </T>
            </>
          }
          footer={
            <>
              {(isChecking || isSaving) && (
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
  cancel: { position: "absolute", top: 12, left: 8, zIndex: 1 },
});
