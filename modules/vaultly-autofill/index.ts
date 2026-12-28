import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";
import type { FieldKind, FillTarget, PasswordField } from "../../utils/autofill-match";

/** What Android asked Vaultly to do: fill a login, or save a submitted one. */
export interface AutofillRequest extends FillTarget {
  mode: "fill" | "save";
  /** What the login field asks for: a phone, an email, a username, or any of them. */
  usernameKind: FieldKind | null;
  /** Save mode only: the values that were typed into the form. */
  username: string | null;
  /** Every filled-in password box, in page order (a change-password form has up to three). */
  passwords: PasswordField[];
}

interface NativeAutofill {
  isEnabled(): boolean;
  openSettings(): boolean;
  getRequest(): AutofillRequest | null;
  finishWithCredentials(username: string, password: string): void;
  cancel(): void;
  startSyncServer(port: number): void;
  stopSyncServer(): void;
  respondSync(id: string, status: number, body: string): void;
  localAddress(): string | null;
  addListener(event: "onSyncRequest", fn: (req: SyncRequest) => void): { remove(): void };
}

/** A request from the browser extension, to be answered with respondSync. */
export interface SyncRequest {
  id: string;
  path: string;
  body: string;
}

// Missing on iOS, web and Expo Go: every helper then degrades to a no-op.
const native =
  Platform.OS === "android"
    ? requireOptionalNativeModule<NativeAutofill>("VaultlyAutofill")
    : null;

export const autofillAvailable = native !== null;

/** Is Vaultly the phone's selected autofill service? */
export const isAutofillEnabled = (): boolean => native?.isEnabled() ?? false;

/** Opens Android's "pick your autofill service" screen. */
export const openAutofillSettings = (): void => {
  native?.openSettings();
};

/** The site/app that asked for a login, or null outside an autofill request. */
export const getAutofillRequest = (): AutofillRequest | null =>
  native?.getRequest() ?? null;

export const finishWithCredentials = (username: string, password: string) =>
  native?.finishWithCredentials(username, password);

export const cancelAutofill = () => native?.cancel();

// ---- browser sync (Android only) ----
export const syncAvailable = native !== null;
export const startSyncServer = (port: number) => native?.startSyncServer(port);
export const stopSyncServer = () => native?.stopSyncServer();
export const respondSync = (id: string, status: number, body: string) => native?.respondSync(id, status, body);
export const localAddress = (): string | null => native?.localAddress() ?? null;
export const onSyncRequest = (fn: (req: SyncRequest) => void) =>
  native?.addListener("onSyncRequest", fn) ?? { remove() {} };
