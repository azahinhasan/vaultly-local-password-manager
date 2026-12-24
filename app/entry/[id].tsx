import { AppDialog, AppDialogOption } from "@/components/AppDialog";
import { Avatar, Button, Field, Icon, IconButton, Press, Row, RowTile, ScreenHeader, T, Tile, useSnackbar } from "@/components/Bento";
import { KeyboardScroll } from "@/components/KeyboardScroll";
import { PinPromptDialog } from "@/components/PinPromptDialog";
import { PlatformSheet } from "@/components/PlatformSheet";
import { GAP, PAGE, RADIUS } from "@/constants/theme";
import { useAuth } from "@/context/AuthContext";
import { usePlatforms } from "@/context/PlatformsContext";
import { useSecurity } from "@/context/SecurityContext";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { pwnedCount } from "@/utils/breach";
import { makeEntryPin } from "@/utils/entry-pin";
import { onCustomPinOk } from "@/utils/self-destruct";
import { isValidLimit } from "@/utils/self-destruct-policy";
import { copySecret } from "@/utils/clipboard";
import type { PasswordChange } from "@/utils/password-history";
import { TotpCode } from "@/components/TotpCode";
import { TotpScanner } from "@/components/TotpScanner";
import { parseTotp, totpCode, type TotpConfig } from "@/utils/totp";
import {
  generatePassword,
  keepReplaced,
  passwordStrength,
  STRENGTH_LABELS,
} from "@/utils/password";
import {
  loadEncryptedVault,
  saveEncryptedVault,
  VaultEntry,
} from "@/utils/vault-storage";
import * as Crypto from "expo-crypto";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function EntryFormScreen() {
  // addCode: opened from the Authenticator tab to add this login's 2FA key.
  const { id, addCode } = useLocalSearchParams<{ id: string; addCode?: string }>();
  const { vaultKey } = useAuth();
  const { platforms } = usePlatforms();
  const router = useRouter();
  const colors = useThemeColors();
  const [snackbar, showSnackbar] = useSnackbar();
  const { breachAlerts } = useSecurity();

  const isNew = id === "new";

  const [entries, setEntries] = useState<VaultEntry[] | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [platform, setPlatform] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [website, setWebsite] = useState("");
  const [password, setPassword] = useState("");
  const [notes, setNotes] = useState("");
  // Off: this login stays on the phone and is never synced with the browser.
  const [syncOn, setSyncOn] = useState(true);
  // Protection: needs a PIN to view/use this entry (optionally its own PIN).
  const [requirePin, setRequirePin] = useState(false);
  const [customPin, setCustomPin] = useState<{ salt: string; hash: string } | null>(null);
  // Self-destruct: delete this entry after N wrong PIN entries (silent).
  const [selfDestruct, setSelfDestruct] = useState(false);
  const [destructLimit, setDestructLimit] = useState("5");
  const [pinStage, setPinStage] = useState<"set" | "confirm" | null>(null);
  const [pendingPin, setPendingPin] = useState("");
  const [pinError, setPinError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  // What Generate replaced, so a tap by mistake can be undone.
  const [replaced, setReplaced] = useState<string[]>([]);
  const [lastGenerated, setLastGenerated] = useState("");
  const [history, setHistory] = useState<PasswordChange[]>([]);
  const [shownOld, setShownOld] = useState<number | null>(null);
  const [totp, setTotp] = useState<TotpConfig | null>(null);
  // Off by default: the key stays on this phone even when the login syncs.
  const [totpSync, setTotpSync] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [keyEntryOpen, setKeyEntryOpen] = useState(false);
  const [totpKey, setTotpKey] = useState("");
  const [totpError, setTotpError] = useState("");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [showInvalid, setShowInvalid] = useState(false);
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [dialog, setDialog] = useState<{
    title: string;
    message?: string;
    options: AppDialogOption[];
  } | null>(null);
  const closeDialog = () => setDialog(null);

  useEffect(() => {
    if (!vaultKey) {
      return;
    }

    loadEncryptedVault(vaultKey)
      .then((vault) => {
        setEntries(vault);
        if (!isNew) {
          const existing = vault.find((entry) => entry.id === id);
          if (existing) {
            setPlatform(existing.platform);
            setUsername(existing.username ?? "");
            setEmail(existing.email ?? "");
            setPhone(existing.phone ?? "");
            setWebsite(existing.website ?? "");
            setPassword(existing.password);
            setNotes(existing.notes ?? "");
            setHistory(existing.history ?? []);
            setTotp(existing.totp ?? null);
            setTotpSync(!!existing.totpSync);
            if (addCode && !existing.totp) setScannerOpen(true);
            setSyncOn(!existing.noSync);
            setRequirePin(!!existing.requirePin);
            setCustomPin(existing.customPin ?? null);
            if (existing.deleteAfterWrong) {
              setSelfDestruct(true);
              setDestructLimit(String(existing.deleteAfterWrong));
            }
          } else {
            setNotFound(true);
          }
        }
      })
      .catch(() => setError("Failed to load vault."));
  }, [vaultKey, id, isNew, addCode]);

  // Times the current password was seen in known breaches (null = unknown /
  // not checked). Debounced so a half-typed password isn't looked up.
  const [breachCount, setBreachCount] = useState<number | null>(null);
  useEffect(() => {
    if (!breachAlerts || !password) {
      setBreachCount(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const count = await pwnedCount(password);
        if (!cancelled) setBreachCount(count);
      } catch {
        if (!cancelled) setBreachCount(null); // offline: show nothing
      }
    }, 1000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [password, breachAlerts]);

  if (!vaultKey) {
    return <Redirect href="/" />;
  }

  const closePinFlow = () => {
    setPinStage(null);
    setPendingPin("");
    setPinError("");
  };

  const handlePinStep = (pin: string) => {
    if (pinStage === "set") {
      setPendingPin(pin);
      setPinError("");
      setPinStage("confirm");
    } else if (pin === pendingPin) {
      setCustomPin(makeEntryPin(pin));
      closePinFlow();
    } else {
      setPendingPin("");
      setPinStage("set");
      setPinError("PINs didn't match. Enter the new PIN again.");
    }
  };

  const strength = passwordStrength(password);

  const generate = () => {
    const next = generatePassword(Crypto.getRandomBytes);
    setReplaced(keepReplaced(replaced, password, lastGenerated));
    setLastGenerated(next);
    setPassword(next);
    setShowPassword(true);
  };
  const undoGenerate = () => {
    setPassword(replaced[replaced.length - 1]);
    setReplaced(replaced.slice(0, -1));
    setShowPassword(false);
  };

  const finish = (message: string) => {
    showSnackbar(message);
    setTimeout(() => router.back(), 700);
  };

  const handleSave = async (replaceOk = false, skipBreachCheck = false) => {
    setError("");
    if (!entries) {
      return;
    }

    if (!platform || !password) {
      setShowInvalid(true);
      showSnackbar("Choose a platform and enter a password");
      return;
    }

    const wrongLimit = selfDestruct ? Number(destructLimit) : undefined;
    if (selfDestruct && !isValidLimit(wrongLimit as number)) {
      setShowInvalid(true);
      showSnackbar("Enter how many wrong PINs before deleting (1 to 99)");
      return;
    }

    // Generate replaced a password and it wasn't undone: make sure that was meant.
    if (!replaceOk && replaced.length > 0 && password !== replaced[0]) {
      setDialog({
        title: "Replace your password?",
        message: `You used the password generator, so ${isNew ? "the password you typed" : "your old password"} will be replaced with the new one.${
          isNew ? "" : ` Make sure you also change it on ${platform}, or you may not be able to log in there.`
        }`,
        options: [
          { label: "Replace and save", onPress: () => handleSave(true) },
          { label: "Cancel" },
        ],
      });
      return;
    }

    if (breachAlerts && !skipBreachCheck) {
      setIsSaving(true);
      let count = 0;
      try {
        count = await pwnedCount(password);
      } catch {
        // Offline / service down: never block saving over a failed check.
      }
      setIsSaving(false);
      if (count > 0) {
        setDialog({
          title: "Password found in breaches",
          message: `This password appeared in ${count.toLocaleString()} known data breaches. Attackers try leaked passwords first, so consider choosing a different one.`,
          options: [{ label: "Save anyway", onPress: () => handleSave(true, true) }],
        });
        return;
      }
    }

    const trimmedUsername = username.trim();
    const trimmedEmail = email.trim();
    const trimmedPhone = phone.trim();
    const trimmedWebsite = website.trim();
    const trimmedNotes = notes.trim();
    // Fresh copy: a sync may have changed other logins since this screen opened.
    let current: VaultEntry[];
    try {
      current = await loadEncryptedVault(vaultKey);
    } catch {
      setError("Failed to save entry.");
      return;
    }
    const updated: VaultEntry[] = isNew
      ? [
          ...current,
          {
            id: Crypto.randomUUID(),
            platform,
            ...(trimmedUsername ? { username: trimmedUsername } : {}),
            ...(trimmedEmail ? { email: trimmedEmail } : {}),
            ...(trimmedPhone ? { phone: trimmedPhone } : {}),
            ...(trimmedWebsite ? { website: trimmedWebsite } : {}),
            password,
            ...(trimmedNotes ? { notes: trimmedNotes } : {}),
            ...(totp ? { totp } : {}),
            ...(totp && totpSync ? { totpSync: true } : {}),
            ...(requirePin ? { requirePin: true } : {}),
            ...(requirePin && customPin ? { customPin } : {}),
            ...(wrongLimit ? { deleteAfterWrong: wrongLimit } : {}),
            ...(syncOn ? {} : { noSync: true }),
          },
        ]
      : current.map((entry) =>
          entry.id === id
            ? {
                ...entry,
                platform,
                username: trimmedUsername || undefined,
                email: trimmedEmail || undefined,
                phone: trimmedPhone || undefined,
                website: trimmedWebsite || undefined,
                password,
                notes: trimmedNotes || undefined,
                totp: totp ?? undefined,
                totpSync: totp && totpSync ? true : undefined,
                requirePin: requirePin || undefined,
                customPin: requirePin ? (customPin ?? undefined) : undefined,
                deleteAfterWrong: wrongLimit,
                noSync: syncOn ? undefined : true,
              }
            : entry,
        );

    setIsSaving(true);
    try {
      await saveEncryptedVault(updated, vaultKey);
      if (!isNew) await onCustomPinOk(id); // a saved edit starts the wrong-PIN count over
      finish(isNew ? "Saved to your vault" : "Changes saved");
    } catch {
      setError("Failed to save entry.");
      setIsSaving(false);
    }
  };

  // Clears right away (not on Save), touching only this login's history.
  const clearHistory = () =>
    setDialog({
      title: "Clear password history?",
      message: "The earlier passwords of this login are deleted. This can't be undone.",
      options: [
        { label: "Cancel" },
        {
          label: "Clear",
          destructive: true,
          onPress: async () => {
            try {
              const current = await loadEncryptedVault(vaultKey);
              await saveEncryptedVault(
                current.map((e) => (e.id === id ? { ...e, history: [] } : e)),
                vaultKey,
              );
              setHistory([]);
              showSnackbar("Password history cleared");
            } catch {
              setError("Couldn't clear the history.");
            }
          },
        },
      ],
    });

  // A scanned or typed key is kept on screen and saved with Save, like the other fields.
  const applyTotp = (parsed: NonNullable<ReturnType<typeof parseTotp>>) => {
    const { issuer, account, ...config } = parsed;
    setTotp(config);
    setScannerOpen(false);
    setKeyEntryOpen(false);
    setTotpKey("");
    setTotpError("");
    // Fill blanks from the QR code's label, never overwrite what's there.
    if (account && !email && !username) (account.includes("@") ? setEmail : setUsername)(account);
    const known = issuer && platforms.find((p) => p.name.toLowerCase() === issuer.toLowerCase());
    if (known && !platform) setPlatform(known.name);
    showSnackbar("2FA key added · press Save to keep it");
  };

  const addTypedKey = () => {
    const parsed = parseTotp(totpKey);
    if (!parsed) return setTotpError("That key doesn't look right. Copy the whole key the site shows.");
    applyTotp(parsed);
  };

  const removeTotp = () =>
    setDialog({
      title: "Remove the 2FA key?",
      message:
        "Turn two-factor login off on the site first, or keep the key in another authenticator app. Otherwise you may be locked out. It's removed when you press Save.",
      options: [
        { label: "Cancel" },
        {
          label: "Remove",
          destructive: true,
          onPress: () => {
            setTotp(null);
            setTotpSync(false);
          },
        },
      ],
    });

  const handleDelete = async () => {
    if (!entries) {
      return;
    }

    setIsDeleting(true);
    try {
      const current = await loadEncryptedVault(vaultKey);
      await saveEncryptedVault(
        current.filter((entry) => entry.id !== id),
        vaultKey,
      );
      finish("Entry deleted");
    } catch {
      setError("Failed to delete entry.");
      setIsDeleting(false);
    }
  };

  const confirmDelete = () => {
    setDialog({
      title: "Delete entry?",
      message: "This will permanently delete the entry.",
      options: [{ label: "Delete", destructive: true, onPress: handleDelete }, { label: "Cancel" }],
    });
  };

  if (notFound || entries === null) {
    return (
      <SafeAreaView style={[styles.container, styles.centered, { backgroundColor: colors.bg }]}>
        {notFound ? (
          <>
            <T type="title">Entry not found</T>
            <Button label="Back" onPress={() => router.back()} />
          </>
        ) : (
          <ActivityIndicator color={colors.text} />
        )}
      </SafeAreaView>
    );
  }

  const busy = isSaving || isDeleting;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]}>
      <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScreenHeader title={isNew ? "Add entry" : "Edit entry"} onBack={() => router.back()} />

        <KeyboardScroll style={styles.container} contentContainerStyle={styles.form} showsVerticalScrollIndicator={false}>
          <View>
            <Tile
              tone="accent"
              onPress={() => setSheetOpen(true)}
              label={`Platform: ${platform || "none selected"}`}
              style={styles.platform}
            >
              <Avatar
                name={platform}
                icon={platform ? undefined : "list"}
                color={platforms.find((p) => p.name === platform)?.color}
                size={52}
                tone="strong"
              />
              <View style={styles.flex}>
                <T type="caption" color="onAccent">
                  Platform, {platforms.length} available
                </T>
                <T type="card" color="onAccent" style={styles.platformName} numberOfLines={1}>
                  {platform || "Select a platform"}
                </T>
              </View>
              <Icon name="chevron-down" color="onAccent" />
            </Tile>
            {showInvalid && !platform && (
              <T type="caption" color="danger" style={styles.fieldError} accessibilityRole="alert">
                Choose a platform.
              </T>
            )}
          </View>

          <Field label="Username" hint="Optional" value={username} onChangeText={setUsername} placeholder="Username" autoCapitalize="none" autoCorrect={false} />
          <Field
            label="Email"
            hint="Optional"
            value={email}
            onChangeText={setEmail}
            placeholder="Email address"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Field label="Phone" hint="Optional" value={phone} onChangeText={setPhone} placeholder="Phone number" keyboardType="phone-pad" autoCorrect={false} />
          <Field
            label="Website or app"
            hint="Optional · for autofill"
            value={website}
            onChangeText={setWebsite}
            placeholder="e.g. instagram.com or com.instagram.android"
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
          />

          <Field
            label="Password"
            tone="strong"
            value={password}
            onChangeText={setPassword}
            placeholder="Password"
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            autoCorrect={false}
            invalid={showInvalid && !password}
            corner={
              <IconButton
                icon={showPassword ? "eye-off" : "eye"}
                label={showPassword ? "Hide password" : "Show password"}
                color="onStrong"
                onPress={() => setShowPassword((v) => !v)}
              />
            }
            right={
              <Press fg="onAccent" onPress={generate} accessibilityLabel="Generate password" style={[styles.generate, { backgroundColor: colors.accent }]}>
                <Icon name="dices" color="onAccent" />
              </Press>
            }
            footer={
              showPassword ? (
                <View style={styles.strength}>
                  <View style={styles.meter}>
                    {[1, 2, 3, 4].map((segment) => (
                      <View
                        key={segment}
                        style={[styles.segment, { backgroundColor: segment <= strength ? colors.strongHighlight : colors.strongTrack }]}
                      />
                    ))}
                  </View>
                  {strength > 0 && (
                    <T type="caption" color="onStrong">
                      {STRENGTH_LABELS[strength]}
                    </T>
                  )}
                </View>
              ) : (
                <View style={styles.passwordEnd} />
              )
            }
          />
          {replaced.length > 0 && (
            <Tile style={styles.undo}>
              <T style={styles.flex} accessibilityLiveRegion="polite">
                Your password was replaced with a new one.
              </T>
              <Button label="Undo" kind="chip" onPress={undoGenerate} />
            </Tile>
          )}
          {!!breachCount && (
            <Tile style={styles.breach}>
              <Icon name="triangle-alert" color="danger" />
              <View style={styles.flex} accessible accessibilityRole="alert">
                <T type="row" color="danger">
                  Password found in data breaches
                </T>
                <T type="caption">
                  This exact password appeared {breachCount.toLocaleString()}{" "}
                  {breachCount === 1 ? "time" : "times"} in leaked databases
                  that attackers use to break into accounts. Anyone using it
                  anywhere is at risk. Change it here and on {platform || "the site"}.
                </T>
              </View>
            </Tile>
          )}

          {!isNew && history.length > 0 && (
            <RowTile>
              <Row
                icon="clock"
                title="Password history"
                sub="Earlier passwords of this login, newest first"
                right={<TextButton label="Clear" name="Clear password history" onPress={clearHistory} />}
              />
              {history.map((h, i) => (
                <View key={h.changedAt + ":" + i} style={styles.historyRow}>
                  <View style={styles.flex}>
                    <T type="row" style={styles.mono} numberOfLines={shownOld === i ? undefined : 1} selectable={shownOld === i}>
                      {shownOld === i ? h.password : "••••••••••"}
                    </T>
                    <T type="caption" color="muted">
                      Replaced {new Date(h.changedAt).toLocaleDateString()}
                    </T>
                  </View>
                  <IconButton
                    icon={shownOld === i ? "eye-off" : "eye"}
                    label={shownOld === i ? "Hide old password" : "Show old password"}
                    onPress={() => setShownOld(shownOld === i ? null : i)}
                  />
                  <IconButton
                    icon="copy"
                    label="Copy old password"
                    onPress={async () => {
                      await copySecret(h.password);
                      showSnackbar("Old password copied · clears in 30 s");
                    }}
                  />
                </View>
              ))}
            </RowTile>
          )}

          <Tile tone="soft" style={styles.totp}>
            <T type="section" color="onSoft">
              2FA code
            </T>
            <T color="onSoft">
              {totp
                ? "The 6-digit code this site asks for after the password"
                : "On the site, turn on two-factor login with an authenticator app, then scan its QR code"}
            </T>
            {totp ? (
              <>
                <TotpCode config={totp} color="onSoft" size={34} />
                <View style={styles.buttons}>
                  <Button
                    label="Copy code"
                    icon="copy"
                    kind="strong"
                    style={styles.grow}
                    onPress={async () => {
                      await copySecret(totpCode(totp).code);
                      showSnackbar("2FA code copied · clears in 30 s");
                    }}
                  />
                  <Button label="Remove" kind="paper" onPress={removeTotp} />
                </View>
              </>
            ) : (
              <>
                <View style={styles.buttons}>
                  <Button label="Scan QR code" icon="qr-code" kind="strong" style={styles.grow} onPress={() => setScannerOpen(true)} />
                  <Button label="Enter key" kind="paper" onPress={() => setKeyEntryOpen((v) => !v)} />
                </View>
                {keyEntryOpen && (
                  <View style={styles.totpKey}>
                    <Field
                      value={totpKey}
                      onChangeText={(v) => {
                        setTotpKey(v);
                        setTotpError("");
                      }}
                      placeholder="Setup key, e.g. JBSW Y3DP EHPK 3PXP"
                      accessibilityLabel="2FA setup key"
                      autoCapitalize="characters"
                      autoCorrect={false}
                      invalid={!!totpError}
                      onSubmitEditing={addTypedKey}
                    />
                    {!!totpError && (
                      <T type="label" color="onSoft" accessibilityRole="alert">
                        {totpError}
                      </T>
                    )}
                    <Button label="Add key" kind="strong" onPress={addTypedKey} />
                  </View>
                )}
              </>
            )}
          </Tile>
          {totp && (
            <RowTile>
              <Row
                icon="monitor"
                title="Show in browser extension"
                sub={
                  !syncOn
                    ? "This login doesn't sync, so its 2FA key stays on this phone."
                    : totpSync
                      ? "The key syncs to your browser, which can then show and fill this code."
                      : "Off: the key stays on this phone. The login still syncs, without it."
                }
                label="Show this 2FA code in the browser extension"
                toggle={syncOn ? totpSync : undefined}
                onPress={syncOn ? () => setTotpSync(!totpSync) : undefined}
              />
            </RowTile>
          )}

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

          <RowTile>
            <Row
              icon="refresh-cw"
              title="Sync with my browser"
              sub="Off: this login stays only on this phone and is never synced"
              toggle={syncOn}
              onPress={() => setSyncOn(!syncOn)}
            />
            <Row
              icon="lock"
              title="Require PIN to view or use"
              sub="Asks for a PIN to show, copy, open or autofill this login"
              toggle={requirePin}
              onPress={() => {
                setRequirePin(!requirePin);
                if (requirePin) setCustomPin(null);
              }}
            />
            {requirePin && (
              <>
                <Row
                  icon="key-round"
                  title={customPin ? "Separate PIN set" : "Using your main PIN"}
                  sub={
                    customPin
                      ? "Only this PIN opens this login. If you forget it, the login stays locked."
                      : "Set a different PIN just for this login (optional)"
                  }
                />
                <View style={styles.pinButtons}>
                  <Button label={customPin ? "Change" : "Set PIN"} kind="chip" onPress={() => setPinStage("set")} />
                  {customPin && <Button label="Remove" kind="danger" onPress={() => setCustomPin(null)} />}
                </View>
              </>
            )}
            <Row
              icon="trash-2"
              title="Delete after wrong PINs"
              sub="Silently deletes this login with no warning. Counts wrong entries of your main PIN and, if set, this login's own PIN."
              label="Delete this login after wrong PINs"
              toggle={selfDestruct}
              onPress={() => setSelfDestruct(!selfDestruct)}
            />
            {selfDestruct && (
              <View style={styles.limit}>
                <T type="label">Wrong PINs before it is deleted</T>
                <Field
                  onTile
                  value={destructLimit}
                  onChangeText={(t) => setDestructLimit(t.replace(/[^0-9]/g, "").slice(0, 2))}
                  placeholder="5"
                  keyboardType="number-pad"
                  invalid={showInvalid && !isValidLimit(Number(destructLimit))}
                  accessibilityLabel="Wrong PINs before this login is deleted"
                />
                {Number(destructLimit) > 0 && Number(destructLimit) <= 2 && (
                  <T type="caption" color="danger">
                    Careful: a typo could delete this login.
                  </T>
                )}
              </View>
            )}
          </RowTile>
        </KeyboardScroll>

        <View style={styles.actions}>
          {!!error && (
            <T type="label" color="danger" accessibilityRole="alert">
              {error}
            </T>
          )}
          <Button big label={isSaving ? "Saving..." : isNew ? "Save entry" : "Save changes"} onPress={() => handleSave()} disabled={busy} />
          {!isNew && <Button label={isDeleting ? "Deleting..." : "Delete entry"} kind="danger" onPress={confirmDelete} disabled={busy} />}
        </View>
      </KeyboardAvoidingView>

      <PinPromptDialog
        visible={pinStage !== null}
        title={pinStage === "confirm" ? "Confirm PIN" : "Set a PIN for this login"}
        message={
          pinStage === "confirm"
            ? "Enter the same PIN again."
            : "Used instead of your main PIN to view or use this login."
        }
        error={pinError}
        onSubmit={handlePinStep}
        onCancel={closePinFlow}
      />

      <PlatformSheet
        visible={sheetOpen}
        selected={platform}
        onClose={() => setSheetOpen(false)}
        onSelect={(name) => {
          setPlatform(name);
          setSheetOpen(false);
        }}
      />

      <AppDialog
        visible={dialog !== null}
        title={dialog?.title ?? ""}
        message={dialog?.message}
        options={dialog?.options ?? []}
        onDismiss={closeDialog}
      />

      <TotpScanner visible={scannerOpen} onScanned={applyTotp} onClose={() => setScannerOpen(false)} />

      {snackbar}
    </SafeAreaView>
  );
}

