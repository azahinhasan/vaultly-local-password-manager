import assert from "node:assert/strict";
import test from "node:test";
import { loginsFromBrowserCsv, parseCsv } from "./csv.ts";
import { identifierFields, newEntry } from "./entries.ts";
import { createVault, exportKey, importKey, openVault, sealVault, unlockVault } from "./vault.ts";

test("vault: right password opens, wrong password and tampering fail", async () => {
  const { key, stored } = await createVault("correct horse battery");
  const entry = newEntry("https://github.com/login", "me@x.com", "s3cret");
  const sealed = await sealVault([entry], key, stored.salt);
  assert.ok(!sealed.data.includes("s3cret"));

  const { entries } = await unlockVault(sealed, "correct horse battery");
  assert.deepEqual(entries, [entry]);
  await assert.rejects(unlockVault(sealed, "wrong password"));

  const flipped = { ...sealed, data: (sealed.data[0] === "A" ? "B" : "A") + sealed.data.slice(1) };
  await assert.rejects(openVault(flipped, key));

  // the session copy of the key still opens the vault
  assert.deepEqual(await openVault(sealed, await importKey(await exportKey(key))), [entry]);
});

test("csv: quotes, escaped quotes, commas and line breaks inside fields", () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, y","say ""hi""\nthere"\n'), [
    ["a", "b"],
    ["x, y", 'say "hi"\nthere'],
  ]);
});

test("csv: Chrome export keeps web logins, skips android and empty passwords", () => {
  const csv =
    "\uFEFFname,url,username,password,note\n" +
    "github.com,https://github.com/session,me,pw1,\n" +
    "app,android://abc@com.app/,me,pw2,\n" +
    "empty.com,https://empty.com/,me,,\n";
  const { logins, invalid } = loginsFromBrowserCsv(csv);
  assert.equal(logins.length, 1);
  assert.equal(invalid, 2);
  assert.equal(logins[0].password, "pw1");
  assert.throws(() => loginsFromBrowserCsv("a,b\n1,2"));
});

test("new entries: platform from the site, identifier kind, synced by default", () => {
  const gh = newEntry("https://www.github.com/login", "me", "pw");
  assert.equal(gh.website, "github.com");
  assert.equal(gh.username, "me");
  assert.equal(gh.noSync, undefined); // sync is on unless turned off
  assert.equal(newEntry("https://mail.example.co.uk/", "", "pw").platform, "Example");
  assert.deepEqual(identifierFields("a@b.com"), { email: "a@b.com" });
  assert.deepEqual(identifierFields("+880 1711-000000"), { phone: "+880 1711-000000" });
  assert.deepEqual(identifierFields(" "), {});
});

import { bytesToHex } from "@noble/ciphers/utils.js";
import { pbkdf2 } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { hashEntryPin, makeEntryPin, throttleMs } from "./vault.ts";

test("a login's own PIN hashes exactly like the app's, so protected logins sync", async () => {
  const salt = "a1b2c3d4e5f60718293a4b5c6d7e8f90";
  // the app's hashPin: PBKDF2-SHA256, 10,000 rounds, 32 bytes, hex
  const app = bytesToHex(pbkdf2(sha256, "123456", salt, { c: 10_000, dkLen: 32 }));
  assert.equal(await hashEntryPin("123456", salt), app);

  const made = await makeEntryPin("654321");
  assert.match(made.salt, /^[0-9a-f]{32}$/);
  assert.equal(await hashEntryPin("654321", made.salt), made.hash);
  assert.notEqual(await hashEntryPin("654320", made.salt), made.hash);
});

test("wait between wrong PINs: none for 4, then 30 s steps up to 5 min", () => {
  assert.equal(throttleMs(4), 0);
  assert.equal(throttleMs(5), 30_000);
  assert.equal(throttleMs(6), 60_000);
  assert.equal(throttleMs(50), 300_000);
});
