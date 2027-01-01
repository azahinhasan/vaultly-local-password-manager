import assert from "node:assert/strict";
import { randomFillSync } from "node:crypto";
import { test } from "node:test";
import { DEFAULT_PLATFORMS } from "../constants/platforms.ts";
import { THEMES, themeFromStored } from "../constants/theme.ts";
import {
  CHAR_SETS,
  generateCustomPassword,
  GENERATOR_CHARS,
  generatePassword,
  keepReplaced,
  passwordStrength,
} from "./password.ts";
import {
  filterEntries,
  groupByCategory,
  usedCategories,
} from "./vault-filter.ts";

test("passwordStrength", () => {
  assert.equal(passwordStrength(""), 0);
  assert.equal(passwordStrength("abc"), 1); // non-empty is at least 1
  assert.equal(passwordStrength("abcdefgh"), 1);
  assert.equal(passwordStrength("abcdefghijkl"), 2);
  assert.equal(passwordStrength("abcdefghijKL"), 3);
  assert.equal(passwordStrength("abcdefghiJK1!"), 4);
});

test("generatePassword", () => {
  const rnd = (n: number) => randomFillSync(new Uint8Array(n));
  const pw = generatePassword(rnd);
  assert.equal(pw.length, 16);
  assert.ok([...pw].every((c) => GENERATOR_CHARS.includes(c)));
  assert.ok(!/[0OIl1]/.test(GENERATOR_CHARS));
});

test("generateCustomPassword: chosen kinds only, one of each at least", () => {
  const rnd = (n: number) => randomFillSync(new Uint8Array(n));
  for (let i = 0; i < 200; i++) {
    const all = generateCustomPassword(rnd, { length: 8, sets: ["upper", "lower", "digits", "symbols"], avoidLookalikes: true });
    assert.equal(all.length, 8);
    assert.match(all, /[A-Z]/);
    assert.match(all, /[a-z]/);
    assert.match(all, /\d/);
    assert.ok([...all].some((c) => CHAR_SETS.symbols.includes(c)));
    assert.doesNotMatch(all, /[0Oo1lIi]/);
  }
  assert.match(generateCustomPassword(rnd, { length: 64, sets: ["digits"], avoidLookalikes: false }), /^\d{64}$/);
  assert.throws(() => generateCustomPassword(rnd, { length: 16, sets: [], avoidLookalikes: false }));
});

test("Undo after Generate goes back to what the user had", () => {
  let kept = keepReplaced([], "mine", ""); // Generate
  kept = keepReplaced(kept, "gen1", "gen1"); // Generate again
  assert.deepEqual(kept, ["mine"]);
  assert.deepEqual(keepReplaced(kept, "typed", "gen2"), ["mine", "typed"]);
  assert.deepEqual(keepReplaced([], "", ""), []); // nothing was there to lose
});

const entries = [
  { platform: "Google", username: "Ann", email: "ann@x.com" },
  { platform: "Netflix", username: "bob" },
  { platform: "Mystery", email: "z@z.com" }, // unmanaged -> Other
];

test("filterEntries", () => {
  const p = DEFAULT_PLATFORMS;
  assert.equal(filterEntries(entries, "", null, p).length, 3);
  assert.equal(filterEntries(entries, "ANN", null, p).length, 1); // username, case-insensitive
  assert.equal(filterEntries(entries, "netf", null, p)[0].platform, "Netflix");
  assert.equal(filterEntries(entries, "", "Other", p)[0].platform, "Mystery");
  assert.equal(filterEntries(entries, "bob", "Work", p).length, 0);
});

test("usedCategories", () => {
  assert.deepEqual(usedCategories(entries, DEFAULT_PLATFORMS), [
    "Work",
    "Entertainment",
    "Other",
  ]);
});

test("groupByCategory", () => {
  const g = groupByCategory(DEFAULT_PLATFORMS);
  assert.equal(g[0].title, "Social");
  assert.equal(g.reduce((n, x) => n + x.data.length, 0), DEFAULT_PLATFORMS.length);
});

import { countInRange, splitHash } from "./pwned-range.ts";

test("pwned range parsing", () => {
  // SHA-1("password") = 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8
  const { prefix, suffix } = splitHash("5baa61e4c9b93f3f0682250b6cf8331b7ee68fd8");
  assert.equal(prefix, "5BAA6");
  assert.equal(suffix, "1E4C9B93F3F0682250B6CF8331B7EE68FD8");
  const body = `0018A45C4D1DEF81644B54AB7F969B88D65:1\r\n${suffix}:10434004\r\nFFFF0000000000000000000000000000000:0`;
  assert.equal(countInRange(body, suffix), 10434004);
  assert.equal(countInRange(body, "0018A45C4D1DEF81644B54AB7F969B88D65"), 1);
  assert.equal(countInRange(body, "NOTPRESENT"), 0);
  // padding entries (count 0) are not hits
  assert.equal(countInRange(body, "FFFF0000000000000000000000000000000"), 0);
});

import { PLATFORM_TARGETS } from "../constants/platforms.ts";
import { matchesTarget, normalizeSite, rankForTarget } from "./autofill-match.ts";

test("autofill matching", () => {
  const T = PLATFORM_TARGETS;
  const ig = { platform: "Instagram" };
  assert.equal(normalizeSite("https://www.Instagram.com/login?x=1"), "instagram.com");
  // browser page, exact + subdomain
  assert.ok(matchesTarget(ig, { packageName: "com.android.chrome", webDomain: "instagram.com" }, T));
  assert.ok(matchesTarget(ig, { packageName: "com.android.chrome", webDomain: "www.instagram.com" }, T));
  // native app by package
  assert.ok(matchesTarget(ig, { packageName: "com.instagram.android", webDomain: null }, T));
  // lookalike / other site must NOT match
  assert.ok(!matchesTarget(ig, { packageName: "com.android.chrome", webDomain: "instagram.com.evil.io" }, T));
  assert.ok(!matchesTarget(ig, { packageName: "com.android.chrome", webDomain: "notinstagram.com" }, T));
  assert.ok(!matchesTarget(ig, { packageName: "com.facebook.orca", webDomain: null }, T));
  // Facebook entry covers Messenger
  assert.ok(matchesTarget({ platform: "Facebook" }, { packageName: "com.facebook.orca", webDomain: null }, T));
  // custom website / package on the entry itself
  const custom = { platform: "MyBank", website: "https://bank.example.org/login" };
  assert.ok(matchesTarget(custom, { packageName: null, webDomain: "secure.bank.example.org" }, T));
  const app = { platform: "Corp", website: "com.corp.app" };
  assert.ok(matchesTarget(app, { packageName: "com.corp.app", webDomain: null }, T));
  // ranking
  const r = rankForTarget([{ platform: "Netflix" }, ig], { packageName: null, webDomain: "instagram.com" }, T);
  assert.deepEqual(r.matches, [ig]);
  assert.equal(r.others.length, 1);
});

