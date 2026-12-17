import * as Clipboard from "expo-clipboard";

const CLIPBOARD_CLEAR_MS = 30_000;

// Module-level so a newer copy (from any screen) replaces the pending clear.
let clipboardTimer: ReturnType<typeof setTimeout> | undefined;

/** Copies a password and wipes it from the clipboard after 30 s, if it's still there. */
export async function copySecret(value: string): Promise<void> {
  await Clipboard.setStringAsync(value);
  clearTimeout(clipboardTimer);
  clipboardTimer = setTimeout(async () => {
    if ((await Clipboard.getStringAsync()) === value) {
      await Clipboard.setStringAsync("");
    }
  }, CLIPBOARD_CLEAR_MS);
}
