package expo.modules.vaultlyautofill

import android.app.PendingIntent
import android.app.assist.AssistStructure
import android.content.Intent
import android.content.IntentSender
import android.os.Build
import android.os.CancellationSignal
import android.service.autofill.AutofillService
import android.service.autofill.Dataset
import android.service.autofill.FillCallback
import android.service.autofill.FillRequest
import android.service.autofill.FillResponse
import android.service.autofill.SaveCallback
import android.service.autofill.SaveInfo
import android.service.autofill.SaveRequest
import android.text.InputType
import android.view.autofill.AutofillId
import android.widget.RemoteViews
import androidx.annotation.RequiresApi

/**
 * The vault is encrypted and locked here, so this service never reads saved
 * credentials. Filling: it finds the login fields and offers one "Unlock
 * Vaultly" suggestion; the unlock + pick happens in [VaultlyAutofillActivity].
 * Saving: when a login/registration form is submitted, Android shows its
 * "Save to Vaultly?" prompt and hands the typed values to [onSaveRequest],
 * which passes them to the same activity to be stored in the encrypted vault.
 */
@RequiresApi(Build.VERSION_CODES.O)
class VaultlyAutofillService : AutofillService() {

  override fun onFillRequest(
    request: FillRequest,
    cancellationSignal: CancellationSignal,
    callback: FillCallback
  ) {
    val structure = request.fillContexts.lastOrNull()?.structure
    if (structure == null) {
      callback.onSuccess(null)
      return
    }

    val parsed = FieldParser().parse(structure)
    // Nothing to fill, or it's our own app (the PIN screen must not autofill).
    if ((parsed.usernameId == null && parsed.passwordId == null) || parsed.packageName == packageName) {
      callback.onSuccess(null)
      return
    }

    // One suggestion per password box, each filling the box it's shown on. The
    // main one is also shown on the username box.
    val response = FillResponse.Builder()
    val targets = listOf(parsed.passwordId) + parsed.otherPasswordIds.take(MAX_OTHER_PASSWORDS)
    targets.forEachIndexed { i, passwordId ->
      val presentation = RemoteViews(packageName, android.R.layout.simple_list_item_1).apply {
        setTextViewText(android.R.id.text1, "Unlock Vaultly")
      }
      val dataset = Dataset.Builder(presentation).setAuthentication(unlockSender(parsed, passwordId, i))
      // Values are placeholders; the real ones come back from the activity.
      if (i == 0) parsed.usernameId?.let { dataset.setValue(it, null) }
      passwordId?.let { dataset.setValue(it, null) }
      response.addDataset(dataset.build())
    }

    saveInfo(parsed)?.let { response.setSaveInfo(it) }
    callback.onSuccess(response.build())
  }

  private fun unlockSender(parsed: Parsed, passwordId: AutofillId?, index: Int): IntentSender {
    val intent = Intent(this, VaultlyAutofillActivity::class.java)
      .putExtra(VaultlyAutofillActivity.EXTRA_PACKAGE, parsed.packageName)
      .putExtra(VaultlyAutofillActivity.EXTRA_DOMAIN, parsed.webDomain)
      .putExtra(VaultlyAutofillActivity.EXTRA_USERNAME_ID, parsed.usernameId)
      .putExtra(VaultlyAutofillActivity.EXTRA_PASSWORD_ID, passwordId)
      .putExtra(VaultlyAutofillActivity.EXTRA_USERNAME_KIND, parsed.usernameKind)
    // Mutable: the system adds its own extras before launching the activity.
    return PendingIntent.getActivity(
      this,
      REQUEST_CODE + index,
      intent,
      PendingIntent.FLAG_CANCEL_CURRENT or PendingIntent.FLAG_MUTABLE
    ).intentSender
  }

