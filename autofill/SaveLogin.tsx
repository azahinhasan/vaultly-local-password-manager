import { Button, Field, Icon, IconButton, Row, RowTile, T, Tile, useSnackbar } from "@/components/Bento";
import { KeyboardScroll } from "@/components/KeyboardScroll";
import { OTHER_CATEGORY, PLATFORM_TARGETS } from "@/constants/platforms";
import { GAP, PAGE } from "@/constants/theme";
import { useAuth } from "@/context/AuthContext";
import { usePinGate } from "@/hooks/use-pin-gate";
import { verifyEntryPin } from "@/utils/entry-pin";
import { usePlatforms } from "@/context/PlatformsContext";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { cancelAutofill } from "@/modules/vaultly-autofill";
import { getReviewBeforeSaving } from "@/utils/autofill-settings";
import {
  FillTarget,
  classifyIdentifier,
  FieldKind,
  guessPlatformName,
  loginToUpdate,
  PasswordField,
  pickIdentifier,
  pickPasswords,
} from "@/utils/autofill-match";
import {
  loadEncryptedVault,
  saveEncryptedVault,
  VaultEntry,
} from "@/utils/vault-storage";
import * as Crypto from "expo-crypto";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

/**
 * "Save to Vaultly?" screen: shown after you unlock, for a login that was just
 * submitted in another app or browser. Offers to add it, or to update the
 * password when the same account is already saved (also from a change-password form).
 */
