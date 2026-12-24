// Last step of `npm run build:local`: puts the release APK in installable/, named by version.
// Paths are relative to the project root, where npm runs scripts.
const fs = require("node:fs");
const path = require("node:path");

const from = path.resolve("android/app/build/outputs/apk/release");
const to = path.resolve("installable");

// Written by Gradle, so the name always matches the version inside the APK.
const { versionName, outputFile } = JSON.parse(
  fs.readFileSync(path.join(from, "output-metadata.json"), "utf8"),
).elements[0];

const name = `Vaultly-v${versionName}.apk`;
fs.mkdirSync(to, { recursive: true });
fs.copyFileSync(path.join(from, outputFile), path.join(to, name));
console.log(`APK ready: installable/${name}`);