  /** Asks Android to offer "Save to Vaultly?" once this form is submitted. */
  private fun saveInfo(parsed: Parsed): SaveInfo? {
    val type = SaveInfo.SAVE_DATA_TYPE_USERNAME or SaveInfo.SAVE_DATA_TYPE_PASSWORD
    val passwordIds = listOfNotNull(parsed.passwordId) + parsed.otherPasswordIds
    if (passwordIds.isEmpty()) {
      // The first step of a two-step login: nothing to save yet, but Android keeps
      // the username for the password step.
      val usernameId = parsed.usernameId
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || usernameId == null) return null
      return SaveInfo.Builder(SaveInfo.SAVE_DATA_TYPE_USERNAME, arrayOf(usernameId))
        .setFlags(SaveInfo.FLAG_DELAY_SAVE)
        .build()
    }
    // Any password box that was typed in is enough: a required one that stays empty
    // (hidden, or in another form on the page) would stop Android from asking.
    val save = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      SaveInfo.Builder(type).setOptionalIds(passwordIds.toTypedArray())
    } else {
      SaveInfo.Builder(type, arrayOf(passwordIds.first()))
    }
    // Many apps close the login screen on success instead of submitting.
    return save.setFlags(SaveInfo.FLAG_SAVE_ON_ALL_VIEWS_INVISIBLE).build()
  }

  override fun onSaveRequest(request: SaveRequest, callback: SaveCallback) {
    val steps = request.fillContexts.map { FieldParser().parse(it.structure, typedOnly = true) }
    val parsed = steps.lastOrNull { it.passwordTexts.isNotEmpty() }
    // A two-step login has the username in an earlier step.
    val named = if (parsed?.usernameText != null) parsed else {
      steps.lastOrNull { it.usernameText != null && it.webDomain == parsed?.webDomain && it.packageName == parsed?.packageName }
    }
    if (parsed == null || parsed.packageName == packageName) {
      callback.onSuccess()
      return
    }

    // The vault is locked, so hand the values to the unlock screen, which
    // stores them once you authenticate. Needs API 28; older phones skip it.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
      callback.onSuccess()
      return
    }
    val saveIntent = Intent(this, VaultlyAutofillActivity::class.java)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      .putExtra(VaultlyAutofillActivity.EXTRA_MODE, VaultlyAutofillActivity.MODE_SAVE)
      .putExtra(VaultlyAutofillActivity.EXTRA_PACKAGE, parsed.packageName)
      .putExtra(VaultlyAutofillActivity.EXTRA_DOMAIN, parsed.webDomain)
      .putExtra(VaultlyAutofillActivity.EXTRA_SAVE_USERNAME, named?.usernameText)
      // All of them: the app works out which is the new one (pickPasswords).
      .putExtra(VaultlyAutofillActivity.EXTRA_SAVE_PASSWORDS, parsed.passwordTexts.toTypedArray())
      .putExtra(VaultlyAutofillActivity.EXTRA_SAVE_PASSWORD_HINTS, parsed.passwordHints.toTypedArray())
      .putExtra(VaultlyAutofillActivity.EXTRA_USERNAME_KIND, named?.usernameKind)
    val sender = PendingIntent.getActivity(
      this,
      SAVE_REQUEST_CODE,
      saveIntent,
      PendingIntent.FLAG_CANCEL_CURRENT or PendingIntent.FLAG_IMMUTABLE
    ).intentSender
    callback.onSuccess(sender)
  }

  companion object {
    private const val SAVE_REQUEST_CODE = 4218
    /** The first of [MAX_OTHER_PASSWORDS] + 1 codes in a row. */
    private const val REQUEST_CODE = 4300
    private const val MAX_OTHER_PASSWORDS = 5
  }
}

private class Parsed {
  var packageName: String? = null
  var webDomain: String? = null
  var usernameId: AutofillId? = null
  var passwordId: AutofillId? = null
  var usernameText: String? = null
  /** "phone", "email", "username" or "any" (e.g. "Mobile number or email"). */
  var usernameKind: String? = null
  val otherPasswordIds = mutableListOf<AutofillId>()
  /** Every filled-in password field in page order, and what each is for: "new", "current" or "". */
  val passwordTexts = mutableListOf<String>()
  val passwordHints = mutableListOf<String>()
}

/** Finds the password fields and the username/email field that goes with them. */
@RequiresApi(Build.VERSION_CODES.O)
private class FieldParser {
  private class Field(
    val id: AutofillId,
    val text: String?,
    val kind: Kind,
    val detail: String?,
    val isWeb: Boolean,
    val visible: Boolean,
    val focused: Boolean
  )

  private val result = Parsed()
  private val fields = mutableListOf<Field>()

  /** typedOnly: for saving, where empty fields say nothing. */
  fun parse(structure: AssistStructure, typedOnly: Boolean = false): Parsed {
    result.packageName = structure.activityComponent?.packageName
    for (i in 0 until structure.windowNodeCount) {
      visit(structure.getWindowNodeAt(i).rootViewNode)
    }
    if (typedOnly) fields.removeAll { it.text.isNullOrBlank() }

    // Pages keep hidden password boxes (a sign-up form, a trap for bots), so the
    // one the user is on comes first, then one they can see.
    val passwords = fields.filter { it.kind == Kind.PASSWORD }
    val main = passwords.firstOrNull { it.focused && !typedOnly }
      ?: passwords.firstOrNull { it.visible }
      ?: passwords.firstOrNull()
    result.passwordId = main?.id
    passwords.filter { it !== main }.mapTo(result.otherPasswordIds) { it.id }
    for (p in passwords) {
      if (p.text.isNullOrEmpty()) continue
      result.passwordTexts.add(p.text)
      result.passwordHints.add(p.detail ?: "")
    }

    val before = if (main == null) emptyList() else fields.subList(0, fields.indexOf(main))
    val users = fields.filter { it.kind == Kind.USERNAME }
    val user = before.lastOrNull { it.kind == Kind.USERNAME && it.visible }
      ?: before.lastOrNull { it.kind == Kind.USERNAME }
      ?: users.firstOrNull { it.visible }
      ?: users.firstOrNull()
      // Nothing is named like a login: the text box right before the password is it.
      // Only from the page itself, so a browser's address bar is never taken.
      ?: before.lastOrNull { it.kind == Kind.TEXT && it.visible && it.isWeb == main?.isWeb }
    result.usernameId = user?.id
    result.usernameText = user?.text
    result.usernameKind = user?.let { it.detail ?: "username" }
    return result
  }

