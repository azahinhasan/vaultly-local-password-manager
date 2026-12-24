import { AppDialog } from "@/components/AppDialog";
import { Avatar, Button, Icon, IconButton, Row, RowTile, ScreenHeader, SectionTitle, T, Tile, type IconName } from "@/components/Bento";
import { GAP, PAGE } from "@/constants/theme";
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
import * as Clipboard from "expo-clipboard";
import { Redirect, useRouter } from "expo-router";
import { ReactNode, useEffect, useState } from "react";
import { ActivityIndicator, Platform, ScrollView, StyleSheet, View } from "react-native";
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

const FACTS: [IconName, string][] = [
  ["wifi", "Works on the same Wi-Fi, while Vaultly is open and unlocked here"],
  ["lock", "Logins travel encrypted and never leave your network"],
  ["git-compare", "New, changed and deleted logins sync both ways"],
];

const Step = ({ n, children }: { n: number; children: ReactNode }) => (
  <View style={styles.step}>
    <Avatar name={String(n)} size={30} />
    <T style={styles.flex}>{children}</T>
  </View>
);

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

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]}>
      <ScreenHeader title="Browser sync" onBack={() => router.back()} />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <RowTile>
          <Row
            icon="refresh-cw"
            title="Sync with your browser"
            sub="Chrome or Brave, with the Vaultly extension"
            label="Browser sync"
            toggle={sync.enabled}
            onPress={() => setSyncEnabled(!sync.enabled)}
          />
          <View style={styles.facts}>
            {FACTS.map(([icon, line]) => (
              <View key={line} style={styles.fact}>
                <Icon name={icon} size={18} color="muted" />
                <T type="caption" color="muted" style={styles.flex}>
                  {line}
                </T>
              </View>
            ))}
          </View>
        </RowTile>

        {!!sync.error && (
          <T color="danger" accessibilityRole="alert">
            {sync.error}
          </T>
        )}

        {sync.enabled && (
          <>
            <RowTile>
              <Row
                icon={sync.autoSync ? "zap" : "pointer"}
                title="Automatic sync"
                sub={
                  sync.autoSync
                    ? "The browser syncs every minute and right after changes."
                    : "Off: syncs only when you tap Sync now here and in the browser."
                }
                toggle={sync.autoSync}
                onPress={() => setAutoSync(!sync.autoSync)}
              />
              {!sync.autoSync && (
                <View style={styles.inTile}>
                  {ready ? (
                    <View style={styles.fact}>
                      <ActivityIndicator color={colors.text} />
                      <T style={styles.flex}>
                        Ready for {Math.ceil((sync.readyUntil - now) / 1000)} s. Now press Sync now in the browser
                        extension.
                      </T>
                    </View>
                  ) : (
                    <Button
                      label="Sync now"
                      onPress={() => {
                        setNow(Date.now());
                        allowSyncNow();
                      }}
                      disabled={sync.devices.length === 0}
                    />
                  )}
                </View>
              )}
            </RowTile>

            <SectionTitle>This phone</SectionTitle>
            <Tile
              tone="soft"
              onPress={sync.address ? () => Clipboard.setStringAsync(sync.address!) : undefined}
              label={sync.address ? `Address ${sync.address}. Tap to copy.` : "No Wi-Fi"}
              style={styles.fact}
            >
              <Icon name={sync.address ? "smartphone" : "wifi-off"} color="onSoft" />
              <View style={styles.flex}>
                <T type="caption" color="onSoft">
                  Address
                </T>
                <T type="card" color="onSoft" style={styles.digits} numberOfLines={1} adjustsFontSizeToFit>
                  {sync.address ?? "Connect to Wi-Fi"}
                </T>
              </View>
              {!!sync.address && <Icon name="copy" size={20} color="onSoft" />}
            </Tile>
            {isEmulatorAddress(sync.address) && (
              <T type="caption" color="muted">
                This is an emulator address, which your computer can&apos;t reach. Run{" "}
                <T type="caption" style={styles.mono}>adb forward tcp:47321 tcp:47321</T> on the computer,
                then type <T type="caption" style={styles.mono}>127.0.0.1:47321</T> in the extension.
              </T>
            )}

            {sync.pairing.stage === "idle" && (
              <Button big label="Pair a browser" onPress={startPairing} disabled={!sync.address} />
            )}

            {sync.pairing.stage === "waiting" && (
              <Tile style={styles.stack}>
                <View style={styles.fact}>
                  <ActivityIndicator color={colors.text} />
                  <T type="row" style={styles.flex}>
                    Waiting for your browser…
                  </T>
                </View>
                <Step n={1}>Open the Vaultly extension and go to Settings</Step>
                <Step n={2}>Under Sync with your phone, press Scan for my phone</Step>
                <Step n={3}>Pick this phone, or type the address above</Step>
                <Button label="Cancel" kind="chip" onPress={cancelPairing} />
              </Tile>
            )}

            {sync.pairing.stage === "confirm" && (
              <Tile tone="strong" style={styles.stack}>
                <T type="section" color="onStrong">
                  Check the code
                </T>
                <T color="onStrong">{sync.pairing.name} should show the same 6 digits.</T>
                <T
                  type="display"
                  color="onStrong"
                  style={styles.code}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  accessibilityLabel={`Code ${sync.pairing.code.split("").join(" ")}`}
                >
                  {sync.pairing.code.slice(0, 3)} {sync.pairing.code.slice(3)}
                </T>
                <T type="caption" color="onStrong">
                  Different code? Cancel: someone else may be on your network.
                </T>
                <Button label="Codes match" kind="accent" onPress={confirmPairing} />
                <Button label="Cancel" kind="paper" onPress={cancelPairing} />
              </Tile>
            )}

            <SectionTitle>Paired browsers</SectionTitle>
            {sync.devices.length === 0 ? (
              <T color="muted">None yet. Pair one to start syncing.</T>
            ) : (
              <RowTile>
                {sync.devices.map((d) => (
                  <Row
                    key={d.id}
                    icon="monitor"
                    title={d.name}
                    sub={ago(d.lastSync)}
                    right={<IconButton icon="trash-2" label={`Remove ${d.name}`} color="danger" onPress={() => setForget(d)} />}
                  />
                ))}
              </RowTile>
            )}
          </>
        )}
      </ScrollView>

      <AppDialog
        visible={forget !== null}
        title="Remove this browser?"
        message="It stops syncing with this phone. Logins already in the browser stay there."
        options={[{ label: "Remove", destructive: true, onPress: () => forget && forgetBrowser(forget.id) }, { label: "Cancel" }]}
        onDismiss={() => setForget(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  content: { paddingHorizontal: PAGE, paddingTop: 4, paddingBottom: 40, gap: GAP },
  facts: { gap: 10, paddingHorizontal: PAGE, paddingTop: 6, paddingBottom: 10 },
  fact: { flexDirection: "row", alignItems: "center", gap: 12 },
  inTile: { paddingHorizontal: PAGE, paddingVertical: 8 },
  stack: { gap: 12 },
  step: { flexDirection: "row", alignItems: "center", gap: 12 },
  mono: { fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace", fontWeight: "bold" },
  digits: { fontVariant: ["tabular-nums"], letterSpacing: 0 },
  code: { fontVariant: ["tabular-nums"], letterSpacing: 2, textAlign: "center" },
});
