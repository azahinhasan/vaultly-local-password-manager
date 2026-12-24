import { BACKDROP, GAP, RADIUS } from "@/constants/theme";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { Button, Icon, T, Tile } from "./Bento";

export interface AppDialogOption {
  label: string;
  onPress?: () => void;
  destructive?: boolean;
}

interface AppDialogProps {
  visible: boolean;
  title: string;
  message?: string;
  /** An extra note rendered as a soft callout below `message`, for
   * warnings that shouldn't be missed (e.g. "remember this PIN"). */
  highlightNote?: string;
  options: AppDialogOption[];
  onDismiss: () => void;
}

/** Backdrop and tile that every dialog sits in. */
export function DialogShell({
  visible,
  onDismiss,
  dismissOnBackdrop = true,
  children,
}: {
  visible: boolean;
  onDismiss: () => void;
  dismissOnBackdrop?: boolean;
  children: ReactNode;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <View style={styles.backdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={dismissOnBackdrop ? onDismiss : undefined}
            accessible={false}
            importantForAccessibility="no"
          />
          <Tile style={styles.tile}>{children}</Tile>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function AppDialog({ visible, title, message, highlightNote, options, onDismiss }: AppDialogProps) {
  const { height } = useWindowDimensions();
  const colors = useThemeColors();
  return (
    <DialogShell visible={visible} onDismiss={onDismiss}>
      <ScrollView style={[styles.scroll, { maxHeight: height * 0.75 }]} contentContainerStyle={styles.content} bounces={false}>
        <T type="section" accessibilityRole="header">
          {title}
        </T>
        {!!message && <T color="muted">{message}</T>}
        {!!highlightNote && (
          <Tile tone="soft" style={styles.note}>
            <Icon name="triangle-alert" size={20} color="onSoft" />
            <T type="caption" color="onSoft" style={styles.fill}>
              {highlightNote}
            </T>
          </Tile>
        )}
        <View style={styles.options}>
          {options.map((option, index) => (
            <Button
              key={index}
              label={option.label}
              kind={option.destructive ? "danger" : "chip"}
              style={{ backgroundColor: colors.chip }}
              onPress={() => {
                onDismiss();
                option.onPress?.();
              }}
            />
          ))}
        </View>
      </ScrollView>
    </DialogShell>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: BACKDROP, justifyContent: "center", padding: 24 },
  tile: { padding: 0 },
  scroll: { flexGrow: 0 },
  content: { padding: 20, gap: GAP },
  note: { flexDirection: "row", gap: GAP, padding: 14, borderRadius: RADIUS.button },
  options: { gap: 8, marginTop: 6 },
});
