/** The popup's and in-page prompts' colours are light-dark() pairs, so choosing a theme is only choosing a color-scheme. */
export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

export const themeFrom = (stored: unknown): Theme => THEMES.find((t) => t === stored) ?? "system";
export const savedTheme = async (): Promise<Theme> => themeFrom((await chrome.storage.local.get("theme")).theme);

export const applyTheme = (theme: Theme, ...els: HTMLElement[]) => {
  for (const e of els) e.style.colorScheme = theme === "system" ? "light dark" : theme;
};