import { findExistingEntry, guessPlatformName } from "./autofill-match.ts";

test("save-login helpers", () => {
  const T = PLATFORM_TARGETS;
  const t = (webDomain: string | null, packageName: string | null = null) => ({ webDomain, packageName });
  assert.equal(guessPlatformName(t("m.facebook.com"), T), "Facebook");
  assert.equal(guessPlatformName(t(null, "com.instagram.android"), T), "Instagram");
  assert.equal(guessPlatformName(t("login.shop.example.com"), T), "Example");
  assert.equal(guessPlatformName(t("www.mybank.co.uk"), T), "Mybank");
  assert.equal(guessPlatformName(t(null, "com.corp.app"), T), "Corp");
  assert.equal(guessPlatformName(t(null, null), T), "");

  const entries = [
    { platform: "Facebook", username: "Zahin", password: "a" },
    { platform: "Facebook", email: "z@x.com", password: "b" },
    { platform: "Netflix", username: "zahin", password: "c" },
  ];
  const fb = t("m.facebook.com");
  assert.equal(findExistingEntry(entries, fb, "zahin", T)?.password, "a"); // case-insensitive username
  assert.equal(findExistingEntry(entries, fb, "z@x.com", T)?.password, "b"); // email
  assert.equal(findExistingEntry(entries, fb, "nobody", T), undefined);
  assert.equal(findExistingEntry(entries, fb, "", T), undefined); // blank never matches a blank
});

test("search also matches a saved website", () => {
  const e = [{ platform: "MyBank", website: "secure.bank.example.org" }, { platform: "Other" }];
  assert.equal(filterEntries(e, "bank.example", null, DEFAULT_PLATFORMS).length, 1);
});

import { classifyIdentifier, pickIdentifier } from "./autofill-match.ts";

test("phone as a login identifier", () => {
  assert.equal(classifyIdentifier("a@b.com"), "email");
  assert.equal(classifyIdentifier("+1 (555) 010-9999"), "phone");
  assert.equal(classifyIdentifier("01712345678"), "phone");
  assert.equal(classifyIdentifier("zahin123"), "username");
  assert.equal(classifyIdentifier("12345"), "username"); // too short to be a phone

  const e = { username: "zahin", email: "z@x.com", phone: "+8801712345678" };
  assert.equal(pickIdentifier(e, "phone"), "+8801712345678");
  assert.equal(pickIdentifier(e, "email"), "z@x.com");
  assert.equal(pickIdentifier(e, "username"), "zahin");
  assert.equal(pickIdentifier(e, "any"), "zahin");
  assert.equal(pickIdentifier({ phone: "555" }, "email"), "555"); // falls back, never empty
  assert.equal(pickIdentifier({}, "phone"), "");

  // existing-account detection ignores phone formatting
  const T = PLATFORM_TARGETS;
  const entries = [{ platform: "Facebook", phone: "+880 1712-345678", password: "p" }];
  const fb = { webDomain: "m.facebook.com", packageName: null };
  assert.ok(findExistingEntry(entries, fb, "+8801712345678", T));
  assert.equal(findExistingEntry(entries, fb, "+8801799999999", T), undefined);

  // search finds a login by its phone number
  const a = { id: "1", platform: "X", password: "p", phone: "+88017" };
  assert.equal(filterEntries([a], "8801", null, DEFAULT_PLATFORMS).length, 1);
});

import { AUTO_LOCK_OPTIONS, autoLockOption, DEFAULT_PIN_EVERY_HOURS, isPinEveryHours, isPinRecent } from "./pin-policy.ts";

test("PIN interval policy", () => {
  const H = 3_600_000, now = 1_000_000 * H;
  assert.equal(isPinRecent(now - 23 * H, 24, now), true);
  assert.equal(isPinRecent(now - 24 * H, 24, now), false); // exactly at the limit = expired
  assert.equal(isPinRecent(now - 47 * H, 48, now), true);
  assert.equal(isPinRecent(now - 73 * H, 72, now), false);
  assert.equal(isPinRecent(null, 72, now), false); // never entered / pre-feature data
  assert.equal(isPinRecent(now + H, 24, now), false); // clock set back
  assert.equal(isPinRecent(NaN, 24, now), false);
  // "Never" survives being stored as text, and stays opt-in.
  const never = Number(String(Infinity));
  assert.equal(isPinEveryHours(never), true);
  assert.equal(isPinRecent(now - 10_000 * H, never, now), true);
  assert.equal(isPinRecent(null, never, now), false);
  assert.equal(DEFAULT_PIN_EVERY_HOURS, 24);
  for (const v of [null, "", "bogus"]) assert.equal(isPinEveryHours(Number(v)), false); // falls back to the default
});

test("auto-lock: staying unlocked is opt-in and runs out on time", () => {
  const H = 3_600_000, now = 1_000_000 * H;
  // Missing or unknown settings never keep the vault unlocked.
  for (const v of [null, undefined, "", "bogus"]) assert.equal(autoLockOption(v).value, "1min");
  assert.equal(autoLockOption(null).keepHours, undefined);
  // Each option is exactly one kind: after leaving, or after unlocking.
  assert.ok(AUTO_LOCK_OPTIONS.every((o) => (o.ms === undefined) !== (o.keepHours === undefined)));

  const kept = (value: string, age: number) => isPinRecent(now - age, autoLockOption(value).keepHours!, now);
  assert.equal(kept("30m", 0.5 * H - 1), true);
  assert.equal(kept("30m", 0.5 * H), false);
  assert.equal(kept("30d", 30 * 24 * H - 1), true);
  assert.equal(kept("30d", 30 * 24 * H), false);
  assert.equal(kept("never", 10_000 * H), true);
  assert.equal(kept("never", -1), false); // clock set back
});

test("protected entries only match search by platform", () => {
  const e = [
    { platform: "MyBank", username: "secretuser", requirePin: true },
    { platform: "Other", username: "secretuser" },
  ];
  assert.equal(filterEntries(e, "secretuser", null, DEFAULT_PLATFORMS).length, 1); // only the unprotected one
  assert.equal(filterEntries(e, "mybank", null, DEFAULT_PLATFORMS).length, 1); // by platform still works
});

import { buildRegistry, isValidLimit, mainPinVictims } from "./self-destruct-policy.ts";

