import { TYPE, type ThemeTokens } from "@/constants/theme";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { groupCode, totpCode, type TotpConfig } from "@/utils/totp";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { T } from "./Bento";

/** A login's current 2FA code and seconds left, updated every second. `hidden` shows dots. */
export function TotpCode({
  config,
  hidden = false,
  size = 28,
  color = "text",
  bar = false,
}: {
  config: TotpConfig;
  hidden?: boolean;
  size?: number;
  color?: keyof ThemeTokens;
  /** Time bar below the code; only on a strong tile. */
  bar?: boolean;
}) {
  const colors = useThemeColors();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const { code, secondsLeft } = totpCode(config, now);
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <T
          type="display"
          color={color}
          style={[styles.code, { fontSize: size, lineHeight: Math.round(size * TYPE.display.lineHeight / TYPE.display.fontSize) }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          accessibilityLabel={hidden ? "2FA code hidden" : `2FA code ${code.split("").join(" ")}`}
        >
          {hidden ? "••• •••" : groupCode(code)}
        </T>
        <T type="caption" color={color} style={styles.left}>
          {secondsLeft}s
        </T>
      </View>
      {bar && (
        <View style={[styles.track, { backgroundColor: colors.strongTrack }]}>
          <View
            style={[styles.fill, { backgroundColor: colors.strongHighlight, width: `${(secondsLeft / (config.period ?? 30)) * 100}%` }]}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  row: { flexDirection: "row", alignItems: "baseline", gap: 10 },
  code: { flexShrink: 1, letterSpacing: 0, fontVariant: ["tabular-nums"] },
  left: { fontVariant: ["tabular-nums"] },
  track: { height: 8, borderRadius: 4, overflow: "hidden" },
  fill: { height: 8, borderRadius: 4 },
});
