import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFonts } from "expo-font";
import * as SystemUI from "expo-system-ui";
import {
  createContext,
  ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import { useColorScheme } from "react-native";
import {
  DEFAULT_DARK,
  DEFAULT_LIGHT,
  FONTS,
  themeById,
  themeFromStored,
  ThemeId,
  ThemeMode,
  ThemeTokens,
} from "../constants/theme";
import { setThemeIcon } from "../modules/vaultly-icon";

const STORAGE_KEY = "themeMode";

interface ThemeContextType {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  /** The theme on screen: the chosen one, or the one System default stands for now. */
  themeId: ThemeId;
  tokens: ThemeTokens;
  isDark: boolean;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const systemScheme = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode | null>(null);
  // Bundled with the app, so they load without a network.
  const [fontsLoaded, fontError] = useFonts({
    [FONTS.regular]: require("../assets/fonts/Lexend-Regular.ttf"),
    [FONTS.medium]: require("../assets/fonts/Lexend-Medium.ttf"),
    [FONTS.bold]: require("../assets/fonts/Lexend-Bold.ttf"),
    [FONTS.icons]: require("../assets/fonts/LucideVaultly.ttf"),
  });

  const setMode = (next: ThemeMode) => {
    setModeState(next);
    AsyncStorage.setItem(STORAGE_KEY, next);
  };

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .catch(() => null)
      .then((stored) => {
        const next = themeFromStored(stored);
        setModeState(next);
        if (stored && stored !== next) AsyncStorage.setItem(STORAGE_KEY, next); // an old theme id
      });
  }, []);

  const theme = themeById(
    mode && mode !== "system" ? mode : systemScheme === "dark" ? DEFAULT_DARK : DEFAULT_LIGHT,
  );

  // The window behind the screens, seen for a moment during transitions.
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(theme.colors.bg).catch(() => {});
  }, [theme]);

  // Only once the saved theme is known, or the icon would follow the wrong one.
  useEffect(() => {
    if (mode) setThemeIcon(theme.id);
  }, [mode, theme]);

  // One short wait instead of a flash of the wrong theme or font.
  if (!mode || (!fontsLoaded && !fontError)) return null;

  return (
    <ThemeContext.Provider value={{ mode, setMode, themeId: theme.id, tokens: theme.colors, isDark: theme.dark }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within ThemeProvider");
  }
  return context;
}