test("self-destruct policy", () => {
  assert.equal(isValidLimit(1), true);
  assert.equal(isValidLimit(99), true);
  assert.equal(isValidLimit(0), false);
  assert.equal(isValidLimit(100), false);
  assert.equal(isValidLimit(2.5), false);
  assert.equal(isValidLimit(NaN), false);

  const reg = buildRegistry([
    { id: "a", deleteAfterWrong: 3 },
    { id: "b", deleteAfterWrong: 5, customPin: { salt: "s", hash: "h" } },
    { id: "c" }, // not opted in
    { id: "d", deleteAfterWrong: 0 }, // invalid limit is ignored
  ]);
  assert.deepEqual(Object.keys(reg).sort(), ["a", "b"]);
  assert.equal(reg.b.hasCustomPin, true);
  // consecutive wrong main PINs: only entries whose limit is reached go
  assert.deepEqual(mainPinVictims(reg, 2), []);
  assert.deepEqual(mainPinVictims(reg, 3), ["a"]);
  assert.deepEqual(mainPinVictims(reg, 5).sort(), ["a", "b"]);
  // the registry holds no secrets: just ids and numbers
  assert.ok(!JSON.stringify(reg).includes("hash"));
});

import { importSummary, planImport, sameLogin } from "./import-merge.ts";

test("import skips logins already saved", () => {
  const vault = [
    { platform: "GitHub", username: "me", password: "old" },
    { platform: "Wi-Fi", password: "home123" }, // no username: compared by password
  ];
  const file = [
    { platform: "github ", username: "ME", password: "new" }, // same account, changed password
    { platform: "GitHub", username: "other", password: "x" }, // different account
    { platform: "GitHub", username: "other", password: "x" }, // twice in the same file
    { platform: "Wi-Fi", password: "home123" },
    { platform: "Wi-Fi", password: "office456" },
  ];
  const { toAdd, duplicates } = planImport(vault, file);
  assert.deepEqual(toAdd.map((e) => e.password), ["x", "office456"]);
  assert.equal(duplicates, 3);
  assert.equal(sameLogin({ platform: "X", phone: "+880 17-11", password: "a" }, { platform: "x", phone: "8801711", password: "b" }), true);
  assert.equal(importSummary(2, 3, 1), "Imported 2 · Already saved 3 · Not imported 1 (unreadable)");
  assert.equal(importSummary(0, 0, 0), "Imported 0");
});

import { mergeVaults, removeDuplicates, syncable, type SyncEntry } from "./sync-merge.ts";

test("sync merge: newest wins, deletions travel, noSync stays put, twins become one", () => {
  const T = 1_000;
  const phone: SyncEntry[] = [
    { id: "a", platform: "GitHub", username: "me", password: "old", updatedAt: T },
    { id: "b", platform: "Bank", username: "me", password: "p", noSync: true },
    { id: "c", platform: "Mail", username: "me", password: "m", updatedAt: T },
    { id: "f1", platform: "Facebook", username: "zahin", password: "fb", requirePin: true, deleteAfterWrong: 5 },
  ];
  const browser: SyncEntry[] = [
    { id: "a", platform: "GitHub", username: "me", password: "new", updatedAt: T + 5 }, // edited later
    { id: "b", platform: "Bank", username: "me", password: "hacked", updatedAt: T + 9 }, // must not replace noSync
    { id: "f2", platform: "facebook", username: "Zahin", password: "fb2", updatedAt: T + 1 }, // same account, other id
    { id: "n", platform: "New", username: "x", password: "y", updatedAt: T + 2 },
  ];
  const { entries, tombstones } = mergeVaults(phone, [], browser, [{ id: "c", deletedAt: T + 3 }], T + 100);
  const by = Object.fromEntries(entries.map((e) => [e.id, e]));

  assert.equal(by.a.password, "new");
  assert.equal(by.b.password, "p");
  assert.equal(by.c, undefined); // deleted on the browser after its last change
  assert.equal(by.n.password, "y");
  // twins: the newer (browser) copy wins, keeps the phone copy's protection, and is re-dated
  assert.equal(by.f1, undefined);
  assert.equal(by.f2.password, "fb2");
  assert.equal(by.f2.requirePin, true);
  assert.equal(by.f2.deleteAfterWrong, 5);
  assert.equal(by.f2.updatedAt, T + 100);
  assert.ok(tombstones.some((t) => t.id === "f1"));

  // the browser merging the phone's answer ends with the same logins
  const back = mergeVaults(browser, [], syncable(entries), tombstones, T + 200).entries;
  assert.deepEqual(
    back.filter((e) => e.id !== "b").map((e) => e.id).sort(),
    syncable(entries).map((e) => e.id).sort(),
  );
  assert.ok(!syncable(entries).some((e) => e.id === "b")); // noSync never leaves the phone

  // an edit after a deletion survives it
  const edited = mergeVaults([{ id: "z", platform: "Z", password: "1", updatedAt: T + 10 }], [], [], [{ id: "z", deletedAt: T }]);
  assert.equal(edited.entries.length, 1);
});

import { commitTo, derivePairing, newKeyPair, open, seal } from "./sync-protocol.ts";
import { randomBytes } from "node:crypto";

test("sync pairing: both sides get the same key and code; tampering fails", () => {
  const rnd = (n: number) => new Uint8Array(randomBytes(n));
  const browser = newKeyPair(rnd);
  const phone = newKeyPair(rnd);
  const b = derivePairing(browser.secretKey, phone.publicKey, browser.publicKey, phone.publicKey);
  const p = derivePairing(phone.secretKey, browser.publicKey, browser.publicKey, phone.publicKey);
  assert.deepEqual(b, p);
  assert.match(b.code, /^\d{6}$/);
  assert.equal(commitTo(browser.publicKey), commitTo(browser.publicKey));

  // someone in the middle with their own key gets a different code
  const mitm = newKeyPair(rnd);
  const fake = derivePairing(browser.secretKey, mitm.publicKey, browser.publicKey, mitm.publicKey);
  assert.notEqual(fake.code, p.code);

  const msg = seal(b.key, { counter: 1, hi: "there" }, rnd);
  assert.deepEqual(open(p.key, msg), { counter: 1, hi: "there" });
  assert.throws(() => open(fake.key, msg));
  assert.throws(() => open(p.key, { ...msg, data: (msg.data[0] === "a" ? "b" : "a") + msg.data.slice(1) }));
});

test("same account whichever field holds the email, however the platform is spaced", () => {
  // The phone kept the email as a username; the browser kept it as an email.
  const phone = { platform: "Epic Games", username: "Me@Gmail.com", password: "a" };
  const browser = { platform: "Epicgames", email: "me@gmail.com", password: "a" };
  assert.equal(sameLogin(phone, browser), true);
  assert.equal(sameLogin(phone, { ...browser, email: "other@gmail.com" }), false);
  assert.equal(sameLogin(phone, { ...browser, platform: "Epic Store" }), false);
  // a numeric username is still matched by its digits, wherever it sits
  assert.equal(sameLogin({ platform: "X", username: "017-11", password: "a" }, { platform: "X", phone: "01711", password: "b" }), true);
});

