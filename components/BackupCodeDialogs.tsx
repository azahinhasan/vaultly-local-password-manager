import { BrutalTextField } from "@/components/Brutal";
import { NeoBrutalButton } from "@/components/NeoBrutalButton";
import { NeoBrutalCard } from "@/components/NeoBrutalCard";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { useEffect, useState } from "react";
import { Modal, Platform, StyleSheet, Text, View } from "react-native";

interface Action {
  label: string;
  onPress: () => void;
  variant?: "accent" | "surface" | "error";
}

/** Shows a backup code to write down. Deliberately no copy button: it belongs on paper, not in the clipboard. */
export function BackupCodeShow({ code, title, message, actions }: { code: string | null; title: string; message: string; actions: Action[] }) {
  const colors = useThemeColors();
  return (
    <Modal visible={code !== null} transparent animationType="fade" onRequestClose={actions.at(-1)?.onPress}>
      <View style={styles.backdrop}>
        <NeoBrutalCard>
          <View style={styles.body}>
            <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
            <Text style={[styles.code, { color: colors.text, borderColor: colors.border }]} selectable={false}>
              {code?.split("-").join("  ")}
            </Text>
            <Text style={[styles.message, { color: colors.subtext }]}>{message}</Text>
            {actions.map((a) => (
              <NeoBrutalButton key={a.label} label={a.label} variant={a.variant} onPress={a.onPress} />
            ))}
          </View>
        </NeoBrutalCard>
      </View>
    </Modal>
  );
}

/** Asks for a backup code (to restore, or to use the one from another device). */
export function BackupCodePrompt({
  visible,
  title,
  message,
  error,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  visible: boolean;
  title: string;
  message: string;
  error: string;
  submitLabel: string;
  onSubmit: (code: string) => void;
  onCancel: () => void;
}) {
  const colors = useThemeColors();
  const [value, setValue] = useState("");
  useEffect(() => {
    if (!visible) setValue("");
  }, [visible]);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <NeoBrutalCard>
          <View style={styles.body}>
            <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
            <Text style={[styles.message, { color: colors.subtext }]}>{message}</Text>
            <BrutalTextField
              value={value}
              onChangeText={setValue}
              placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
              autoCapitalize="characters"
              autoCorrect={false}
              autoComplete="off"
              invalid={!!error}
              onSubmitEditing={() => onSubmit(value)}
            />
            {!!error && <Text style={[styles.message, { color: colors.error }]}>{error}</Text>}
            <NeoBrutalButton label={submitLabel} onPress={() => onSubmit(value)} />
            <NeoBrutalButton label="Cancel" variant="surface" onPress={onCancel} />
          </View>
        </NeoBrutalCard>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "center", padding: 24, backgroundColor: "rgba(0,0,0,0.5)" },
  body: { padding: 20, gap: 12 },
  title: { fontSize: 19, fontWeight: "900" },
  message: { fontSize: 14, fontWeight: "600", lineHeight: 20 },
  code: {
    fontSize: 20,
    fontWeight: "900",
    letterSpacing: 1,
    lineHeight: 32,
    textAlign: "center",
    paddingVertical: 12,
    borderWidth: 2,
    borderStyle: "dashed",
    borderRadius: 10,
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
  },
});
