import { Avatar, Icon, Press, SearchField, Sheet, T } from "@/components/Bento";
import {
  MAX_PLATFORM_NAME_LENGTH,
  OTHER_CATEGORY,
  PlatformEntry,
} from "@/constants/platforms";
import { usePlatforms } from "@/context/PlatformsContext";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { groupByCategory } from "@/utils/vault-filter";
import { useEffect, useMemo, useState } from "react";
import { FlatList, SectionList, StyleSheet, View } from "react-native";

interface PlatformSheetProps {
  visible: boolean;
  selected: string;
  onSelect: (name: string) => void;
  onClose: () => void;
}

export function PlatformSheet({
  visible,
  selected,
  onSelect,
  onClose,
}: PlatformSheetProps) {
  const colors = useThemeColors();
  const { platforms, addPlatform } = usePlatforms();
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!visible) {
      setQuery("");
      setError("");
    }
  }, [visible]);

  const q = query.trim();
  const sections = useMemo(() => groupByCategory(platforms), [platforms]);
  const matches = useMemo(
    () =>
      q
        ? platforms
            .filter((p) => p.name.toLowerCase().includes(q.toLowerCase()))
            .sort((a, b) => a.name.localeCompare(b.name))
        : [],
    [platforms, q],
  );
  const exact = platforms.some((p) => p.name.toLowerCase() === q.toLowerCase());

  const createCustom = async () => {
    const result = await addPlatform(q, OTHER_CATEGORY);
    if (result.success) {
      onSelect(q);
    } else {
      setError(result.error ?? "Could not add platform.");
    }
  };

  const row = (p: PlatformEntry, showCategory: boolean) => (
    <Press
      onPress={() => onSelect(p.name)}
      accessibilityState={{ selected: p.name === selected }}
      style={styles.row}
    >
      <Avatar name={p.name} color={p.color} size={36} />
      <T type="row" style={styles.fill} numberOfLines={1}>
        {p.name}
      </T>
      {showCategory && (
        <T type="caption" color="muted">
          {p.category}
        </T>
      )}
      {p.name === selected && <Icon name="check" />}
    </Press>
  );

  const createRow =
    q && !exact ? (
      <View>
        <Press onPress={createCustom} style={styles.row}>
          <Avatar name={q} icon="plus" size={36} />
          <T type="row" style={styles.fill}>
            Use &quot;{q}&quot; as a new platform
          </T>
        </Press>
        {q.length > MAX_PLATFORM_NAME_LENGTH && !error && (
          <T type="caption" color="danger" style={styles.error}>
            Platform name must be {MAX_PLATFORM_NAME_LENGTH} characters or fewer.
          </T>
        )}
        {!!error && (
          <T type="caption" color="danger" style={styles.error}>
            {error}
          </T>
        )}
      </View>
    ) : null;

  return (
    <Sheet visible={visible} title="Choose platform" onClose={onClose} tall>
      <SearchField
        value={query}
        onChangeText={(t) => {
          setQuery(t);
          setError("");
        }}
        placeholder="Search or type a new one"
        label="Search platforms"
      />
      {q ? (
        <FlatList
          data={matches}
          keyExtractor={(p) => p.name}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => row(item, true)}
          ListFooterComponent={createRow}
          contentContainerStyle={styles.listContent}
        />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(p) => p.name}
          keyboardShouldPersistTaps="handled"
          stickySectionHeadersEnabled
          renderItem={({ item }) => row(item, false)}
          renderSectionHeader={({ section }) => (
            <View style={[styles.sectionHeader, { backgroundColor: colors.bg }]}>
              <T type="label" color="muted">
                {section.title}
              </T>
              <T type="caption" color="muted">
                {section.data.length}
              </T>
            </View>
          )}
          contentContainerStyle={styles.listContent}
        />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  listContent: { paddingTop: 6, paddingBottom: 32 },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingVertical: 6, borderRadius: 14 },
  error: { marginLeft: 48 },
});