test("remove duplicates keeps the newest copy and any PIN protection", () => {
  const list: SyncEntry[] = [
    { id: "1", platform: "Epic Games", username: "me@gmail.com", password: "old", updatedAt: 1, requirePin: true },
    { id: "2", platform: "Epicgames", email: "me@gmail.com", password: "new", updatedAt: 2 },
    { id: "3", platform: "Epicgames", email: "me@gmail.com", password: "new", updatedAt: 2, noSync: true }, // left alone
    { id: "4", platform: "GitHub", username: "me", password: "g" },
  ];
  const { entries, removed } = removeDuplicates(list, 50);
  assert.deepEqual(entries.map((e) => e.id), ["2", "3", "4"]);
  assert.deepEqual(removed.map((e) => e.id), ["1"]);
  assert.equal(entries[0].password, "new");
  assert.equal(entries[0].requirePin, true);
  assert.equal(entries[0].updatedAt, 50); // protection copied over counts as a change
});

import { absorbHistory, carryHistory, HISTORY_LIMIT, tidyHistory, type PasswordChange } from "./password-history.ts";
type WithHistory = { password: string; history?: PasswordChange[] };
import { isValidEntryShape } from "./entry-shape.ts";

test("password history: a changed password is kept, edits without history keep it, [] clears", () => {
  const v1: WithHistory = { password: "one" };
  const v2 = carryHistory(v1, { password: "two" }, 10);
  assert.deepEqual(v2.history, [{ password: "one", changedAt: 10 }]);
  // a form that doesn't send history back doesn't wipe it
  assert.deepEqual(carryHistory(v2, { password: "two" }, 20).history, v2.history);
  assert.deepEqual(carryHistory(v2, { password: "two", history: [] }, 20).history, []);
  // changing back to an old password doesn't list it as history twice
  const v3 = carryHistory(v2, { password: "one" }, 30);
  assert.deepEqual(v3.history, [{ password: "two", changedAt: 30 }]);
  const many = Array.from({ length: 9 }, (_, i) => ({ password: `p${i}`, changedAt: i }));
  assert.equal(tidyHistory(many, "x").length, HISTORY_LIMIT);
  assert.equal(tidyHistory(many, "x")[0].password, "p8");
});

test("sync conflict and duplicate removal keep the losing password in history", () => {
  const T = 1_000;
  const phone: SyncEntry[] = [{ id: "a", platform: "GitHub", username: "me", password: "phone-new", updatedAt: T + 1 }];
  const browser: SyncEntry[] = [{ id: "a", platform: "GitHub", username: "me", password: "browser-new", updatedAt: T + 2 }];
  const onPhone = mergeVaults(phone, [], browser, [], T + 5).entries;
  const onBrowser = mergeVaults(browser, [], phone, [], T + 5).entries;
  assert.equal(onPhone[0].password, "browser-new");
  assert.deepEqual(onPhone[0].history, [{ password: "phone-new", changedAt: T + 1 }]);
  assert.deepEqual(onBrowser, onPhone); // both devices end up the same
  const { entries } = removeDuplicates([
    { id: "1", platform: "X", username: "u", password: "old", updatedAt: 1, history: [{ password: "older", changedAt: 0 }] },
    { id: "2", platform: "X", email: "u", password: "new", updatedAt: 2 },
  ], 9);
  assert.deepEqual(entries[0].history?.map((h) => h.password), ["old", "older"]);
  assert.equal(absorbHistory<WithHistory>({ password: "same" }, { password: "same" }, 1).history, undefined);
});

test("entry check rejects bad history from a file or the other device", () => {
  const ok = { platform: "X", password: "p", history: [{ password: "o", changedAt: 1 }] };
  assert.equal(isValidEntryShape(ok), true);
  assert.equal(isValidEntryShape({ ...ok, history: [{ password: 5, changedAt: 1 }] }), false);
  assert.equal(isValidEntryShape({ ...ok, history: "nope" }), false);
  assert.equal(isValidEntryShape({ ...ok, history: Array(HISTORY_LIMIT + 1).fill({ password: "o", changedAt: 1 }) }), false);
});

import { lookalikeOf, registrable, skeleton, toUnicodeHost } from "./phishing.ts";
import { domainToASCII, domainToUnicode } from "node:url";

test("phishing: decodes xn-- names like the browser does", () => {
  for (const name of ["gооgle.com", "fаcebook.com", "bücher.de", "例え.jp"]) {
    const ascii = domainToASCII(name);
    assert.equal(toUnicodeHost(ascii), domainToUnicode(ascii));
  }
  assert.deepEqual(registrable("login.mail.example.co.uk"), { domain: "example.co.uk", name: "example" });
  assert.equal(skeleton("Faceb00k"), "facebook");
});

test("phishing: flags fake sites, not the real ones", () => {
  const known = ["facebook.com", "paypal.com", "github.com", "x.com", "amazon.co.uk"];
  const fake = {
    "faceb00k.com": "facebook.com",
    [domainToASCII("gіthub.com")]: "github.com", // Cyrillic і
    "facebok.com": "facebook.com",
    "paypal-login.com": "paypal.com",
    "secure-paypal-verify.net": "paypal.com",
    "facebook.com.evil.net": "facebook.com",
    "paypa1.com": "paypal.com",
  };
  for (const [host, real] of Object.entries(fake)) assert.equal(lookalikeOf(host, known), real, host);
  for (const host of ["facebook.com", "m.facebook.com", "www.paypal.com", "amazon.co.uk", "example.com", "xbox.com", "githubassets.com", "notpaypal.org", "amazon.de", "facebook.net"]) {
    assert.equal(lookalikeOf(host, known), null, host);
  }
});

import { changePasswordUrl, OLD_AFTER_MS, passwordHealth } from "./password-health.ts";

