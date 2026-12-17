import { BrutalIconButton, SectionLabel } from "@/components/Brutal";
import { NeoBrutalButton } from "@/components/NeoBrutalButton";
import { NeoBrutalCard } from "@/components/NeoBrutalCard";
import { BORDER_WIDTH, RADIUS } from "@/constants/theme";
import { PLATFORM_TARGETS } from "@/constants/platforms";
import { useAuth } from "@/context/AuthContext";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { pwnedCount } from "@/utils/breach";
import { changePasswordUrl, passwordHealth } from "@/utils/password-health";
import { loadEncryptedVault, VaultEntry } from "@/utils/vault-storage";
import { Ionicons } from "@expo/vector-icons";
import { Redirect, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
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

  const text = { color: colors.text };
  const sub = { color: colors.subtext };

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
        <Pressable
          style={styles.itemMain}
          onPress={() => router.push({ pathname: "/entry/[id]", params: { id: e.id } })}
          accessibilityRole="button"
          accessibilityLabel={`Edit ${e.platform}`}
        >
          <Text style={[styles.label, text]} numberOfLines={1}>
            {e.platform}
          </Text>
          <Text style={[styles.small, sub]} numberOfLines={1}>
            {note ?? loginOf(e)}
          </Text>
        </Pressable>
        {url && (
          <Pressable
            onPress={() => Linking.openURL(url)}
            style={[styles.change, { borderColor: colors.border, backgroundColor: colors.surface }]}
            accessibilityRole="link"
            accessibilityLabel={`Change the ${e.platform} password on its website`}
          >
            <Text style={[styles.changeText, text]}>Change</Text>
            <Ionicons name="open-outline" size={14} color={colors.text} />
          </Pressable>
        )}
      </View>
    );
  };

  const section = (title: string, why: string, items: VaultEntry[], note?: (e: VaultEntry) => string) =>
    items.length > 0 && (
      <View style={styles.section}>
        <SectionLabel>{`${title} · ${items.length}`}</SectionLabel>
        <Text style={[styles.small, sub]}>{why}</Text>
        <NeoBrutalCard>
          <View style={styles.list}>{items.map((e) => row(e, note?.(e)))}</View>
        </NeoBrutalCard>
      </View>
    );

  const scoreColor = !report ? colors.text : report.score >= 80 ? colors.success : report.score >= 50 ? "#F29A1F" : colors.error;
  const breachedList = report && breached ? entries!.filter((e) => breached.has(e.id)) : [];
  const allGood =
    report && report.weak.length + report.reused.length + report.old.length + breachedList.length === 0;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <BrutalIconButton icon="chevron-back" label="Back" onPress={() => router.back()} />
        <Text style={[styles.title, text]}>Password health</Text>
        <View style={styles.headerSpacer} />
      </View>

      {!report ? (
        <View style={styles.loading}>
          {loadError ? <Text style={[styles.body, { color: colors.error }]}>{loadError}</Text> : <ActivityIndicator color={colors.accent} />}
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <NeoBrutalCard>
            <View style={styles.cardBody}>
              <View style={styles.row}>
                <Text style={[styles.score, { color: scoreColor }]} accessibilityLabel={`Score ${report.score} out of 100`}>
                  {report.score}
                </Text>
                <View style={styles.flex}>
                  <Text style={[styles.label, text]}>
                    {allGood ? "Everything looks good" : "Some passwords need attention"}
                  </Text>
                  <Text style={[styles.small, sub]}>
                    {report.checked} {report.checked === 1 ? "login" : "logins"} checked
                    {report.skippedProtected > 0 ? ` · ${report.skippedProtected} protected left out` : ""}
                  </Text>
                </View>
              </View>
              <View style={[styles.divider, { backgroundColor: colors.border }]} />
              <Text style={[styles.small, sub]}>
                {breached
                  ? `Breach check done: ${breachedList.length} found in known data breaches.`
                  : "Check online whether any password was in a data breach. Only the first 5 characters of each password's SHA-1 fingerprint are sent, never the password."}
              </Text>
              {checking ? (
                <View style={styles.row}>
                  <ActivityIndicator color={colors.accent} />
                  <Text style={[styles.body, text]}>
                    Checking {checking.done} of {checking.total}…
                  </Text>
                </View>
              ) : (
                <NeoBrutalButton
                  label={breached ? "Check breaches again" : "Check for breaches"}
                  variant={breached ? "surface" : "accent"}
                  onPress={checkBreaches}
                />
              )}
              {!!breachError && (
                <Text style={[styles.small, { color: colors.error }]} accessibilityRole="alert">
                  {breachError}
                </Text>
              )}
            </View>
          </NeoBrutalCard>

          {section(
            "Breached",
            "Found in leaked password lists attackers try first. Change these first.",
            breachedList,
          )}
          {report.reused.length > 0 && (
            <View style={styles.section}>
              <SectionLabel>{`Reused · ${report.reused.flat().length}`}</SectionLabel>
              <Text style={[styles.small, sub]}>
                One leak opens every login that shares the password. Give each its own.
              </Text>
              {report.reused.map((group, i) => (
                <NeoBrutalCard key={i}>
                  <View style={styles.list}>
                    <Text style={[styles.small, sub]}>Same password on {group.length} logins</Text>
                    {group.map((e) => row(e))}
                  </View>
                </NeoBrutalCard>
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
  loading: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  content: { padding: 16, paddingBottom: 40, gap: 18 },
  cardBody: { padding: 16, gap: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 14 },
  flex: { flex: 1 },
  score: { fontSize: 44, fontWeight: "900", fontVariant: ["tabular-nums"], minWidth: 64, textAlign: "center" },
  divider: { height: 1, opacity: 0.25 },
  section: { gap: 8 },
  list: { padding: 12, gap: 8 },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 6,
  },
  itemMain: { flex: 1, minHeight: 40, justifyContent: "center" },
  change: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: BORDER_WIDTH,
    borderRadius: RADIUS / 2,
  },
  changeText: { fontSize: 12, fontWeight: "800" },
  label: { fontSize: 15, fontWeight: "800" },
  body: { fontSize: 14, fontWeight: "600", lineHeight: 20 },
  small: { fontSize: 12, fontWeight: "600", lineHeight: 17 },
});
