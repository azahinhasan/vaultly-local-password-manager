// 2FA codes (TOTP, RFC 6238). Shared by the app and the extension (no React
// Native imports). The secret is the key a site shows as a QR code or "setup
// key"; the code is computed from it and the clock alone, offline.
import { hmac } from "@noble/hashes/hmac.js";
import { sha1 } from "@noble/hashes/legacy.js";
import { sha256, sha512 } from "@noble/hashes/sha2.js";

export type TotpAlgorithm = "SHA1" | "SHA256" | "SHA512";

/** Stored on a login. Only the secret is required; the rest default to 6 digits / 30 s / SHA1. */
export interface TotpConfig {
  secret: string; // base32, upper case, no spaces or padding
  digits?: number;
  period?: number;
  algorithm?: TotpAlgorithm;
}

const HASHES = { SHA1: sha1, SHA256: sha256, SHA512: sha512 };
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Decode(text: string): Uint8Array | null {
  const clean = text.toUpperCase().replace(/[\s-]/g, "").replace(/=+$/, "");
  if (!clean || /[^A-Z2-7]/.test(clean)) return null;
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const c of clean) {
    value = (value << 5) | BASE32.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((value >>> bits) & 0xff);
    }
  }
  return new Uint8Array(out);
}

export function isValidTotp(value: unknown): value is TotpConfig {
  if (!value || typeof value !== "object") return false;
  const t = value as Record<string, unknown>;
  const decoded = typeof t.secret === "string" ? base32Decode(t.secret) : null;
  return (
    !!decoded &&
    decoded.length >= 10 && // 80 bits; shorter "secrets" are typos
    (t.digits === undefined || t.digits === 6 || t.digits === 7 || t.digits === 8) &&
    (t.period === undefined || (Number.isInteger(t.period) && (t.period as number) >= 10 && (t.period as number) <= 300)) &&
    (t.algorithm === undefined || (typeof t.algorithm === "string" && t.algorithm in HASHES))
  );
}

/**
 * Reads what a site gives you: an otpauth://totp/... link (the QR code's
 * content) or the plain setup key. issuer/account are suggestions for the login's
 * name and email. null if it isn't a usable TOTP key.
 */
export function parseTotp(input: string): (TotpConfig & { issuer?: string; account?: string }) | null {
  const text = input.trim();
  const clean = (s: string) => s.toUpperCase().replace(/[\s-]/g, "").replace(/=+$/, "");
  if (!/^otpauth:/i.test(text)) {
    const config = { secret: clean(text) };
    return isValidTotp(config) ? config : null;
  }
  // Parsed by hand: React Native's URL doesn't handle custom schemes reliably.
  // Counter-based (hotp) codes need a counter kept in step with the site; not supported.
  const m = /^otpauth:\/\/totp\/([^?#]*)(?:\?([^#]*))?/i.exec(text);
  if (!m) return null;
  const decode = (s: string) => {
    try {
      return decodeURIComponent(s.replace(/\+/g, " "));
    } catch {
      return "";
    }
  };
  const q = new Map(
    (m[2] ?? "")
      .split("&")
      .filter(Boolean)
      .map((pair) => {
        const [k, v = ""] = pair.split(/=(.*)/s);
        return [decode(k).toLowerCase(), decode(v)] as const;
      }),
  );
  const num = (k: string) => (q.get(k) ? Number(q.get(k)) : undefined);
  const algorithm = q.get("algorithm")?.toUpperCase() as TotpAlgorithm | undefined;
  const config: TotpConfig = {
    secret: clean(q.get("secret") ?? ""),
    ...(num("digits") !== undefined && num("digits") !== 6 ? { digits: num("digits") } : {}),
    ...(num("period") !== undefined && num("period") !== 30 ? { period: num("period") } : {}),
    ...(algorithm && algorithm !== "SHA1" ? { algorithm } : {}),
  };
  if (!isValidTotp(config)) return null;
  // Label is "Issuer:account" (either part optional), percent-encoded.
  const label = decode(m[1]);
  const [labelIssuer, account] = label.includes(":") ? label.split(/:(.*)/s) : [undefined, label];
  const issuer = q.get("issuer") || labelIssuer;
  return { ...config, issuer: issuer?.trim() || undefined, account: account?.trim() || undefined };
}

/** The code for `now` (ms), and how many seconds it stays valid. */
export function totpCode(config: TotpConfig, now: number = Date.now()): { code: string; secondsLeft: number } {
  const period = config.period ?? 30;
  const digits = config.digits ?? 6;
  const key = base32Decode(config.secret);
  if (!key) throw new Error("Invalid 2FA key.");
  const step = Math.floor(now / 1000 / period);
  const counter = new Uint8Array(8);
  // Two 32-bit halves rather than setBigUint64, which older Hermes builds lack.
  new DataView(counter.buffer).setUint32(0, Math.floor(step / 2 ** 32));
  new DataView(counter.buffer).setUint32(4, step >>> 0);
  const mac = hmac(HASHES[config.algorithm ?? "SHA1"], key, counter);
  const offset = mac[mac.length - 1] & 0x0f;
  const bin = new DataView(mac.buffer, mac.byteOffset).getUint32(offset) & 0x7fffffff;
  return {
    code: String(bin % 10 ** digits).padStart(digits, "0"),
    secondsLeft: period - (Math.floor(now / 1000) % period),
  };
}

/** "482913" → "482 913", easier to read off a screen. */
export const groupCode = (code: string) => (code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code);