test("password health: weak, reused and old; protected logins left out", () => {
  const now = 10 * OLD_AFTER_MS;
  const strong = "Xq7#mP2$vL9!wR4z";
  const report = passwordHealth(
    [
      { id: "weak", platform: "A", password: "abc123", updatedAt: now },
      { id: "r1", platform: "B", password: strong, updatedAt: now },
      { id: "r2", platform: "C", password: strong, updatedAt: now },
      { id: "old", platform: "D", password: "Kd8&nT3@pQ6^sY1u", updatedAt: now - OLD_AFTER_MS - 1 },
      // changed recently even though last edited long ago? history says when the password was set
      { id: "fresh", platform: "E", password: "Wm5*hB8%cN2&jF7k", updatedAt: 1, history: [{ password: "x", changedAt: now - 1000 }] },
      { id: "prot", platform: "F", password: strong, requirePin: true, updatedAt: now }, // same as r1/r2, but not shown
    ],
    now,
  );
  assert.deepEqual(report.weak.map((e) => e.id), ["weak"]);
  assert.deepEqual(report.reused.map((g) => g.map((e) => e.id)), [["r1", "r2"]]);
  assert.deepEqual(report.old.map((e) => e.id), ["old"]);
  assert.equal(report.skippedProtected, 1);
  assert.equal(report.checked, 5);
  assert.equal(report.score, 20); // only "fresh" is fine
  assert.equal(passwordHealth([{ id: "x", platform: "A", password: strong }], now, new Set(["x"])).score, 0);
});

test("change-password link uses the site, else the platform's domain, never an app package", () => {
  const targets = { Facebook: { domains: ["facebook.com"], packages: [] } };
  assert.equal(changePasswordUrl({ id: "1", platform: "X", password: "p", website: "https://www.example.com/login" }, targets), "https://example.com/.well-known/change-password");
  assert.equal(changePasswordUrl({ id: "2", platform: "Facebook", password: "p", website: "com.facebook.katana" }, targets), "https://facebook.com/.well-known/change-password");
  assert.equal(changePasswordUrl({ id: "3", platform: "Notes", password: "p" }, targets), null);
});

import { cardBrand, formatCardNumber, itemSummary, luhnValid, validExpiry } from "./vault-items.ts";

test("cards: brand, checksum, formatting, expiry, summary never shows the number", () => {
  assert.equal(cardBrand("4111 1111 1111 1111"), "Visa");
  assert.equal(cardBrand("5555555555554444"), "Mastercard");
  assert.equal(cardBrand("378282246310005"), "Amex");
  assert.equal(luhnValid("4111 1111 1111 1111"), true);
  assert.equal(luhnValid("4111 1111 1111 1112"), false);
  assert.equal(formatCardNumber("378282246310005"), "3782 822463 10005");
  const now = new Date(2026, 5, 15); // June 2026
  assert.equal(validExpiry("06", "2026", now), true);
  assert.equal(validExpiry("05", "26", now), false);
  assert.equal(validExpiry("13", "2030", now), false);
  assert.equal(validExpiry("", "", now), true);
  const card = { kind: "card" as const, platform: "Visa", card: { number: "4111111111111111", expMonth: "8", expYear: "2027", cvv: "123" } };
  assert.equal(itemSummary(card), "Visa · •••• 1111 · 08/27");
  assert.ok(!itemSummary(card).includes("4111111111111111") && !itemSummary(card).includes("123"));
  assert.equal(itemSummary({ kind: "note", platform: "Wi-Fi", notes: "secret text" }), "Secure note");
});

test("cards, addresses and notes never act as logins and only match their own kind", () => {
  const card = { id: "c", kind: "card" as const, platform: "Facebook", password: "", website: "facebook.com", card: { number: "4111111111111111" } };
  assert.equal(matchesTarget(card, { webDomain: "facebook.com", packageName: null }, {}), false);
  assert.equal(sameLogin(card, { ...card, card: { number: "4111 1111 1111 1111" } }), true);
  assert.equal(sameLogin(card, { ...card, card: { number: "5555555555554444" } }), false);
  assert.equal(sameLogin(card, { platform: "Facebook", password: "" }), false); // a card is never a login twin
  const n1 = { kind: "note" as const, platform: "Wi-Fi", password: "", notes: "abc" };
  assert.equal(sameLogin(n1, { ...n1 }), true);
  assert.equal(sameLogin(n1, { ...n1, notes: "xyz" }), false);
  const report = passwordHealth([{ ...card, id: "c" }, { id: "n", kind: "note", platform: "N", password: "" }], 0);
  assert.equal(report.checked, 0);
  assert.equal(report.skippedProtected, 0);
});

test("entry check: kinds and their fields are validated", () => {
  const base = { platform: "X", password: "" };
  assert.equal(isValidEntryShape({ ...base, kind: "card", card: { number: "4111", cvv: "1" } }), true);
  assert.equal(isValidEntryShape({ ...base, kind: "card", card: { cvv: "1" } }), false); // no number
  assert.equal(isValidEntryShape({ ...base, kind: "card", card: { number: 4111 } }), false);
  assert.equal(isValidEntryShape({ ...base, kind: "address", address: { city: "Dhaka" } }), true);
  assert.equal(isValidEntryShape({ ...base, kind: "address", address: { city: ["x"] } }), false);
  assert.equal(isValidEntryShape({ ...base, kind: "note" }), true);
  assert.equal(isValidEntryShape({ ...base, kind: "rocket" }), false);
  assert.equal(isValidEntryShape({ ...base, card: { number: "4111" } }), false); // card data on a login
});

import { groupCode, parseTotp, totpCode } from "./totp.ts";

test("2FA codes match the RFC 6238 test values", () => {
  // The RFC's keys are the ASCII strings "1234567890..." (20, 32 and 64 bytes), in base32.
  const b32 = (ascii: string) => {
    const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bits = "";
    for (const c of ascii) bits += c.charCodeAt(0).toString(2).padStart(8, "0");
    return (bits.match(/.{1,5}/g) ?? []).map((b) => A[parseInt(b.padEnd(5, "0"), 2)]).join("");
  };
  const k1 = b32("12345678901234567890");
  const k256 = b32("12345678901234567890123456789012");
  const k512 = b32("1234567890123456789012345678901234567890123456789012345678901234");
  const at = (s: number) => s * 1000;
  assert.equal(totpCode({ secret: k1, digits: 8 }, at(59)).code, "94287082");
  assert.equal(totpCode({ secret: k1, digits: 8 }, at(1111111109)).code, "07081804");
  assert.equal(totpCode({ secret: k1, digits: 8 }, at(20000000000)).code, "65353130"); // counter past 32 bits
  assert.equal(totpCode({ secret: k256, digits: 8, algorithm: "SHA256" }, at(59)).code, "46119246");
  assert.equal(totpCode({ secret: k512, digits: 8, algorithm: "SHA512" }, at(59)).code, "90693936");
  assert.equal(totpCode({ secret: k1 }, at(59)).code, "287082"); // default 6 digits
  assert.equal(totpCode({ secret: k1 }, at(59)).secondsLeft, 1);
  assert.equal(groupCode("287082"), "287 082");
});

