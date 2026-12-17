// What a stored, imported or synced login must look like. Shared by the app and
// the extension (no React Native imports): anything from a file or the other
// device is checked with this before it's used.
import { isValidHistory } from "./password-history.ts";
import { isValidLimit } from "./self-destruct-policy.ts";
import { isValidTotp } from "./totp.ts";
import { isValidItemShape } from "./vault-items.ts";

const optional = (v: unknown, type: string) => v === undefined || typeof v === type;

export function isValidEntryShape(value: unknown): boolean {
  if (!value || typeof value !== "object") {
    return false;
  }
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.platform === "string" &&
    typeof entry.password === "string" &&
    optional(entry.username, "string") &&
    optional(entry.email, "string") &&
    optional(entry.phone, "string") &&
    optional(entry.requirePin, "boolean") &&
    optional(entry.noSync, "boolean") &&
    (entry.updatedAt === undefined || (typeof entry.updatedAt === "number" && Number.isFinite(entry.updatedAt))) &&
    (entry.deleteAfterWrong === undefined ||
      (typeof entry.deleteAfterWrong === "number" && isValidLimit(entry.deleteAfterWrong))) &&
    (entry.customPin === undefined ||
      (typeof entry.customPin === "object" &&
        entry.customPin !== null &&
        typeof (entry.customPin as Record<string, unknown>).salt === "string" &&
        typeof (entry.customPin as Record<string, unknown>).hash === "string")) &&
    optional(entry.notes, "string") &&
    optional(entry.website, "string") &&
    optional(entry.color, "string") &&
    (entry.history === undefined || isValidHistory(entry.history)) &&
    (entry.totp === undefined || isValidTotp(entry.totp)) &&
    optional(entry.totpSync, "boolean") &&
    isValidItemShape(entry)
  );
}
