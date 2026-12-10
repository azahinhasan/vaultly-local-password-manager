// Pairing and message encryption between the phone and the browser extension.
// Shared by both (pure JS, no React Native imports; randomness is passed in).
//
// Pairing (numeric comparison, as in Bluetooth):
//   browser -> phone  /pair/start  { commit = sha256(browserPublic), name }
//   phone   -> browser            { phonePublic }
//   browser -> phone  /pair/finish { browserPublic }   (phone checks the commit)
// Both derive the same key and 6-digit code from X25519; the user checks the
// codes match. The commit stops someone in the middle from trying public keys
// until the codes match: they must pick theirs before seeing the browser's.
//
// Sync messages are AES-256-GCM with that key, carrying a counter that must go
// up, so an old message can't be replayed.
import { gcm } from "@noble/ciphers/aes.js";
import { bytesToHex, bytesToUtf8, concatBytes, hexToBytes, utf8ToBytes } from "@noble/ciphers/utils.js";
import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";

export const SYNC_PORT = 47321;
export type Random = (n: number) => Uint8Array;

export function newKeyPair(random: Random) {
  const secretKey = random(32);
  return { secretKey, publicKey: x25519.getPublicKey(secretKey) };
}

export const commitTo = (publicKey: Uint8Array) => bytesToHex(sha256(publicKey));

/** Same result on both sides: the sync key, the code to compare, and the browser's id. */
export function derivePairing(
  secretKey: Uint8Array,
  theirPublic: Uint8Array,
  browserPublic: Uint8Array,
  phonePublic: Uint8Array,
) {
  const shared = x25519.getSharedSecret(secretKey, theirPublic);
  const okm = hkdf(sha256, shared, concatBytes(browserPublic, phonePublic), utf8ToBytes("vaultly-sync-v1"), 36);
  const n = ((okm[32] << 24) | (okm[33] << 16) | (okm[34] << 8) | okm[35]) >>> 0;
  return {
    key: okm.slice(0, 32),
    code: String(n % 1_000_000).padStart(6, "0"),
    deviceId: bytesToHex(sha256(browserPublic)).slice(0, 16),
  };
}

export interface Sealed {
  iv: string;
  data: string;
}

export function seal(key: Uint8Array, value: unknown, random: Random): Sealed {
  const iv = random(12);
  return { iv: bytesToHex(iv), data: bytesToHex(gcm(key, iv).encrypt(utf8ToBytes(JSON.stringify(value)))) };
}

/** Throws if the key is wrong or the message was changed. */
export function open<T>(key: Uint8Array, sealed: Sealed): T {
  return JSON.parse(bytesToUtf8(gcm(key, hexToBytes(sealed.iv)).decrypt(hexToBytes(sealed.data))));
}

export { bytesToHex, hexToBytes };