test("2FA setup: QR links and plain keys are read, bad ones refused", () => {
  const link = "otpauth://totp/GitHub:ann%40x.com?secret=jbsw y3dp ehpk3pxp&issuer=GitHub&digits=8&period=60";
  assert.deepEqual(parseTotp(link), { secret: "JBSWY3DPEHPK3PXP", digits: 8, period: 60, issuer: "GitHub", account: "ann@x.com" });
  assert.deepEqual(parseTotp("otpauth://totp/ann?secret=JBSWY3DPEHPK3PXP"), { secret: "JBSWY3DPEHPK3PXP", issuer: undefined, account: "ann" });
  assert.deepEqual(parseTotp("  jbsw-y3dp-ehpk-3pxp "), { secret: "JBSWY3DPEHPK3PXP" });
  assert.equal(parseTotp("otpauth://hotp/x?secret=JBSWY3DPEHPK3PXP&counter=1"), null); // counter codes not supported
  assert.equal(parseTotp("JBSW1"), null); // 1 isn't base32
  assert.equal(parseTotp("JBSWY3DP"), null); // too short to be a real key
  assert.equal(parseTotp("otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&digits=12"), null);
  assert.equal(parseTotp("otpauth://totp/x?secret=JBSWY3DPEHPK3PXP&algorithm=MD5"), null);
  assert.ok(isValidEntryShape({ platform: "a", password: "b", totp: { secret: "JBSWY3DPEHPK3PXP" } }));
  assert.ok(!isValidEntryShape({ platform: "a", password: "b", totp: { secret: "nope!" } }));
  assert.ok(!isValidEntryShape({ platform: "a", password: "b", totp: "JBSWY3DPEHPK3PXP" }));
});

test("removing a duplicate never loses a 2FA key", () => {
  const totp = { secret: "JBSWY3DPEHPK3PXP" };
  const { entries } = removeDuplicates(
    [
      { id: "a", platform: "GitHub", email: "a@x.com", password: "p", updatedAt: 1, totp },
      { id: "b", platform: "GitHub", email: "a@x.com", password: "p", updatedAt: 2 },
    ],
    50,
  );
  assert.equal(entries.length, 1);
  assert.equal(entries[0].id, "b");
  assert.deepEqual(entries[0].totp, totp);
  assert.equal(entries[0].updatedAt, 50); // dated, so the other device takes the key too
});

test("2FA keys stay on their device unless switched on for sync", () => {
  const totp = { secret: "JBSWY3DPEHPK3PXP" };
  const base: SyncEntry = { id: "g", platform: "GitHub", email: "a@x.com", password: "p" };
  // Sending: a private key is left out, the login still goes; a switched-on key goes.
  const [sentPrivate] = syncable<SyncEntry>([{ ...base, updatedAt: 1, totp }]);
  assert.equal(sentPrivate.totp, undefined);
  assert.equal(sentPrivate.platform, "GitHub");
  assert.deepEqual(syncable<SyncEntry>([{ ...base, updatedAt: 1, totp, totpSync: true }])[0].totp, totp);

  // Phone keeps a private key; the browser edits the login later (it never had the key).
  const phone: SyncEntry[] = [{ ...base, updatedAt: 1, totp }];
  const fromBrowser: SyncEntry[] = [{ ...base, password: "new", updatedAt: 5 }];
  const onPhone = mergeVaults(phone, [], fromBrowser, [], 9).entries[0];
  assert.equal(onPhone.password, "new");
  assert.deepEqual(onPhone.totp, totp); // the browser's newer copy didn't wipe it
  assert.equal(syncable([onPhone])[0].totp, undefined); // and the reply still doesn't carry it

  // Sharing on: the browser gets the key. Then off again on the phone: the browser drops it.
  const shared: SyncEntry = { ...base, updatedAt: 2, totp, totpSync: true };
  const browser = mergeVaults<SyncEntry>([{ ...base, updatedAt: 1 }], [], syncable([shared]), [], 9).entries[0];
  assert.deepEqual(browser.totp, totp);
  const offAgain = syncable<SyncEntry>([{ ...base, updatedAt: 3, totp }]);
  assert.equal(mergeVaults([browser], [], offAgain, [], 9).entries[0].totp, undefined);

  // A duplicate copy's key carries its own switch, never the kept copy's.
  const { entries } = removeDuplicates<SyncEntry>(
    [
      { ...base, id: "a", updatedAt: 1, totp },
      { ...base, id: "b", updatedAt: 2, totpSync: true },
    ],
    50,
  );
  assert.deepEqual(entries[0].totp, totp);
  assert.equal(entries[0].totpSync, undefined);
  assert.ok(isValidEntryShape({ platform: "a", password: "b", totp, totpSync: true }));
  assert.ok(!isValidEntryShape({ platform: "a", password: "b", totp, totpSync: "yes" }));
});

import { backupAge, backupDue, isBackupFile, makeBackupCode, normalizeBackupCode, openBackup, sealBackup } from "./recovery-kit.ts";

