import { AppDialog, AppDialogOption } from "@/components/AppDialog";
import { Button, Field, IconButton, Row, RowTile, ScreenHeader, T, useSnackbar } from "@/components/Bento";
import { KeyboardScroll } from "@/components/KeyboardScroll";
import { GAP, PAGE } from "@/constants/theme";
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
import * as Crypto from "expo-crypto";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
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

  if (notFound || !kind) {
    return (
      <SafeAreaView style={[styles.container, styles.centered, { backgroundColor: colors.bg }]}>
        {notFound ? (
          <>
            <T type="title">Item not found</T>
            <Button label="Back" onPress={() => router.back()} />
          </>
        ) : (
          <ActivityIndicator color={colors.text} />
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

  const eye = (
    <IconButton
      icon={showSecrets ? "eye-off" : "eye"}
      label={showSecrets ? "Hide" : "Show"}
      onPress={() => setShowSecrets(!showSecrets)}
    />
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]}>
      <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScreenHeader title={isNew ? `Add ${KIND_LABELS[kind].toLowerCase()}` : KIND_LABELS[kind]} onBack={() => router.back()} />

        <KeyboardScroll style={styles.container} contentContainerStyle={styles.form} showsVerticalScrollIndicator={false}>
          <Field
            label={kind === "note" ? "Title" : "Name"}
            hint={kind === "note" ? undefined : "Optional"}
            value={title}
            onChangeText={setTitle}
            placeholder={kind === "card" ? "e.g. Salary card" : kind === "address" ? "e.g. Home" : "e.g. Wi-Fi password"}
          />

          {kind === "card" && (
            <>
              <Field
                label="Card number"
                hint={number ? cardBrand(number) : undefined}
                value={showSecrets ? number : number ? `•••• ${number.replace(/\D/g, "").slice(-4)}` : ""}
                editable={showSecrets}
                onChangeText={(v) => setNumber(formatCardNumber(v))}
                placeholder="1234 5678 9012 3456"
                keyboardType="number-pad"
                autoComplete="cc-number"
                right={
                  <View style={styles.icons}>
                    {eye}
                    {!isNew && (
                      <IconButton icon="copy" label="Copy card number" onPress={() => copy("Card number", number.replace(/\D/g, ""))} />
                    )}
                  </View>
                }
              />
              <Field
                label="Name on card"
                hint="Optional"
                value={holder}
                onChangeText={setHolder}
                placeholder="As printed"
                autoCapitalize="characters"
                autoComplete="cc-name"
              />
              <View style={styles.row}>
                <Field
                  containerStyle={styles.month}
                  label="Month"
                  value={expMonth}
                  onChangeText={(v) => setExpMonth(v.replace(/\D/g, "").slice(0, 2))}
                  placeholder="MM"
                  keyboardType="number-pad"
                  autoComplete="cc-exp-month"
                  accessibilityLabel="Expiry month"
                />
                <Field
                  containerStyle={styles.month}
                  label="Year"
                  value={expYear}
                  onChangeText={(v) => setExpYear(v.replace(/\D/g, "").slice(0, 4))}
                  placeholder="YYYY"
                  keyboardType="number-pad"
                  autoComplete="cc-exp-year"
                  accessibilityLabel="Expiry year"
                />
                <Field
                  containerStyle={styles.month}
                  label="CVV"
                  value={cvv}
                  onChangeText={(v) => setCvv(v.replace(/\D/g, "").slice(0, 4))}
                  placeholder="123"
                  keyboardType="number-pad"
                  secureTextEntry={!showSecrets}
                  autoComplete="cc-csc"
                  accessibilityLabel="Security code"
                />
              </View>
            </>
          )}

          {kind === "address" &&
            ADDRESS_FIELDS.map((f) => {
              const [label, props] = ADDRESS_LABELS[f];
              return (
                <Field
                  key={f}
                  label={label}
                  value={address[f] ?? ""}
                  onChangeText={(v) => setAddress((a) => ({ ...a, [f]: v }))}
                  placeholder={label}
                  {...props}
                />
              );
            })}

          <Field
            label={kind === "note" ? "Note" : "Notes"}
            hint={kind === "note" ? undefined : "Optional"}
            value={notes}
            onChangeText={setNotes}
            placeholder={kind === "note" ? "Only you can read this" : "Anything else worth remembering"}
            multiline
            numberOfLines={kind === "note" ? 6 : 2}
            textAlignVertical="top"
            style={kind === "note" ? styles.noteBody : styles.notes}
            corner={kind === "note" && !isNew ? <IconButton icon="copy" label="Copy note" onPress={() => copy("Note", notes)} /> : undefined}
          />

          <RowTile>
            <Row
              icon="refresh-cw"
              title="Sync with my browser"
              sub="Off: stays only on this phone"
              toggle={syncOn}
              onPress={() => setSyncOn(!syncOn)}
            />
            <Row
              icon="lock"
              title="Require PIN to view or use"
              sub="Asks for your PIN before opening it"
              toggle={requirePin}
              onPress={() => setRequirePin(!requirePin)}
            />
          </RowTile>

          {!!error && (
            <T type="label" color="danger" accessibilityRole="alert">
              {error}
            </T>
          )}

          <View style={styles.actions}>
            <Button big label={busy ? "Saving..." : isNew ? "Save" : "Save changes"} onPress={save} disabled={busy} />
            {!isNew && <Button label="Delete" kind="danger" onPress={confirmDelete} disabled={busy} />}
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
  form: { gap: GAP, paddingHorizontal: PAGE, paddingTop: 4, paddingBottom: 16 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: GAP },
  // Three in a row; they wrap when large text needs the room.
  month: { flexGrow: 1, flexBasis: 90 },
  icons: { flexDirection: "row", marginRight: -8 },
  notes: { minHeight: 64 },
  noteBody: { minHeight: 140 },
  actions: { gap: 4, marginTop: 6 },
});
