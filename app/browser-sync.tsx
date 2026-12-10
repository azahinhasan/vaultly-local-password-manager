import { AppDialog } from "@/components/AppDialog";
import { BrutalIconButton, SectionLabel, ToggleSwitch } from "@/components/Brutal";
import { NeoBrutalButton } from "@/components/NeoBrutalButton";
import { NeoBrutalCard } from "@/components/NeoBrutalCard";
import { BORDER_WIDTH, RADIUS } from "@/constants/theme";
import { useAuth } from "@/context/AuthContext";
import { useThemeColors } from "@/hooks/use-theme-colors";
import {
  allowSyncNow,
  cancelPairing,
  confirmPairing,
  forgetBrowser,
  setAutoSync,
  setSyncEnabled,
  startPairing,
  useSyncState,
} from "@/utils/browser-sync";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { Redirect, useRouter } from "expo-router";
import { ReactNode, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const ago = (t: number | null) => {
  if (!t) return "Not synced yet";
  const min = Math.round((Date.now() - t) / 60_000);
  if (min < 1) return "Synced just now";
  if (min < 60) return `Synced ${min} min ago`;
  return `Synced ${new Date(t).toLocaleString()}`;
};

// Android emulators sit behind their own network (10.0.2.x); a browser on the computer can't reach it.
const isEmulatorAddress = (a: string | null) => !!a && a.startsWith("10.0.2.");

export default function BrowserSyncScreen() {
  const { isAuthenticated } = useAuth();
  const router = useRouter();
  const colors = useThemeColors();
  const sync = useSyncState();
  const [forget, setForget] = useState<{ id: string; name: string } | null>(null);
  // Manual mode countdown: re-render every second while the sync window is open.
  const [now, setNow] = useState(Date.now());
  const ready = !sync.autoSync && sync.readyUntil > now;
  useEffect(() => {
    if (sync.readyUntil <= Date.now()) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sync.readyUntil]);

  if (!isAuthenticated) return <Redirect href="/" />;

  const text = { color: colors.text };
  const sub = { color: colors.subtext };

  const Step = ({ n, children }: { n: number; children: ReactNode }) => (
    <View style={styles.step}>
      <View style={[styles.stepNum, { borderColor: colors.border, backgroundColor: colors.accent }]}>
        <Text style={[styles.stepNumText, { color: colors.accentText }]}>{n}</Text>
      </View>
      <Text style={[styles.body, text, styles.flex]}>{children}</Text>
    </View>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <BrutalIconButton icon="chevron-back" label="Back" onPress={() => router.back()} />
        <Text style={[styles.title, text]}>Browser sync</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <NeoBrutalCard>
          <View style={styles.cardBody}>
            <View style={styles.row}>
              <View style={[styles.iconBadge, { borderColor: colors.border, backgroundColor: colors.accent }]}>
                <Ionicons name="sync" size={20} color={colors.accentText} />
              </View>
              <View style={styles.flex}>
                <Text style={[styles.label, text]}>Sync with your browser</Text>
                <Text style={[styles.small, sub]}>Chrome or Brave, with the Vaultly extension</Text>
              </View>
              <ToggleSwitch value={sync.enabled} onValueChange={setSyncEnabled} label="Browser sync" />
            </View>
            <View style={[styles.divider, { backgroundColor: colors.border }]} />
            <View style={styles.facts}>
              {[
                ["wifi-outline", "Works on the same Wi-Fi, while Vaultly is open and unlocked here"],
                ["lock-closed-outline", "Logins travel encrypted and never leave your network"],
                ["git-compare-outline", "New, changed and deleted logins sync both ways"],
              ].map(([icon, line]) => (
                <View key={line} style={styles.fact}>
                  <Ionicons name={icon as "wifi-outline"} size={16} color={colors.subtext} />
                  <Text style={[styles.small, sub, styles.flex]}>{line}</Text>
                </View>
              ))}
            </View>
          </View>
        </NeoBrutalCard>

        {!!sync.error && (
          <Text style={[styles.body, { color: colors.error }]} accessibilityRole="alert">
            {sync.error}
          </Text>
        )}

        {sync.enabled && (
          <>
            <NeoBrutalCard>
              <View style={styles.cardBody}>
                <View style={styles.row}>
                  <Ionicons name={sync.autoSync ? "flash-outline" : "hand-left-outline"} size={22} color={colors.text} />
                  <View style={styles.flex}>
                    <Text style={[styles.label, text]}>Automatic sync</Text>
                    <Text style={[styles.small, sub]}>
                      {sync.autoSync
                        ? "The browser syncs every minute and right after changes."
                        : "Off: syncs only when you tap Sync now here and in the browser."}
                    </Text>
                  </View>
                  <ToggleSwitch value={sync.autoSync} onValueChange={setAutoSync} label="Automatic sync" />
                </View>
                {!sync.autoSync &&
                  (ready ? (
                    <View style={[styles.ready, { borderColor: colors.border, backgroundColor: colors.background }]}>
                      <ActivityIndicator color={colors.accent} />
                      <Text style={[styles.body, text, styles.flex]}>
                        Ready for {Math.ceil((sync.readyUntil - now) / 1000)} s. Now press Sync now in the browser
                        extension.
                      </Text>
                    </View>
                  ) : (
                    <NeoBrutalButton
                      label="Sync now"
                      onPress={() => {
                        setNow(Date.now());
                        allowSyncNow();
                      }}
                      disabled={sync.devices.length === 0}
                    />
                  ))}
              </View>
            </NeoBrutalCard>

            <SectionLabel>This phone</SectionLabel>
            <NeoBrutalCard
              onPress={sync.address ? () => Clipboard.setStringAsync(sync.address!) : undefined}
              accessibilityLabel={sync.address ? `Address ${sync.address}. Tap to copy.` : "No Wi-Fi"}
            >
              <View style={[styles.cardBody, styles.row]}>
                <Ionicons
                  name={sync.address ? "phone-portrait-outline" : "cloud-offline-outline"}
                  size={22}
                  color={colors.text}
                />
                <View style={styles.flex}>
                  <Text style={[styles.small, sub]}>Address</Text>
                  <Text style={[styles.address, text]} numberOfLines={1} adjustsFontSizeToFit>
                    {sync.address ?? "Connect to Wi-Fi"}
                  </Text>
                </View>
                {!!sync.address && <Ionicons name="copy-outline" size={18} color={colors.subtext} />}
              </View>
            </NeoBrutalCard>
            {isEmulatorAddress(sync.address) && (
              <Text style={[styles.small, sub]}>
                This is an emulator address, which your computer can&apos;t reach. Run{" "}
                <Text style={[styles.mono, text]}>adb forward tcp:47321 tcp:47321</Text> on the computer,
                then type <Text style={[styles.mono, text]}>127.0.0.1:47321</Text> in the extension.
              </Text>
            )}

            {sync.pairing.stage === "idle" && (
              <NeoBrutalButton label="Pair a browser" onPress={startPairing} disabled={!sync.address} />
            )}

            {sync.pairing.stage === "waiting" && (
              <NeoBrutalCard>
                <View style={styles.cardBody}>
                  <View style={styles.row}>
                    <ActivityIndicator color={colors.accent} />
                    <Text style={[styles.label, text, styles.flex]}>Waiting for your browser…</Text>
                  </View>
                  <View style={styles.steps}>
                    <Step n={1}>Open the Vaultly extension and go to Settings</Step>
                    <Step n={2}>Under Sync with your phone, press Scan for my phone</Step>
                    <Step n={3}>Pick this phone, or type the address above</Step>
                  </View>
                  <NeoBrutalButton label="Cancel" variant="surface" onPress={cancelPairing} />
                </View>
              </NeoBrutalCard>
            )}

            {sync.pairing.stage === "confirm" && (
              <NeoBrutalCard>
                <View style={styles.cardBody}>
                  <Text style={[styles.label, text, styles.center]}>Check the code</Text>
                  <Text style={[styles.body, sub, styles.center]}>
                    {sync.pairing.name} should show the same 6 digits.
                  </Text>
                  <View
                    style={styles.codeRow}
                    accessible
                    accessibilityLabel={`Code ${sync.pairing.code.split("").join(" ")}`}
                  >
                    {sync.pairing.code.split("").map((d, i) => (
                      <View
                        key={i}
                        style={[
                          styles.codeBox,
                          i === 3 && styles.codeGap,
                          { borderColor: colors.border, backgroundColor: colors.background },
                        ]}
                      >
                        <Text style={[styles.codeDigit, text]}>{d}</Text>
                      </View>
                    ))}
                  </View>
                  <Text style={[styles.small, sub, styles.center]}>
                    Different code? Cancel: someone else may be on your network.
                  </Text>
                  <NeoBrutalButton label="Codes match" onPress={confirmPairing} />
                  <NeoBrutalButton label="Cancel" variant="surface" onPress={cancelPairing} />
                </View>
              </NeoBrutalCard>
            )}

            <SectionLabel>Paired browsers</SectionLabel>
            {sync.devices.length === 0 ? (
              <Text style={[styles.body, sub]}>None yet. Pair one to start syncing.</Text>
            ) : (
              sync.devices.map((d) => (
                <NeoBrutalCard key={d.id}>
                  <View style={[styles.cardBody, styles.row]}>
                    <View style={[styles.iconBadge, { borderColor: colors.border, backgroundColor: colors.background }]}>
                      <Ionicons name="desktop-outline" size={18} color={colors.text} />
                    </View>
                    <View style={styles.flex}>
                      <Text style={[styles.label, text]} numberOfLines={1}>
                        {d.name}
                      </Text>
                      <Text style={[styles.small, sub]}>{ago(d.lastSync)}</Text>
                    </View>
                    <BrutalIconButton icon="trash-outline" label={`Remove ${d.name}`} onPress={() => setForget(d)} />
                  </View>
                </NeoBrutalCard>
              ))
            )}
          </>
        )}
      </ScrollView>

      <AppDialog
        visible={forget !== null}
        title="Remove this browser?"
        message="It stops syncing with this phone. Logins already in the browser stay there."
        options={[{ label: "Remove", destructive: true, onPress: () => forget && forgetBrowser(forget.id) }]}
        onDismiss={() => setForget(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 8,
  },
  headerSpacer: { width: 44 },
  title: { fontSize: 22, fontWeight: "900" },
  content: { padding: 16, paddingBottom: 40, gap: 14 },
  cardBody: { padding: 16, gap: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  flex: { flex: 1 },
  center: { textAlign: "center" },
  iconBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: BORDER_WIDTH,
    alignItems: "center",
    justifyContent: "center",
  },
  divider: { height: 1, opacity: 0.25 },
  facts: { gap: 8 },
  fact: { flexDirection: "row", alignItems: "center", gap: 10 },
  label: { fontSize: 16, fontWeight: "800" },
  body: { fontSize: 14, fontWeight: "600", lineHeight: 20 },
  small: { fontSize: 12, fontWeight: "600", lineHeight: 17 },
  mono: { fontFamily: "monospace", fontWeight: "700" },
  address: { fontSize: 22, fontWeight: "900", marginTop: 2, fontVariant: ["tabular-nums"] },
  steps: { gap: 10 },
  ready: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderWidth: BORDER_WIDTH,
    borderRadius: RADIUS,
  },
  step: { flexDirection: "row", alignItems: "center", gap: 10 },
  stepNum: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: BORDER_WIDTH,
    alignItems: "center",
    justifyContent: "center",
  },
  stepNumText: { fontSize: 13, fontWeight: "900" },
  codeRow: { flexDirection: "row", justifyContent: "center", gap: 6, marginVertical: 4 },
  codeBox: {
    width: 42,
    height: 54,
    borderWidth: BORDER_WIDTH,
    borderRadius: RADIUS,
    alignItems: "center",
    justifyContent: "center",
  },
  codeGap: { marginLeft: 10 },
  codeDigit: { fontSize: 26, fontWeight: "900", fontVariant: ["tabular-nums"] },
});