test("emergency kit: backups open only with their code", () => {
  const rnd = (n: number) => randomFillSync(new Uint8Array(n));
  const code = makeBackupCode(rnd);
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){5}$/);
  assert.notEqual(makeBackupCode(rnd), code);

  const entries = [{ id: "1", platform: "GitHub", password: "pw", totp: { secret: "JBSWY3DPEHPK3PXP" } }];
  const file = sealBackup(entries, code, rnd, 1000);
  assert.ok(isBackupFile(file));
  assert.ok(!file.includes("GitHub") && !file.includes("pw\"")); // nothing readable inside
  assert.deepEqual(openBackup(file, code), { entries, createdAt: 1000 });
  // Typed loosely: lower case, spaces, O for 0, I/L for 1.
  const sloppy = code.toLowerCase().replace(/-/g, " ").replace(/0/g, "o").replace(/1/g, "l");
  assert.deepEqual(openBackup(file, sloppy).entries, entries);

  assert.throws(() => openBackup(file, makeBackupCode(rnd)), /doesn't open this backup/);
  assert.throws(() => openBackup(file, "short"), /24 letters/);
  const f = JSON.parse(file);
  f.data = (f.data[0] === "0" ? "1" : "0") + f.data.slice(1); // tampered
  assert.throws(() => openBackup(JSON.stringify(f), code), /doesn't open/);
  assert.throws(() => openBackup("[]", code), /isn't a Vaultly backup/);
  assert.equal(normalizeBackupCode("U".repeat(24)), null); // U isn't in the alphabet

  const day = 86_400_000;
  assert.equal(backupAge(null), "never");
  assert.equal(backupAge(10 * day, 10 * day + 5), "today");
  assert.equal(backupAge(0 + 1, 12 * day + 1), "12 days ago");
  assert.ok(backupDue(null, 3));
  assert.ok(!backupDue(null, 0));
  assert.ok(!backupDue(10 * day, 3, 20 * day));
  assert.ok(backupDue(10 * day, 3, 41 * day));
});

test("duplicate search by key: same answers, items without a key never merge", () => {
  const blank = { id: "c1", kind: "card" as const, platform: "Card", password: "", card: { number: "" } };
  const { entries } = removeDuplicates([blank, { ...blank, id: "c2" }], 50);
  assert.equal(entries.length, 2); // no number: can't tell they're the same card
  assert.equal(planImport([blank], [{ ...blank, id: "c3" }]).toAdd.length, 1);
  const a: SyncEntry = { id: "a", platform: "Epic Games", email: "A@x.com", password: "1", updatedAt: 1 };
  const b: SyncEntry = { id: "b", platform: "epicgames", username: "a@x.com ", password: "2", updatedAt: 2 };
  const c = { id: "c", platform: "Epic-Games", email: "a@x.com", password: "3", updatedAt: 3, noSync: true };
  const r = removeDuplicates<SyncEntry>([a, b, c], 50);
  assert.deepEqual(r.entries.map((e) => e.id), ["b", "c"]); // newest synced copy kept; noSync left alone
  assert.equal(planImport([a], [b, { ...b, id: "d" }]).duplicates, 2);
});

test("saved themes from before the redesign map to the new ones", () => {
  assert.equal(themeFromStored("navy-night"), "navy-night");
  assert.equal(themeFromStored(null), "system");
  assert.equal(themeFromStored("nope"), "system");
  assert.equal(themeFromStored("toString"), "system");
  for (const old of ["light", "dark"]) assert.ok(THEMES.some((t) => t.id === themeFromStored(old)));
});

import { existsSync } from "node:fs";
import themeIcons from "../plugins/with-theme-icons.js";

test("every theme has a launcher icon, and running the plugin twice changes nothing", () => {
  assert.deepEqual(themeIcons.ICON_THEMES, THEMES.map((t) => t.id));
  const res = "modules/vaultly-icon/android/src/main/res/";
  for (const id of themeIcons.ICON_THEMES) {
    const name = `ic_launcher_${id.replaceAll("-", "_")}`;
    assert.ok(existsSync(`${res}mipmap-anydpi-v26/${name}.xml`), name);
    assert.ok(existsSync(`${res}mipmap-xxxhdpi/${name}.png`), name);
  }

  const filter = (kind: string, name: string) => ({ action: [{ $: { "android:name": `android.intent.action.${kind}` } }], category: [{ $: { "android:name": `android.intent.category.${name}` } }] });
  const app: any = { $: {}, activity: [{ $: { "android:name": ".MainActivity" }, "intent-filter": [filter("MAIN", "LAUNCHER"), filter("VIEW", "BROWSABLE")] }] };
  themeIcons.addIcons(app);
  const once = structuredClone(app);
  const on = app["activity-alias"].filter((a: any) => a.$["android:enabled"] === "true");
  assert.deepEqual(on.map((a: any) => a.$["android:name"]), [".MainActivity"]);
  assert.equal(app.activity[0]["intent-filter"].length, 1); // the deep link stays, the launcher entry moved

  themeIcons.removeIcons(app);
  assert.equal(app.activity[0].$["android:name"], ".MainActivity");
  themeIcons.addIcons(app);
  assert.deepEqual(app, once);
});

import { parseCsv, readImportFile } from "./import-file.ts";
import { addressFromPage, sameAddress } from "./vault-items.ts";

test("csv: quotes, escaped quotes, commas and line breaks inside fields", () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, y","say ""hi""\nthere"\n'), [
    ["a", "b"],
    ["x, y", 'say "hi"\nthere'],
  ]);
});

/** Without updatedAt, which is the time of the import. */
const read = (file: string) => {
  const { entries, invalid } = readImportFile(file);
  return { invalid, entries: entries.map(({ updatedAt, ...e }) => (assert.ok(updatedAt > 0), e)) };
};

test("import: browser CSV keeps web and Android app logins, skips empty passwords", () => {
  const { entries, invalid } = read(
    "\uFEFFname,url,username,password,note\n" +
      "github.com,https://github.com/session,me, pw1 ,\n" +
      "app,android://abc@com.app.one/,me,pw2,\n" +
      "empty.com,https://empty.com/,me,,\n",
  );
  assert.equal(invalid, 1);
  assert.deepEqual(entries, [
    { platform: "GitHub", username: "me", password: " pw1 ", website: "github.com" }, // spaces belong to the password
    { platform: "app", username: "me", password: "pw2", website: "com.app.one" },
  ]);
  assert.throws(() => readImportFile("a,b\n1,2"));
});

test("import: CSV from 1Password, LastPass, Proton Pass, Dashlane, KeePassXC and Bitwarden", () => {
  const KEY = "JBSWY3DPEHPK3PXP";
  const one = (csv: string) => read(csv).entries[0];
  const want = { platform: "My shop", email: "me@x.com", password: 'p,"w', website: "shop.example.com", notes: "hello", totp: { secret: KEY } };
  const link = `otpauth://totp/Shop:me?secret=${KEY}&issuer=Shop`;
  assert.deepEqual(one(`Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\nMy shop,https://shop.example.com/in,me@x.com,"p,""w",${link},false,false,,hello`), want);
  assert.deepEqual(one(`url,username,password,totp,extra,name,grouping,fav\nhttps://shop.example.com,me@x.com,"p,""w",${KEY},hello,My shop,,0`), want);
  assert.deepEqual(one(`type,name,url,email,username,password,note,totp,createTime,modifyTime\nlogin,My shop,https://shop.example.com,me@x.com,,"p,""w",hello,${link},1,1`), want);
  assert.deepEqual(one(`username,username2,username3,title,password,note,url,category,otpUrl\nme@x.com,,,My shop,"p,""w",hello,https://shop.example.com,,${link}`), want);
  assert.deepEqual(one(`"Group","Title","Username","Password","URL","Notes","TOTP"\n"Root","My shop","me@x.com","p,""w","https://shop.example.com","hello","${link}"`), want);
  assert.deepEqual(
    one(`folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n,,login,My shop,hello,,1,"https://shop.example.com,https://b.com",me@x.com,"p,""w",${KEY}`),
    { ...want, requirePin: true },
  );
  // a LastPass secure note
  assert.deepEqual(one("url,username,password,totp,extra,name,grouping,fav\nhttp://sn,,,,door 1234,Office,,0"), { kind: "note", platform: "Office", password: "", notes: "door 1234" });
});

