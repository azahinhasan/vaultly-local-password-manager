/** Colour roles. An on* role is only used on its matching background. */
export interface ThemeTokens {
  /** Page background. Also status bar and system navigation bar. */
  bg: string;
  /** Main text and icons on bg, surface and chip. Also the background of a selected filter, with bg as its text. */
  text: string;
  /** Secondary text on bg and surface. */
  muted: string;
  /** Standard tile: lists, inputs, search, toggles. */
  surface: string;
  /** Every second login card on Home, the main tile on other screens, the Add button, on toggles, Generate. */
  accent: string;
  /** Text and icons on accent. Also the knob of an on toggle. */
  onAccent: string;
  /** Secondary tile, letter avatars. */
  soft: string;
  /** Text and icons on soft. */
  onSoft: string;
  /** Strong tile: codes, password, auto-lock, bottom bar, avatar and just-copied button on accent cards, dark buttons on accent or soft. */
  strong: string;
  /** Text and icons on strong. */
  onStrong: string;
  /** Active bottom-bar icon and progress fill, on strong. */
  strongHighlight: string;
  /** Active bottom-bar pill and progress track, on strong. */
  strongTrack: string;
  /** Save button at the end of a form. */
  primary: string;
  /** Text on primary. */
  onPrimary: string;
  /** Copy buttons on accent cards, light second button on accent or soft. */
  paper: string;
  /** Text on paper. */
  onPaper: string;
  /** Copy buttons on surface cards, small buttons in the extension. */
  chip: string;
  /** Track of an off toggle, theme swatch outline. */
  toggleOff: string;
  /** Text and icon of delete and erase actions, on bg or surface. */
  danger: string;
}

export type ThemeId =
  | "tangerine"
  | "sunset"
  | "coral-reef"
  | "butter"
  | "ocean"
  | "matcha"
  | "grape"
  | "midnight-orange"
  | "navy-night"
  | "plum-dusk"
  | "amoled-orange"
  | "amoled-mint"
  | "amoled-mono";
export type ThemeMode = "system" | ThemeId;

export interface Theme {
  id: ThemeId;
  name: string;
  dark: boolean;
  colors: ThemeTokens;
}

