import { useThemeColors } from "@/hooks/use-theme-colors";
import { groupCode, totpCode, type TotpConfig } from "@/utils/totp";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

/** A login's current 2FA code and seconds left, updated every second. `hidden` shows dots. */
export function TotpCode({ config, hidden = false, size = 22 }: { config: TotpConfig; hidden?: boolean; size?: number }) {
  const colors = useThemeColors();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const { code, secondsLeft } = totpCode(config, now);
  return (
    <View style={styles.row}>
      <Text
        style={[styles.code, { color: colors.text, fontSize: size }]}
        accessibilityLabel={hidden ? "2FA code hidden" : `2FA code ${code.split("").join(" ")}`}
      >
        {hidden ? "••• •••" : groupCode(code)}
      </Text>
      <Text style={[styles.left, { color: secondsLeft <= 5 ? colors.error : colors.subtext }]}>{secondsLeft}s</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  code: { fontWeight: "900", letterSpacing: 2, fontVariant: ["tabular-nums"] },
  left: { fontSize: 13, fontWeight: "800", fontVariant: ["tabular-nums"] },
});
