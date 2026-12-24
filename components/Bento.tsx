import { ICON_GLYPHS, type IconName } from "@/constants/icons";
import { ON_PLATFORM_COLOR } from "@/constants/platforms";
import { BACKDROP, FONTS, GAP, OFF_KNOB, PAGE, RADIUS, TYPE, type ThemeTokens } from "@/constants/theme";
import { useThemeColors } from "@/hooks/use-theme-colors";
import { forwardRef, ReactNode, useCallback, useImperativeHandle, useRef, useState } from "react";
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  PressableProps,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TextProps,
  View,
  ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useScrollToFocused } from "./KeyboardScroll";

export type { IconName };
type Role = keyof ThemeTokens;

/** Tile colours: background, text, and secondary text. */
export type Tone = "surface" | "accent" | "strong" | "soft";
const TONES: Record<Tone, { bg: Role; fg: Role; sub: Role }> = {
  surface: { bg: "surface", fg: "text", sub: "muted" },
  accent: { bg: "accent", fg: "onAccent", sub: "onAccent" },
  strong: { bg: "strong", fg: "onStrong", sub: "onStrong" },
  soft: { bg: "soft", fg: "onSoft", sub: "onSoft" },
};
export const toneRoles = (tone: Tone) => TONES[tone];

/** Text in one of the design's styles and colour roles. */
export function T({ type = "body", color = "text", style, ...props }: TextProps & { type?: keyof typeof TYPE; color?: Role }) {
  const colors = useThemeColors();
  return <Text {...props} style={[TYPE[type], { color: colors[color] }, style]} />;
}

/** Decorative: name the button or row around it instead. */
export function Icon({ name, size = 22, color = "text" }: { name: IconName; size?: number; color?: Role }) {
  const colors = useThemeColors();
  return (
    <Text
      allowFontScaling={false}
      accessible={false}
      aria-hidden
      importantForAccessibility="no"
      style={{
        fontFamily: FONTS.icons,
        fontSize: size,
        lineHeight: size,
        width: size,
        height: size,
        includeFontPadding: false,
        color: colors[color],
      }}
    >
      {String.fromCharCode(ICON_GLYPHS[name])}
    </Text>
  );
}

/** Pressable with the design's pressed look: 12% of the text colour on top. */
export function Press({
  fg = "text",
  style,
  children,
  ...props
}: Omit<PressableProps, "style" | "children"> & { fg?: Role; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const colors = useThemeColors();
  return (
    <Pressable accessibilityRole="button" {...props} style={[styles.clip, style, props.disabled && styles.disabled]}>
      {({ pressed }) => (
        <>
          {children}
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: colors[fg], opacity: pressed ? 0.12 : 0 }]}
          />
        </>
      )}
    </Pressable>
  );
}

