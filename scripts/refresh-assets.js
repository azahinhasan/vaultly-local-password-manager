// Gradle reuses Expo's list of packed fonts and images even after they change, and
// anything missing from it doesn't load. Deleting the generated list makes it fresh.
const fs = require("fs");

fs.rmSync("android/app/build/generated/assets/createReleaseUpdatesResources", { recursive: true, force: true });