test("import: Bitwarden JSON logins, cards, identities and notes; encrypted and zipped files are refused", () => {
  const items = [
    { type: 1, name: "GitHub", notes: null, reprompt: 0, fields: [{ name: "PIN", value: "99", type: 1 }], login: { uris: [{ match: null, uri: "androidapp://com.github.android" }, { match: null, uri: "https://github.com" }], username: "me", password: "pw", totp: "steam://ABC" } },
    { type: 2, name: "Wifi", notes: "home123", secureNote: { type: 0 } },
    { type: 3, name: "Visa", card: { cardholderName: "T M", brand: "Visa", number: "4111 1111 1111 1111", expMonth: "4", expYear: "2030", code: "123" } },
    { type: 4, name: "Me", identity: { firstName: "Testy", middleName: null, lastName: "McTest", address1: "1 Example St", city: "Springfield", postalCode: "62701", ssn: "000" } },
    { type: 1, name: "Nothing", login: {} },
    "junk",
  ];
  const { entries, invalid } = read(JSON.stringify({ encrypted: false, folders: [], items }));
  assert.equal(invalid, 2);
  assert.deepEqual(entries, [
    { platform: "GitHub", username: "me", password: "pw", website: "github.com", notes: "PIN: 99\n2FA key: steam://ABC" },
    { kind: "note", platform: "Wifi", password: "", notes: "home123" },
    { kind: "card", platform: "Visa", password: "", card: { holder: "T M", number: "4111111111111111", expMonth: "04", expYear: "2030", cvv: "123" } },
    { kind: "address", platform: "Me", password: "", address: { fullName: "Testy McTest", line1: "1 Example St", city: "Springfield", postalCode: "62701" }, notes: "SSN: 000" },
  ]);
  assert.throws(() => readImportFile('{"encrypted":true,"passwordProtected":true,"data":"x"}'), /encrypted/);
  assert.throws(() => readImportFile("PK\u0003\u0004zip"), /zipped/);
  assert.throws(() => readImportFile('{"vaults":{}}'));
});

test("import: skipped logins that differ in the file are counted", () => {
  const vault = [
    { platform: "Github", username: "me", password: "a", website: "github.com" },
    { platform: "Shop", username: "me", password: "b" },
  ];
  const { toAdd, duplicates, different } = planImport(vault, [
    { platform: "Work code", username: "me", password: "a", website: "github.com" }, // same login under another name
    { platform: "Shop", username: "me", password: "b", totp: { secret: "X" } }, // the file has a 2FA key
    { platform: "Shop", username: "me", password: "new" },
    { platform: "Work code", username: "me", password: "other", website: "github.com" }, // a different login on that site
  ]);
  assert.deepEqual([toAdd.map((e) => e.password), duplicates, different], [["other"], 3, 2]);
  assert.equal(importSummary(1, 3, 0, 2), "Imported 1 · Already saved 3 (2 differ in the file)");
});

test("addresses from pages: complete ones only, and not offered when already saved", () => {
  const saved = { fullName: "Testy McTest", line1: "1 Example Street", line2: "Flat 2", city: "Springfield", region: "Illinois", postalCode: "62701" };
  assert.equal(sameAddress(saved, { line1: "1 example street,", city: "Springfield", region: "IL" }), true);
  assert.equal(sameAddress(saved, { ...saved, line2: "Flat 3" }), false);
  assert.equal(sameAddress(saved, { ...saved, fullName: "Someone Else" }), false);
  assert.equal(sameAddress({ city: "Springfield" }, { city: "Springfield" }), false);
  assert.equal(addressFromPage({ line1: "1 Example Street" }), null);
  assert.equal(addressFromPage("x"), null);
  assert.deepEqual(addressFromPage({ line1: " 1 A St ", city: "B", region: "", phone: 5, cvv: "123" }), { line1: "1 A St", city: "B" });
});

import { loginToUpdate, looksLikePassword,
  pickPasswords, type PasswordField } from "./autofill-match.ts";

test("change-password forms: the new password is picked, not the current one", () => {
  const f = (value: string, hint: PasswordField["hint"] = null): PasswordField => ({ value, hint });
  const change = { password: "new", current: "old" };
  assert.deepEqual(pickPasswords([f("old"), f("new"), f("new")]), change);
  assert.deepEqual(pickPasswords([f("old"), f("new")]), change);
  assert.deepEqual(pickPasswords([f("old", "current"), f("new", "new"), f("new", "new")]), change);
  assert.deepEqual(pickPasswords([f("new", "new"), f("new", "new"), f("old", "current")]), change); // any order when labelled
  assert.deepEqual(pickPasswords([f("old"), f("new", "new"), f("new")]), change);
  assert.deepEqual(pickPasswords([f("only", "current"), f("", "new")]), { password: "only" }); // a login
  assert.deepEqual(pickPasswords([f("a"), f("a")]), { password: "a" }); // sign-up or reset
  assert.deepEqual(pickPasswords([f("a", "new"), f("a", "new")]), { password: "a" });
  assert.equal(pickPasswords([f("old"), f("new"), f("typo")]), null);
  assert.equal(pickPasswords([f("old", "current"), f("new", "new"), f("typo", "new")]), null);
  assert.equal(pickPasswords([f("")]), null);
});

test("the login to update: by name, else by its current password, else the user is asked", () => {
  const fb = { webDomain: "accountscenter.facebook.com", packageName: null };
  const a = { platform: "Facebook", email: "a@x.com", password: "one" };
  const b = { platform: "Facebook", email: "b@x.com", password: "two" };
  const other = { platform: "Netflix", email: "a@x.com", password: "one" };
  const find = (username: string, password: string, current?: string, all = [a, b, other]) =>
    loginToUpdate(all, fb, { username, password, current }, PLATFORM_TARGETS);
  assert.deepEqual(find("a@x.com", "new"), { entry: a, choices: [] });
  assert.deepEqual(find("", "new", "two"), { entry: b, choices: [] });
  assert.deepEqual(find("search text", "new", "two"), { entry: b, choices: [] });
  assert.deepEqual(find("", "new", "unknown"), { choices: [a, b] }); // never another site's login
  assert.deepEqual(find("", "new", "one", [a, { ...b, password: "one" }, other]).choices.length, 2);
  assert.deepEqual(find("", "new"), { choices: [a, b] }); // reset form
  assert.deepEqual(find("", "two"), { entry: b, choices: [] }); // already saved
  assert.deepEqual(find("c@x.com", "new"), { choices: [] }); // a new account
  assert.deepEqual(find("", "new", "old", []), { choices: [] });
});

test("looksLikePassword: a password shown as text, not a username box", () => {
  for (const n of ["newPassword", "confirm password", "user_pwd", "userPassword", "passwd2"]) assert.ok(looksLikePassword([n]), n);
  for (const n of ["username", "email", "passwordResetEmail", "passport", "password hint"]) assert.ok(!looksLikePassword([n]), n);
  assert.ok(!looksLikePassword(["username", "Username and password"]));
});