export function Tile({
  tone = "surface",
  onPress,
  label,
  style,
  children,
}: {
  tone?: Tone;
  onPress?: () => void;
  label?: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const colors = useThemeColors();
  const look = [styles.tile, { backgroundColor: colors[TONES[tone].bg] }, style];
  if (!onPress) return <View style={look}>{children}</View>;
  return (
    <Press fg={TONES[tone].fg} onPress={onPress} accessibilityLabel={label} style={look}>
      {children}
    </Press>
  );
}

const BUTTONS = {
  /** The main button at the end of a form or dialog. */
  primary: ["primary", "onPrimary"],
  strong: ["strong", "onStrong"],
  accent: ["accent", "onAccent"],
  paper: ["paper", "onPaper"],
  chip: ["chip", "text"],
  /** Text only. */
  danger: [null, "danger"],
  plain: [null, "text"],
} as const;

export function Button({
  label,
  onPress,
  kind = "primary",
  icon,
  big,
  disabled,
  style,
}: {
  label: string;
  onPress: () => void;
  kind?: keyof typeof BUTTONS;
  icon?: IconName;
  /** Save at the end of a form: taller, rounder. */
  big?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useThemeColors();
  const [bg, fg] = BUTTONS[kind];
  return (
    <Press
      fg={fg}
      onPress={onPress}
      disabled={disabled}
      accessibilityState={{ disabled: !!disabled }}
      style={[styles.button, big && styles.big, bg && { backgroundColor: colors[bg] }, style]}
    >
      {icon && <Icon name={icon} size={18} color={fg} />}
      <T type="row" color={fg} style={styles.buttonText}>
        {label}
      </T>
    </Press>
  );
}

/** 48 by 48 touch area, no background. */
export function IconButton({
  icon,
  label,
  onPress,
  color = "text",
  size = 22,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  color?: Role;
  size?: number;
}) {
  return (
    <Press fg={color} onPress={onPress} accessibilityLabel={label} style={styles.iconButton}>
      <Icon name={icon} size={size} color={color} />
    </Press>
  );
}

/** Back button, title, and optional buttons on the right. */
export function ScreenHeader({ title, onBack, right }: { title: string; onBack: () => void; right?: ReactNode }) {
  return (
    <View style={styles.header}>
      <IconButton icon="chevron-left" label="Back" onPress={onBack} size={24} />
      <T type="title" style={styles.flex} accessibilityRole="header">
        {title}
      </T>
      {right}
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  icon,
  onTile,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  icon?: IconName;
  /** Placed on a surface tile instead of the page. */
  onTile?: boolean;
}) {
  const colors = useThemeColors();
  const fg = selected ? "bg" : "text";
  return (
    <Press
      fg={fg}
      onPress={onPress}
      accessibilityState={{ selected }}
      hitSlop={{ top: 2, bottom: 2 }}
      style={[styles.chip, { backgroundColor: selected ? colors.text : onTile ? colors.chip : colors.surface }]}
    >
      <T type="label" color={fg}>
        {label}
      </T>
      {icon && <Icon name={icon} size={18} color={fg} />}
    </Press>
  );
}

export type FieldProps = TextInputProps & {
  /** Above the text; also the accessible name. */
  label?: string;
  /** Right of the label, e.g. "Optional". */
  hint?: string;
  tone?: "surface" | "strong";
  /** On a surface tile or dialog, so it needs its own background. */
  onTile?: boolean;
  invalid?: boolean;
  /** Under the field, in the danger colour. */
  error?: string;
  /** Beside the typed text. */
  left?: ReactNode;
  right?: ReactNode;
  /** Beside the label, instead of the hint. */
  corner?: ReactNode;
  /** Inside the tile, below the text. */
  footer?: ReactNode;
  compact?: boolean;
  containerStyle?: StyleProp<ViewStyle>;
};

/** An input as its own tile. Tapping anywhere on it starts typing. */
export const Field = forwardRef<TextInput, FieldProps>(function Field(
  { label, hint, tone = "surface", onTile, invalid, error, left, right, corner, footer, compact, containerStyle, style, onFocus, onBlur, ...props },
  ref,
) {
  const colors = useThemeColors();
  const input = useRef<TextInput>(null);
  useImperativeHandle(ref, () => input.current!);
  const [focused, setFocused] = useState(false);
  const scrollToFocused = useScrollToFocused();
  const { bg, fg, sub } = TONES[tone];
  const ring = invalid || error ? colors.danger : focused ? colors[fg] : "transparent";

  return (
    <View style={containerStyle}>
      <Pressable
        accessible={false}
        onPress={() => input.current?.focus()}
        style={[
          styles.field,
          (compact || !label) && styles.fieldCompact,
          { backgroundColor: onTile ? colors.chip : colors[bg], borderColor: ring },
        ]}
      >
        {!!label && (
          <View style={styles.fieldTop}>
            <T type="label" color={fg} style={styles.fieldLabel}>
              {label}
            </T>
            {corner ?? (hint ? <T type="caption" color={sub}>{hint}</T> : null)}
          </View>
        )}
        <View style={styles.fieldRow}>
          {left}
          <TextInput
            ref={input}
            accessibilityLabel={label}
            placeholderTextColor={colors[sub]}
            selectionColor={colors.accent}
            {...props}
            onFocus={(e) => {
              setFocused(true);
              scrollToFocused?.();
              onFocus?.(e);
            }}
            onBlur={(e) => {
              setFocused(false);
              onBlur?.(e);
            }}
            style={[styles.input, { color: colors[fg] }, style]}
          />
          {right}
        </View>
        {footer}
      </Pressable>
      {!!error && (
        <T type="caption" color="danger" style={styles.fieldError} accessibilityRole="alert">
          {error}
        </T>
      )}
    </View>
  );
});

/** Search box with a clear button. */
export function SearchField(props: { value: string; onChangeText: (v: string) => void; placeholder: string; label: string }) {
  return (
    <Field
      value={props.value}
      onChangeText={props.onChangeText}
      placeholder={props.placeholder}
      accessibilityLabel={props.label}
      autoCapitalize="none"
      autoCorrect={false}
      returnKeyType="search"
      left={<Icon name="search" />}
      right={props.value ? <IconButton icon="x" label="Clear search" onPress={() => props.onChangeText("")} size={20} /> : undefined}
    />
  );
}

/** Only the picture of a switch; the row around it is what's tapped. */
function ToggleLook({ value }: { value: boolean }) {
  const colors = useThemeColors();
  return (
    <View style={[styles.toggle, { backgroundColor: value ? colors.accent : colors.toggleOff, alignItems: value ? "flex-end" : "flex-start" }]}>
      <View style={[styles.knob, { backgroundColor: value ? colors.onAccent : OFF_KNOB }]} />
    </View>
  );
}

/** A row inside a tile. With `toggle` the whole row is the switch. */
export function Row({
  icon,
  title,
  sub,
  onPress,
  toggle,
  right,
  color = "text",
  subColor,
  chevron,
  label,
}: {
  icon?: IconName;
  title: string;
  sub?: string;
  onPress?: () => void;
  toggle?: boolean;
  right?: ReactNode;
  color?: Role;
  subColor?: Role;
  chevron?: boolean;
  /** Accessible name, if the title alone isn't enough. */
  label?: string;
}) {
  const body = (
    <>
      {icon && <Icon name={icon} color={color} />}
      <View style={styles.flex}>
        <T type="row" color={color}>
          {title}
        </T>
        {!!sub && (
          <T type="caption" color={subColor ?? (color === "text" ? "muted" : color)}>
            {sub}
          </T>
        )}
      </View>
      {right}
      {toggle !== undefined && <ToggleLook value={toggle} />}
      {chevron && <Icon name="chevron-right" size={20} color={color} />}
    </>
  );
  if (!onPress) return <View style={styles.row}>{body}</View>;
  return (
    <Press
      fg={color}
      onPress={onPress}
      accessibilityRole={toggle === undefined ? "button" : "switch"}
      accessibilityState={toggle === undefined ? undefined : { checked: toggle }}
      accessibilityLabel={label ?? title}
      accessibilityHint={sub}
      style={styles.row}
    >
      {body}
    </Press>
  );
}

/** A surface tile holding rows, which reach its edges when pressed. */
export function RowTile({ children }: { children: ReactNode }) {
  return <Tile style={styles.rowTile}>{children}</Tile>;
}

export function SectionTitle({ children }: { children: string }) {
  return (
    <T type="section" style={styles.section} accessibilityRole="header">
      {children}
    </T>
  );
}

/** First letter of a name, or an icon. `color` is one the user picked for the platform. */
export function Avatar({
  name,
  icon,
  color,
  size = 44,
  tone = "soft",
}: {
  name: string;
  icon?: IconName;
  color?: string;
  size?: number;
  tone?: "soft" | "strong";
}) {
  const colors = useThemeColors();
  const { bg, fg } = TONES[tone];
  return (
    <View
      style={[styles.avatar, { width: size, height: size, borderRadius: size * 0.32, backgroundColor: color ?? colors[bg] }]}
      importantForAccessibility="no-hide-descendants"
    >
      {icon ? (
        <Icon name={icon} size={size * 0.5} color={fg} />
      ) : (
        <Text
          allowFontScaling={false}
          style={{ fontFamily: FONTS.bold, fontSize: size * 0.43, color: color ? ON_PLATFORM_COLOR : colors[fg] }}
        >
          {name.trim().charAt(0).toUpperCase() || "?"}
        </Text>
      )}
    </View>
  );
}

/** Soft tile for "nothing here", with what to do next. */
export function EmptyTile({ icon, title, body, children }: { icon: IconName; title: string; body: string; children?: ReactNode }) {
  return (
    <Tile tone="soft" style={styles.empty}>
      <Icon name={icon} size={28} color="onSoft" />
      <T type="card" color="onSoft">
        {title}
      </T>
      <T color="onSoft">{body}</T>
      {children}
    </Tile>
  );
}

/** Panel that slides up from the bottom. */
export function Sheet({
  visible,
  title,
  onClose,
  children,
  tall,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  tall?: boolean;
}) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" />
        <View
          style={[styles.sheet, tall ? styles.sheetTall : styles.sheetShort, { backgroundColor: colors.bg, paddingBottom: insets.bottom }]}
        >
          <View style={styles.sheetHeader}>
            <T type="section" style={styles.flex} accessibilityRole="header">
              {title}
            </T>
            <IconButton icon="x" label="Close" onPress={onClose} />
          </View>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** `const [snackbar, show] = useSnackbar()`, then render `{snackbar}` once. */
export function useSnackbar(bottom = 100): [ReactNode, (message: string) => void] {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const [message, setMessage] = useState("");
  const opacity = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const show = useCallback(
    (text: string) => {
      setMessage(text);
      clearTimeout(timer.current);
      const fade = (toValue: number) => Animated.timing(opacity, { toValue, duration: 150, useNativeDriver: true }).start();
      fade(1);
      timer.current = setTimeout(() => fade(0), 2500);
    },
    [opacity],
  );

  const element = (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[styles.snackbar, { opacity, bottom: bottom + insets.bottom, backgroundColor: colors.text }]}
    >
      <T type="label" color="bg" style={styles.center}>
        {message}
      </T>
    </Animated.View>
  );
  return [element, show];
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: "center" },
  clip: { overflow: "hidden" },
  disabled: { opacity: 0.45 },
  tile: { borderRadius: RADIUS.tile, padding: PAGE, overflow: "hidden" },
  button: {
    minHeight: 48,
    borderRadius: RADIUS.button,
    paddingHorizontal: 18,
    paddingVertical: 10,
    flexDirection: "row",
    gap: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  big: { minHeight: 60, borderRadius: RADIUS.primary },
  buttonText: { textAlign: "center", flexShrink: 1 },
  iconButton: { width: 48, height: 48, borderRadius: RADIUS.nav, alignItems: "center", justifyContent: "center" },
  header: { flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 4, paddingRight: PAGE, paddingTop: 12, paddingBottom: 8 },
  chip: {
    minHeight: 44,
    borderRadius: RADIUS.button,
    paddingHorizontal: 14,
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  field: { borderRadius: RADIUS.tile, borderWidth: 2, paddingHorizontal: PAGE - 2, paddingTop: 12, paddingBottom: 6 },
  fieldCompact: { borderRadius: RADIUS.search, paddingTop: 0, paddingBottom: 0 },
  fieldLabel: { flexGrow: 1, flexShrink: 1 },
  fieldTop: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  fieldRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 50 },
  // No lineHeight: on Android it clips descenders inside a TextInput.
  input: { flex: 1, fontFamily: FONTS.regular, fontSize: 17, paddingVertical: 10, paddingHorizontal: 0 },
  fieldError: { marginTop: 6, marginHorizontal: PAGE },
  toggle: { width: 48, height: 28, borderRadius: 14, padding: 4, justifyContent: "center" },
  knob: { width: 20, height: 20, borderRadius: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 56, paddingHorizontal: PAGE, paddingVertical: 10 },
  rowTile: { padding: 0, paddingVertical: 6 },
  section: { marginTop: 8, marginLeft: 4 },
  avatar: { alignItems: "center", justifyContent: "center" },
  empty: { gap: GAP, paddingVertical: 24 },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: BACKDROP },
  sheet: { marginTop: "auto", borderTopLeftRadius: RADIUS.tile, borderTopRightRadius: RADIUS.tile, paddingHorizontal: PAGE, paddingTop: 8 },
  sheetTall: { height: "80%" },
  sheetShort: { maxHeight: "80%" },
  sheetHeader: { flexDirection: "row", alignItems: "center", marginBottom: 6 },
  snackbar: { position: "absolute", left: PAGE, right: PAGE, borderRadius: RADIUS.search, paddingVertical: 14, paddingHorizontal: PAGE },
});
