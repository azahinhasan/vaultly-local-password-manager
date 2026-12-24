import { Avatar, Button, Chip, EmptyTile, Icon, Press, SearchField, T, type Tone, toneRoles } from "@/components/Bento";
import { PinBoxInput } from "@/components/PinBoxInput";
import { SaveLogin } from "./SaveLogin";
import { PLATFORM_TARGETS } from "@/constants/platforms";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { PlatformsProvider, usePlatforms } from "@/context/PlatformsContext";
import { SecurityProvider } from "@/context/SecurityContext";
import { GAP, PAGE, RADIUS } from "@/constants/theme";
import { ThemeProvider, useTheme } from "@/context/ThemeContext";
import { usePinGate } from "@/hooks/use-pin-gate";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { verifyEntryPin } from "@/utils/entry-pin";
import { subscribeEntriesDeleted } from "@/utils/self-destruct";
import { FieldKind, FillTarget, pickIdentifier, rankForTarget } from "@/utils/autofill-match";
import { isBiometricAllowed, isBiometricAvailable, isBiometricEnabled } from "@/utils/biometric";
import { filterEntries, usedCategories } from "@/utils/vault-filter";
import { loadEncryptedVault, VaultEntry } from "@/utils/vault-storage";
import { isLogin } from "@/utils/vault-items";
import { cancelAutofill, finishWithCredentials, getAutofillRequest } from "@/modules/vaultly-autofill";
import * as Haptics from "expo-haptics";
import { StatusBar } from "expo-status-bar";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, ScrollView, StyleSheet, View } from "react-native";
import {
  SafeAreaProvider,
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

const PIN_LENGTH = 6;
const NO_TARGET: FillTarget = { packageName: null, webDomain: null };

/**
 * Root of the autofill screen. Android launches it (through the native
 * VaultlyAutofillActivity) when you tap a login field elsewhere. The vault is
 * still locked here: unlock first, then pick the login to fill.
 */
export default function AutofillApp() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <SecurityProvider>
          <AuthProvider>
            <PlatformsProvider>
              <SystemBars />
              <AutofillFlow />
            </PlatformsProvider>
          </AuthProvider>
        </SecurityProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function SystemBars() {
  return <StatusBar style={useTheme().isDark ? "light" : "dark"} />;
}

function AutofillFlow() {
  const { vaultKey, isLoading, isPinSetup } = useAuth();
  const colors = useThemeColors();
  const request = useMemo(() => getAutofillRequest(), []);
  const target = request ?? NO_TARGET;
  const saving = request?.mode === "save";

  if (isLoading) {
    return (
      <SafeAreaView style={[styles.fill, styles.center, { backgroundColor: colors.bg }]}>
        <ActivityIndicator color={colors.text} />
      </SafeAreaView>
    );
  }

  if (!isPinSetup) {
    return (
      <Message
        title="Set up Vaultly first"
        body="Open the Vaultly app and create your PIN, then try again."
      />
    );
  }

  if (!vaultKey) return <Unlock target={target} saving={saving} />;
  return saving ? (
    <SaveLogin
      target={target}
      username={request?.username ?? ""}
      usernameKind={request?.usernameKind ?? null}
      password={request?.password ?? ""}
    />
  ) : (
    <PickLogin target={target} kind={request?.usernameKind ?? null} />
  );
}

const targetLabel = (t: FillTarget) => t.webDomain || t.packageName || "this app";

function Unlock({ target, saving }: { target: FillTarget; saving: boolean }) {
  const { unlockWithPin, unlockWithBiometric, lockedUntil } = useAuth();
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [shake, setShake] = useState(0);
  const [hasBiometric, setHasBiometric] = useState(false);
  const [pinNote, setPinNote] = useState("");
  const locked = !!lockedUntil && lockedUntil > Date.now();

  const tryBiometric = async () => {
    await unlockWithBiometric(); // success flips vaultKey and shows the picker
  };

  useEffect(() => {
    (async () => {
      const on = (await isBiometricEnabled()) && (await isBiometricAvailable());
      if (!on) return;
      if (!(await isBiometricAllowed())) {
        setPinNote("For your security, enter your PIN. Biometric unlock resumes after it.");
        return;
      }
      setHasBiometric(true);
      tryBiometric();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onChange = (value: string) => {
    setPin(value);
    setError("");
    if (value.length !== PIN_LENGTH) return;
    setChecking(true);
    // Let the last dot paint before PBKDF2 blocks the JS thread.
    setTimeout(async () => {
      const result = await unlockWithPin(value);
      setChecking(false);
      if (!result.success) {
        setPin("");
        setShake((n) => n + 1);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setError(result.lockedUntil ? "Too many attempts. Try again shortly." : "Incorrect PIN. Try again.");
      }
    }, 0);
  };

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.bg }]}>
      <View style={[styles.cancel, { top: insets.top + 8 }]}>
        <Button label="Cancel" kind="plain" onPress={cancelAutofill} />
      </View>
      <PinBoxInput
        fullScreen
        length={PIN_LENGTH}
        value={pin}
        onChangeText={onChange}
        editable={!checking && !locked}
        onBiometric={hasBiometric ? tryBiometric : undefined}
        shakeSignal={shake}
        header={
          <>
            <T type="title">Unlock Vaultly</T>
            <T color="muted" style={styles.centerText}>
              {saving ? `to save this login from ${targetLabel(target)}` : `to fill a login for ${targetLabel(target)}`}
            </T>
          </>
        }
        footer={
          <>
            {checking && <ActivityIndicator color={colors.text} />}
            {!!error && <T type="label" color="danger" style={styles.centerText} accessibilityRole="alert">{error}</T>}
            {!error && !!pinNote && <T color="muted" style={styles.centerText}>{pinNote}</T>}
          </>
        }
      />
    </SafeAreaView>
  );
}

type Row =
  | { kind: "header"; key: string; title: string }
  | { kind: "entry"; key: string; entry: VaultEntry };

function PickLogin({ target, kind }: { target: FillTarget; kind: FieldKind | null }) {
  const { vaultKey, verifyCurrentPin } = useAuth();
  const [pinDialog, askPin] = usePinGate();
  const { platforms } = usePlatforms();
  const colors = useThemeColors();
  const [entries, setEntries] = useState<VaultEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);

  useEffect(() => {
    if (!vaultKey) return;
    loadEncryptedVault(vaultKey).then(setEntries).catch(() => setFailed(true));
  }, [vaultKey]);

  useEffect(
    () =>
      subscribeEntriesDeleted((ids) =>
        setEntries((prev) => prev?.filter((e) => !ids.includes(e.id)) ?? prev),
      ),
    [],
  );

  const categories = useMemo(
    () => usedCategories((entries ?? []).filter(isLogin), platforms),
    [entries, platforms],
  );

  // Search/category narrow the list first; the site's own logins still come first.
  const rows = useMemo<Row[]>(() => {
    // Only logins can fill a login form (cards/addresses/notes never appear here).
    const visible = filterEntries((entries ?? []).filter(isLogin), query, category, platforms);
    const { matches, others } = rankForTarget(visible, target, PLATFORM_TARGETS);
    const out: Row[] = [];
    if (matches.length > 0) {
      out.push({ kind: "header", key: "h-matches", title: "Matches" });
      matches.forEach((entry) => out.push({ kind: "entry", key: entry.id, entry }));
    }
    if (others.length > 0) {
      out.push({
        kind: "header",
        key: "h-others",
        title:
          matches.length > 0
            ? "Other logins"
            : "No saved login matches this site — choose carefully",
      });
      others.forEach((entry) => out.push({ kind: "entry", key: entry.id, entry }));
    }
    return out;
  }, [entries, query, category, platforms, target]);

  if (failed) {
    return <Message title="Couldn't open your vault" body="Close this and try again." />;
  }
  if (!entries) {
    return (
      <SafeAreaView style={[styles.fill, styles.center, { backgroundColor: colors.bg }]}>
        <ActivityIndicator color={colors.text} />
      </SafeAreaView>
    );
  }

  const renderRow = ({ item, index }: { item: Row; index: number }) => {
    if (item.kind === "header") {
      return (
        <T type="label" color="muted" style={styles.section}>
          {item.title}
        </T>
      );
    }
    const { entry } = item;
    const color = platforms.find((p) => p.name === entry.platform)?.color;
    const isProtected = !!entry.requirePin;
    const identifier = pickIdentifier(entry, kind);
    const login = isProtected ? "Protected · PIN required" : identifier || "No username";
    // Protected entries need their own PIN (or the main PIN) every time before filling.
    const fill = async () => {
      if (
        isProtected &&
        !(await askPin({
          title: "PIN required",
          message: entry.customPin ? "Enter the PIN for this login." : "Enter your PIN to fill this login.",
          verify: (pin) => verifyEntryPin(entry, pin, verifyCurrentPin, vaultKey!),
        }))
      ) {
        return;
      }
      finishWithCredentials(identifier, entry.password);
    };
    // Cards take turns, starting again under each heading.
    let first = index;
    while (rows[first - 1]?.kind === "entry") first--;
    const tone: Tone = (index - first) % 2 ? "accent" : "surface";
    const { bg, fg, sub } = toneRoles(tone);
    return (
      <Press
        fg={fg}
        onPress={fill}
        accessibilityLabel={`Fill ${entry.platform}, ${login}`}
        style={[styles.row, { backgroundColor: colors[bg] }]}
      >
        <Avatar name={entry.platform} color={color} tone={tone === "accent" ? "strong" : "soft"} />
        <View style={styles.rowText}>
          <T type="card" color={fg} numberOfLines={1}>
            {entry.platform}
          </T>
          <T type="caption" color={sub} numberOfLines={1}>
            {login}
          </T>
        </View>
        {isProtected && <Icon name="lock-keyhole" size={20} color={fg} />}
      </Press>
    );
  };

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.bg }]}>
      <View style={styles.header}>
        <View style={styles.fill}>
          <T type="title" accessibilityRole="header">
            Fill login
          </T>
          <T type="caption" color="muted" numberOfLines={1}>
            for {targetLabel(target)}
          </T>
        </View>
        <Button label="Cancel" kind="plain" onPress={cancelAutofill} />
      </View>

      <View style={styles.filters}>
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder="Search by platform, username, email or phone"
          label="Search logins"
        />
        {categories.length > 1 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={styles.chipScroll}
            contentContainerStyle={styles.chips}
          >
            <Chip label="All" selected={!category} onPress={() => setCategory(null)} />
            {categories.map((c) => (
              <Chip key={c} label={c} selected={category === c} onPress={() => setCategory(c)} />
            ))}
          </ScrollView>
        )}
      </View>

      <FlatList
        data={rows}
        keyExtractor={(r) => r.key}
        renderItem={renderRow}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={15}
        ListEmptyComponent={
          entries.length === 0 ? (
            <EmptyTile icon="key-round" title="Your vault is empty." body="Add logins in Vaultly to fill them here." />
          ) : (
            <EmptyTile icon="search" title="No logins match your search." body="Try another name, or pick All." />
          )
        }
      />
      {pinDialog}
    </SafeAreaView>
  );
}

function Message({ title, body }: { title: string; body: string }) {
  const colors = useThemeColors();
  return (
    <SafeAreaView style={[styles.fill, styles.center, { backgroundColor: colors.bg }]}>
      <T type="title" style={styles.centerText}>
        {title}
      </T>
      <T color="muted" style={styles.centerText}>
        {body}
      </T>
      <Button label="Close" onPress={cancelAutofill} style={styles.msgButton} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center", padding: 24, gap: 8 },
  centerText: { textAlign: "center" },
  cancel: { position: "absolute", left: 8, zIndex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingLeft: PAGE, paddingRight: 4, paddingTop: 20, paddingBottom: GAP },
  list: { padding: PAGE, paddingTop: 6, gap: 8 },
  filters: { paddingHorizontal: PAGE, gap: GAP },
  chipScroll: { marginHorizontal: -PAGE },
  chips: { gap: 6, paddingHorizontal: PAGE },
  section: { marginTop: 8, marginLeft: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: RADIUS.tile },
  rowText: { flex: 1 },
  msgButton: { marginTop: 16 },
});
