import { RADIUS } from "@/constants/theme";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { useEffect, useState } from "react";
import { Keyboard, Platform, StyleSheet, ToastAndroid, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, Press, type IconName } from "./Bento";

/** Space a list needs at its end so the bar never covers the last row (plus the bottom inset). */
export const BOTTOM_BAR_SPACE = 104;

interface Tab<K extends string> {
  key: K;
  label: string;
  icon: IconName;
  /** Same icon with a thicker line. */
  selectedIcon: IconName;
}

const tooltip = (text: string) => () => {
  if (Platform.OS === "android") ToastAndroid.show(text, ToastAndroid.SHORT);
};

/** Floating bar of icons: the tabs, then Add. Hidden while the keyboard is open. */
export function BottomBar<K extends string>({
  tabs,
  selected,
  onSelect,
  addLabel,
  onAdd,
}: {
  tabs: readonly Tab<K>[];
  selected: K;
  onSelect: (key: K) => void;
  addLabel: string;
  onAdd: () => void;
}) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setTyping(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setTyping(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  if (typing) return null;

  const bottom = insets.bottom + 18;
  return (
    <>
      {/* Plain page below the bar, so cards don't show under it. */}
      <View pointerEvents="none" style={[styles.under, { height: bottom + 33, backgroundColor: colors.bg }]} />
      <View
        style={[styles.bar, { bottom: bottom - 4, backgroundColor: colors.strong, borderColor: colors.bg }]}
        accessibilityRole="tablist"
      >
        {tabs.map(({ key, label, icon, selectedIcon }) => {
          const on = key === selected;
          return (
            <Press
              key={key}
              fg="onStrong"
              onPress={() => onSelect(key)}
              onLongPress={tooltip(label)}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: on }}
              style={[styles.item, on && { backgroundColor: colors.strongTrack }]}
            >
              <Icon name={on ? selectedIcon : icon} size={25} color={on ? "strongHighlight" : "onStrong"} />
            </Press>
          );
        })}
        <Press
          fg="onAccent"
          onPress={onAdd}
          onLongPress={tooltip("Add")}
          accessibilityLabel="Add"
          accessibilityHint={addLabel}
          style={[styles.item, { backgroundColor: colors.accent }]}
        >
          <Icon name="plus" size={27} color="onAccent" />
        </Press>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  under: { position: "absolute", left: 0, right: 0, bottom: 0 },
  bar: {
    position: "absolute",
    left: 12,
    right: 12,
    height: 74,
    borderWidth: 4,
    borderRadius: RADIUS.tile + 4,
    paddingHorizontal: 9,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  item: { width: 64, height: 48, borderRadius: RADIUS.nav, alignItems: "center", justifyContent: "center" },
});
