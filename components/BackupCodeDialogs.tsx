import { DialogShell } from "@/components/AppDialog";
import { Button, Field, T, Tile } from "@/components/Bento";
import { GAP } from "@/constants/theme";
import { useEffect, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";

interface Action {
  label: string;
  onPress: () => void;
  kind?: "primary" | "chip";
}

/** Shows a backup code to write down. Deliberately no copy button: it belongs on paper, not in the clipboard. */
export function BackupCodeShow({ code, title, message, actions }: { code: string | null; title: string; message: string; actions: Action[] }) {
  return (
    <DialogShell visible={code !== null} onDismiss={() => actions.at(-1)?.onPress()} dismissOnBackdrop={false}>
      <View style={styles.body}>
        <T type="section" accessibilityRole="header">
          {title}
        </T>
        <Tile tone="strong">
          <T type="card" color="onStrong" style={styles.code} selectable={false}>
            {code?.split("-").join("  ")}
          </T>
        </Tile>
        <T color="muted">{message}</T>
        {actions.map((a) => (
          <Button key={a.label} label={a.label} kind={a.kind} onPress={a.onPress} />
        ))}
      </View>
    </DialogShell>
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
  const [value, setValue] = useState("");
  useEffect(() => {
    if (!visible) setValue("");
  }, [visible]);
  return (
    <DialogShell visible={visible} onDismiss={onCancel} dismissOnBackdrop={false}>
      <View style={styles.body}>
        <T type="section" accessibilityRole="header">
          {title}
        </T>
        <T color="muted">{message}</T>
        <Field
          onTile
          value={value}
          onChangeText={setValue}
          placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
          accessibilityLabel="Backup code"
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          error={error}
          onSubmitEditing={() => onSubmit(value)}
        />
        <Button label={submitLabel} onPress={() => onSubmit(value)} />
        <Button label="Cancel" kind="chip" onPress={onCancel} />
      </View>
    </DialogShell>
  );
}

const styles = StyleSheet.create({
  body: { padding: 20, gap: GAP },
  code: {
    lineHeight: 32,
    letterSpacing: 1,
    textAlign: "center",
    fontWeight: "bold",
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
  },
});
