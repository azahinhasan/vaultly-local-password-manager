import { useThemeColors } from "@/hooks/use-theme-colors";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { DialogShell } from "./AppDialog";
import { Button, T } from "./Bento";
import { PinBoxInput } from "./PinBoxInput";

const PIN_LENGTH = 6;

interface PinPromptDialogProps {
  visible: boolean;
  title: string;
  message?: string;
  error?: string;
  onSubmit: (pin: string) => void | Promise<void>;
  onCancel: () => void;
}

export function PinPromptDialog({
  visible,
  title,
  message,
  error,
  onSubmit,
  onCancel,
}: PinPromptDialogProps) {
  const colors = useThemeColors();
  const [pin, setPin] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!visible) {
      setPin("");
      setIsSubmitting(false);
    }
  }, [visible]);

  useEffect(() => {
    if (error) {
      setPin("");
      setIsSubmitting(false);
    }
  }, [error]);

  const performSubmit = async (value: string) => {
    try {
      await onSubmit(value);
    } finally {
      setIsSubmitting(false);
      setPin("");
    }
  };

  const handleChange = (value: string) => {
    setPin(value);
    if (value.length === PIN_LENGTH) {
      // Let the filled-in last digit (and the spinner below) actually paint
      // before decryption's PBKDF2 work blocks the JS thread.
      setIsSubmitting(true);
      setTimeout(() => performSubmit(value), 0);
    }
  };

  return (
    <DialogShell visible={visible} onDismiss={onCancel}>
      <View style={styles.content}>
        <T type="section" style={styles.center} accessibilityRole="header">
          {title}
        </T>
        {!!message && (
          <T color="muted" style={styles.center}>
            {message}
          </T>
        )}
        <View style={styles.pinRow}>
          <PinBoxInput length={PIN_LENGTH} value={pin} onChangeText={handleChange} autoFocus editable={!isSubmitting} />
        </View>
        {isSubmitting && <ActivityIndicator color={colors.text} />}
        {!!error && (
          <T type="caption" color="danger" style={styles.center} accessibilityRole="alert">
            {error}
          </T>
        )}
        <Button label="Cancel" kind="plain" onPress={onCancel} />
      </View>
    </DialogShell>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 22, paddingBottom: 10, gap: 8, alignItems: "center" },
  center: { textAlign: "center" },
  pinRow: { marginVertical: 8 },
});
