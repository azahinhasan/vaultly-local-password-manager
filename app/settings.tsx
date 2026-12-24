import { AppDialog, AppDialogOption } from "@/components/AppDialog";
import {
  BrutalIconButton,
  SectionLabel,
  ToggleSwitch,
} from "@/components/Brutal";
import { NeoBrutalCard } from "@/components/NeoBrutalCard";
import { PinPromptDialog } from "@/components/PinPromptDialog";
import { BORDER_WIDTH, THEME_OPTIONS } from "@/constants/theme";
import { useSecurity } from "@/context/SecurityContext";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { usePinGate } from "@/hooks/use-pin-gate";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { keepVaultKey } from "@/utils/keep-unlocked";
import { AUTO_LOCK_OPTIONS, autoLockOption, PIN_EVERY_OPTIONS, type AutoLockOption } from "@/utils/pin-policy";
import {
  exportVaultDecrypted,
  isPinLockedExport,
  parseBackupImport,
  parseDecryptedImport,
  parseEncryptedImport,
  pickJsonFileContent,
  type ParsedImport,
} from "@/utils/vault-export";
import { BackupCodePrompt, BackupCodeShow } from "@/components/BackupCodeDialogs";
import { lastBackupAt, loadBackupCode, saveBackupCode, shareBackup } from "@/utils/backup";
import { backupAge, formatBackupCode, isBackupFile, makeBackupCode, normalizeBackupCode } from "@/utils/recovery-kit";
import * as Crypto from "expo-crypto";
import { importSummary, planImport } from "@/utils/import-merge";
import { forgetAllBrowsers } from "@/utils/browser-sync";
import {
  loadEncryptedVault,
  saveEncryptedVault,
} from "@/utils/vault-storage";
import { removeDuplicates } from "@/utils/sync-merge";
import {
  disableBiometric,
  enableBiometric,
  isBiometricAvailable,
  isBiometricEnabled,
} from "@/utils/biometric";
import {
  autofillAvailable,
  isAutofillEnabled,
  openAutofillSettings,
  syncAvailable,
} from "@/modules/vaultly-autofill";
import { Ionicons } from "@expo/vector-icons";
import { Redirect, useRouter } from "expo-router";
import * as LocalAuthentication from "expo-local-authentication";
import * as Updates from "expo-updates";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function SettingsScreen() {
  const { vaultKey, verifyCurrentPin } = useAuth();
  const {
    autoLock,
    setAutoLock,
    hideInSwitcher,
    setHideInSwitcher,
    pinEveryHours,
    setPinEveryHours,
    reviewBeforeSaving,
    setReviewBeforeSaving,
    breachAlerts,
    setBreachAlerts,
  } = useSecurity();
  const { mode, setMode } = useTheme();
  const router = useRouter();
  const colors = useThemeColors();

  const [dialog, setDialog] = useState<{
    title: string;
    message?: string;
    highlightNote?: string;
    options: AppDialogOption[];
  } | null>(null);
  const closeDialog = () => setDialog(null);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  // Emergency kit: a code being shown to write down, and the code prompt (restore / use an existing code).
  const [shownCode, setShownCode] = useState<{ code: string; isNew: boolean; backUpAfter: boolean } | null>(null);
  const [codePrompt, setCodePrompt] = useState<{ restore: string | null } | null>(null);
  const [codeError, setCodeError] = useState("");
  const [lastBackup, setLastBackup] = useState<number | null>(null);
  useEffect(() => {
    lastBackupAt().then(setLastBackup);
  }, []);

  const [pendingImportContent, setPendingImportContent] = useState<
    string | null
  >(null);
  const [importPinError, setImportPinError] = useState("");
  const [autofillOn, setAutofillOn] = useState(false);

  // Re-read when returning from Android's autofill settings screen.
  useEffect(() => {
    setAutofillOn(isAutofillEnabled());
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") setAutofillOn(isAutofillEnabled());
    });
    return () => sub.remove();
  }, []);
  const [pinDialog, askPin] = usePinGate();
  const [erasePinOpen, setErasePinOpen] = useState(false);
  const [erasePinError, setErasePinError] = useState("");

  const [biometricOn, setBiometricOn] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  useEffect(() => {
    isBiometricEnabled().then(setBiometricOn);
    isBiometricAvailable().then(setBiometricAvailable);
  }, []);

  const toggleBiometric = async () => {
    if (!vaultKey) return;
    if (!biometricOn && !biometricAvailable) {
      setDialog({
        title: "Biometric unlock",
        message:
          "Set up a fingerprint or face unlock in your phone's settings first.",
        options: [{ label: "OK" }],
      });
      return;
    }
    try {
      if (biometricOn) {
        await disableBiometric();
        setBiometricOn(false);
      } else {
        // Android's secure storage already asks for a fingerprint when saving
        // the protected key, so only confirm separately elsewhere (otherwise
        // it prompts twice).
        if (Platform.OS !== "android") {
          const auth = await LocalAuthentication.authenticateAsync({
            promptMessage: "Confirm to enable biometric unlock",
          });
          if (!auth.success) return;
        }
        await enableBiometric(vaultKey);
        setBiometricOn(true);
      }
    } catch {
      setDialog({
        title: "Biometric lock",
        message: "Could not change biometric lock on this device.",
        options: [{ label: "OK", onPress: closeDialog }],
      });
    }
  };

  if (!vaultKey) {
    return <Redirect href="/" />;
  }

  const failDialog = (title: string) => (e: unknown) =>
    setDialog({ title, message: e instanceof Error ? e.message : "Something went wrong.", options: [{ label: "OK" }] });

  const backUpNow = async (code: string) => {
    try {
      const entries = await loadEncryptedVault(vaultKey);
      if (entries.length === 0) {
        setDialog({ title: "Nothing to back up", message: "Your vault is empty.", options: [{ label: "OK" }] });
        return;
      }
      await shareBackup(entries, code);
      setLastBackup(await lastBackupAt());
    } catch (e) {
      failDialog("Backup failed")(e);
    }
  };

  // A new code is only kept once the user says it's written down.
  const offerNewCode = (backUpAfter: boolean) =>
    setShownCode({ code: makeBackupCode(Crypto.getRandomBytes), isNew: true, backUpAfter });

  const keepNewCode = async () => {
    if (!shownCode) return;
    const { code, backUpAfter } = shownCode;
    setShownCode(null);
    try {
      await saveBackupCode(code, vaultKey);
      if (backUpAfter) await backUpNow(code);
    } catch (e) {
      failDialog("Couldn't save the code")(e);
    }
  };

  // The backup is locked with the code, so it needs no PIN; seeing or making a code does.
  const handleBackup = async () => {
    const code = await loadBackupCode(vaultKey);
    if (code) return backUpNow(code);
    const ok = await askPin({ title: "Enter your PIN", message: "First, Vaultly makes your backup code.", verify: verifyCurrentPin });
    if (ok) offerNewCode(true);
  };

  const handleBackupCode = async () => {
    const ok = await askPin({ title: "Enter your PIN", message: "Confirm it's you to see your backup code.", verify: verifyCurrentPin });
    if (!ok) return;
    const code = await loadBackupCode(vaultKey);
    if (code) setShownCode({ code, isNew: false, backUpAfter: false });
    else offerNewCode(false);
  };

  const confirmReplaceCode = () =>
    setDialog({
      title: "Make a new backup code?",
      message: "Backups you already made still need the old code. Vaultly will make a fresh backup with the new one.",
      options: [{ label: "Cancel" }, { label: "Make a new code", onPress: () => offerNewCode(true) }],
    });

  const exportPlain = async () => {
    const ok = await askPin({
      title: "Enter your PIN to export",
      message: "Confirm it's you before exporting your passwords in plain text.",
      verify: verifyCurrentPin,
    });
    if (!ok) return;
    try {
      const entries = await loadEncryptedVault(vaultKey);
      if (entries.length === 0) {
        setDialog({ title: "Nothing to export", message: "Your vault is empty.", options: [{ label: "OK" }] });
        return;
      }
      await exportVaultDecrypted(entries);
    } catch (e) {
      failDialog("Export failed")(e);
    }
  };

  const handleExport = () =>
    setDialog({
      title: "Export as a plain file?",
      message: "Anyone who gets this file can read every password in it. For a safe copy, use Back up vault instead.",
      options: [{ label: "Cancel" }, { label: "Export plain file", destructive: true, onPress: exportPlain }],
    });

  const finishImport = async ({ entries: imported, invalid }: ParsedImport) => {
    try {
      const currentEntries = await loadEncryptedVault(vaultKey);
      const { toAdd, duplicates } = planImport(currentEntries, imported);

      if (toAdd.length > 0) {
        await saveEncryptedVault([...currentEntries, ...toAdd], vaultKey);
      }

      setDialog({
        title: toAdd.length > 0 ? "Import complete" : "Nothing new to import",
        message: importSummary(toAdd.length, duplicates, invalid),
        options: [{ label: "OK" }],
      });
    } catch (e) {
      setDialog({
        title: "Import failed",
        message: e instanceof Error ? e.message : "Something went wrong.",
        options: [{ label: "OK" }],
      });
    }
  };

  const handleRemoveDuplicates = async () => {
    const fail = (e: unknown) =>
      setDialog({
        title: "Couldn't remove duplicates",
        message: e instanceof Error ? e.message : "Something went wrong.",
        options: [{ label: "OK" }],
      });
    try {
      const { removed } = removeDuplicates(await loadEncryptedVault(vaultKey));
      if (removed.length === 0) {
        setDialog({ title: "No duplicates", message: "Every login is saved only once.", options: [{ label: "OK" }] });
        return;
      }
      const copies = `${removed.length} duplicate ${removed.length === 1 ? "copy" : "copies"}`;
      setDialog({
        title: "Remove duplicates?",
        message: `Found ${copies} (same platform and same username, email or phone). The newest copy of each login is kept.`,
        options: [
          { label: "Cancel" },
          {
            label: "Remove",
            destructive: true,
            onPress: async () => {
              try {
                // Re-read: the vault may have changed (e.g. a sync) while the dialog was open.
                const { entries, removed: gone } = removeDuplicates(await loadEncryptedVault(vaultKey));
                await saveEncryptedVault(entries, vaultKey); // records the deletions for sync
                setDialog({
                  title: "Duplicates removed",
                  message: `Removed ${gone.length} duplicate ${gone.length === 1 ? "copy" : "copies"}.`,
                  options: [{ label: "OK" }],
                });
              } catch (e) {
                fail(e);
              }
            },
          },
        ],
      });
    } catch (e) {
      fail(e);
    }
  };

  // Works out the kind of file itself: a backup (code), an old PIN-locked export (PIN) or a plain file.
  const handleImport = async () => {
    try {
      const content = await pickJsonFileContent();
      if (content === null) return;
      if (isBackupFile(content)) {
        const code = await loadBackupCode(vaultKey);
        // Made on this phone: its own code opens it, nothing to type.
        const own = code ? (() => { try { return parseBackupImport(content, code); } catch { return null; } })() : null;
        if (own) return await finishImport(own);
        setCodeError("");
        setCodePrompt({ restore: content });
        return;
      }
      if (isPinLockedExport(content)) {
        // Only decryptable with the PIN it was exported under, which may not be today's PIN.
        setPendingImportContent(content);
        return;
      }
      await finishImport(parseDecryptedImport(content));
    } catch (e) {
      failDialog("Import failed")(e);
    }
  };

  const submitCode = async (typed: string) => {
    if (!codePrompt) return;
    try {
      if (codePrompt.restore) {
        const restored = parseBackupImport(codePrompt.restore, typed);
        // A fresh phone takes the code it was restored with, so the same paper keeps working.
        if (!(await loadBackupCode(vaultKey))) await saveBackupCode(restored.code, vaultKey);
        setCodePrompt(null);
        await finishImport(restored);
      } else {
        const code = normalizeBackupCode(typed);
        if (!code) return setCodeError("A backup code is 24 letters and numbers, like ABCD-1234-…");
        await saveBackupCode(formatBackupCode(code), vaultKey);
        setCodePrompt(null);
        setDialog({ title: "Backup code saved", message: "New backups from this phone use this code.", options: [{ label: "OK" }] });
      }
    } catch (e) {
      setCodeError(e instanceof Error ? e.message : "Something went wrong.");
    }
  };

  const handleImportPinSubmit = async (pin: string) => {
    if (!pendingImportContent) {
      return;
    }

    try {
      const imported = await parseEncryptedImport(pendingImportContent, pin);
      setPendingImportContent(null);
      setImportPinError("");
      await finishImport(imported);
    } catch (e) {
      setImportPinError(
        e instanceof Error ? e.message : "Something went wrong.",
      );
    }
  };

  const cancelImportPin = () => {
    setPendingImportContent(null);
    setImportPinError("");
  };

  const deleteAllData = async () => {
    try {
      await saveEncryptedVault([], vaultKey, { localOnly: true });
      await forgetAllBrowsers(); // or the browser would send everything back on its next sync
      setDialog({
        title: "All data deleted",
        message: "Your vault is now empty.",
        options: [{ label: "OK" }],
      });
    } catch (e) {
      setDialog({
        title: "Delete failed",
        message: e instanceof Error ? e.message : "Something went wrong.",
        options: [{ label: "OK" }],
      });
    }
  };

  const handleErasePin = async (pin: string) => {
    if (await verifyCurrentPin(pin)) {
      setErasePinOpen(false);
      setErasePinError("");
      await deleteAllData();
    } else {
      setErasePinError("Incorrect PIN.");
    }
  };

  const handleDeleteAllData = () => {
    setDialog({
      title: "Erase vault?",
      message:
        "This permanently deletes every entry in your vault — every saved platform, username, and password. This cannot be undone. You will be asked for your PIN next.",
      options: [
        {
          label: "Erase vault",
          destructive: true,
          onPress: () => setErasePinOpen(true),
        },
      ],
    });
  };

  const downloadAndApplyUpdate = async () => {
    setIsCheckingUpdate(true);
    try {
      await Updates.fetchUpdateAsync();
      await Updates.reloadAsync();
    } catch (e) {
      setDialog({
        title: "Update failed",
        message: e instanceof Error ? e.message : "Something went wrong.",
        options: [{ label: "OK" }],
      });
      setIsCheckingUpdate(false);
    }
  };

  const handleCheckForUpdates = async () => {
    if (!Updates.isEnabled) {
      setDialog({
        title: "Updates unavailable",
        message:
          "This build doesn't support checking for updates (e.g. Expo Go, or a build without EAS Update configured).",
        options: [{ label: "OK" }],
      });
      return;
    }

    setIsCheckingUpdate(true);
    try {
      const result = await Updates.checkForUpdateAsync();
      setIsCheckingUpdate(false);

      if (!result.isAvailable) {
        setDialog({
          title: "Up to date",
          message: "You're already on the latest version.",
          options: [{ label: "OK" }],
        });
        return;
      }

      setDialog({
        title: "Update available",
        message: "A new version is ready. Download and restart now?",
        options: [
          { label: "Download & Restart", onPress: downloadAndApplyUpdate },
        ],
      });
    } catch (e) {
      setIsCheckingUpdate(false);
      setDialog({
        title: "Update check failed",
        message: e instanceof Error ? e.message : "Something went wrong.",
        options: [{ label: "OK" }],
      });
    }
  };

  const autoLockNow = autoLockOption(autoLock);

  const toggleBreachAlerts = () => {
    if (breachAlerts) {
      setBreachAlerts(false);
      return;
    }
    setDialog({
      title: "Turn on breach alerts?",
      message:
        "Passwords are checked against the Have I Been Pwned database. Your password never leaves this device — only the first 5 characters of its one-way hash are sent over the internet.",
      options: [{ label: "Turn on", onPress: () => setBreachAlerts(true) }],
    });
  };

  const choosePinEvery = () =>
    setDialog({
      title: "Require PIN every",
      message:
        "Biometric unlock works for this long after you last typed your PIN. After that, the PIN is needed once.",
      options: PIN_EVERY_OPTIONS.map((o) => ({
        label: o.label + (o.hours === pinEveryHours ? "  ✓" : ""),
        onPress: () => setPinEveryHours(o.hours),
      })),
    });

  const applyAutoLock = async (o: AutoLockOption) => {
    try {
      await setAutoLock(o.value);
      const inForce = await keepVaultKey(vaultKey);
      if (inForce === o.value) return;
      await setAutoLock(inForce);
      setDialog({
        title: "Couldn't keep Vaultly unlocked",
        message: `This needs a screen lock (PIN, pattern, password or biometrics) on your phone. Set one up in your phone's settings, then try again. Auto-lock is now ${autoLockOption(inForce).label} after leaving the app.`,
        options: [{ label: "OK" }],
      });
    } catch (e) {
      failDialog("Couldn't change auto-lock")(e);
    }
  };

  // Needs the PIN, so someone holding your unlocked phone can't keep the vault open.
  const confirmKeepUnlocked = (o: AutoLockOption) =>
    setDialog({
      title: "Keep Vaultly unlocked?",
      message:
        o.keepHours === Infinity
          ? "The PIN isn't asked again until you press Lock now, even after a restart."
          : `The PIN isn't asked again for ${o.label} after each unlock, even after a restart. Lock now still locks straight away.`,
      highlightNote:
        "Until then, anyone who can use your unlocked phone can open Vaultly and autofill your logins. Logins with their own PIN protection still ask for it.",
      options: [
        { label: "Cancel" },
        {
          label: "Keep unlocked",
          onPress: async () => {
            const ok = await askPin({
              title: "Enter your PIN",
              message: "Confirm it's you to keep Vaultly unlocked.",
              verify: verifyCurrentPin,
            });
            if (ok) await applyAutoLock(o);
          },
        },
      ],
    });

  const chooseAutoLock = () =>
    setDialog({
      title: "Auto-lock",
      message: "Require the PIN again:",
      options: AUTO_LOCK_OPTIONS.map((o) => ({
        label:
          (o.keepHours === Infinity
            ? "Never (only Lock now)"
            : `${o.label} after ${o.keepHours ? "unlocking" : "leaving"}`) + (o.value === autoLock ? "  ✓" : ""),
        onPress: () => (o.keepHours ? confirmKeepUnlocked(o) : applyAutoLock(o)),
      })),
    });

  const row = (
    icon: React.ComponentProps<typeof Ionicons>["name"],
    label: string,
    onPress: (() => void) | undefined,
    right?: React.ReactNode,
    sub?: string,
  ) => (
    <NeoBrutalCard onPress={onPress}>
      <View style={styles.actionRow}>
        <Ionicons name={icon} size={20} color={colors.text} />
        <View style={styles.rowText}>
          <Text style={[styles.actionLabel, { color: colors.text }]}>
            {label}
          </Text>
          {!!sub && (
            <Text style={[styles.rowSub, { color: colors.subtext }]}>{sub}</Text>
          )}
        </View>
        {right}
      </View>
    </NeoBrutalCard>
  );

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <View style={styles.header}>
        <BrutalIconButton
          icon="chevron-back"
          label="Back"
          onPress={() => router.back()}
        />
        <Text style={[styles.title, { color: colors.text }]}>Settings</Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <SectionLabel>Appearance</SectionLabel>
        <View style={styles.themeGrid}>
          {THEME_OPTIONS.map((option) => {
            const isActive = mode === option.mode;
            return (
              <View key={option.mode} style={styles.themeCell}>
                <NeoBrutalCard
                  onPress={() => setMode(option.mode)}
                  backgroundColor={isActive ? colors.highlight : colors.surface}
                  accessibilityLabel={option.label}
                >
                  <View style={styles.themeTile}>
                    <View
                      style={[styles.swatch, { borderColor: colors.border }]}
                    >
                      <View
                        style={[
                          styles.swatchHalf,
                          { backgroundColor: option.preview[0] },
                        ]}
                      />
                      <View
                        style={[
                          styles.swatchHalf,
                          { backgroundColor: option.preview[1] },
                        ]}
                      />
                    </View>
                    <Text
                      style={[
                        styles.themeLabel,
                        { color: isActive ? colors.highlightText : colors.text },
                      ]}
                    >
                      {option.label}
                    </Text>
                  </View>
                  {isActive && (
                    <View
                      style={[
                        styles.check,
                        { backgroundColor: colors.text, borderColor: colors.border },
                      ]}
                    >
                      <Ionicons name="checkmark" size={12} color={colors.background} />
                    </View>
                  )}
                </NeoBrutalCard>
              </View>
            );
          })}
        </View>

        <SectionLabel>Security</SectionLabel>
        <View style={styles.actionList}>
          {row("key-outline", "Change PIN", () => router.push("/change-pin"))}
          {row(
            "finger-print",
            "Biometric unlock",
            toggleBiometric,
            <ToggleSwitch
              value={biometricOn}
              onValueChange={toggleBiometric}
              label="Biometric unlock"
            />,
          )}
          {row(
            "keypad-outline",
            "Require PIN every",
            choosePinEvery,
            <Text style={[styles.value, { color: colors.subtext }]}>
              {pinEveryHours} h
            </Text>,
            "Then biometric unlock needs the PIN once",
          )}
          {row(
            "time-outline",
            "Auto-lock",
            chooseAutoLock,
            <Text style={[styles.value, { color: colors.subtext }]}>
              {autoLockNow.label}
            </Text>,
            autoLockNow.keepHours === Infinity
              ? "Only when you press Lock now"
              : autoLockNow.keepHours
                ? "Lock this long after unlocking"
                : "Lock after leaving the app",
          )}
          {row(
            "shield-outline",
            "Hide in app switcher",
            () => setHideInSwitcher(!hideInSwitcher),
            <ToggleSwitch
              value={hideInSwitcher}
              onValueChange={setHideInSwitcher}
              label="Hide in app switcher"
            />,
          )}
          {autofillAvailable &&
            row(
              "key-outline",
              "Autofill",
              openAutofillSettings,
              <Text style={[styles.value, { color: autofillOn ? colors.success : colors.subtext }]}>
                {autofillOn ? "On" : "Set up"}
              </Text>,
              "Fill logins in Chrome and other apps",
            )}
          {syncAvailable &&
            row(
              "sync-outline",
              "Browser sync",
              () => router.push("/browser-sync"),
              <Ionicons name="chevron-forward" size={18} color={colors.subtext} />,
              "Keep logins in step with Chrome or Brave on the same Wi-Fi",
            )}
          {autofillAvailable &&
            row(
              "create-outline",
              "Review before saving",
              () => setReviewBeforeSaving(!reviewBeforeSaving),
              <ToggleSwitch
                value={reviewBeforeSaving}
                onValueChange={setReviewBeforeSaving}
                label="Review before saving"
              />,
              "Off: saves right after you unlock. On: shows the form first",
            )}
          {row(
            "alert-circle-outline",
            "Breach alerts",
            toggleBreachAlerts,
            <ToggleSwitch
              value={breachAlerts}
              onValueChange={toggleBreachAlerts}
              label="Breach alerts"
            />,
            "Warn about passwords found in breaches",
          )}
        </View>

        <SectionLabel>Data</SectionLabel>
        <View style={styles.actionList}>
          {row("list-outline", "Manage platforms", () =>
            router.push("/manage-platforms"),
          )}
          {row(
            "cloud-upload-outline",
            "Back up vault",
            handleBackup,
            undefined,
            `Last backup: ${backupAge(lastBackup)} · locked with your backup code`,
          )}
          {row("key-outline", "Backup code", handleBackupCode, undefined, "See it again, or use the one from your browser")}
          {row("download-outline", "Restore or import", handleImport, undefined, "From a backup, an older export or a plain file")}
          {row("copy-outline", "Remove duplicates", handleRemoveDuplicates)}
          {row("document-text-outline", "Export plain file", handleExport, undefined, "Readable by anyone. Not a safe backup")}
          {row("shield-checkmark-outline", "Password health", () => router.push("/health"))}
          {row(
            "refresh",
            isCheckingUpdate ? "Checking..." : "Check for updates",
            isCheckingUpdate ? undefined : handleCheckForUpdates,
            isCheckingUpdate ? (
              <ActivityIndicator size="small" color={colors.text} />
            ) : undefined,
          )}
        </View>

        <View style={styles.erase}>
          <NeoBrutalCard
            onPress={handleDeleteAllData}
            borderColor={colors.error}
          >
            <View style={styles.actionRow}>
              <Ionicons name="trash-outline" size={20} color={colors.error} />
              <Text style={[styles.actionLabel, { color: colors.error }]}>
                Erase vault
              </Text>
            </View>
          </NeoBrutalCard>
        </View>

        <Text style={[styles.footer, { color: colors.subtext }]}>
          Everything stays on this device
        </Text>
      </ScrollView>

      {pinDialog}

      <AppDialog
        visible={dialog !== null}
        title={dialog?.title ?? ""}
        message={dialog?.message}
        highlightNote={dialog?.highlightNote}
        options={dialog?.options ?? []}
        onDismiss={closeDialog}
      />

      <BackupCodeShow
        code={shownCode?.code ?? null}
        title={shownCode?.isNew ? "Write down your backup code" : "Your backup code"}
        message={
          shownCode?.isNew
            ? "You'll need it to restore a backup on a new phone. Write it on paper and keep it somewhere safe, away from the backup file. Anyone with both can open your vault."
            : "Every backup from this phone opens with this code."
        }
        actions={
          shownCode?.isNew
            ? [
                { label: "I've written it down", onPress: keepNewCode },
                { label: "Cancel", variant: "surface", onPress: () => setShownCode(null) },
              ]
            : [
                { label: "Done", onPress: () => setShownCode(null) },
                {
                  label: "Use a code I already have",
                  variant: "surface",
                  onPress: () => {
                    setShownCode(null);
                    setCodeError("");
                    setCodePrompt({ restore: null });
                  },
                },
                {
                  label: "Make a new code",
                  variant: "surface",
                  onPress: () => {
                    setShownCode(null);
                    confirmReplaceCode();
                  },
                },
              ]
        }
      />

      <BackupCodePrompt
        visible={codePrompt !== null}
        title={codePrompt?.restore ? "Enter your backup code" : "Use your existing code"}
        message={
          codePrompt?.restore
            ? "The code you wrote down when this backup was made."
            : "Type the backup code from your browser (or an older one), so one code opens backups from both."
        }
        submitLabel={codePrompt?.restore ? "Restore" : "Use this code"}
        error={codeError}
        onSubmit={submitCode}
        onCancel={() => setCodePrompt(null)}
      />

      <PinPromptDialog
        visible={pendingImportContent !== null}
        title="Enter export PIN"
        message="This backup is encrypted. Enter the PIN it was exported with."
        error={importPinError}
        onSubmit={handleImportPinSubmit}
        onCancel={cancelImportPin}
      />

      <PinPromptDialog
        visible={erasePinOpen}
        title="Enter your PIN"
        message="Confirm your PIN to erase the vault."
        error={erasePinError}
        onSubmit={handleErasePin}
        onCancel={() => {
          setErasePinOpen(false);
          setErasePinError("");
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
  },
  title: {
    fontSize: 26,
    fontWeight: "900",
  },
  content: {
    padding: 16,
    gap: 10,
  },
  themeGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  themeCell: {
    width: "48%",
    flexGrow: 1,
  },
  themeTile: {
    padding: 12,
    gap: 10,
  },
  swatch: {
    flexDirection: "row",
    height: 26,
    borderWidth: BORDER_WIDTH,
    borderRadius: 8,
    overflow: "hidden",
  },
  swatchHalf: {
    flex: 1,
  },
  themeLabel: {
    fontSize: 14,
    fontWeight: "800",
  },
  check: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: BORDER_WIDTH,
    alignItems: "center",
    justifyContent: "center",
  },
  actionList: {
    gap: 10,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    minHeight: 52,
  },
  rowText: {
    flex: 1,
  },
  actionLabel: {
    fontSize: 15,
    fontWeight: "800",
  },
  rowSub: {
    fontSize: 12,
    fontWeight: "600",
  },
  value: {
    fontSize: 13,
    fontWeight: "800",
  },
  erase: {
    marginTop: 18,
  },
  footer: {
    fontSize: 12,
    fontWeight: "600",
    textAlign: "center",
    marginTop: 16,
  },
});
