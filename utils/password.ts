// No look-alike characters (0/O, 1/l/I).
export const GENERATOR_CHARS =
  "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%&*";
export const GENERATED_LENGTH = 16;

export const STRENGTH_LABELS = ["", "Weak", "Okay", "Good", "Strong"];

/** 0 for empty, otherwise 1-4. */
export function passwordStrength(pw: string): number {
  if (!pw) return 0;
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++;
  return Math.max(1, score);
}

/** `randomBytes` must be cryptographically secure (e.g. expo-crypto's getRandomBytes). */
export function generatePassword(
  randomBytes: (n: number) => Uint8Array,
  length = GENERATED_LENGTH,
  chars = GENERATOR_CHARS,
): string {
  const n = chars.length;
  const limit = 256 - (256 % n); // rejection sampling avoids modulo bias
  let out = "";
  while (out.length < length) {
    for (const b of randomBytes(length * 2)) {
      if (b < limit && out.length < length) out += chars[b % n];
    }
  }
  return out;
}

export const CHAR_SETS = {
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  lower: "abcdefghijklmnopqrstuvwxyz",
  digits: "0123456789",
  symbols: "!@#$%^&*-_=+?",
};
export type CharSet = keyof typeof CHAR_SETS;
export const MIN_LENGTH = 8;
export const MAX_LENGTH = 64;

export interface PasswordOptions {
  length: number;
  /** At least one. */
  sets: CharSet[];
  /** Leave out characters that look alike: 0/O/o, 1/l/I/i. */
  avoidLookalikes: boolean;
}

/** A password from the chosen kinds of characters, with at least one of each. */
export function generateCustomPassword(randomBytes: (n: number) => Uint8Array, o: PasswordOptions): string {
  if (!o.sets.length || o.length < o.sets.length) throw new Error("Nothing to build a password from");
  const sets = o.sets.map((s) => (o.avoidLookalikes ? CHAR_SETS[s].replace(/[0Oo1lIi]/g, "") : CHAR_SETS[s]));
  // Drawing again until every kind is in keeps each password equally likely.
  for (;;) {
    const pw = generatePassword(randomBytes, o.length, sets.join(""));
    if (sets.every((s) => [...pw].some((c) => s.includes(c)))) return pw;
  }
}

/**
 * Passwords that Generate replaced, for Undo, newest last. One that was itself
 * just generated isn't kept, so pressing it many times is undone in one step.
 */
export const keepReplaced = (replaced: string[], current: string, lastGenerated: string): string[] =>
  current && current !== lastGenerated ? [...replaced, current] : replaced;
