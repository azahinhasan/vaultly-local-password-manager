import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";
import type { ThemeId } from "../../constants/theme";

// Missing on iOS, web, Expo Go and older builds: the icon then stays as it is.
const native =
  Platform.OS === "android"
    ? requireOptionalNativeModule<{ setThemeIcon(id: string): void }>("VaultlyIcon")
    : null;

/** False where the icon can't change, such as an older build that got this version as an update. */
export const iconFollowsTheme = native !== null;

/** The launcher icon changes to this theme's the next time the user leaves the app. */
export const setThemeIcon = (id: ThemeId): void => native?.setThemeIcon(id);
