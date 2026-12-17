import { AppDialog, AppDialogOption } from "@/components/AppDialog";
import { BrutalIconButton, BrutalTextField, ToggleSwitch, useSnackbar } from "@/components/Brutal";
import { KeyboardScroll } from "@/components/KeyboardScroll";
import { NeoBrutalButton } from "@/components/NeoBrutalButton";
import { BORDER_WIDTH, RADIUS } from "@/constants/theme";
import { useAuth } from "@/context/AuthContext";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { copySecret } from "@/utils/clipboard";
import {
  ADDRESS_FIELDS,
  cardBrand,
  formatCardNumber,
  ITEM_KINDS,
  KIND_LABELS,
  luhnValid,
  validExpiry,
  type AddressData,
  type ItemKind,
} from "@/utils/vault-items";
import { loadEncryptedVault, saveEncryptedVault, VaultEntry } from "@/utils/vault-storage";
import { Ionicons } from "@expo/vector-icons";
import * as Crypto from "expo-crypto";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInputProps,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const ADDRESS_LABELS: Record<keyof AddressData, [string, TextInputProps]> = {
  fullName: ["Full name", { autoCapitalize: "words", autoComplete: "name" }],
  line1: ["Street address", { autoComplete: "address-line1" }],
  line2: ["Apartment, floor (optional)", { autoComplete: "address-line2" }],
  city: ["City", { autoComplete: "postal-address-locality" }],
  region: ["State / division", { autoComplete: "postal-address-region" }],
  postalCode: ["Postal code", { autoComplete: "postal-code" }],
  country: ["Country", { autoComplete: "postal-address-country" }],
  phone: ["Phone", { keyboardType: "phone-pad", autoComplete: "tel" }],
  email: ["Email", { keyboardType: "email-address", autoCapitalize: "none", autoComplete: "email" }],
};

