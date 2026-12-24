package expo.modules.vaultlyicon

import android.app.Activity
import android.app.ActivityManager
import android.app.Application
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Shows the launcher icon of the chosen theme. Each icon is an activity-alias
 * (plugins/with-theme-icons.js) and only one is enabled. Some phones close the app
 * when that changes, so it happens only after the user has left the app.
 */
class VaultlyIconModule : Module() {
  @Volatile private var theme: String? = null
  private val started = mutableSetOf<Activity>()

  private val callbacks = object : Application.ActivityLifecycleCallbacks {
    override fun onActivityStarted(activity: Activity) {
      started.add(activity)
    }

    override fun onActivityStopped(activity: Activity) {
      started.remove(activity)
      // A failure keeps the old icon; the next time the app is left tries again.
      runCatching { if (userLeft(activity)) applyIcon(activity) }
    }

    override fun onActivityCreated(activity: Activity, state: Bundle?) {}
    override fun onActivityResumed(activity: Activity) {}
    override fun onActivityPaused(activity: Activity) {}
    override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) {}
    override fun onActivityDestroyed(activity: Activity) {}
  }

  override fun definition() = ModuleDefinition {
    Name("VaultlyIcon")

    OnCreate { application()?.registerActivityLifecycleCallbacks(callbacks) }

    OnDestroy { application()?.unregisterActivityLifecycleCallbacks(callbacks) }

    Function("setThemeIcon") { id: String -> theme = id }
  }

  private fun application() = appContext.reactContext?.applicationContext as? Application

  /** False for a turned-off screen, an autofill request, or a file picker or share sheet on top of the app. */
  private fun userLeft(activity: Activity): Boolean {
    if (!activity.javaClass.name.endsWith(MAIN_ACTIVITY) || activity.isChangingConfigurations || started.isNotEmpty()) return false
    val power = activity.getSystemService(Context.POWER_SERVICE) as PowerManager
    if (!power.isInteractive) return false
    val tasks = (activity.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).appTasks
    val task = tasks.map { it.taskInfo }.find { it.baseActivity?.packageName == activity.packageName }
    return task?.topActivity?.packageName.let { it == null || it == activity.packageName }
  }

  private fun applyIcon(activity: Activity) {
    val id = theme ?: return
    val pm = activity.packageManager
    val prefix = activity.javaClass.name.removeSuffix(MAIN_ACTIVITY)
    val wanted = if (id == "tangerine") "$prefix.MainActivity"
      else "$prefix.icon." + id.split("-").joinToString("") { it.replaceFirstChar(Char::uppercase) }

    val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setPackage(activity.packageName)
    val entries = pm.queryIntentActivities(launcher, PackageManager.MATCH_DISABLED_COMPONENTS)
      .map { it.activityInfo }
      .filter { it.name == "$prefix.MainActivity" || it.name.startsWith("$prefix.icon.") }
    if (entries.none { it.name == wanted }) return // never end up without an icon

    // Enabling comes first, so there is always at least one icon.
    val changes = entries.filter { isOn(pm, it) != (it.name == wanted) }.sortedByDescending { it.name == wanted }
    if (changes.isEmpty()) return
    if (Build.VERSION.SDK_INT >= 33) {
      pm.setComponentEnabledSettings(changes.map {
        PackageManager.ComponentEnabledSetting(component(it), state(it.name == wanted), PackageManager.DONT_KILL_APP)
      })
    } else {
      changes.forEach { pm.setComponentEnabledSetting(component(it), state(it.name == wanted), PackageManager.DONT_KILL_APP) }
    }
  }

  private fun component(info: ActivityInfo) = ComponentName(info.packageName, info.name)

  private fun state(on: Boolean) =
    if (on) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED

  private fun isOn(pm: PackageManager, info: ActivityInfo) = when (pm.getComponentEnabledSetting(component(info))) {
    PackageManager.COMPONENT_ENABLED_STATE_DEFAULT -> info.enabled // as the manifest says
    PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
    else -> false
  }

  private companion object {
    const val MAIN_ACTIVITY = ".VaultlyActivity"
  }
}