  private fun visit(node: AssistStructure.ViewNode, parentVisible: Boolean = true) {
    if (result.webDomain == null && !node.webDomain.isNullOrEmpty()) {
      result.webDomain = node.webDomain
    }
    val visible = parentVisible && node.visibility == android.view.View.VISIBLE

    val id = node.autofillId
    if (id != null && node.autofillType == android.view.View.AUTOFILL_TYPE_TEXT) {
      val (kind, detail) = classify(node)
      val shown = visible && node.width > 0 && node.height > 0
      if (kind != Kind.OTHER) {
        fields.add(Field(id, textOf(node), kind, detail, node.htmlInfo != null, shown, node.isFocused))
      }
    }

    for (i in 0 until node.childCount) visit(node.getChildAt(i), visible)
  }

  // What the user typed (only present in save requests).
  private fun textOf(node: AssistStructure.ViewNode): String? =
    node.autofillValue?.takeIf { it.isText }?.textValue?.toString()
      ?: node.text?.toString()

  private enum class Kind { USERNAME, PASSWORD, TEXT, OTHER }

  private fun classify(node: AssistStructure.ViewNode): Pair<Kind, String?> {
    val hints = node.autofillHints?.map { it.lowercase() } ?: emptyList()
    val input = node.inputType
    val variation = input and InputType.TYPE_MASK_VARIATION
    val inputClass = input and InputType.TYPE_MASK_CLASS
    val isTextClass = inputClass == InputType.TYPE_CLASS_TEXT
    val html = node.htmlInfo?.attributes?.associate { it.first.lowercase() to it.second.lowercase() }

    val names = listOfNotNull(node.idEntry, node.hint, html?.get("name"), html?.get("id"), html?.get("label"))
    val htmlType = html?.get("type")
    val isPassword = hints.any { it.contains("password") } ||
      (isTextClass && (variation == InputType.TYPE_TEXT_VARIATION_PASSWORD ||
        variation == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD ||
        variation == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD)) ||
      htmlType == "password" ||
      // A site showing the typed password as plain text.
      (htmlType == "text" && looksLikePassword(names))
    if (isPassword) {
      // Apps say "newPassword", web pages say autocomplete="new-password".
      val says = (hints + listOfNotNull(html?.get("autocomplete"))).joinToString(" ")
      return Kind.PASSWORD to when {
        says.contains("newpassword") || says.contains("new-password") -> "new"
        says.contains("current-password") -> "current"
        else -> null
      }
    }

    val label = (names + listOfNotNull(html?.get("autocomplete")))
      .joinToString(" ").lowercase()

    // Strong signals first: autofill hints, input type, HTML type.
    val phoneSignal = hints.any { it.contains("phone") } ||
      inputClass == InputType.TYPE_CLASS_PHONE || html?.get("type") == "tel"
    val emailSignal = hints.any { it.contains("email") } ||
      (isTextClass && (variation == InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS ||
        variation == InputType.TYPE_TEXT_VARIATION_WEB_EMAIL_ADDRESS)) ||
      html?.get("type") == "email"
    // Then the field's label ("Mobile number or email address" accepts both).
    val labelPhone = PHONE_WORDS.any { label.contains(it) }
    val labelEmail = label.contains("email")

    val kind = when {
      phoneSignal && emailSignal -> "any"
      phoneSignal -> "phone"
      emailSignal -> "email"
      hints.any { it == "username" } -> "username"
      labelPhone && labelEmail -> "any"
      labelPhone -> "phone"
      labelEmail -> "email"
      USER_WORDS.any { label.contains(it) } -> "username"
      else -> null
    }
    if (kind != null) return Kind.USERNAME to kind
    val plain = (if (html != null) htmlType == null || htmlType == "text" else inputClass == InputType.TYPE_CLASS_TEXT) &&
      NOT_LOGIN_WORDS.none { label.contains(it) }
    return (if (plain) Kind.TEXT else Kind.OTHER) to null
  }

  /** The same rule as looksLikePassword in utils/autofill-match.ts. */
  private fun looksLikePassword(names: List<String>): Boolean =
    names.any { PASSWORD_WORD.containsMatchIn(it) } &&
      names.none { n -> IDENTIFIER_WORD.containsMatchIn(n.substring(PASSWORD_WORD.find(n)?.range?.first ?: 0)) }

  companion object {
    private val USER_WORDS = listOf("user", "login", "identifier", "account")
    private val NOT_LOGIN_WORDS = listOf("search", "captcha", "otp", "one-time", "code")
    private val PASSWORD_WORD = Regex("pass.?(word|wd|phrase)|pwd", RegexOption.IGNORE_CASE)
    private val IDENTIFIER_WORD =
      Regex("e.?mail|user|login|phone|mobile|account|hint|question", RegexOption.IGNORE_CASE)
    private val PHONE_WORDS = listOf("phone", "mobile", "msisdn")
  }
}
