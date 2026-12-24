import { Avatar, Icon, Press, T, type IconName } from "@/components/Bento";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { StyleSheet, useWindowDimensions, View } from "react-native";

export interface CardAction {
  label: string;
  /** Accessible name, e.g. "Copy password". */
  name: string;
  copied: boolean;
  onPress: () => void;
}

/** Home and Wallet card. `accent` alternates by position in the list. */
export function ItemCard({
  accent,
  title,
  sub,
  icon,
  color,
  locked,
  breached,
  onPress,
  actions,
}: {
  accent: boolean;
  title: string;
  sub: string;
  icon?: IconName;
  /** Avatar colour the user picked for this platform. */
  color?: string;
  locked: boolean;
  breached?: boolean;
  onPress: () => void;
  actions: CardAction[];
}) {
  const colors = useThemeColors();
  const { width, fontScale } = useWindowDimensions();
  const fg = accent ? "onAccent" : "text";
  // Share one row while they fit; otherwise rows of two.
  const perButton = (width - 60 - 6 * (actions.length - 1)) / actions.length;
  const basis = perButton >= 36 + 46 * fontScale ? 0 : "40%";

  return (
    <View style={[styles.card, { backgroundColor: accent ? colors.accent : colors.surface }]}>
      <Press fg={fg} onPress={onPress} accessibilityLabel={`Open ${title}, ${sub}`} style={styles.top}>
        <Avatar name={title} icon={icon} color={color} tone={accent ? "strong" : "soft"} />
        <View style={styles.text}>
          <View style={styles.titleRow}>
            <T type="card" color={fg} numberOfLines={1} style={styles.title}>
              {title}
            </T>
            {locked && (
              <View accessible accessibilityLabel="Protected. PIN required.">
                <Icon name="lock-keyhole" size={18} color={fg} />
              </View>
            )}
            {breached && (
              <View accessible accessibilityLabel="Password found in a data breach. Open to see details.">
                <Icon name="triangle-alert" size={19} color={accent ? "onAccent" : "danger"} />
              </View>
            )}
          </View>
          <T type="caption" color={accent ? "onAccent" : "muted"} numberOfLines={2}>
            {sub}
          </T>
        </View>
        <Icon name="chevron-right" size={20} color={fg} />
      </Press>
      <View style={styles.actions}>
        {actions.map(({ label, name, copied, onPress: act }) => {
          const [bg, text] = copied
            ? accent
              ? (["strong", "onStrong"] as const)
              : (["text", "bg"] as const)
            : accent
              ? (["paper", "onPaper"] as const)
              : (["chip", "text"] as const);
          return (
            <Press
              key={label}
              fg={text}
              onPress={act}
              accessibilityLabel={`${name}, ${title}`}
              hitSlop={{ top: 2, bottom: 2 }}
              style={[styles.action, { flexBasis: basis, backgroundColor: colors[bg] }]}
            >
              <Icon name={copied ? "check" : "copy"} size={15} color={text} />
              <T type="label" color={text} numberOfLines={1} style={styles.title}>
                {label}
              </T>
            </Press>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 24, padding: 14, gap: 12 },
  top: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, borderRadius: 14 },
  text: { flex: 1 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { flexShrink: 1 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  action: {
    flexGrow: 1,
    minHeight: 44,
    borderRadius: 14,
    paddingHorizontal: 6,
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    justifyContent: "center",
  },
});
