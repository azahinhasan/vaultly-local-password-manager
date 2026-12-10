import { PLATFORM_TARGETS } from "../../constants/platforms.ts";
import {
  classifyIdentifier,
  guessPlatformName,
  normalizeSite,
  type FillTarget,
} from "../../utils/autofill-match.ts";
import type { Entry } from "./vault.ts";

export const targetOf = (url: string): FillTarget => ({
  webDomain: new URL(url).hostname,
  packageName: null,
});

export const loginOf = (e: Pick<Entry, "username" | "email" | "phone">) =>
  e.username || e.email || e.phone || "";

/** "abc@x.com" -> { email }, "+8801…" -> { phone }, otherwise { username }. */
export function identifierFields(login: string): Pick<Entry, "username" | "email" | "phone"> {
  const v = login.trim();
  if (!v) return {};
  const kind = classifyIdentifier(v);
  return kind === "email" ? { email: v } : kind === "phone" ? { phone: v } : { username: v };
}

/** A new login for a site (saved from a page or imported). Synced by default. */
export function newEntry(site: string, login: string, password: string, fallbackName = ""): Entry {
  const website = normalizeSite(site);
  const platform =
    guessPlatformName({ webDomain: website, packageName: null }, PLATFORM_TARGETS) ||
    fallbackName ||
    website;
  return {
    id: crypto.randomUUID(),
    platform,
    ...identifierFields(login),
    password,
    ...(website ? { website } : {}),
    updatedAt: Date.now(),
  };
}