/** In picker order. */
export const THEMES: Theme[] = [
  {
    id: "tangerine",
    name: "Tangerine",
    dark: false,
    colors: {
      bg: "#FFEBD9",
      text: "#33130A",
      muted: "#7A4B38",
      surface: "#FFFFFF",
      accent: "#D9651F",
      onAccent: "#33130A",
      soft: "#FFCDA3",
      onSoft: "#33130A",
      strong: "#33130A",
      onStrong: "#FFFFFF",
      strongHighlight: "#FFB27F",
      strongTrack: "#6B3E2E",
      primary: "#33130A",
      onPrimary: "#FFFFFF",
      paper: "#FFFFFF",
      onPaper: "#33130A",
      chip: "#FFEBD9",
      toggleOff: "#A67F6C",
      danger: "#A3260B",
    },
  },
  {
    id: "sunset",
    name: "Sunset",
    dark: false,
    colors: {
      bg: "#FFF0E2",
      text: "#3B1038",
      muted: "#734A6C",
      surface: "#FFFFFF",
      accent: "#FF8138",
      onAccent: "#3B1038",
      soft: "#FFB6CB",
      onSoft: "#3B1038",
      strong: "#3B1038",
      onStrong: "#FFFFFF",
      strongHighlight: "#FFA36E",
      strongTrack: "#6F3D6A",
      primary: "#3B1038",
      onPrimary: "#FFFFFF",
      paper: "#FFFFFF",
      onPaper: "#3B1038",
      chip: "#FFF0E2",
      toggleOff: "#A0789B",
      danger: "#A3260B",
    },
  },
  {
    id: "coral-reef",
    name: "Coral reef",
    dark: false,
    colors: {
      bg: "#E2F1EE",
      text: "#0B3A3F",
      muted: "#3F6669",
      surface: "#FFFFFF",
      accent: "#FF8A70",
      onAccent: "#0B3A3F",
      soft: "#A8DCD2",
      onSoft: "#0B3A3F",
      strong: "#0B3A3F",
      onStrong: "#FFFFFF",
      strongHighlight: "#FFA48F",
      strongTrack: "#33686D",
      primary: "#0B3A3F",
      onPrimary: "#FFFFFF",
      paper: "#FFFFFF",
      onPaper: "#0B3A3F",
      chip: "#E2F1EE",
      toggleOff: "#6D9294",
      danger: "#A3260B",
    },
  },
  {
    id: "butter",
    name: "Butter",
    dark: false,
    colors: {
      bg: "#FFF5D2",
      text: "#17265E",
      muted: "#4C5887",
      surface: "#FFFFFF",
      accent: "#FFC72E",
      onAccent: "#17265E",
      soft: "#C3D2FF",
      onSoft: "#17265E",
      strong: "#17265E",
      onStrong: "#FFFFFF",
      strongHighlight: "#FFD25A",
      strongTrack: "#445394",
      primary: "#17265E",
      onPrimary: "#FFFFFF",
      paper: "#FFFFFF",
      onPaper: "#17265E",
      chip: "#FFF5D2",
      toggleOff: "#7E89B3",
      danger: "#A3260B",
    },
  },
  {
    id: "ocean",
    name: "Ocean",
    dark: false,
    colors: {
      bg: "#E4EEFB",
      text: "#0A2147",
      muted: "#465F85",
      surface: "#FFFFFF",
      accent: "#5AA5FF",
      onAccent: "#0A2147",
      soft: "#B9D7FF",
      onSoft: "#0A2147",
      strong: "#0A2147",
      onStrong: "#FFFFFF",
      strongHighlight: "#8DC0FF",
      strongTrack: "#36538A",
      primary: "#0A2147",
      onPrimary: "#FFFFFF",
      paper: "#FFFFFF",
      onPaper: "#0A2147",
      chip: "#E4EEFB",
      toggleOff: "#738BB0",
      danger: "#A3260B",
    },
  },
  {
    id: "matcha",
    name: "Matcha",
    dark: false,
    colors: {
      bg: "#F1F2DF",
      text: "#18301D",
      muted: "#4E6449",
      surface: "#FFFFFF",
      accent: "#8EC25F",
      onAccent: "#18301D",
      soft: "#D3E4B0",
      onSoft: "#18301D",
      strong: "#18301D",
      onStrong: "#FFFFFF",
      strongHighlight: "#ACD985",
      strongTrack: "#3F6146",
      primary: "#18301D",
      onPrimary: "#FFFFFF",
      paper: "#FFFFFF",
      onPaper: "#18301D",
      chip: "#F1F2DF",
      toggleOff: "#7C9175",
      danger: "#A3260B",
    },
  },
  {
    id: "grape",
    name: "Grape",
    dark: false,
    colors: {
      bg: "#F0E9FC",
      text: "#27124D",
      muted: "#614B88",
      surface: "#FFFFFF",
      accent: "#AE88F8",
      onAccent: "#27124D",
      soft: "#DAC8FF",
      onSoft: "#27124D",
      strong: "#27124D",
      onStrong: "#FFFFFF",
      strongHighlight: "#C6A9FF",
      strongTrack: "#553B8A",
      primary: "#27124D",
      onPrimary: "#FFFFFF",
      paper: "#FFFFFF",
      onPaper: "#27124D",
      chip: "#F0E9FC",
      toggleOff: "#8D79B0",
      danger: "#A3260B",
    },
  },
  {
    id: "midnight-orange",
    name: "Midnight orange",
    dark: true,
    colors: {
      bg: "#150B06",
      text: "#FFF1E6",
      muted: "#D1AD98",
      surface: "#2A1810",
      accent: "#FF7A2E",
      onAccent: "#2A1006",
      soft: "#FFCDA3",
      onSoft: "#2A1006",
      strong: "#4A2817",
      onStrong: "#FFFFFF",
      strongHighlight: "#FFB27F",
      strongTrack: "#7A4A32",
      primary: "#FF7A2E",
      onPrimary: "#2A1006",
      paper: "#FFFFFF",
      onPaper: "#2A1006",
      chip: "#4A2817",
      toggleOff: "#8F6A56",
      danger: "#FF9C85",
    },
  },
  {
    id: "navy-night",
    name: "Navy night",
    dark: true,
    colors: {
      bg: "#0F1737",
      text: "#F3F6FF",
      muted: "#AFBCE3",
      surface: "#1A2650",
      accent: "#FFC72E",
      onAccent: "#17204A",
      soft: "#4A64B8",
      onSoft: "#FFFFFF",
      strong: "#2B3C78",
      onStrong: "#FFFFFF",
      strongHighlight: "#FFD565",
      strongTrack: "#5266A8",
      primary: "#FFC72E",
      onPrimary: "#17204A",
      paper: "#FFFFFF",
      onPaper: "#17204A",
      chip: "#2B3C78",
      toggleOff: "#7587C0",
      danger: "#FF9C85",
    },
  },
  {
    id: "plum-dusk",
    name: "Plum dusk",
    dark: true,
    colors: {
      bg: "#1F0D24",
      text: "#FFF1FA",
      muted: "#D0B0D3",
      surface: "#321A38",
      accent: "#FF8A47",
      onAccent: "#35123A",
      soft: "#FFB0C8",
      onSoft: "#35123A",
      strong: "#54305A",
      onStrong: "#FFFFFF",
      strongHighlight: "#FFB184",
      strongTrack: "#7A4F80",
      primary: "#FF8A47",
      onPrimary: "#35123A",
      paper: "#FFFFFF",
      onPaper: "#35123A",
      chip: "#54305A",
      toggleOff: "#94709A",
      danger: "#FF9C85",
    },
  },
  {
    id: "amoled-orange",
    name: "AMOLED orange",
    dark: true,
    colors: {
      bg: "#000000",
      text: "#FFF5EE",
      muted: "#B8A89D",
      surface: "#151110",
      accent: "#D9651F",
      onAccent: "#241004",
      soft: "#4D2408",
      onSoft: "#FFCBA4",
      strong: "#2A211B",
      onStrong: "#FFFFFF",
      strongHighlight: "#FFA468",
      strongTrack: "#5A493D",
      primary: "#D9651F",
      onPrimary: "#241004",
      paper: "#FFFFFF",
      onPaper: "#241004",
      chip: "#2A211B",
      toggleOff: "#85756A",
      danger: "#FF9C85",
    },
  },
  {
    id: "amoled-mint",
    name: "AMOLED mint",
    dark: true,
    colors: {
      bg: "#000000",
      text: "#EFFBF7",
      muted: "#9DB3AB",
      surface: "#0E1513",
      accent: "#00E5A0",
      onAccent: "#00261A",
      soft: "#064534",
      onSoft: "#9FF5D6",
      strong: "#1B2824",
      onStrong: "#FFFFFF",
      strongHighlight: "#4FF0BE",
      strongTrack: "#3A524A",
      primary: "#00E5A0",
      onPrimary: "#00261A",
      paper: "#FFFFFF",
      onPaper: "#00261A",
      chip: "#1B2824",
      toggleOff: "#6A8078",
      danger: "#FF9C85",
    },
  },
  {
    id: "amoled-mono",
    name: "AMOLED mono",
    dark: true,
    colors: {
      bg: "#000000",
      text: "#FFFFFF",
      muted: "#ABABAB",
      surface: "#121212",
      accent: "#C9C9C9",
      onAccent: "#111111",
      soft: "#3D3D3D",
      onSoft: "#FFFFFF",
      strong: "#262626",
      onStrong: "#FFFFFF",
      strongHighlight: "#FFFFFF",
      strongTrack: "#525252",
      primary: "#C9C9C9",
      onPrimary: "#111111",
      paper: "#FFFFFF",
      onPaper: "#111111",
      chip: "#262626",
      toggleOff: "#7A7A7A",
      danger: "#FF9C85",
    },
  },
];

