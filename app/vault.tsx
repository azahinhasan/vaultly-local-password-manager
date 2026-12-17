import {
  BrutalChip,
  BrutalIconButton,
  BrutalTextField,
  Monogram,
  useSnackbar,
} from "@/components/Brutal";
import { AppDialog, AppDialogOption } from "@/components/AppDialog";
import { NeoBrutalCard } from "@/components/NeoBrutalCard";
import { TotpCode } from "@/components/TotpCode";
import { totpCode } from "@/utils/totp";
import { lastBackupAt } from "@/utils/backup";
import { backupAge, backupDue } from "@/utils/recovery-kit";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { BORDER_WIDTH, RADIUS } from "@/constants/theme";
import { useAuth } from "@/context/AuthContext";
import { usePlatforms } from "@/context/PlatformsContext";
import { useSecurity } from "@/context/SecurityContext";
import { usePinGate } from "@/hooks/use-pin-gate";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { pwnedCount } from "@/utils/breach";
import { verifyEntryPin } from "@/utils/entry-pin";
import { subscribeEntriesDeleted } from "@/utils/self-destruct";
import { onVaultSynced } from "@/utils/browser-sync";
import { filterEntries, usedCategories } from "@/utils/vault-filter";
import { loadEncryptedVault, VaultEntry } from "@/utils/vault-storage";
import { addressText, expiryText, isLogin, itemSummary, KIND_LABELS, type ItemKind } from "@/utils/vault-items";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "@react-navigation/native";
import * as Clipboard from "expo-clipboard";
import { copySecret } from "@/utils/clipboard";
import { Redirect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const REVEAL_MS = 15_000;

// Same grouping as the browser extension.
type Section = "login" | "wallet" | "codes";
const SECTIONS = [
  { key: "login", label: "Logins", icon: "key-outline" },
  { key: "wallet", label: "Wallet", icon: "wallet-outline" },
  { key: "codes", label: "Authenticator", icon: "time-outline" },
] as const;

export default function VaultScreen() {
  const { vaultKey, lock, verifyCurrentPin } = useAuth();
  const [pinDialog, askPin] = usePinGate();
  const [copyEntry, setCopyEntry] = useState<VaultEntry | null>(null);
  const { platforms } = usePlatforms();
  const router = useRouter();
  const colors = useThemeColors();
  const [snackbar, showSnackbar] = useSnackbar();
  const { breachAlerts } = useSecurity();

  // Passwords found in known breaches. Keyed by the password itself (not the
  // entry), so editing an entry's password can't leave an old warning behind.
  const [breached, setBreached] = useState<Set<string>>(new Set());
  const [entries, setEntries] = useState<VaultEntry[] | null>(null);
  const [error, setError] = useState("");
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const revealTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>(
    {},
  );
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<ItemKind | null>(null);
  const [section, setSection] = useState<Section>("login");
  // Add on the Authenticator tab: the next login tapped gets a 2FA key.
  const [pickForCode, setPickForCode] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  // Backup reminder: shown when it's been over 30 days; "Later" hides it for a week.
  const [backup, setBackup] = useState<{ last: number | null; snoozedUntil: number }>({ last: null, snoozedUntil: Infinity });

  useFocusEffect(
    useCallback(() => {
      if (!vaultKey) {
        return;
      }

      loadEncryptedVault(vaultKey)
        .then(setEntries)
        .catch(() => setError("Failed to decrypt vault."));
      Promise.all([lastBackupAt(), AsyncStorage.getItem("backupReminderSnoozedUntil")]).then(([last, until]) =>
        setBackup({ last, snoozedUntil: Number(until) || 0 }),
      );

      // Leaving the screen hides every revealed password again.
      return () => {
        Object.values(revealTimers.current).forEach(clearTimeout);
        revealTimers.current = {};
        setRevealed({});
      };
    }, [vaultKey]),
  );

  // A browser sync can add or change logins while this screen is open.
  useEffect(
    () =>
      onVaultSynced(() => {
        if (vaultKey) loadEncryptedVault(vaultKey).then(setEntries).catch(() => {});
      }),
    [vaultKey],
  );

  useEffect(
    () =>
      subscribeEntriesDeleted((ids) =>
        setEntries((prev) => prev?.filter((e) => !ids.includes(e.id)) ?? prev),
      ),
    [],
  );

  // Platform categories describe logins; cards, addresses and notes have their own chips.
  const categories = useMemo(
    () => usedCategories((entries ?? []).filter(isLogin), platforms),
    [entries, platforms],
  );
  const activeCategory =
    category && categories.includes(category) ? category : null;
  const visible = useMemo(() => {
    const pool = (entries ?? []).filter((e) =>
      section === "wallet" ? !!e.kind && (!kindFilter || e.kind === kindFilter) : isLogin(e) && (section === "login" || !!e.totp),
    );
    return filterEntries(pool, query, section === "login" ? activeCategory : null, platforms);
  }, [entries, query, activeCategory, kindFilter, section, platforms]);

  // Opt-in breach check, one entry at a time. A failed lookup (offline) just
  // leaves that entry unmarked; results are cached per session in breach.ts.
  useEffect(() => {
    if (!breachAlerts || !entries) {
      setBreached(new Set());
      return;
    }
    let cancelled = false;
    (async () => {
      for (const entry of entries) {
        if (entry.requirePin || entry.kind) continue;
        try {
          const count = await pwnedCount(entry.password);
          if (cancelled) return;
          if (count > 0) setBreached((prev) => new Set(prev).add(entry.password));
        } catch {
          return; // service unreachable: stop quietly, retry next time
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [breachAlerts, entries]);

  if (!vaultKey) {
    return <Redirect href="/" />;
  }

  // Protected entries ask for their PIN every time they are revealed, copied or opened.
  const unlockEntry = (entry: VaultEntry): Promise<boolean> =>
    !entry.requirePin
      ? Promise.resolve(true)
      : askPin({
          title: "PIN required",
          message: entry.customPin
            ? "Enter the PIN for this login."
            : "Enter your PIN to continue.",
          verify: (pin) =>
            verifyEntryPin(entry, pin, verifyCurrentPin, vaultKey!),
        });

  const toggleReveal = async (entry: VaultEntry) => {
    const id = entry.id;
    if (!revealed[id] && !(await unlockEntry(entry))) return;
    clearTimeout(revealTimers.current[id]);
    const next = !revealed[id];
    setRevealed((prev) => ({ ...prev, [id]: next }));
    if (next) {
      revealTimers.current[id] = setTimeout(
        () => setRevealed((prev) => ({ ...prev, [id]: false })),
        REVEAL_MS,
      );
    }
  };

  // Passwords are wiped from the clipboard after 30 s; other details stay put.
  const copyPassword = async (password: string) => {
    await copySecret(password);
    showSnackbar("Password copied · clears in 30 s");
  };

  const copyDetail = async (label: string, value: string) => {
    await Clipboard.setStringAsync(value);
    showSnackbar(`${label} copied`);
  };

  // Copy button: pick what to copy (username / email / phone / password).
  // With only a password there is nothing to choose, so it copies directly.
  const startCopy = async (entry: VaultEntry) => {
    if (!(await unlockEntry(entry))) return;
    if (entry.kind) return setCopyEntry(entry);
    const hasDetails = !!(entry.username || entry.email || entry.phone);
    if (hasDetails) {
      setCopyEntry(entry);
    } else {
      await copyPassword(entry.password);
    }
  };

  // Card numbers, CVVs and notes are secrets: wiped from the clipboard after 30 s.
  const itemCopyOptions = (e: VaultEntry): AppDialogOption[] => {
    const secret = (label: string, value: string) => async () => {
      await copySecret(value);
      showSnackbar(`${label} copied · clears in 30 s`);
    };
    if (e.kind === "card" && e.card) {
      return [
        { label: `Card number (•••• ${e.card.number.slice(-4)})`, onPress: secret("Card number", e.card.number) },
        ...(expiryText(e.card) ? [{ label: `Expiry: ${expiryText(e.card)}`, onPress: () => copyDetail("Expiry", expiryText(e.card!)) }] : []),
        ...(e.card.holder ? [{ label: `Name: ${e.card.holder}`, onPress: () => copyDetail("Name", e.card!.holder!) }] : []),
        ...(e.card.cvv ? [{ label: "Security code (CVV)", onPress: secret("Security code", e.card.cvv) }] : []),
      ];
    }
    if (e.kind === "address" && e.address) {
      return [{ label: "Whole address", onPress: () => copyDetail("Address", addressText(e.address!)) }];
    }
    return e.notes ? [{ label: "Note text", onPress: secret("Note", e.notes) }] : [];
  };

  const copyOptions: AppDialogOption[] = copyEntry?.kind
    ? itemCopyOptions(copyEntry)
    : copyEntry
    ? [
        ...(
          [
            ["Username", copyEntry.username],
            ["Email", copyEntry.email],
            ["Phone", copyEntry.phone],
          ] as const
        )
          .filter(([, value]) => !!value)
          .map(([label, value]) => ({
            label: `${label}: ${value}`,
            onPress: () => copyDetail(label, value!),
          })),
        {
          label: "Password (clears in 30 s)",
          onPress: () => copyPassword(copyEntry.password),
        },
      ]
    : [];

  // Protected codes show after the PIN, for as long as a revealed password does.
  const copyCode = async (entry: VaultEntry) => {
    if (entry.requirePin && !revealed[entry.id]) return toggleReveal(entry);
    await copySecret(totpCode(entry.totp!).code);
    showSnackbar("2FA code copied · clears in 30 s");
  };

  const openEntry = async (entry: VaultEntry) => {
    if (!(await unlockEntry(entry))) return;
    if (pickForCode) {
      setPickForCode(false);
      return router.push({ pathname: "/entry/[id]", params: { id: entry.id, addCode: "1" } });
    }
    if (entry.kind) router.push({ pathname: "/item/[id]", params: { id: entry.id } });
    else router.push({ pathname: "/entry/[id]", params: { id: entry.id } });
  };

  const addOptions: AppDialogOption[] = [
    ...(["card", "address", "note"] as const).map((k) => ({
      label: KIND_LABELS[k],
      onPress: () => router.push({ pathname: "/item/[id]", params: { id: "new", kind: k } }),
    })),
  ];
  const KIND_ICON = { card: "card-outline", address: "home-outline", note: "document-text-outline" } as const;

  const count = entries?.length ?? 0;
  const sectionCount = (k: Section) =>
    (entries ?? []).filter((e) => (k === "wallet" ? !!e.kind : isLogin(e) && (k === "login" || !!e.totp))).length;
  const add = () => {
    if (section === "login") router.push({ pathname: "/entry/[id]", params: { id: "new" } });
    else if (section === "codes") {
      setPickForCode(true);
      setSection("login");
      setCategory(null);
    } else if (kindFilter) router.push({ pathname: "/item/[id]", params: { id: "new", kind: kindFilter } });
    else setAddOpen(true);
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: colors.text }]}>Your Vault</Text>
          <Text style={[styles.subtitle, { color: colors.subtext }]}>
            {count} {count === 1 ? "item" : "items"} · on this device
          </Text>
        </View>
        <View style={styles.headerActions}>
          <BrutalIconButton icon="lock-closed" label="Lock now" onPress={lock} />
          <BrutalIconButton
            icon="settings-outline"
            label="Settings"
            onPress={() => router.push("/settings")}
          />
        </View>
      </View>

      <BrutalTextField
        value={query}
        onChangeText={setQuery}
        placeholder="Search vault"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        accessibilityLabel="Search vault"
        left={
          <Ionicons
            name="search"
            size={18}
            color={colors.subtext}
            style={styles.searchIcon}
          />
        }
      />

      <View style={styles.sections} accessibilityRole="tablist">
        {SECTIONS.map(({ key, label, icon }) => {
          const selected = section === key;
          const n = sectionCount(key);
          return (
            <Pressable
              key={key}
              onPress={() => {
                setSection(key);
                setPickForCode(false);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={`${label}, ${n}`}
              style={[
                styles.sectionTab,
                { borderColor: colors.border, backgroundColor: selected ? colors.accent : colors.surface },
              ]}
            >
              <Ionicons name={icon} size={15} color={selected ? colors.accentText : colors.text} />
              <Text style={[styles.sectionText, { color: selected ? colors.accentText : colors.text }]} numberOfLines={1}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {backupDue(backup.last, count) && Date.now() > backup.snoozedUntil && (
        <View style={[styles.pickBanner, { borderColor: colors.accent, backgroundColor: colors.surface }]}>
          <Pressable onPress={() => router.push("/settings")} accessibilityRole="button" style={styles.cardText}>
            <Text style={[styles.pickText, { color: colors.text }]}>Back up your vault</Text>
            <Text style={[styles.username, { color: colors.subtext }]}>
              Last backup: {backupAge(backup.last)}. Without one, a lost phone means a lost vault.
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              const until = Date.now() + 7 * 86_400_000;
              AsyncStorage.setItem("backupReminderSnoozedUntil", String(until));
              setBackup((b) => ({ ...b, snoozedUntil: until }));
            }}
            accessibilityRole="button"
            hitSlop={8}
          >
            <Text style={[styles.pickText, { color: colors.subtext }]}>Later</Text>
          </Pressable>
        </View>
      )}

      {pickForCode && (
        <View style={[styles.pickBanner, { borderColor: colors.accent, backgroundColor: colors.surface }]}>
          <Text style={[styles.pickText, { color: colors.text }]}>Tap the login this 2FA code is for</Text>
          <Pressable onPress={() => setPickForCode(false)} accessibilityRole="button" hitSlop={8}>
            <Text style={[styles.pickText, { color: colors.error }]}>Cancel</Text>
          </Pressable>
        </View>
      )}

      {section !== "codes" && !pickForCode && (
        <View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
          >
            <BrutalChip
              label="All"
              selected={section === "login" ? !activeCategory : !kindFilter}
              onPress={() => {
                setCategory(null);
                setKindFilter(null);
              }}
            />
            {section === "wallet"
              ? (["card", "address", "note"] as const).map((k) => (
                  <BrutalChip
                    key={k}
                    label={k === "note" ? "Notes" : `${KIND_LABELS[k]}s`}
                    selected={kindFilter === k}
                    onPress={() => setKindFilter(kindFilter === k ? null : k)}
                  />
                ))
              : categories.map((c) => (
                  <BrutalChip key={c} label={c} selected={activeCategory === c} onPress={() => setCategory(c)} />
                ))}
          </ScrollView>
        </View>
      )}

      {error ? (
        <Text style={[styles.message, { color: colors.error }]}>{error}</Text>
      ) : entries === null ? (
        <ActivityIndicator style={styles.message} color={colors.accent} />
      ) : visible.length === 0 ? (
        <View style={[styles.empty, { borderColor: colors.subtext }]}>
          <Text style={[styles.emptyTitle, { color: colors.text }]}>
            Nothing here yet
          </Text>
          <Text style={[styles.emptyBody, { color: colors.subtext }]}>
            {section === "codes"
              ? "Tap Add, pick a login, then scan the QR code the site shows when you turn on two-factor login."
              : section === "wallet"
                ? `Tap Add to save a ${kindFilter ? KIND_LABELS[kindFilter].toLowerCase() : "card, address or note"}.`
                : "Add a login to see it in this list."}
          </Text>
        </View>
      ) : (
        <FlatList
          data={visible}
          keyExtractor={(entry) => entry.id}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => {
            if (section === "codes" && item.totp) {
              const hidden = !!item.requirePin && !revealed[item.id];
              return (
                <NeoBrutalCard onPress={() => openEntry(item)}>
                  <View style={styles.cardInner}>
                    <Monogram name={item.platform} color={platforms.find((p) => p.name === item.platform)?.color} />
                    <View style={styles.cardText}>
                      <Text style={[styles.platform, { color: colors.text }]} numberOfLines={1}>
                        {item.platform}
                      </Text>
                      <Text style={[styles.username, { color: colors.subtext }]} numberOfLines={1}>
                        {hidden ? "Protected · PIN required" : item.username || item.email || item.phone || "No username"}
                        {item.totpSync && !item.noSync ? " · also in browser" : " · phone only"}
                      </Text>
                      <TotpCode config={item.totp} hidden={hidden} />
                    </View>
                    <BrutalIconButton
                      icon={hidden ? "eye-outline" : "copy-outline"}
                      label={hidden ? "Show 2FA code" : "Copy 2FA code"}
                      onPress={() => copyCode(item)}
                    />
                  </View>
                </NeoBrutalCard>
              );
            }
            if (item.kind) {
              const locked = !!item.requirePin;
              return (
                <NeoBrutalCard onPress={() => openEntry(item)}>
                  <View style={styles.cardInner}>
                    <View style={[styles.kindBadge, { borderColor: colors.border, backgroundColor: colors.surface }]}>
                      <Ionicons name={KIND_ICON[item.kind]} size={22} color={colors.text} />
                    </View>
                    <View style={styles.cardText}>
                      <View style={styles.titleRow}>
                        <Text style={[styles.platform, { color: colors.text }]} numberOfLines={1}>
                          {item.platform}
                        </Text>
                        {locked && (
                          <Ionicons name="lock-closed" size={15} color={colors.subtext} accessibilityLabel="Protected. PIN required." />
                        )}
                      </View>
                      <Text style={[styles.username, { color: colors.subtext }]} numberOfLines={1}>
                        {locked ? `${KIND_LABELS[item.kind]} · PIN required` : itemSummary(item)}
                      </Text>
                    </View>
                    <BrutalIconButton icon="copy-outline" label={`Copy from ${item.platform}`} onPress={() => startCopy(item)} />
                  </View>
                </NeoBrutalCard>
              );
            }
            const platformColor = platforms.find(
              (p) => p.name === item.platform,
            )?.color;
            const isRevealed = !!revealed[item.id];
            const isProtected = !!item.requirePin;
            const isBreached = !isProtected && breached.has(item.password);
            return (
              <NeoBrutalCard onPress={() => openEntry(item)}>
                <View style={styles.cardInner}>
                  <Monogram
                    name={item.platform}
                    color={platformColor}
                    borderColor={isBreached ? colors.error : undefined}
                  />
                  <View style={styles.cardText}>
                    <View style={styles.titleRow}>
                      <Text
                        style={[styles.platform, { color: colors.text }]}
                        numberOfLines={1}
                      >
                        {item.platform}
                      </Text>
                      {isProtected && (
                        <Ionicons
                          name="lock-closed"
                          size={15}
                          color={colors.subtext}
                          accessibilityLabel="Protected. PIN required."
                        />
                      )}
                      {isBreached && (
                        <Ionicons
                          name="warning"
                          size={17}
                          color={colors.error}
                          accessibilityLabel="Password found in a data breach. Open to see details."
                        />
                      )}
                    </View>
                    <Text
                      style={[styles.username, { color: colors.subtext }]}
                      numberOfLines={1}
                      ellipsizeMode="tail"
                    >
                      {isProtected && !isRevealed
                        ? "Protected · PIN required"
                        : item.username || item.email || item.phone || "No username"}
                    </Text>
                    {(!isProtected || isRevealed) && (
                      <Text
                        style={[styles.password, { color: colors.text }]}
                        numberOfLines={1}
                      >
                        {isRevealed ? item.password : "••••••••••"}
                      </Text>
                    )}
                  </View>
                  <BrutalIconButton
                    icon={isRevealed ? "eye-off-outline" : "eye-outline"}
                    label={isRevealed ? "Hide password" : "Show password"}
                    onPress={() => toggleReveal(item)}
                  />
                  <BrutalIconButton
                    icon="copy-outline"
                    label="Copy details or password"
                    onPress={() => startCopy(item)}
                  />
                </View>
              </NeoBrutalCard>
            );
          }}
        />
      )}

      <View style={styles.fab}>
        <NeoBrutalCard
          radius={16}
          offset={4}
          backgroundColor={colors.accent}
          accessibilityLabel={
            section === "codes" ? "Add a 2FA code to a login" : section === "wallet" ? "Add a card, address or note" : "Add a login"
          }
          onPress={add}
          style={styles.fabInner}
        >
          <Ionicons name="add" size={22} color={colors.accentText} />
          <Text style={[styles.fabText, { color: colors.accentText }]}>Add</Text>
        </NeoBrutalCard>
      </View>

      {snackbar}
      {pinDialog}
      <AppDialog
        visible={copyEntry !== null}
        title="Copy to clipboard"
        message={copyEntry?.platform}
        options={copyOptions}
        onDismiss={() => setCopyEntry(null)}
      />
      <AppDialog
        visible={addOpen}
        title="Add to your vault"
        options={addOptions}
        onDismiss={() => setAddOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 14,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerText: {
    flexShrink: 1,
    gap: 2,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  title: {
    fontSize: 26,
    fontWeight: "900",
  },
  subtitle: {
    fontSize: 13,
    fontWeight: "600",
  },
  searchIcon: {
    marginRight: 10,
  },
  chips: {
    gap: 8,
    paddingRight: 16,
  },
  sections: {
    flexDirection: "row",
    gap: 8,
  },
  sectionTab: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 9,
    borderWidth: BORDER_WIDTH,
    borderRadius: 10,
  },
  sectionText: {
    fontSize: 13,
    fontWeight: "800",
    flexShrink: 1,
  },
  pickBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 12,
    borderWidth: BORDER_WIDTH,
    borderRadius: RADIUS,
  },
  pickText: {
    fontSize: 14,
    fontWeight: "800",
  },
  message: {
    marginTop: 24,
    textAlign: "center",
    fontWeight: "700",
  },
  empty: {
    borderWidth: BORDER_WIDTH,
    borderStyle: "dashed",
    borderRadius: RADIUS,
    padding: 28,
    alignItems: "center",
    gap: 4,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: "800",
  },
  emptyBody: {
    fontSize: 14,
    fontWeight: "600",
    textAlign: "center",
  },
  // Bottom padding keeps the FAB from covering the last card.
  list: {
    gap: 14,
    paddingBottom: 110,
  },
  cardInner: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    gap: 12,
  },
  cardText: {
    flex: 1,
    gap: 2,
  },
  kindBadge: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: BORDER_WIDTH,
    alignItems: "center",
    justifyContent: "center",
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  platform: {
    fontSize: 16,
    fontWeight: "800",
    flexShrink: 1,
  },
  username: {
    fontSize: 13,
    fontWeight: "600",
  },
  password: {
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 1,
  },
  fab: {
    position: "absolute",
    right: 16,
    bottom: 24,
  },
  fabInner: {
    height: 54,
    paddingHorizontal: 22,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  fabText: {
    fontSize: 16,
    fontWeight: "800",
  },
});
