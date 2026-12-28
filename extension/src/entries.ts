import { PLATFORM_TARGETS } from "../../constants/platforms.ts";
import {
  guessPlatformName,
  identifierFields,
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

/** A new login for a site (saved from a page). Synced by default. */
export function newEntry(site: string, login: string, password: string): Entry {
  const website = normalizeSite(site);
  const platform =
    guessPlatformName({ webDomain: website, packageName: null }, PLATFORM_TARGETS) || website;
  return {
    id: crypto.randomUUID(),
    platform,
    ...identifierFields(login),
    password,
    ...(website ? { website } : {}),
    updatedAt: Date.now(),
  };
}