/** What "System default" shows. */
export const DEFAULT_LIGHT: ThemeId = "tangerine";
export const DEFAULT_DARK: ThemeId = "midnight-orange";

export const themeById = (id: ThemeId): Theme => THEMES.find((t) => t.id === id)!;

// Theme choices saved before the Bento redesign.
const OLD_THEMES: Record<string, ThemeMode> = {
  light: "ocean",
  mint: "matcha",
  warm: "tangerine",
  dark: "midnight-orange",
  amoled: "amoled-mint",
  midnight: "navy-night",
  dusk: "plum-dusk",
};

/** The saved theme choice; old ids move to their new theme, anything else is System default. */
export const themeFromStored = (value: string | null): ThemeMode =>
  THEMES.find((t) => t.id === value)?.id ?? (value && Object.hasOwn(OLD_THEMES, value) ? OLD_THEMES[value] : "system");

export const FONTS = {
  regular: "Lexend-Regular",
  medium: "Lexend-Medium",
  bold: "Lexend-Bold",
  icons: "LucideVaultly",
} as const;

// Sizes from the design's tokens/layout.json. Weight comes from the font file, never fontWeight.
const text = (size: number, fontFamily: string, lineHeight: number, spacingEm = 0) => ({
  fontSize: size,
  fontFamily,
  lineHeight: Math.round(size * lineHeight),
  letterSpacing: size * spacingEm,
});
export const TYPE = {
  display: text(40, FONTS.bold, 1.15, -0.04),
  value: text(34, FONTS.bold, 1.15, -0.04),
  title: text(28, FONTS.bold, 1.25, -0.04),
  card: text(19, FONTS.bold, 1.25, -0.02),
  section: text(18, FONTS.bold, 1.25),
  input: text(17, FONTS.regular, 1.35),
  row: text(16, FONTS.bold, 1.3),
  label: text(15, FONTS.bold, 1.3),
  body: text(15, FONTS.medium, 1.4),
  caption: text(14, FONTS.medium, 1.35),
};

export const RADIUS = { tile: 24, primary: 22, search: 20, nav: 16, button: 15, avatar: 14, swatch: 13 };
export const PAGE = 16;
export const GAP = 10;
export const BACKDROP = "rgba(0, 0, 0, 0.5)";
/** Knob of an off toggle, in every theme. */
export const OFF_KNOB = "#FFFFFF";
