package expo.modules.vaultlyautofill

import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class VaultlyAutofillModule : Module() {
  private val syncServer = SyncServer { id, path, body ->
    sendEvent("onSyncRequest", mapOf("id" to id, "path" to path, "body" to body))
  }

  override fun definition() = ModuleDefinition {
    Name("VaultlyAutofill")

    // ---- browser sync: a local server, answered from JS ----
    Events("onSyncRequest")

    Function("startSyncServer") { port: Int -> syncServer.start(port) }

    Function("stopSyncServer") { syncServer.stop() }

    Function("respondSync") { id: String, status: Int, body: String -> syncServer.respond(id, status, body) }

    Function("localAddress") { SyncServer.localAddress() }

    OnDestroy { syncServer.stop() }

    // True when Vaultly is the phone's selected autofill service.
    Function("isEnabled") {
      val context = appContext.reactContext ?: return@Function false
      val selected = Settings.Secure.getString(context.contentResolver, "autofill_service")
      val ours = ComponentName(context, VaultlyAutofillService::class.java)
      selected != null &&
        (selected == ours.flattenToString() || selected == ours.flattenToShortString())
    }

    // Opens the system screen where the user picks Vaultly as autofill service.
    Function("openSettings") {
      val context = appContext.reactContext ?: return@Function false
      val intent = Intent(
        Settings.ACTION_REQUEST_SET_AUTOFILL_SERVICE,
        Uri.parse("package:${context.packageName}")
      ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
      true
    }

    // Which app/site asked for a login; null when not launched by autofill.
    Function("getRequest") {
      val activity = appContext.currentActivity as? VaultlyAutofillActivity
        ?: return@Function null
      mapOf(
        "mode" to activity.mode,
        "packageName" to activity.targetPackage,
        "webDomain" to activity.targetDomain,
        "usernameKind" to activity.usernameKind,
        "username" to activity.saveUsername,
        "passwords" to activity.savePasswords.mapIndexed { i, value ->
          mapOf("value" to value, "hint" to activity.savePasswordHints.getOrNull(i)?.ifEmpty { null })
        }
      )
    }

    Function("finishWithCredentials") { username: String, password: String ->
      (appContext.currentActivity as? VaultlyAutofillActivity)
        ?.finishWithCredentials(username, password)
    }

    Function("cancel") {
      (appContext.currentActivity as? VaultlyAutofillActivity)?.cancelAutofill()
    }
  }
}
