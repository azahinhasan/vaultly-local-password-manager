import { BORDER_WIDTH, RADIUS } from "@/constants/theme";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { NeoBrutalCard } from "./NeoBrutalCard";

const HIGHLIGHT_COLOR = "#F97316";
const HIGHLIGHT_TEXT_COLOR = "#FFFFFF";

export interface AppDialogOption {
  label: string;
  onPress?: () => void;
  destructive?: boolean;
}

interface AppDialogProps {
  visible: boolean;
  title: string;
  message?: string;
  /** An extra note rendered as an orange callout below `message`, for
   * warnings that shouldn't be missed (e.g. "remember this PIN"). */
  highlightNote?: string;
  options: AppDialogOption[];
  onDismiss: () => void;
}

export function AppDialog({
  visible,
  title,
  message,
  highlightNote,
  options,
  onDismiss,
}: AppDialogProps) {
  const colors = useThemeColors();
  const { height } = useWindowDimensions();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onDismiss}
    >
      <Pressable style={styles.backdrop} onPress={onDismiss}>
        <NeoBrutalCard>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
            {!!message && (
              <Text style={[styles.message, { color: colors.subtext }]}>
                {message}
              </Text>
            )}
            {!!highlightNote && (
              <View
                style={[
                  styles.highlightBox,
                  { backgroundColor: HIGHLIGHT_COLOR },
                ]}
              >
                <Text style={styles.highlightText}>{highlightNote}</Text>
              </View>
            )}
          </View>

          <ScrollView style={[styles.options, { maxHeight: height * 0.6 }]} bounces={false}>
            {options.map((option, index) => (
              <View key={index}>
                <View
                  style={[styles.separator, { backgroundColor: colors.border }]}
                />
                <Pressable
                  style={styles.option}
                  onPress={() => {
                    onDismiss();
                    option.onPress?.();
                  }}
                >
                  <Text
                    style={[
                      styles.optionText,
                      { color: option.destructive ? colors.error : colors.accent },
                    ]}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              </View>
            ))}
          </ScrollView>
        </NeoBrutalCard>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    justifyContent: "center",
    padding: 32,
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 18,
    gap: 6,
  },
  title: {
    fontSize: 19,
    fontWeight: "800",
    textAlign: "center",
  },
  message: {
    fontSize: 14,
    fontWeight: "500",
    textAlign: "center",
    lineHeight: 20,
  },
  highlightBox: {
    borderRadius: RADIUS - 4,
    padding: 12,
    marginTop: 4,
  },
  highlightText: {
    color: HIGHLIGHT_TEXT_COLOR,
    fontSize: 14,
    fontWeight: "700",
    textAlign: "center",
    lineHeight: 20,
  },
  options: {
    flexGrow: 0,
  },
  separator: {
    height: BORDER_WIDTH,
  },
  option: {
    paddingVertical: 16,
    paddingHorizontal: 16,
  },
  optionText: {
    fontSize: 17,
    fontWeight: "800",
    textAlign: "center",
  },
});
