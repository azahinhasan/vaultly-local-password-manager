import { AppDialog, AppDialogOption } from "@/components/AppDialog";
import {
  BrutalIconButton,
  BrutalTextField,
  Monogram,
  ToggleSwitch,
  useSnackbar,
} from "@/components/Brutal";
import { KeyboardScroll } from "@/components/KeyboardScroll";
import { NeoBrutalButton } from "@/components/NeoBrutalButton";
import { PinPromptDialog } from "@/components/PinPromptDialog";
import { PlatformSheet } from "@/components/PlatformSheet";
import { BORDER_WIDTH, RADIUS } from "@/constants/theme";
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
  passwordStrength,
  STRENGTH_LABELS,
} from "@/utils/password";
import {
  loadEncryptedVault,
  saveEncryptedVault,
  VaultEntry,
} from "@/utils/vault-storage";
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
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const AMBER = "#F29A1F";
const YELLOW = "#C8B400";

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
  const strengthColor = [
    colors.border,
    colors.error,
    AMBER,
    YELLOW,
    colors.success,
  ][strength];

  const finish = (message: string) => {
    showSnackbar(message);
    setTimeout(() => router.back(), 700);
  };

  const handleSave = async (skipBreachCheck = false) => {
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
          options: [{ label: "Save anyway", onPress: () => handleSave(true) }],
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
      options: [{ label: "Delete", destructive: true, onPress: handleDelete }],
    });
  };

  if (notFound || entries === null) {
    return (
      <SafeAreaView
        style={[
          styles.container,
          styles.centered,
          { backgroundColor: colors.background },
        ]}
      >
        {notFound ? (
          <>
            <Text style={[styles.title, { color: colors.text }]}>
              Entry not found
            </Text>
            <NeoBrutalButton label="Back" onPress={() => router.back()} />
          </>
        ) : (
          <ActivityIndicator color={colors.accent} />
        )}
      </SafeAreaView>
    );
  }

  const busy = isSaving || isDeleting;

  const labelRow = (label: string, hint: string) => (
    <View style={styles.labelRow}>
      <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
      <Text style={[styles.hint, { color: colors.subtext }]}>{hint}</Text>
    </View>
  );

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <KeyboardAvoidingView
        style={styles.inner}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={styles.header}>
          <BrutalIconButton
            icon="chevron-back"
            label="Back"
            onPress={() => router.back()}
          />
          <Text style={[styles.title, { color: colors.text }]}>
            {isNew ? "Add entry" : "Edit entry"}
          </Text>
        </View>

        <KeyboardScroll
          style={styles.scroll}
          contentContainerStyle={styles.form}
          showsVerticalScrollIndicator={false}
        >
          <View>
            {labelRow("Platform", `${platforms.length} available`)}
            <Pressable
              onPress={() => setSheetOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={`Platform: ${platform || "none selected"}`}
              style={[
                styles.select,
                {
                  borderColor:
                    showInvalid && !platform ? colors.error : colors.border,
                  backgroundColor: colors.surface,
                },
              ]}
            >
              {!!platform && <Monogram name={platform} size={28} />}
              <Text
                style={[
                  styles.selectText,
                  { color: platform ? colors.text : colors.subtext },
                ]}
                numberOfLines={1}
              >
                {platform || "Select a platform"}
              </Text>
              <Ionicons name="chevron-down" size={20} color={colors.text} />
            </Pressable>
          </View>

          <View>
            {labelRow("Username", "Optional")}
            <BrutalTextField
              value={username}
              onChangeText={setUsername}
              placeholder="Username"
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          <View>
            {labelRow("Email", "Optional")}
            <BrutalTextField
              value={email}
              onChangeText={setEmail}
              placeholder="Email address"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          <View>
            {labelRow("Phone", "Optional")}
            <BrutalTextField
              value={phone}
              onChangeText={setPhone}
              placeholder="Phone number"
              keyboardType="phone-pad"
              autoCorrect={false}
            />
          </View>

          <View>
            {labelRow("Website or app", "Optional · for autofill")}
            <BrutalTextField
              value={website}
              onChangeText={setWebsite}
              placeholder="e.g. instagram.com or com.instagram.android"
              keyboardType="url"
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          <View>
            {labelRow("Password", "")}
            <BrutalTextField
              value={password}
              onChangeText={setPassword}
              placeholder="Password"
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              invalid={showInvalid && !password}
              right={
                <View style={styles.passwordActions}>
                  <Pressable
                    onPress={() => {
                      setPassword(generatePassword(Crypto.getRandomBytes));
                      setShowPassword(true);
                    }}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Generate password"
                  >
                    <Text style={[styles.generate, { color: colors.accent }]}>
                      Generate
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setShowPassword((v) => !v)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={
                      showPassword ? "Hide password" : "Show password"
                    }
                  >
                    <Ionicons
                      name={showPassword ? "eye-off-outline" : "eye-outline"}
                      size={22}
                      color={colors.text}
                    />
                  </Pressable>
                </View>
              }
            />
            {showPassword && (
              <>
                <View style={styles.meter}>
                  {[1, 2, 3, 4].map((segment) => (
                    <View
                      key={segment}
                      style={[
                        styles.segment,
                        {
                          backgroundColor:
                            segment <= strength
                              ? strengthColor
                              : colors.subtext,
                          opacity: segment <= strength ? 1 : 0.3,
                        },
                      ]}
                    />
                  ))}
                </View>
                {strength > 0 && (
                  <Text
                    style={[styles.strengthLabel, { color: colors.subtext }]}
                  >
                    {STRENGTH_LABELS[strength]}
                  </Text>
                )}
              </>
            )}
            {!!breachCount && (
              <View
                accessibilityRole="alert"
                style={[
                  styles.breachAlert,
                  {
                    borderColor: colors.error,
                    backgroundColor: colors.error + "22",
                  },
                ]}
              >
                <Ionicons name="warning" size={20} color={colors.error} />
                <View style={styles.breachBody}>
                  <Text style={[styles.breachTitle, { color: colors.error }]}>
                    Password found in data breaches
                  </Text>
                  <Text style={[styles.breachText, { color: colors.text }]}>
                    This exact password appeared {breachCount.toLocaleString()}{" "}
                    {breachCount === 1 ? "time" : "times"} in leaked databases
                    that attackers use to break into accounts. Anyone using it
                    anywhere is at risk. Change it here and on {platform || "the site"}.
                  </Text>
                </View>
              </View>
            )}
          </View>

          {!isNew && history.length > 0 && (
            <View
              style={[
                styles.protect,
                { borderColor: colors.border, backgroundColor: colors.surface },
              ]}
            >
              <View style={styles.protectRow}>
                <Ionicons name="time-outline" size={20} color={colors.text} />
                <View style={styles.protectText}>
                  <Text style={[styles.protectTitle, { color: colors.text }]}>
                    Password history
                  </Text>
                  <Text style={[styles.protectSub, { color: colors.subtext }]}>
                    Earlier passwords of this login, newest first
                  </Text>
                </View>
                <Pressable
                  onPress={clearHistory}
                  accessibilityRole="button"
                  accessibilityLabel="Clear password history"
                  hitSlop={8}
                >
                  <Text style={[styles.historyClear, { color: colors.error }]}>Clear</Text>
                </Pressable>
              </View>
              {history.map((h, i) => (
                <View key={h.changedAt + ":" + i} style={[styles.protectRow, styles.protectPin]}>
                  <View style={styles.protectText}>
                    <Text
                      style={[styles.historyPassword, { color: colors.text }]}
                      numberOfLines={1}
                      selectable={shownOld === i}
                    >
                      {shownOld === i ? h.password : "••••••••••"}
                    </Text>
                    <Text style={[styles.protectSub, { color: colors.subtext }]}>
                      Replaced {new Date(h.changedAt).toLocaleDateString()}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => setShownOld(shownOld === i ? null : i)}
                    accessibilityRole="button"
                    accessibilityLabel={shownOld === i ? "Hide old password" : "Show old password"}
                    hitSlop={8}
                  >
                    <Ionicons
                      name={shownOld === i ? "eye-off-outline" : "eye-outline"}
                      size={20}
                      color={colors.text}
                    />
                  </Pressable>
                  <Pressable
                    onPress={async () => {
                      await copySecret(h.password);
                      showSnackbar("Old password copied · clears in 30 s");
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Copy old password"
                    hitSlop={8}
                  >
                    <Ionicons name="copy-outline" size={20} color={colors.text} />
                  </Pressable>
                </View>
              ))}
            </View>
          )}

          <View
            style={[
              styles.protect,
              { borderColor: colors.border, backgroundColor: colors.surface },
            ]}
          >
            <View style={styles.protectRow}>
              <Ionicons name="keypad-outline" size={20} color={colors.text} />
              <View style={styles.protectText}>
                <Text style={[styles.protectTitle, { color: colors.text }]}>2FA code</Text>
                <Text style={[styles.protectSub, { color: colors.subtext }]}>
                  {totp
                    ? "The 6-digit code this site asks for after the password"
                    : "On the site, turn on two-factor login with an authenticator app, then scan its QR code"}
                </Text>
              </View>
            </View>
            {totp ? (
              <View style={[styles.protectRow, styles.protectPin]}>
                <View style={styles.protectText}>
                  <TotpCode config={totp} />
                </View>
                <Pressable
                  onPress={async () => {
                    await copySecret(totpCode(totp).code);
                    showSnackbar("2FA code copied · clears in 30 s");
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Copy 2FA code"
                  hitSlop={8}
                >
                  <Ionicons name="copy-outline" size={20} color={colors.text} />
                </Pressable>
                <Pressable onPress={removeTotp} accessibilityRole="button" accessibilityLabel="Remove 2FA key" hitSlop={8}>
                  <Text style={[styles.historyClear, { color: colors.error }]}>Remove</Text>
                </Pressable>
              </View>
            ) : null}
            {totp && (
              <View style={[styles.protectRow, styles.protectPin]}>
                <Ionicons name="desktop-outline" size={20} color={colors.text} />
                <View style={styles.protectText}>
                  <Text style={[styles.protectTitle, { color: colors.text }]}>Show in browser extension</Text>
                  <Text style={[styles.protectSub, { color: colors.subtext }]}>
                    {!syncOn
                      ? "This login doesn't sync, so its 2FA key stays on this phone."
                      : totpSync
                        ? "The key syncs to your browser, which can then show and fill this code."
                        : "Off: the key stays on this phone. The login still syncs, without it."}
                  </Text>
                </View>
                {syncOn && <ToggleSwitch value={totpSync} onValueChange={setTotpSync} label="Show this 2FA code in the browser extension" />}
              </View>
            )}
            {totp ? null : (
              <View style={styles.protectPin}>
                <View style={styles.totpButtons}>
                  <NeoBrutalButton label="Scan QR code" onPress={() => setScannerOpen(true)} />
                  <NeoBrutalButton label="Enter key" variant="surface" onPress={() => setKeyEntryOpen((v) => !v)} />
                </View>
                {keyEntryOpen && (
                  <View style={styles.totpKey}>
                    <BrutalTextField
                      value={totpKey}
                      onChangeText={(v) => {
                        setTotpKey(v);
                        setTotpError("");
                      }}
                      placeholder="Setup key, e.g. JBSW Y3DP EHPK 3PXP"
                      autoCapitalize="characters"
                      autoCorrect={false}
                      invalid={!!totpError}
                      onSubmitEditing={addTypedKey}
                    />
                    {!!totpError && <Text style={[styles.protectSub, { color: colors.error }]}>{totpError}</Text>}
                    <NeoBrutalButton label="Add key" onPress={addTypedKey} />
                  </View>
                )}
              </View>
            )}
          </View>

          <View>
            {labelRow("Notes", "Optional")}
            <BrutalTextField
              value={notes}
              onChangeText={setNotes}
              placeholder="Anything else worth remembering"
              multiline
              numberOfLines={2}
              textAlignVertical="top"
              style={styles.notes}
            />
          </View>

          <View
            style={[
              styles.protect,
              { borderColor: colors.border, backgroundColor: colors.surface },
            ]}
          >
            <View style={styles.protectRow}>
              <Ionicons name="sync-outline" size={20} color={colors.text} />
              <View style={styles.protectText}>
                <Text style={[styles.protectTitle, { color: colors.text }]}>
                  Sync with my browser
                </Text>
                <Text style={[styles.protectSub, { color: colors.subtext }]}>
                  Off: this login stays only on this phone and is never synced
                </Text>
              </View>
              <ToggleSwitch value={syncOn} onValueChange={setSyncOn} label="Sync with my browser" />
            </View>

            <View style={[styles.protectRow, styles.protectPin]}>
              <Ionicons name="lock-closed-outline" size={20} color={colors.text} />
              <View style={styles.protectText}>
                <Text style={[styles.protectTitle, { color: colors.text }]}>
                  Require PIN to view or use
                </Text>
                <Text style={[styles.protectSub, { color: colors.subtext }]}>
                  Asks for a PIN to show, copy, open or autofill this login
                </Text>
              </View>
              <ToggleSwitch
                value={requirePin}
                onValueChange={(v) => {
                  setRequirePin(v);
                  if (!v) setCustomPin(null);
                }}
                label="Require PIN to view or use"
              />
            </View>

            {requirePin && (
              <View style={[styles.protectRow, styles.protectPin]}>
                <Ionicons name="key-outline" size={20} color={colors.text} />
                <View style={styles.protectText}>
                  <Text style={[styles.protectTitle, { color: colors.text }]}>
                    {customPin ? "Separate PIN set" : "Using your main PIN"}
                  </Text>
                  <Text style={[styles.protectSub, { color: colors.subtext }]}>
                    {customPin
                      ? "Only this PIN opens this login. If you forget it, the login stays locked."
                      : "Set a different PIN just for this login (optional)"}
                  </Text>
                </View>
                <Pressable
                  onPress={() => setPinStage("set")}
                  accessibilityRole="button"
                  hitSlop={8}
                >
                  <Text style={[styles.pinLink, { color: colors.accent }]}>
                    {customPin ? "Change" : "Set PIN"}
                  </Text>
                </Pressable>
                {customPin && (
                  <Pressable
                    onPress={() => setCustomPin(null)}
                    accessibilityRole="button"
                    hitSlop={8}
                  >
                    <Text style={[styles.pinLink, { color: colors.error }]}>Remove</Text>
                  </Pressable>
                )}
              </View>
            )}

            <View style={[styles.protectRow, styles.protectPin]}>
              <Ionicons name="trash-outline" size={20} color={colors.text} />
              <View style={styles.protectText}>
                <Text style={[styles.protectTitle, { color: colors.text }]}>
                  Delete after wrong PINs
                </Text>
                <Text style={[styles.protectSub, { color: colors.subtext }]}>
                  Silently deletes this login with no warning. Counts wrong
                  entries of your main PIN and, if set, this login&apos;s own PIN.
                </Text>
              </View>
              <ToggleSwitch
                value={selfDestruct}
                onValueChange={setSelfDestruct}
                label="Delete this login after wrong PINs"
              />
            </View>

            {selfDestruct && (
              <View>
                <Text style={[styles.protectTitle, { color: colors.text }]}>
                  Wrong PINs before it is deleted
                </Text>
                <BrutalTextField
                  value={destructLimit}
                  onChangeText={(t) => setDestructLimit(t.replace(/[^0-9]/g, "").slice(0, 2))}
                  placeholder="5"
                  keyboardType="number-pad"
                  invalid={showInvalid && !isValidLimit(Number(destructLimit))}
                  accessibilityLabel="Wrong PINs before this login is deleted"
                  containerStyle={styles.limitField}
                />
                {Number(destructLimit) > 0 && Number(destructLimit) <= 2 && (
                  <Text style={[styles.protectSub, { color: colors.error }]}>
                    Careful: a typo could delete this login.
                  </Text>
                )}
              </View>
            )}
          </View>

          {!!error && (
            <Text style={[styles.error, { color: colors.error }]}>{error}</Text>
          )}
        </KeyboardScroll>

        <View style={styles.actions}>
          <NeoBrutalButton
            label={
              isSaving ? "Saving..." : isNew ? "Save entry" : "Save changes"
            }
            onPress={() => handleSave()}
            disabled={busy}
          />
          {!isNew && (
            <Pressable
              onPress={confirmDelete}
              disabled={busy}
              accessibilityRole="button"
              style={[
                styles.deleteButton,
                { borderColor: colors.error, opacity: busy ? 0.5 : 1 },
              ]}
            >
              <Text style={[styles.deleteText, { color: colors.error }]}>
                {isDeleting ? "Deleting..." : "Delete entry"}
              </Text>
            </Pressable>
          )}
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

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  inner: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 12,
  },
  centered: {
    justifyContent: "center",
    alignItems: "center",
    gap: 16,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  title: {
    fontSize: 26,
    fontWeight: "900",
  },
  scroll: {
    flex: 1,
  },
  form: {
    gap: 14,
    paddingBottom: 16,
  },
  labelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  label: {
    fontSize: 14,
    fontWeight: "800",
  },
  hint: {
    fontSize: 13,
    fontWeight: "600",
  },
  select: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: BORDER_WIDTH,
    borderRadius: RADIUS,
    paddingHorizontal: 14,
    minHeight: 50,
  },
  selectText: {
    flex: 1,
    fontSize: 15,
    fontWeight: "700",
  },
  passwordActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  generate: {
    fontSize: 13,
    fontWeight: "800",
  },
  meter: {
    flexDirection: "row",
    gap: 6,
    marginTop: 10,
  },
  segment: {
    flex: 1,
    height: 6,
    borderRadius: 3,
  },
  strengthLabel: {
    fontSize: 12,
    fontWeight: "700",
    marginTop: 4,
  },
  notes: {
    minHeight: 64,
  },
  error: {
    fontSize: 13,
    fontWeight: "700",
  },
  breachAlert: {
    flexDirection: "row",
    gap: 10,
    borderWidth: BORDER_WIDTH,
    borderRadius: RADIUS,
    padding: 12,
    marginTop: 12,
  },
  breachBody: {
    flex: 1,
    gap: 2,
  },
  breachTitle: {
    fontSize: 14,
    fontWeight: "900",
  },
  breachText: {
    fontSize: 13,
    fontWeight: "600",
    lineHeight: 18,
  },
  protect: {
    borderWidth: BORDER_WIDTH,
    borderRadius: RADIUS,
    padding: 14,
    gap: 12,
  },
  protectRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  protectPin: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "rgba(128,128,128,0.35)",
  },
  protectText: {
    flex: 1,
    gap: 2,
  },
  protectTitle: {
    fontSize: 14,
    fontWeight: "800",
  },
  protectSub: {
    fontSize: 12,
    fontWeight: "600",
  },
  historyPassword: {
    fontSize: 15,
    fontWeight: "700",
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
  },
  historyClear: {
    fontSize: 13,
    fontWeight: "800",
  },
  totpButtons: {
    flexDirection: "row",
    gap: 10,
  },
  totpKey: {
    marginTop: 10,
    gap: 8,
  },
  limitField: {
    marginTop: 6,
  },
  pinLink: {
    fontSize: 13,
    fontWeight: "800",
  },
  actions: {
    gap: 10,
    paddingBottom: 8,
  },
  deleteButton: {
    borderWidth: BORDER_WIDTH,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: "center",
    marginRight: 3,
  },
  deleteText: {
    fontSize: 16,
    fontWeight: "800",
  },
});
