// One launcher entry per theme, so the app icon can follow the theme. Android only
// shows icons that are in the manifest; modules/vaultly-icon turns one on at a time.
//
// Never remove or rename an entry after a release: it may be the one in use on
// someone's phone. Tangerine keeps the app's first entry name, .MainActivity, so
// home screen shortcuts survive the update.
const { AndroidConfig, withDangerousMod, withFinalizedMod, withMainActivity } = require("expo/config-plugins");
const { readAndroidManifestAsync, writeAndroidManifestAsync, getMainApplicationOrThrow } = AndroidConfig.Manifest;

const ICON_THEMES = [
  "tangerine", "sunset", "coral-reef", "butter", "ocean", "matcha", "grape",
  "midnight-orange", "navy-night", "plum-dusk", "amoled-orange", "amoled-mint", "amoled-mono",
];
const ENTRY = ".MainActivity";
const ACTIVITY = ".VaultlyActivity";
// The icons open this invisible step, which hands over to the real activity. When an
// entry is turned off, Android closes whatever was opened through it: without the step
// that would be the app itself, with the unlocked vault and any unsaved form.
const LAUNCH = ".LaunchActivity";
const KOTLIN = `
class VaultlyActivity : MainActivity()

/** Opened by the launcher icons, see plugins/with-theme-icons.js. */
class LaunchActivity : android.app.Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val open = android.content.Intent(intent)
      .setClass(this, VaultlyActivity::class.java)
      .setFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
    val options = android.app.ActivityOptions.makeBasic()
    if (Build.VERSION.SDK_INT >= 33) options.setSplashScreenStyle(android.window.SplashScreen.SPLASH_SCREEN_STYLE_ICON)
    startActivity(open, options.toBundle())
    finish()
  }
}
`;

const launcherFilter = () => ({
  action: [{ $: { "android:name": "android.intent.action.MAIN" } }],
  category: [{ $: { "android:name": "android.intent.category.LAUNCHER" } }],
});
const isLauncher = (filter) => filter.category?.some((c) => c.$["android:name"] === "android.intent.category.LAUNCHER");
const pascal = (id) => id.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join("");
const mipmap = (id) => `@mipmap/ic_launcher_${id.replaceAll("-", "_")}`;

function addIcons(app) {
  const activity = app.activity.find((a) => a.$["android:name"] === ENTRY);
  if (!activity) throw new Error(`with-theme-icons: ${ENTRY} is not in AndroidManifest.xml`);
  activity.$["android:name"] = ACTIVITY;
  activity["intent-filter"] = activity["intent-filter"].filter((f) => !isLauncher(f));
  app.activity.push({
    $: {
      "android:name": LAUNCH,
      "android:exported": "false",
      "android:excludeFromRecents": "true",
      "android:taskAffinity": "",
      "android:theme": "@android:style/Theme.NoDisplay",
    },
  });
  app["activity-alias"] = ICON_THEMES.map((id, i) => ({
    $: {
      "android:name": i === 0 ? ENTRY : `.icon.${pascal(id)}`,
      "android:targetActivity": LAUNCH,
      "android:enabled": String(i === 0),
      "android:exported": "true",
      "android:icon": mipmap(id),
      "android:roundIcon": mipmap(id),
    },
    "intent-filter": [launcherFilter()],
  }));
  app.$["android:icon"] = app.$["android:roundIcon"] = mipmap(ICON_THEMES[0]);
}

/** Expo looks for an activity called .MainActivity when it runs again on the same android folder. */
function removeIcons(app) {
  const activity = app.activity?.find((a) => a.$["android:name"] === ACTIVITY);
  if (!activity) return;
  activity.$["android:name"] = ENTRY;
  activity["intent-filter"] = [launcherFilter(), ...(activity["intent-filter"] ?? [])];
  app.activity = app.activity.filter((a) => a.$["android:name"] !== LAUNCH);
  delete app["activity-alias"];
}

const editManifest = (edit) => [
  "android",
  async (config) => {
    const file = await AndroidConfig.Paths.getAndroidManifestAsync(config.modRequest.projectRoot);
    const manifest = await readAndroidManifestAsync(file);
    edit(getMainApplicationOrThrow(manifest));
    await writeAndroidManifestAsync(file, manifest);
    return config;
  },
];

function withThemeIcons(config) {
  config = withDangerousMod(config, editManifest(removeIcons)); // runs before Expo's changes
  config = withMainActivity(config, (config) => {
    // The alias takes the name MainActivity, so the real activity needs its own class.
    const original = config.modResults.contents.split("\nclass VaultlyActivity")[0].trimEnd();
    if (!/^(open )?class MainActivity\b/m.test(original)) throw new Error("with-theme-icons: class MainActivity not found");
    config.modResults.contents = `${original.replace(/^class MainActivity\b/m, "open class MainActivity")}\n${KOTLIN}`;
    return config;
  });
  return withFinalizedMod(config, editManifest(addIcons)); // runs after them
};

module.exports = withThemeIcons;
module.exports.ICON_THEMES = ICON_THEMES;
module.exports.addIcons = addIcons;
module.exports.removeIcons = removeIcons;