export function SaveLogin({
  target,
  username: typedUsername,
  usernameKind,
  passwords,
}: {
  target: FillTarget;
  username: string;
  usernameKind: FieldKind | null;
  passwords: PasswordField[];
}) {
  const { vaultKey, verifyCurrentPin } = useAuth();
  const [pinDialog, askPin] = usePinGate();
  const { platforms, addPlatform } = usePlatforms();
  const colors = useThemeColors();
  const [snackbar, showSnackbar] = useSnackbar();

  const [entries, setEntries] = useState<VaultEntry[] | null>(null);
  const [platform, setPlatform] = useState(() =>
    guessPlatformName(target, PLATFORM_TARGETS),
  );
  const [username, setUsername] = useState(typedUsername);
  // null: the new password and its repeat differ, so the user checks it below.
  const [picked] = useState(() => pickPasswords(passwords));
  const [password, setPassword] = useState(picked?.password ?? passwords.at(-1)?.value ?? "");
  /** The login the user says this password is for, or "new"; only when it isn't clear. */
  const [choice, setChoice] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [auto, setAuto] = useState<boolean | null>(null);
  const autoRan = useRef(false);

  useEffect(() => {
    getReviewBeforeSaving().then((review) => setAuto(!review));
  }, []);

  useEffect(() => {
    if (!vaultKey) return;
    loadEncryptedVault(vaultKey)
      .then(setEntries)
      .catch(() => setError("Couldn't open your vault."));
  }, [vaultKey]);

  const { entry: found, choices } = useMemo(
    () =>
      loginToUpdate(
        entries ?? [],
        target,
        { username, password: picked?.password ?? "", current: picked?.current },
        PLATFORM_TARGETS,
      ),
    [entries, target, username, picked],
  );
  const existing = found ?? choices.find((e) => e.id === choice);
  const mustChoose = !existing && choices.length > 0 && choice !== "new";
  const nameOf = (e: VaultEntry) => (e.requirePin ? "Protected login" : pickIdentifier(e, null) || "No username");
  const unchanged = !!existing && existing.password === password;
  const site = target.webDomain || target.packageName || "";

  const save = async (): Promise<boolean> => {
    if (!vaultKey || !entries) return false;
    const typedName = platform.trim();
    if (!existing && !typedName) {
      setError("Enter a platform name.");
      return false;
    }

    // Changing the password of a protected login needs its PIN.
    if (
      existing?.requirePin &&
      !(await askPin({
        title: "PIN required",
        message: existing.customPin ? "Enter the PIN for this login." : "Enter your PIN to update this login.",
        verify: (pin) => verifyEntryPin(existing, pin, verifyCurrentPin, vaultKey),
      }))
    ) {
      return false;
    }

    setSaving(true);
    setError("");
    try {
      // Fresh copy: a wrong PIN above may have self-destructed logins, or a sync changed some.
      const current = await loadEncryptedVault(vaultKey);
      let updated: VaultEntry[];
      if (existing) {
        updated = current.map((e) =>
          e.id === existing.id
            ? {
                ...e,
                password,
                website: e.website ?? (site || undefined),
                ...(notes.trim() ? { notes: notes.trim() } : {}),
              }
            : e,
        );
      } else {
        // Reuse an existing platform's exact spelling; otherwise create one.
        const known = platforms.find(
          (p) => p.name.toLowerCase() === typedName.toLowerCase(),
        );
        const name = known?.name ?? typedName;
        if (!known) {
          const added = await addPlatform(name, OTHER_CATEGORY);
          if (!added.success) {
            setError(added.error ?? "Couldn't add that platform.");
            setSaving(false);
            return false;
          }
        }
        const u = username.trim();
        // Phone, email or username: trust the form field, else look at the value.
        const kind =
          usernameKind === "phone" || usernameKind === "email"
            ? usernameKind
            : classifyIdentifier(u);
        updated = [
          ...current,
          {
            id: Crypto.randomUUID(),
            platform: name,
            ...(!u ? {} : kind === "phone" ? { phone: u } : kind === "email" ? { email: u } : { username: u }),
            password,
            ...(notes.trim() ? { notes: notes.trim() } : {}),
            ...(site ? { website: site } : {}),
          },
        ];
      }
      await saveEncryptedVault(updated, vaultKey);
      showSnackbar(existing ? "Changes saved" : "Saved to your vault");
      setTimeout(cancelAutofill, 700);
      return true;
    } catch {
      setError("Couldn't save. Try again.");
      setSaving(false);
      return false;
    }
  };

  // Default path: the unlock was the confirmation, so save straight away. Anything
  // that needs the user (a name to enter, an error, a cancelled PIN) shows the form.
  useEffect(() => {
    if (auto !== true || autoRan.current) return;
    if (error) {
      setAuto(false);
      return;
    }
    if (!entries) return;
    autoRan.current = true;
    if (unchanged) {
      showSnackbar("Already saved");
      setTimeout(cancelAutofill, 700);
      return;
    }
    // Replacing a saved password is always confirmed on the form. Without a username
    // the user adds it there, so no nameless login is saved.
    if (existing || choices.length > 0 || !picked || !username.trim()) {
      setAuto(false);
      return;
    }
    save().then((saved) => {
      if (!saved) setAuto(false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, entries, error]);

  if (auto === null || auto === true || (!entries && !error)) {
    return (
      <SafeAreaView style={[styles.fill, styles.center, { backgroundColor: colors.bg }]}>
        <ActivityIndicator color={colors.text} />
        {auto === true && <T color="muted">Saving to your vault…</T>}
        {snackbar}
        {pinDialog}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: colors.bg }]}>
      <View style={styles.header}>
        <View style={styles.fill}>
          <T type="title" accessibilityRole="header">
            {existing && !unchanged ? "Update password?" : "Save login?"}
          </T>
          {!!site && (
            <T type="caption" color="muted" numberOfLines={1}>
              from {site}
            </T>
          )}
        </View>
        <Button label="Not now" kind="plain" onPress={cancelAutofill} />
      </View>

      <KeyboardScroll contentContainerStyle={styles.form}>
        {!!existing && (
          <Tile tone="soft" style={styles.notice}>
            <Icon name="info" color="onSoft" />
            <T color="onSoft" style={styles.fill}>
              {unchanged
                ? "This login is already saved."
                : `This replaces the saved password for ${nameOf(existing)} (${existing.platform}). The old one stays in its history.`}
            </T>
          </Tile>
        )}

        {!found && choices.length > 0 && (
          <>
            <T type="label">Which login is this password for?</T>
            <RowTile>
              {[
                ...choices.map((e) => ({ id: e.id, title: e.platform, sub: nameOf(e) })),
                { id: "new", title: "Save as a new login", sub: undefined },
              ].map((c) => (
                <Row
                  key={c.id}
                  title={c.title}
                  sub={c.sub}
                  onPress={() => setChoice(c.id)}
                  label={`${c.title}${c.sub ? `, ${c.sub}` : ""}${choice === c.id ? ", chosen" : ""}`}
                  right={choice === c.id ? <Icon name="check" /> : undefined}
                />
              ))}
            </RowTile>
          </>
        )}

        {!existing && !mustChoose && (
          <Field
            label="Platform"
            value={platform}
            onChangeText={setPlatform}
            placeholder="e.g. Facebook"
            maxLength={16}
            autoCapitalize="words"
          />
        )}

        {!existing && !mustChoose && (
          <Field
            label="Username, email or phone"
            value={username}
            onChangeText={setUsername}
            placeholder="Username, email or phone"
            autoCapitalize="none"
            autoCorrect={false}
          />
        )}

        <Field
          label="Password"
          tone="strong"
          value={password}
          onChangeText={setPassword}
          secureTextEntry={!showPassword}
          autoCapitalize="none"
          autoCorrect={false}
          corner={
            <IconButton
              icon={showPassword ? "eye-off" : "eye"}
              label={showPassword ? "Hide password" : "Show password"}
              color="onStrong"
              onPress={() => setShowPassword((v) => !v)}
            />
          }
        />

        <Field
          label="Notes"
          hint="Optional"
          value={notes}
          onChangeText={setNotes}
          placeholder="Anything else worth remembering"
          multiline
          numberOfLines={2}
          textAlignVertical="top"
          style={styles.notes}
        />

        {!!error && (
          <T type="label" color="danger" accessibilityRole="alert">
            {error}
          </T>
        )}
      </KeyboardScroll>

      <View style={styles.actions}>
        {unchanged ? (
          <Button big label="Close" onPress={cancelAutofill} />
        ) : (
          <Button
            big
            label={saving ? "Saving..." : existing ? "Update password" : "Save to Vaultly"}
            onPress={save}
            disabled={saving || !password || mustChoose}
          />
        )}
      </View>

      {snackbar}
      {pinDialog}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center", gap: GAP },
  header: { flexDirection: "row", alignItems: "center", paddingLeft: PAGE, paddingRight: 4, paddingTop: 20, paddingBottom: GAP },
  form: { paddingHorizontal: PAGE, paddingTop: 4, paddingBottom: 16, gap: GAP },
  notice: { flexDirection: "row", gap: 12, alignItems: "center" },
  notes: { minHeight: 64 },
  actions: { padding: PAGE, paddingTop: 8 },
});
