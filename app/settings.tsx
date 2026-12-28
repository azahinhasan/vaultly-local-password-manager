import { AppDialog, AppDialogOption } from "@/components/AppDialog";
import { Button, Press, Row, RowTile, ScreenHeader, SectionTitle, T, Tile, toneRoles, type Tone } from "@/components/Bento";
import { PinPromptDialog } from "@/components/PinPromptDialog";
import { DEFAULT_DARK, DEFAULT_LIGHT, GAP, PAGE, RADIUS, themeById, THEMES, type ThemeMode } from "@/constants/theme";
import { THEME_ICONS } from "@/constants/theme-icons";
import { useSecurity } from "@/context/SecurityContext";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { iconFollowsTheme } from "@/modules/vaultly-icon";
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
  parseOtherImport,
  pickImportFileContent,
  type ParsedImport,
} from "@/utils/vault-export";
import { BackupCodePrompt, BackupCodeShow } from "@/components/BackupCodeDialogs";
import { lastBackupAt, loadBackupCode, saveBackupCode, shareBackup } from "@/utils/backup";
import { backupAge, formatBackupCode, isBackupFile, makeBackupCode, normalizeBackupCode } from "@/utils/recovery-kit";
import * as Crypto from "expo-crypto";
import { deleteFileNote, importSummary, planImport } from "@/utils/import-merge";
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
import { Redirect, useRouter } from "expo-router";
import * as LocalAuthentication from "expo-local-authentication";
import * as Updates from "expo-updates";
import { useEffect, useState } from "react";
import { ActivityIndicator, AppState, Image, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

const THEME_CHOICES: { mode: ThemeMode; name: string; halves: [string, string] }[] = [
  { mode: "system", name: "System default", halves: [themeById(DEFAULT_LIGHT).colors.bg, themeById(DEFAULT_DARK).colors.bg] },
  ...THEMES.map((t) => ({ mode: t.id, name: t.name, halves: [t.colors.bg, t.colors.accent] as [string, string] })),
];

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
  const { mode, setMode, themeId } = useTheme();
  const router = useRouter();
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();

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

  const finishImport = async ({ entries: imported, invalid }: ParsedImport, readable = false) => {
    try {
      const currentEntries = await loadEncryptedVault(vaultKey);
      const { toAdd, duplicates, different } = planImport(currentEntries, imported);

      if (toAdd.length > 0) {
        await saveEncryptedVault([...currentEntries, ...toAdd], vaultKey);
      }

      setDialog({
        title: toAdd.length > 0 ? "Import complete" : "Nothing new to import",
        message: importSummary(toAdd.length, duplicates, invalid, readable ? different : 0) + (readable ? `. ${deleteFileNote(different)}` : ""),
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

  // Works out the kind of file itself: a backup (code), an old PIN-locked export (PIN) or a readable file.
  const handleImport = async () => {
    try {
      const content = await pickImportFileContent();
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
      // Vaultly's own plain export is a JSON list; anything else comes from a browser or another manager.
      const own = content.trimStart().startsWith("[");
      await finishImport(own ? parseDecryptedImport(content) : parseOtherImport(content), true);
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
        { label: "Cancel" },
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
        label: o.label + (o.hours === Infinity ? " (biometrics always work)" : "") + (o.hours === pinEveryHours ? "  ✓" : ""),
        onPress: () => (o.hours === Infinity ? confirmNeverRequirePin() : setPinEveryHours(o.hours)),
      })),
    });

  // Needs the PIN, so someone holding your unlocked phone can't turn the check off.
  const confirmNeverRequirePin = () =>
    setDialog({
      title: "Never require the PIN?",
      message: "Biometric unlock will always work, however long ago you typed your PIN.",
      highlightNote:
        "Keep your PIN somewhere safe. It's easier to forget when you rarely type it, and you still need it if biometrics stop working.",
      options: [
        { label: "Cancel" },
        {
          label: "Never require",
          onPress: async () => {
            const ok = await askPin({
              title: "Enter your PIN",
              message: "Confirm it's you to turn off the regular PIN check.",
              verify: verifyCurrentPin,
            });
            if (ok) setPinEveryHours(Infinity);
          },
        },
      ],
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

  // Half-width tiles stack when there isn't room for their text.
  const half = width / fontScale < 330 ? styles.full : styles.half;
  const valueTile = (tone: Tone, title: string, value: string, sub: string, onPress: () => void) => {
    const fg = toneRoles(tone).fg;
    return (
      <Tile tone={tone} onPress={onPress} label={`${title}, ${value}. ${sub}`} style={[styles.valueTile, half]}>
        <T type="row" color={fg}>
          {title}
        </T>
        <View>
          <T type="value" color={fg} numberOfLines={1} adjustsFontSizeToFit>
            {value}
          </T>
          <T type="caption" color={fg}>
            {sub}
          </T>
        </View>
      </Tile>
    );
  };
  const backedUp = lastBackup !== null;
  const backupTone = toneRoles(backedUp ? "surface" : "accent");

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={[styles.container, { backgroundColor: colors.bg }]}>
      <ScreenHeader title="Settings" onBack={() => router.back()} />

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]} showsVerticalScrollIndicator={false}>
        <Tile tone={backedUp ? "surface" : "accent"} style={styles.backup}>
          <View style={styles.backupText}>
            <T type="card" color={backupTone.fg} style={styles.backupTitle}>
              Back up vault
            </T>
            <T type="caption" color={backupTone.sub}>
              Last backup: {backupAge(lastBackup)} · locked with your backup code
            </T>
          </View>
          <Button label="Back up" kind="strong" onPress={handleBackup} />
        </Tile>

        <SectionTitle>Appearance</SectionTitle>
        <Tile style={styles.themes}>
          <View style={styles.themeTop}>
            <T type="row">Theme</T>
            <T color="muted">{THEME_CHOICES.find((t) => t.mode === mode)!.name}</T>
          </View>
          <View style={styles.swatches}>
            {THEME_CHOICES.map((t) => {
              const selected = t.mode === mode;
              return (
                <Press
                  key={t.mode}
                  onPress={() => setMode(t.mode)}
                  accessibilityLabel={`Theme ${t.name}${selected ? ", selected" : ""}`}
                  accessibilityState={{ selected }}
                  style={styles.swatchCell}
                >
                  <View style={[styles.ring, { borderColor: selected ? colors.text : "transparent" }]}>
                    <View
                      style={[
                        styles.swatch,
                        { borderWidth: selected ? 0 : 1, borderColor: colors.toggleOff },
                      ]}
                    >
                      <View style={[styles.flex, { backgroundColor: t.halves[0] }]} />
                      <View style={[styles.flex, { backgroundColor: t.halves[1] }]} />
                    </View>
                  </View>
                </Press>
              );
            })}
          </View>
          {iconFollowsTheme && (
            <View style={styles.appIconRow} accessible>
              <Image source={THEME_ICONS[themeId]} style={styles.appIcon} />
              <View style={styles.flex}>
                <T type="row">App icon</T>
                <T color="muted">Changes to match your theme</T>
              </View>
            </View>
          )}
        </Tile>

        <SectionTitle>Security</SectionTitle>
        <View style={styles.pair}>
          {valueTile(
            "strong",
            "Auto-lock",
            autoLockNow.label,
            autoLockNow.keepHours === Infinity
              ? "Only when you press Lock now"
              : autoLockNow.keepHours
                ? "Lock this long after unlocking"
                : "Lock after leaving the app",
            chooseAutoLock,
          )}
          {valueTile(
            "soft",
            "Require PIN every",
            pinEveryHours === Infinity ? "Never" : `${pinEveryHours} h`,
            pinEveryHours === Infinity ? "Biometric unlock always works" : "Then biometric unlock needs the PIN once",
            choosePinEvery,
          )}
        </View>
        <RowTile>
          <Row icon="key-round" title="Change PIN" onPress={() => router.push("/change-pin")} chevron />
          <Row icon="fingerprint" title="Biometric unlock" toggle={biometricOn} onPress={toggleBiometric} />
          <Row icon="eye-off" title="Hide in app switcher" toggle={hideInSwitcher} onPress={() => setHideInSwitcher(!hideInSwitcher)} />
          {autofillAvailable && (
            <Row
              icon="text-cursor-input"
              title="Autofill"
              sub="Fill logins in Chrome and other apps"
              label={`Autofill, ${autofillOn ? "On" : "Set up"}`}
              right={
                <T type="label" color={autofillOn ? "text" : "muted"}>
                  {autofillOn ? "On" : "Set up"}
                </T>
              }
              onPress={openAutofillSettings}
              chevron
            />
          )}
          {syncAvailable && (
            <Row
              icon="refresh-cw"
              title="Browser sync"
              sub="Keep logins in step with Chrome or Brave on the same Wi-Fi"
              onPress={() => router.push("/browser-sync")}
              chevron
            />
          )}
          {autofillAvailable && (
            <Row
              icon="pencil"
              title="Review before saving"
              sub="Off: saves right after you unlock. On: shows the form first"
              toggle={reviewBeforeSaving}
              onPress={() => setReviewBeforeSaving(!reviewBeforeSaving)}
            />
          )}
          <Row
            icon="shield"
            title="Breach alerts"
            sub="Warn about passwords found in breaches"
            toggle={breachAlerts}
            onPress={toggleBreachAlerts}
          />
        </RowTile>

        <SectionTitle>Data</SectionTitle>
        <RowTile>
          <Row icon="list" title="Manage platforms" onPress={() => router.push("/manage-platforms")} chevron />
          <Row icon="key-round" title="Backup code" sub="See it again, or use the one from your browser" onPress={handleBackupCode} chevron />
          <Row icon="download" title="Restore or import" sub="From a backup, a browser or another password manager" onPress={handleImport} chevron />
          <Row icon="copy-minus" title="Remove duplicates" onPress={handleRemoveDuplicates} chevron />
          <Row icon="file-text" title="Export plain file" sub="Readable by anyone. Not a safe backup" onPress={handleExport} chevron />
          <Row icon="shield-check" title="Password health" onPress={() => router.push("/health")} chevron />
          <Row
            icon="rotate-cw"
            title={isCheckingUpdate ? "Checking..." : "Check for updates"}
            onPress={isCheckingUpdate ? undefined : handleCheckForUpdates}
            right={isCheckingUpdate ? <ActivityIndicator size="small" color={colors.text} /> : undefined}
            chevron={!isCheckingUpdate}
          />
        </RowTile>

        <RowTile>
          <Row icon="trash-2" title="Erase vault" color="danger" onPress={handleDeleteAllData} chevron />
        </RowTile>

        <T type="caption" color="muted" style={styles.footer}>
          Everything stays on this device
        </T>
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
                { label: "Cancel", kind: "chip", onPress: () => setShownCode(null) },
              ]
            : [
                { label: "Done", onPress: () => setShownCode(null) },
                {
                  label: "Use a code I already have",
                  kind: "chip",
                  onPress: () => {
                    setShownCode(null);
                    setCodeError("");
                    setCodePrompt({ restore: null });
                  },
                },
                {
                  label: "Make a new code",
                  kind: "chip",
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
  container: { flex: 1 },
  flex: { flex: 1 },
  content: { paddingHorizontal: PAGE, paddingTop: 4, gap: GAP },
  backup: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12, paddingVertical: 18 },
  backupText: { flexGrow: 1, flexShrink: 1, flexBasis: 170, gap: 4 },
  backupTitle: { fontSize: 24, lineHeight: 30 },
  themes: { gap: 12 },
  appIconRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  appIcon: { width: 48, height: 48, borderRadius: 12 },
  themeTop: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 },
  swatches: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -6 },
  swatchCell: { width: `${100 / 7}%`, height: 52, alignItems: "center", justifyContent: "center" },
  // 3 of ring and 3 of gap around the 40 swatch; a narrow phone clips neither.
  ring: { width: 52, height: 52, borderRadius: RADIUS.swatch + 6, borderWidth: 3, padding: 3, transform: [{ scale: 0.88 }] },
  swatch: { flex: 1, flexDirection: "row", borderRadius: RADIUS.swatch, overflow: "hidden" },
  pair: { flexDirection: "row", flexWrap: "wrap", gap: GAP },
  half: { flexGrow: 1, flexBasis: "45%" },
  full: { width: "100%" },
  valueTile: { justifyContent: "space-between", gap: 14, minHeight: 150 },
  footer: { textAlign: "center", marginTop: 6 },
});