/** Small text action at the end of a row. */
function TextButton({ label, name, onPress }: { label: string; name: string; onPress: () => void }) {
  return (
    <Press fg="danger" onPress={onPress} accessibilityLabel={name} style={styles.textButton}>
      <T type="label" color="danger">
        {label}
      </T>
    </Press>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  grow: { flexGrow: 1 },
  centered: { justifyContent: "center", alignItems: "center", gap: 16 },
  form: { gap: GAP, paddingHorizontal: PAGE, paddingTop: 4, paddingBottom: 16 },
  platform: { flexDirection: "row", alignItems: "center", gap: 14 },
  platformName: { fontSize: 24, lineHeight: 30 },
  fieldError: { marginTop: 6, marginHorizontal: PAGE },
  strength: { gap: 6, paddingBottom: 10, paddingTop: 4 },
  meter: { flexDirection: "row", gap: 6 },
  segment: { flex: 1, height: 8, borderRadius: 4 },
  passwordEnd: { height: 8 },
  generate: { width: 48, height: 48, borderRadius: RADIUS.button, alignItems: "center", justifyContent: "center" },
  undo: { flexDirection: "row", alignItems: "center", gap: 12 },
  breach: { flexDirection: "row", gap: 12 },
  historyRow: { flexDirection: "row", alignItems: "center", paddingLeft: PAGE, paddingRight: 6, minHeight: 56 },
  mono: { fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace", fontWeight: "bold" },
  totp: { gap: 8 },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 6 },
  totpKey: { gap: 8 },
  notes: { minHeight: 64 },
  pinButtons: { flexDirection: "row", gap: 8, paddingLeft: PAGE + 36, paddingBottom: 8 },
  limit: { gap: 8, paddingHorizontal: PAGE, paddingBottom: 12 },
  actions: { gap: 4, paddingHorizontal: PAGE, paddingTop: 8, paddingBottom: 8 },
  textButton: { minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: 14 },
});
