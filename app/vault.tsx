import { Button, Chip, EmptyTile, IconButton, SearchField, T, Tile, useSnackbar, type IconName } from "@/components/Bento";
import { BottomBar, BOTTOM_BAR_SPACE } from "@/components/BottomBar";
import { FilterSheet, type PlatformFilter } from "@/components/FilterSheet";
import { ItemCard, type CardAction } from "@/components/ItemCard";
import { AppDialog, AppDialogOption } from "@/components/AppDialog";
import { TotpCode } from "@/components/TotpCode";
import { totpCode } from "@/utils/totp";
import { lastBackupAt } from "@/utils/backup";
import { backupAge, backupDue } from "@/utils/recovery-kit";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { GAP, PAGE } from "@/constants/theme";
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
import { useFocusEffect } from "@react-navigation/native";
import * as Clipboard from "expo-clipboard";
import { copySecret } from "@/utils/clipboard";
import { Redirect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, AppState, FlatList, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

const REVEAL_MS = 15_000;
/** How long a copy button shows its check mark. */
const COPIED_MS = 1500;
/** With more codes than this, each one is drawn smaller. */
const MANY_CODES = 5;

// Same grouping as the browser extension.
type Section = "login" | "wallet" | "codes";
const SECTIONS = [
  { key: "login", label: "Home", icon: "house", selectedIcon: "house-bold" },
  { key: "wallet", label: "Wallet", icon: "wallet", selectedIcon: "wallet-bold" },
  { key: "codes", label: "Codes", icon: "clock", selectedIcon: "clock-bold" },
] as const;
const KIND_ICON: Record<ItemKind, IconName> = { card: "credit-card", address: "map-pin", note: "sticky-note" };
const KIND_CHIPS: Record<ItemKind, string> = { card: "Cards", address: "Addresses", note: "Notes" };

export default function VaultScreen() {
  const { vaultKey, lock, verifyCurrentPin } = useAuth();
  const [pinDialog, askPin] = usePinGate();
  const [copyEntry, setCopyEntry] = useState<VaultEntry | null>(null);
  const { platforms } = usePlatforms();
  const router = useRouter();
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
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
  const [filter, setFilter] = useState<PlatformFilter>({ category: null, platform: null });
  const [only2fa, setOnly2fa] = useState(false);
  const [onlyPin, setOnlyPin] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  // The copy button showing a check mark, as "<entry id>:<label>".
  const [copied, setCopied] = useState("");
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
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

  // Autofill saves from its own screen, so reload when the user comes back here.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active" && vaultKey) loadEncryptedVault(vaultKey).then(setEntries).catch(() => {});
    });
    return () => sub.remove();
  }, [vaultKey]);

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
  // Platforms in use, for the filter sheet.
  const used = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of (entries ?? []).filter(isLogin)) counts.set(e.platform, (counts.get(e.platform) ?? 0) + 1);
    return [...counts]
      .map(([name, count]) => ({ name, count, color: platforms.find((p) => p.name === name)?.color }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [entries, platforms]);
  // A filter whose last login is gone stops applying.
  const category = filter.category && categories.includes(filter.category) ? filter.category : null;
  const platform = filter.platform && used.some((p) => p.name === filter.platform) ? filter.platform : null;
  const visible = useMemo(() => {
    const pool = (entries ?? []).filter((e) => {
      if (section === "wallet") return !!e.kind && (!kindFilter || e.kind === kindFilter);
      if (section === "codes") return isLogin(e) && !!e.totp;
      return isLogin(e) && (!platform || e.platform === platform) && (!only2fa || !!e.totp) && (!onlyPin || !!e.requirePin);
    });
    return filterEntries(pool, query, section === "login" ? category : null, platforms);
  }, [entries, query, category, platform, only2fa, onlyPin, kindFilter, section, platforms]);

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

  // Home copy buttons: the PIN first if the login needs one, then the same copy as everywhere.
  const copyFrom = async (entry: VaultEntry, label: string, copy: () => Promise<void>) => {
    if (!(await unlockEntry(entry))) return;
    await copy();
    setCopied(`${entry.id}:${label}`);
    clearTimeout(copiedTimer.current);
    copiedTimer.current = setTimeout(() => setCopied(""), COPIED_MS);
  };
  const loginActions = (e: VaultEntry): CardAction[] => {
    const action = (label: string, name: string, copy: () => Promise<void>): CardAction => ({
      label,
      name,
      copied: copied === `${e.id}:${label}`,
      onPress: () => copyFrom(e, label, copy),
    });
    return [
      ...(e.username ? [action("User", "Copy username", () => copyDetail("Username", e.username!))] : []),
      ...(e.phone ? [action("Phone", "Copy phone", () => copyDetail("Phone", e.phone!))] : []),
      ...(e.email ? [action("Email", "Copy email", () => copyDetail("Email", e.email!))] : []),
      ...(e.password ? [action("Pass", "Copy password", () => copyPassword(e.password))] : []),
      ...(e.totp ? [action("Code", "Copy 2FA code", () => copyTotp(e))] : []),
    ];
  };

  // Wallet copy button: pick what to copy.
  const startCopy = async (entry: VaultEntry) => {
    if (await unlockEntry(entry)) setCopyEntry(entry);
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

  const copyTotp = async (entry: VaultEntry) => {
    await copySecret(totpCode(entry.totp!).code);
    showSnackbar("2FA code copied · clears in 30 s");
  };

  // Protected codes show after the PIN, for as long as a revealed password does.
  const copyCode = async (entry: VaultEntry) => {
    if (entry.requirePin && !revealed[entry.id]) return toggleReveal(entry);
    await copyTotp(entry);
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

  const count = entries?.length ?? 0;
  const clearFilters = () => {
    setFilter({ category: null, platform: null });
    setOnly2fa(false);
    setOnlyPin(false);
    setKindFilter(null);
  };
  const add = () => {
    if (section === "login") router.push({ pathname: "/entry/[id]", params: { id: "new" } });
    else if (section === "codes") {
      setPickForCode(true);
      setSection("login");
      clearFilters();
    } else if (kindFilter) router.push({ pathname: "/item/[id]", params: { id: "new", kind: kindFilter } });
    else setAddOpen(true);
  };

  const filtered = !!query.trim() || (section === "wallet" ? !!kindFilter : section === "login" && (!!category || !!platform || only2fa || onlyPin));
  const hasAny = (entries ?? []).some((e) => (section === "wallet" ? !!e.kind : isLogin(e) && (section === "login" || !!e.totp)));
  const codeSize = visible.length > MANY_CODES ? 28 : 40;

  const empty =
    filtered && hasAny ? (
      <EmptyTile icon="search" title="Nothing found" body="No items match your search or filters.">
        <Button label="Clear filters" kind="strong" onPress={() => { clearFilters(); setQuery(""); }} />
      </EmptyTile>
    ) : (
      <EmptyTile
        icon={section === "codes" ? "clock" : section === "wallet" ? "wallet" : "key-round"}
        title="Nothing here yet"
        body={
          section === "codes"
            ? "Tap Add, pick a login, then scan the QR code the site shows when you turn on two-factor login."
            : section === "wallet"
              ? `Tap Add to save a ${kindFilter ? KIND_LABELS[kindFilter].toLowerCase() : "card, address or note"}.`
              : "Add a login to see it in this list."
        }
      />
    );

  const renderCode = (item: VaultEntry) => {
    const hidden = !!item.requirePin && !revealed[item.id];
    return (
      <Tile tone="strong" onPress={() => openEntry(item)} label={`Open ${item.platform}`} style={styles.code}>
        <View style={styles.rowTop}>
          <View style={styles.flex}>
            <T type="card" color="onStrong" numberOfLines={1}>
              {item.platform}
            </T>
            <T type="caption" color="onStrong" numberOfLines={2}>
              {hidden ? "Protected · PIN required" : item.username || item.email || item.phone || "No username"}
              {item.totpSync && !item.noSync ? " · also in browser" : " · phone only"}
            </T>
          </View>
          <Button
            label={hidden ? "Show" : "Copy"}
            icon={hidden ? "eye" : "copy"}
            kind="accent"
            onPress={() => copyCode(item)}
          />
        </View>
        <TotpCode config={item.totp!} hidden={hidden} size={codeSize} color="onStrong" bar />
      </Tile>
    );
  };

  const renderItem = ({ item, index }: { item: VaultEntry; index: number }) => {
    if (section === "codes" && item.totp) return renderCode(item);
    const accent = index % 2 === 1;
    const locked = !!item.requirePin;
    if (item.kind) {
      return (
        <ItemCard
          accent={accent}
          title={item.platform}
          sub={locked ? `${KIND_LABELS[item.kind]} · PIN required` : itemSummary(item)}
          icon={KIND_ICON[item.kind]}
          locked={locked}
          onPress={() => openEntry(item)}
          actions={[{ label: "Copy", name: "Copy from", copied: false, onPress: () => startCopy(item) }]}
        />
      );
    }
    const details = [item.username, item.email].filter(Boolean).join(" · ") || item.phone || "No username";
    return (
      <ItemCard
        accent={accent}
        title={item.platform}
        sub={locked ? "Protected · PIN required" : details}
        color={platforms.find((p) => p.name === item.platform)?.color}
        locked={locked}
        breached={!locked && breached.has(item.password)}
        onPress={() => openEntry(item)}
        actions={loginActions(item)}
      />
    );
  };

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={styles.top}>
        <View style={styles.header}>
          <View style={styles.flex}>
            <T type="title" accessibilityRole="header">
              {section === "wallet" ? "Wallet" : section === "codes" ? "Codes" : "Your Vault"}
            </T>
            <T type="caption" color="muted">
              {count} {count === 1 ? "item" : "items"} · on this device
            </T>
          </View>
          <IconButton icon="lock" label="Lock now" onPress={lock} size={24} />
          <IconButton icon="settings" label="Settings" onPress={() => router.push("/settings")} size={24} />
        </View>

        <SearchField value={query} onChangeText={setQuery} placeholder="Search vault" label="Search vault" />

        {pickForCode ? (
          <Tile tone="soft" style={styles.banner}>
            <T type="row" color="onSoft" style={styles.flex}>
              Tap the login this 2FA code is for
            </T>
            <Button label="Cancel" kind="paper" onPress={() => setPickForCode(false)} />
          </Tile>
        ) : section !== "codes" && hasAny ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={styles.chipScroll}
            contentContainerStyle={styles.chips}
          >
            {section === "wallet" ? (
              <>
                <Chip label="All" selected={!kindFilter} onPress={() => setKindFilter(null)} />
                {(["card", "address", "note"] as const).map((k) => (
                  <Chip key={k} label={KIND_CHIPS[k]} selected={kindFilter === k} onPress={() => setKindFilter(kindFilter === k ? null : k)} />
                ))}
              </>
            ) : (
              <>
                <Chip label="All" selected={!category && !platform && !only2fa && !onlyPin} onPress={clearFilters} />
                <Chip
                  label={platform ?? category ?? "Platform"}
                  icon="chevron-down"
                  selected={!!platform || !!category}
                  onPress={() => setFilterOpen(true)}
                />
                <Chip label="2FA" selected={only2fa} onPress={() => setOnly2fa((v) => !v)} />
                <Chip label="Needs PIN" selected={onlyPin} onPress={() => setOnlyPin((v) => !v)} />
              </>
            )}
          </ScrollView>
        ) : null}
      </View>

      {error ? (
        <T color="danger" style={styles.message}>
          {error}
        </T>
      ) : entries === null ? (
        <ActivityIndicator style={styles.message} color={colors.text} />
      ) : (
        <FlatList
          key={section} // each tab starts at its top
          data={visible}
          keyExtractor={(entry) => entry.id}
          contentContainerStyle={[styles.list, { paddingBottom: BOTTOM_BAR_SPACE + insets.bottom }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={8}
          windowSize={9}
          ListHeaderComponent={
            backupDue(backup.last, count) && Date.now() > backup.snoozedUntil && !pickForCode ? (
              <Tile tone="soft" style={styles.backup}>
                <T type="card" color="onSoft">
                  Back up your vault
                </T>
                <T type="caption" color="onSoft">
                  Last backup: {backupAge(backup.last)}. Without one, a lost phone means a lost vault.
                </T>
                <View style={styles.backupButtons}>
                  <Button label="Back up" kind="strong" style={styles.flex} onPress={() => router.push("/settings")} />
                  <Button
                    label="Later"
                    kind="paper"
                    onPress={() => {
                      const until = Date.now() + 7 * 86_400_000;
                      AsyncStorage.setItem("backupReminderSnoozedUntil", String(until));
                      setBackup((b) => ({ ...b, snoozedUntil: until }));
                    }}
                  />
                </View>
              </Tile>
            ) : null
          }
          ListEmptyComponent={empty}
          renderItem={renderItem}
        />
      )}

      <BottomBar
        tabs={SECTIONS}
        selected={section}
        onSelect={(key) => {
          setSection(key);
          setPickForCode(false);
        }}
        addLabel={section === "codes" ? "Add a 2FA code to a login" : section === "wallet" ? "Add a card, address or note" : "Add a login"}
        onAdd={add}
      />

      {snackbar}
      {pinDialog}
      <FilterSheet
        visible={filterOpen}
        onClose={() => setFilterOpen(false)}
        categories={categories}
        platforms={used}
        value={{ category, platform }}
        onChange={setFilter}
      />
      <AppDialog
        visible={copyEntry !== null}
        title="Copy to clipboard"
        message={copyEntry?.platform}
        options={copyEntry ? itemCopyOptions(copyEntry) : []}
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
  container: { flex: 1 },
  flex: { flex: 1 },
  top: { paddingHorizontal: PAGE, paddingTop: 12, paddingBottom: GAP, gap: GAP },
  header: { flexDirection: "row", alignItems: "center", marginRight: -12 },
  // Lets the chips scroll past the page margin.
  chipScroll: { marginHorizontal: -PAGE },
  chips: { gap: 6, paddingHorizontal: PAGE },
  banner: { flexDirection: "row", alignItems: "center", gap: 12 },
  backup: { gap: 6 },
  backupButtons: { flexDirection: "row", gap: 8, marginTop: 6 },
  list: { paddingHorizontal: PAGE, gap: 8 },
  code: { gap: 12 },
  rowTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  message: { margin: 32, textAlign: "center" },
});
