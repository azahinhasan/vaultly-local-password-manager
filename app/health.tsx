import { Button, Icon, Press, ScreenHeader, SectionTitle, T, Tile } from "@/components/Bento";
import { GAP, PAGE } from "@/constants/theme";
import { PLATFORM_TARGETS } from "@/constants/platforms";
import { useAuth } from "@/context/AuthContext";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { pwnedCount } from "@/utils/breach";
import { changePasswordUrl, passwordHealth } from "@/utils/password-health";
import { loadEncryptedVault, VaultEntry } from "@/utils/vault-storage";
import { Redirect, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Linking, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const loginOf = (e: VaultEntry) => e.username || e.email || e.phone || "No username";

export default function PasswordHealthScreen() {
  const { isAuthenticated, vaultKey } = useAuth();
  const router = useRouter();
  const colors = useThemeColors();
  const [entries, setEntries] = useState<VaultEntry[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [breached, setBreached] = useState<Set<string> | null>(null);
  const [checking, setChecking] = useState<{ done: number; total: number } | null>(null);
  const [breachError, setBreachError] = useState("");

  // Reload when coming back from editing a login, so fixed passwords drop off the list.
  useFocusEffect(
    useCallback(() => {
      if (!vaultKey) return;
      loadEncryptedVault(vaultKey).then(
        (v) => setEntries(v),
        () => setLoadError("Couldn't read your vault."),
      );
    }, [vaultKey]),
  );

  const report = useMemo(
    () => (entries ? passwordHealth(entries, Date.now(), breached ?? undefined) : null),
    [entries, breached],
  );

  if (!isAuthenticated) return <Redirect href="/" />;

  // Protected logins are left out here too (see passwordHealth).
  const checkBreaches = async () => {
    if (!entries) return;
    const open = entries.filter((e) => !e.requirePin && e.password);
    setBreachError("");
    setChecking({ done: 0, total: open.length });
    const found = new Set<string>();
    try {
      for (const [i, e] of open.entries()) {
        if ((await pwnedCount(e.password)) > 0) found.add(e.id);
        setChecking({ done: i + 1, total: open.length });
      }
      setBreached(found);
    } catch {
      setBreachError("The breach service couldn't be reached. Check your connection and try again.");
    } finally {
      setChecking(null);
    }
  };

  const row = (e: VaultEntry, note?: string) => {
    const url = changePasswordUrl(e, PLATFORM_TARGETS);
    return (
      <View key={e.id} style={styles.item}>
        <Press
          style={styles.itemMain}
          onPress={() => router.push({ pathname: "/entry/[id]", params: { id: e.id } })}
          accessibilityLabel={`Edit ${e.platform}`}
        >
          <T type="row" numberOfLines={1}>
            {e.platform}
          </T>
          <T type="caption" color="muted" numberOfLines={1}>
            {note ?? loginOf(e)}
          </T>
        </Press>
        {url && (
          <Press
            onPress={() => Linking.openURL(url)}
            style={[styles.change, { backgroundColor: colors.chip }]}
            hitSlop={{ top: 2, bottom: 2 }}
            accessibilityRole="link"
            accessibilityLabel={`Change the ${e.platform} password on its website`}
          >
            <T type="label">Change</T>
            <Icon name="external-link" size={16} />
          </Press>
        )}
      </View>
    );
  };

  const section = (title: string, why: string, items: VaultEntry[], note?: (e: VaultEntry) => string) =>
    items.length > 0 && (
      <View style={styles.section}>
        <SectionTitle>{`${title} · ${items.length}`}</SectionTitle>
        <T type="caption" color="muted">
          {why}
        </T>
        <Tile style={styles.list}>{items.map((e) => row(e, note?.(e)))}</Tile>
      </View>
    );

  const breachedList = report && breached ? entries!.filter((e) => breached.has(e.id)) : [];
  const allGood =
    report && report.weak.length + report.reused.length + report.old.length + breachedList.length === 0;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]}>
      <ScreenHeader title="Password health" onBack={() => router.back()} />

      {!report ? (
        <View style={styles.loading}>
          {loadError ? <T color="danger">{loadError}</T> : <ActivityIndicator color={colors.text} />}
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Tile tone="strong" style={styles.section}>
            <View style={styles.row}>
              <T type="display" color="onStrong" accessibilityLabel={`Score ${report.score} out of 100`}>
                {report.score}
              </T>
              <View style={styles.flex}>
                <T type="row" color="onStrong">
                  {allGood ? "Everything looks good" : "Some passwords need attention"}
                </T>
                <T type="caption" color="onStrong">
                  {report.checked} {report.checked === 1 ? "login" : "logins"} checked
                  {report.skippedProtected > 0 ? ` · ${report.skippedProtected} protected left out` : ""}
                </T>
              </View>
            </View>
            <View style={[styles.track, { backgroundColor: colors.strongTrack }]}>
              <View style={[styles.fill, { backgroundColor: colors.strongHighlight, width: `${report.score}%` }]} />
            </View>
          </Tile>

          <Tile style={styles.section}>
            <T type="caption" color="muted">
              {breached
                ? `Breach check done: ${breachedList.length} found in known data breaches.`
                : "Check online whether any password was in a data breach. Only the first 5 characters of each password's SHA-1 fingerprint are sent, never the password."}
            </T>
            {checking ? (
              <View style={styles.row}>
                <ActivityIndicator color={colors.text} />
                <T>
                  Checking {checking.done} of {checking.total}…
                </T>
              </View>
            ) : (
              <Button
                label={breached ? "Check breaches again" : "Check for breaches"}
                kind={breached ? "chip" : "primary"}
                onPress={checkBreaches}
              />
            )}
            {!!breachError && (
              <T type="caption" color="danger" accessibilityRole="alert">
                {breachError}
              </T>
            )}
          </Tile>

          {section(
            "Breached",
            "Found in leaked password lists attackers try first. Change these first.",
            breachedList,
          )}
          {report.reused.length > 0 && (
            <View style={styles.section}>
              <SectionTitle>{`Reused · ${report.reused.flat().length}`}</SectionTitle>
              <T type="caption" color="muted">
                One leak opens every login that shares the password. Give each its own.
              </T>
              {report.reused.map((group, i) => (
                <Tile key={i} style={styles.list}>
                  <T type="caption" color="muted">
                    Same password on {group.length} logins
                  </T>
                  {group.map((e) => row(e))}
                </Tile>
              ))}
            </View>
          )}
          {section("Weak", "Short or simple: easy to guess. Use the generator for a strong one.", report.weak)}
          {section(
            "Old",
            "Not changed in over a year.",
            report.old,
            (e) => `Last changed ${new Date(e.history?.[0]?.changedAt ?? e.updatedAt ?? 0).toLocaleDateString()}`,
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  content: { paddingHorizontal: PAGE, paddingTop: 4, paddingBottom: 40, gap: GAP },
  row: { flexDirection: "row", alignItems: "center", gap: 14 },
  track: { height: 8, borderRadius: 4, overflow: "hidden" },
  fill: { height: 8 },
  section: { gap: GAP },
  list: { gap: 4, paddingVertical: 10 },
  item: { flexDirection: "row", alignItems: "center", gap: 10 },
  itemMain: { flex: 1, minHeight: 52, justifyContent: "center", borderRadius: 11 },
  change: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, minHeight: 44, borderRadius: 14 },
});