/** Cards, addresses and secure notes (logins use /entry/[id]). */
export default function ItemScreen() {
  const { id, kind: kindParam } = useLocalSearchParams<{ id: string; kind?: string }>();
  const { vaultKey } = useAuth();
  const router = useRouter();
  const colors = useThemeColors();
  const [snackbar, showSnackbar] = useSnackbar();
  const isNew = id === "new";

  const [existing, setExisting] = useState<VaultEntry | null>(null);
  const [kind, setKind] = useState<ItemKind | null>(
    isNew && ITEM_KINDS.includes(kindParam as ItemKind) ? (kindParam as ItemKind) : null,
  );
  const [notFound, setNotFound] = useState(false);
  const [title, setTitle] = useState("");
  const [holder, setHolder] = useState("");
  const [number, setNumber] = useState("");
  const [expMonth, setExpMonth] = useState("");
  const [expYear, setExpYear] = useState("");
  const [cvv, setCvv] = useState("");
  const [address, setAddress] = useState<AddressData>({});
  const [notes, setNotes] = useState("");
  const [syncOn, setSyncOn] = useState(true);
  const [requirePin, setRequirePin] = useState(false);
  // Saved card numbers start hidden; a new one is typed in the open.
  const [showSecrets, setShowSecrets] = useState(isNew);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<{ title: string; message: string; options: AppDialogOption[] } | null>(null);

  useEffect(() => {
    if (isNew || !vaultKey) return;
    loadEncryptedVault(vaultKey)
      .then((vault) => {
        const e = vault.find((x) => x.id === id);
        if (!e || !e.kind) return setNotFound(true);
        setExisting(e);
        setKind(e.kind);
        setTitle(e.platform);
        setHolder(e.card?.holder ?? "");
        setNumber(e.card ? formatCardNumber(e.card.number) : "");
        setExpMonth(e.card?.expMonth ?? "");
        setExpYear(e.card?.expYear ?? "");
        setCvv(e.card?.cvv ?? "");
        setAddress(e.address ?? {});
        setNotes(e.notes ?? "");
        setSyncOn(!e.noSync);
        setRequirePin(!!e.requirePin);
      })
      .catch(() => setNotFound(true));
  }, [id, isNew, vaultKey]);

  if (!vaultKey) return <Redirect href="/" />;
  const text = { color: colors.text };
  const sub = { color: colors.subtext };

  if (notFound || !kind) {
    return (
      <SafeAreaView style={[styles.container, styles.centered, { backgroundColor: colors.background }]}>
        {notFound ? (
          <>
            <Text style={[styles.label, text]}>Item not found</Text>
            <NeoBrutalButton label="Back" onPress={() => router.back()} />
          </>
        ) : (
          <ActivityIndicator color={colors.accent} />
        )}
      </SafeAreaView>
    );
  }

  const finish = (message: string) => {
    showSnackbar(message);
    setTimeout(() => router.back(), 700);
  };

  const save = async () => {
    setError("");
    const digits = number.replace(/\D/g, "");
    const t = title.trim();
    if (kind === "card") {
      if (!luhnValid(digits)) return setError("That card number doesn't look right. Check it for typos.");
      if (!validExpiry(expMonth.trim(), expYear.trim())) return setError("Enter a valid expiry (month 1-12) that hasn't passed.");
      if (cvv && !/^\d{3,4}$/.test(cvv)) return setError("The security code is 3 or 4 digits.");
    } else if (kind === "address") {
      if (!ADDRESS_FIELDS.some((f) => address[f]?.trim())) return setError("Fill in at least one field.");
    } else if (!t || !notes.trim()) {
      return setError("A secure note needs a title and some text.");
    }

    const opt = (v?: string) => v?.trim() || undefined;
    const year = expYear.trim().length === 2 ? `20${expYear.trim()}` : expYear.trim();
    const item: VaultEntry = {
      ...(existing ?? {}),
      id: existing?.id ?? Crypto.randomUUID(),
      kind,
      platform: t || (kind === "card" ? cardBrand(digits) : kind === "address" ? opt(address.fullName) ?? "Address" : t),
      password: "",
      notes: opt(notes),
      card:
        kind === "card"
          ? {
              number: digits,
              holder: opt(holder),
              expMonth: opt(expMonth) && expMonth.trim().padStart(2, "0"),
              expYear: opt(year),
              cvv: opt(cvv),
            }
          : undefined,
      address:
        kind === "address"
          ? Object.fromEntries(ADDRESS_FIELDS.flatMap((f) => (opt(address[f]) ? [[f, opt(address[f])]] : [])))
          : undefined,
      noSync: syncOn ? undefined : true,
      requirePin: requirePin || undefined,
      // Turning protection off also drops a PIN set for this item (as for logins).
      customPin: requirePin ? existing?.customPin : undefined,
    };

    setBusy(true);
    try {
      const current = await loadEncryptedVault(vaultKey); // fresh: a sync may have changed others
      const exists = current.some((e) => e.id === item.id);
      await saveEncryptedVault(exists ? current.map((e) => (e.id === item.id ? item : e)) : [...current, item], vaultKey);
      finish(isNew ? "Saved to your vault" : "Changes saved");
    } catch {
      setError("Failed to save.");
      setBusy(false);
    }
  };

  const confirmDelete = () =>
    setDialog({
      title: `Delete this ${KIND_LABELS[kind].toLowerCase()}?`,
      message: "This permanently deletes it from this phone (and your browser, if synced).",
      options: [
        { label: "Cancel" },
        {
          label: "Delete",
          destructive: true,
          onPress: async () => {
            setBusy(true);
            try {
              const current = await loadEncryptedVault(vaultKey);
              await saveEncryptedVault(current.filter((e) => e.id !== id), vaultKey);
              finish("Deleted");
            } catch {
              setError("Failed to delete.");
              setBusy(false);
            }
          },
        },
      ],
    });

  const copy = async (label: string, value: string) => {
    if (!value) return;
    await copySecret(value);
    showSnackbar(`${label} copied · clears in 30 s`);
  };

  const field = (label: string, input: React.ReactNode, hint = "") => (
    <View>
      <View style={styles.labelRow}>
        <Text style={[styles.label, text]}>{label}</Text>
        {!!hint && <Text style={[styles.hint, sub]}>{hint}</Text>}
      </View>
      {input}
    </View>
  );

  const iconButton = (icon: React.ComponentProps<typeof Ionicons>["name"], label: string, onPress: () => void) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={8} style={styles.fieldIcon}>
      <Ionicons name={icon} size={20} color={colors.text} />
    </Pressable>
  );
  const eye = iconButton(showSecrets ? "eye-off-outline" : "eye-outline", showSecrets ? "Hide" : "Show", () =>
    setShowSecrets(!showSecrets),
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView style={styles.inner} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={styles.header}>
          <BrutalIconButton icon="chevron-back" label="Back" onPress={() => router.back()} />
          <Text style={[styles.title, text]}>
            {isNew ? `Add ${KIND_LABELS[kind].toLowerCase()}` : KIND_LABELS[kind]}
          </Text>
        </View>

        <KeyboardScroll style={styles.scroll} contentContainerStyle={styles.form} showsVerticalScrollIndicator={false}>
          {field(
            kind === "note" ? "Title" : "Name",
            <BrutalTextField
              value={title}
              onChangeText={setTitle}
              placeholder={kind === "card" ? "e.g. Salary card" : kind === "address" ? "e.g. Home" : "e.g. Wi-Fi password"}
            />,
            kind === "note" ? "" : "Optional",
          )}

          {kind === "card" && (
            <>
              {field(
                "Card number",
                <BrutalTextField
                  value={showSecrets ? number : number ? `•••• ${number.replace(/\D/g, "").slice(-4)}` : ""}
                  editable={showSecrets}
                  onChangeText={(v) => setNumber(formatCardNumber(v))}
                  placeholder="1234 5678 9012 3456"
                  keyboardType="number-pad"
                  autoComplete="cc-number"
                  right={
                    <View style={styles.fieldIcons}>
                      {eye}
                      {!isNew && iconButton("copy-outline", "Copy card number", () => copy("Card number", number.replace(/\D/g, "")))}
                    </View>
                  }
                />,
                number ? cardBrand(number) : "",
              )}
              {field(
                "Name on card",
                <BrutalTextField value={holder} onChangeText={setHolder} placeholder="As printed" autoCapitalize="characters" autoComplete="cc-name" />,
                "Optional",
              )}
              <View style={styles.row}>
                <View style={styles.flex}>
                  {field("Expiry", (
                    <View style={styles.row}>
                      <BrutalTextField containerStyle={styles.flex} value={expMonth} onChangeText={(v) => setExpMonth(v.replace(/\D/g, "").slice(0, 2))} placeholder="MM" keyboardType="number-pad" autoComplete="cc-exp-month" accessibilityLabel="Expiry month" />
                      <BrutalTextField containerStyle={styles.flex} value={expYear} onChangeText={(v) => setExpYear(v.replace(/\D/g, "").slice(0, 4))} placeholder="YYYY" keyboardType="number-pad" autoComplete="cc-exp-year" accessibilityLabel="Expiry year" />
                    </View>
                  ))}
                </View>
                <View style={styles.cvv}>
                  {field(
                    "CVV",
                    <BrutalTextField
                      value={cvv}
                      onChangeText={(v) => setCvv(v.replace(/\D/g, "").slice(0, 4))}
                      placeholder="123"
                      keyboardType="number-pad"
                      secureTextEntry={!showSecrets}
                      autoComplete="cc-csc"
                      accessibilityLabel="Security code"
                    />,
                  )}
                </View>
              </View>
            </>
          )}

          {kind === "address" &&
            ADDRESS_FIELDS.map((f) => {
              const [label, props] = ADDRESS_LABELS[f];
              return (
                <View key={f}>
                  {field(
                    label,
                    <BrutalTextField
                      value={address[f] ?? ""}
                      onChangeText={(v) => setAddress((a) => ({ ...a, [f]: v }))}
                      placeholder={label}
                      {...props}
                    />,
                  )}
                </View>
              );
            })}

          {field(
            kind === "note" ? "Note" : "Notes",
            <BrutalTextField
              value={notes}
              onChangeText={setNotes}
              placeholder={kind === "note" ? "Only you can read this" : "Anything else worth remembering"}
              multiline
              numberOfLines={kind === "note" ? 6 : 2}
              textAlignVertical="top"
              style={kind === "note" ? styles.noteBody : styles.notes}
              right={kind === "note" && !isNew ? iconButton("copy-outline", "Copy note", () => copy("Note", notes)) : undefined}
            />,
            kind === "note" ? "" : "Optional",
          )}

          <View style={[styles.protect, { borderColor: colors.border, backgroundColor: colors.surface }]}>
            <View style={styles.row}>
              <Ionicons name="sync-outline" size={20} color={colors.text} />
              <View style={styles.flex}>
                <Text style={[styles.protectTitle, text]}>Sync with my browser</Text>
                <Text style={[styles.protectSub, sub]}>Off: stays only on this phone</Text>
              </View>
              <ToggleSwitch value={syncOn} onValueChange={setSyncOn} label="Sync with my browser" />
            </View>
            <View style={[styles.row, styles.divider]}>
              <Ionicons name="lock-closed-outline" size={20} color={colors.text} />
              <View style={styles.flex}>
                <Text style={[styles.protectTitle, text]}>Require PIN to view or use</Text>
                <Text style={[styles.protectSub, sub]}>Asks for your PIN before opening it</Text>
              </View>
              <ToggleSwitch value={requirePin} onValueChange={setRequirePin} label="Require PIN to view or use" />
            </View>
          </View>

          {!!error && (
            <Text style={[styles.error, { color: colors.error }]} accessibilityRole="alert">
              {error}
            </Text>
          )}

          <View style={styles.actions}>
            <NeoBrutalButton label={busy ? "Saving..." : isNew ? "Save" : "Save changes"} onPress={save} disabled={busy} />
            {!isNew && <NeoBrutalButton label="Delete" variant="error" onPress={confirmDelete} disabled={busy} />}
          </View>
        </KeyboardScroll>
      </KeyboardAvoidingView>
      {snackbar}
      <AppDialog
        visible={dialog !== null}
        title={dialog?.title ?? ""}
        message={dialog?.message}
        options={dialog?.options ?? []}
        onDismiss={() => setDialog(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  inner: { flex: 1, paddingHorizontal: 16, paddingTop: 16, gap: 12 },
  header: { flexDirection: "row", alignItems: "center", gap: 14 },
  title: { fontSize: 26, fontWeight: "900" },
  scroll: { flex: 1 },
  form: { gap: 14, paddingBottom: 16 },
  labelRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
  label: { fontSize: 14, fontWeight: "800" },
  hint: { fontSize: 13, fontWeight: "600" },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  flex: { flex: 1 },
  cvv: { width: 100 },
  fieldIcons: { flexDirection: "row", alignItems: "center", gap: 4, paddingRight: 6 },
  fieldIcon: { padding: 6 },
  notes: { minHeight: 64 },
  noteBody: { minHeight: 140 },
  protect: { borderWidth: BORDER_WIDTH, borderRadius: RADIUS, padding: 14, gap: 12 },
  divider: { paddingTop: 12, borderTopWidth: 1, borderTopColor: "rgba(128,128,128,0.35)" },
  protectTitle: { fontSize: 14, fontWeight: "800" },
  protectSub: { fontSize: 12, fontWeight: "600" },
  error: { fontSize: 13, fontWeight: "700" },
  actions: { gap: 10, paddingBottom: 8 },
});
