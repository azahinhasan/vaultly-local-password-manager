import { Avatar, Chip, Icon, Press, Sheet, T } from "@/components/Bento";
import { ScrollView, StyleSheet, View } from "react-native";

export interface PlatformFilter {
  category: string | null;
  platform: string | null;
}

/** Narrows the Home list to one category or one platform; lists only those in use. */
export function FilterSheet({
  visible,
  onClose,
  categories,
  platforms,
  value,
  onChange,
}: {
  visible: boolean;
  onClose: () => void;
  categories: string[];
  platforms: { name: string; color?: string; count: number }[];
  value: PlatformFilter;
  onChange: (next: PlatformFilter) => void;
}) {
  const pick = (next: PlatformFilter) => {
    onChange(next);
    onClose();
  };
  return (
    <Sheet visible={visible} title="Platform" onClose={onClose}>
      <ScrollView contentContainerStyle={styles.content}>
        <T type="label" color="muted">
          Categories
        </T>
        <View style={styles.chips}>
          <Chip label="All" selected={!value.category && !value.platform} onPress={() => pick({ category: null, platform: null })} />
          {categories.map((c) => (
            <Chip key={c} label={c} selected={value.category === c} onPress={() => pick({ category: c, platform: null })} />
          ))}
        </View>
        <T type="label" color="muted" style={styles.second}>
          Platforms
        </T>
        <View>
          {platforms.map((p) => {
            const selected = value.platform === p.name;
            return (
              <Press
                key={p.name}
                onPress={() => pick({ category: null, platform: p.name })}
                accessibilityState={{ selected }}
                accessibilityLabel={`${p.name}, ${p.count}`}
                style={styles.row}
              >
                <Avatar name={p.name} color={p.color} size={36} />
                <T type="row" style={styles.flex} numberOfLines={1}>
                  {p.name}
                </T>
                {selected ? (
                  <Icon name="check" />
                ) : (
                  <T type="caption" color="muted">
                    {p.count}
                  </T>
                )}
              </Press>
            );
          })}
        </View>
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { gap: 10, paddingBottom: 24 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  second: { marginTop: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingVertical: 6, borderRadius: 14 },
});
