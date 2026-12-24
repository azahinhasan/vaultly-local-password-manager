import { COLOR_PALETTE } from "@/constants/platforms";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { Icon } from "./Bento";
import { Pressable, StyleSheet, View } from "react-native";

interface ColorSwatchPickerProps {
  value?: string;
  onChange: (color: string | undefined) => void;
}

export function ColorSwatchPicker({ value, onChange }: ColorSwatchPickerProps) {
  const colors = useThemeColors();

  return (
    <View style={styles.row}>
      {COLOR_PALETTE.map((swatch, i) => {
        const isSelected = value === swatch;
        return (
          <Pressable
            key={swatch}
            onPress={() => onChange(isSelected ? undefined : swatch)}
            accessibilityRole="button"
            accessibilityLabel={`Color ${i + 1}`}
            accessibilityState={{ selected: isSelected }}
            hitSlop={5}
            style={[
              styles.swatch,
              { backgroundColor: swatch, borderColor: isSelected ? colors.text : "transparent" },
            ]}
          >
            {isSelected && (
              <Icon name="check" size={20} color="paper" />
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  swatch: {
    width: 40,
    height: 40,
    borderRadius: 13,
    borderWidth: 3,
    alignItems: "center",
    justifyContent: "center",
  },
});
