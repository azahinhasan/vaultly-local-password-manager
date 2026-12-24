import { AppDialog, AppDialogOption, DialogShell } from "@/components/AppDialog";
import { Avatar, Button, Chip, Field, Icon, IconButton, Press, ScreenHeader, T } from "@/components/Bento";
import { ColorSwatchPicker } from "@/components/ColorSwatchPicker";
import {
  CATEGORIES,
  MAX_PLATFORM_NAME_LENGTH,
  OTHER_CATEGORY,
} from "@/constants/platforms";
import { GAP, PAGE, RADIUS } from "@/constants/theme";
import { useAuth } from "@/context/AuthContext";
import { usePlatforms } from "@/context/PlatformsContext";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { loadEncryptedVault } from "@/utils/vault-storage";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

interface FormState {
  mode: "add" | "edit";
  originalName?: string;
  name: string;
  color?: string;
  category: string;
}

export default function ManagePlatformsScreen() {
  const { vaultKey } = useAuth();
  const { platforms, addPlatform, updatePlatform, removePlatform } =
    usePlatforms();
  const router = useRouter();
  const colors = useThemeColors();
  const { height } = useWindowDimensions();

  const [form, setForm] = useState<FormState | null>(null);
  const [formError, setFormError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [dialog, setDialog] = useState<{
    title: string;
    message?: string;
    options: AppDialogOption[];
  } | null>(null);
  const closeDialog = () => setDialog(null);

  if (!vaultKey) {
    return <Redirect href="/" />;
  }

  const openAddForm = () => {
    setFormError("");
    setForm({ mode: "add", name: "", category: OTHER_CATEGORY });
  };

  const openEditForm = (name: string, category: string, color?: string) => {
    setFormError("");
    setForm({ mode: "edit", originalName: name, name, category, color });
  };

  const closeForm = () => {
    setForm(null);
    setFormError("");
  };

  const handleSaveForm = async () => {
    if (!form) {
      return;
    }

    setFormError("");
    setIsSaving(true);
    const result =
      form.mode === "add"
        ? await addPlatform(form.name, form.category, form.color)
        : await updatePlatform(form.originalName!, form.name, form.category, form.color);
    setIsSaving(false);

    if (result.success) {
      closeForm();
    } else {
      setFormError(result.error ?? "Failed to save.");
    }
  };

  const confirmDeletePlatform = async (name: string) => {
    await removePlatform(name);
    closeForm();
  };

  const handleDeleteRequest = async () => {
    if (!form || form.mode !== "edit" || !form.originalName) {
      return;
    }
    const name = form.originalName;

    const entries = await loadEncryptedVault(vaultKey);
    const usageCount = entries.filter((entry) => entry.platform === name).length;

    setDialog({
      title: "Delete platform?",
      message:
        usageCount > 0
          ? `${usageCount} ${usageCount === 1 ? "entry uses" : "entries use"} "${name}". Deleting it won't delete those entries — they'll just fall back to a default color and show under "Other".`
          : `Delete "${name}"? This can't be undone.`,
      options: [
        {
          label: "Delete",
          destructive: true,
          onPress: () => confirmDeletePlatform(name),
        },
        { label: "Cancel" },
      ],
    });
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]}>
      <ScreenHeader
        title="Platforms"
        onBack={() => router.back()}
        right={<IconButton icon="plus" label="Add platform" onPress={openAddForm} size={26} />}
      />

      <FlatList
        data={platforms}
        keyExtractor={(p) => p.name}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        renderItem={({ item }) => (
          <Press
            onPress={() => openEditForm(item.name, item.category, item.color)}
            accessibilityLabel={`${item.name}, ${item.category}`}
            style={[styles.row, { backgroundColor: colors.surface }]}
          >
            <Avatar name={item.name} color={item.color} size={40} />
            <T type="row" style={styles.flex} numberOfLines={1}>
              {item.name}
            </T>
            <T type="caption" color="muted">
              {item.category}
            </T>
            <Icon name="chevron-right" size={20} />
          </Press>
        )}
      />

      <DialogShell visible={form !== null} onDismiss={closeForm}>
        <ScrollView
          style={{ flexGrow: 0, maxHeight: height * 0.75 }}
          contentContainerStyle={styles.form}
          keyboardShouldPersistTaps="handled"
        >
          <T type="section" accessibilityRole="header">
            {form?.mode === "add" ? "Add Platform" : "Edit Platform"}
          </T>
          <Field
            onTile
            value={form?.name ?? ""}
            onChangeText={(name) => setForm((prev) => (prev ? { ...prev, name } : prev))}
            placeholder="Platform name"
            accessibilityLabel="Platform name"
            maxLength={MAX_PLATFORM_NAME_LENGTH}
            autoFocus
            error={formError}
          />
          <View style={styles.categories}>
            {CATEGORIES.map((c) => (
              <Chip
                key={c}
                onTile
                label={c}
                selected={form?.category === c}
                onPress={() => setForm((prev) => (prev ? { ...prev, category: c } : prev))}
              />
            ))}
          </View>
          <ColorSwatchPicker value={form?.color} onChange={(color) => setForm((prev) => (prev ? { ...prev, color } : prev))} />
          <Button label={isSaving ? "Saving..." : "Save"} onPress={handleSaveForm} disabled={isSaving} />
          {form?.mode === "edit" && <Button label="Delete" kind="danger" onPress={handleDeleteRequest} />}
          <Button label="Cancel" kind="plain" onPress={closeForm} />
        </ScrollView>
      </DialogShell>

      <AppDialog
        visible={dialog !== null}
        title={dialog?.title ?? ""}
        message={dialog?.message}
        options={dialog?.options ?? []}
        onDismiss={closeDialog}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  list: { paddingHorizontal: PAGE, paddingTop: 4, paddingBottom: 24, gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: RADIUS.tile },
  form: { padding: 20, gap: GAP + 2 },
  categories: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
