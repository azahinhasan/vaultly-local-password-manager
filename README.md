# Vaultly - Local Password Manager

**Your passwords, kept only where they belong — on your device.**

A free, offline password manager for Android, with a browser extension for Chrome, Brave and Edge. No account, no cloud server, no subscription. Your vault lives on your phone, and syncs with your browser only over your own Wi-Fi.

[![Download Latest Release](https://img.shields.io/github/v/release/azahinhasan/password-manager-mobile?label=Download&style=for-the-badge&color=2081ED)](https://github.com/azahinhasan/password-manager-mobile/releases/latest)

## Features

### Vault

- **Logins:** platform, username, email, phone, password, website and notes.
- **Wallet:** cards, addresses and secure notes, kept in the same encrypted vault.
- **Authenticator:** 2FA codes (TOTP) for your logins. Add one by scanning the site's QR code.
- **Password history:** the last 5 passwords of each login are kept, in case a change goes wrong.
- **Password generator:** strong random passwords in one tap, with Undo if it replaced one by mistake. The extension also has a generator tab where you choose the length and characters.
- **Organising:** custom platforms with your own names and colours, filters, and search.

### Security

- **Unlocking:** a PIN, or your fingerprint or face. Only a one-way hash of the PIN is stored.
- **Encryption:** everything is encrypted on the device (AES-GCM).
- **Locking:** auto-lock when you leave the app, and hidden from the app switcher. You can choose to stay unlocked for 30 minutes up to a month, or until you press Lock now (needs a screen lock on the phone).
- **Per-login PIN:** for important logins, optionally with their own PIN.
- **Self-destruct:** chosen logins are deleted silently after too many wrong PINs.
- **Password health:** a score plus lists of weak, reused, old and breached passwords, with a link to each site's change-password page.
- **Breach check (optional):** only the first 5 characters of a password's fingerprint are sent, never the password itself.

### Autofill

- **On Android:** fills logins in Chrome and other apps, and offers to save new ones or update a changed password.
- **In the browser:** the extension fills logins, cards, addresses and 2FA codes, offers to save new logins and addresses, and offers to update a password you change on a site.
- **Strong passwords on sign-up:** the extension suggests one on sign-up and change-password forms.
- **Fake-site warning:** the extension warns when a site imitates a real one (for example `faceb00k.com`), and never fills or saves logins there.

### Browser sync

- **How it works:** pair the phone and browser once, then logins sync both ways over the same Wi-Fi, encrypted from end to end. Nothing goes through the internet.
- **Per-login choices:** any login can stay on the phone only.
- **2FA keys:** they stay on the phone unless you switch one on for the browser.

### Your data

- **Emergency kit:** back up your vault as a file locked with a backup code you write down. It restores on a new phone or in the browser, and Vaultly reminds you when a backup is due.
- **Moving to Vaultly:** import from a browser, 1Password, LastPass, Proton Pass, Dashlane or KeePassXC (CSV), or from Bitwarden (JSON or CSV). It works in the app and the extension, and duplicates are skipped.
- **Remove duplicates:** cleans up repeated copies of the same account on either side.
- **Themes:** 13 colour themes, light, dark and AMOLED black, or follow the phone.

## Browser extension

See [extension/README.md](extension/README.md) for how to build and load it.

## Development

You need Node.js, JDK 17, the Android SDK, and an Android phone (USB debugging on) or emulator.

```bash
npm install       # first time only
npm run android   # builds the debug app, installs it and starts the dev server
npm start         # later: only the dev server, when the debug app is already installed
npm test          # runs the tests
```

Run `npm run android` again after changing native code (`modules/`), the plugins in `app.json` or native packages.

## Build the APK

```bash
npm run build:local
```

This builds the release app, installs it on the connected phone or emulator, and saves the APK as `installable/Vaultly-v<version>.apk` (for example `Vaultly-v1.4.0.apk`). The version comes from `version` in `app.json`; building the same version again replaces its APK.

## Screenshots

<img width="190" height="390" alt="Screenshot_20260818_135205" src="https://github.com/user-attachments/assets/18af97d9-a777-4384-923c-0d5e63619f51" />
<img width="190" height="390" alt="Screenshot_20260818_135051" src="https://github.com/user-attachments/assets/d7557dd6-854e-45c1-ae5f-e4d14f875622" />
<img width="190" height="390" alt="Screenshot_20260818_135128" src="https://github.com/user-attachments/assets/9878812a-5e17-43c3-8c5a-f16b267a64ef" />
<img width="190" height="390" alt="Screenshot_20260818_135131" src="https://github.com/user-attachments/assets/015b26f2-96c6-4f44-948f-9bf8b88e9596" />
<img width="190" height="390" alt="Screenshot_20260818_135111" src="https://github.com/user-attachments/assets/9977553c-450f-497d-b668-52124fa9990a" />
<img width="190" height="390" alt="Screenshot_20260818_135122" src="https://github.com/user-attachments/assets/a86af684-d89a-4ee7-8724-c6b50e9c136b" />
<img width="190" height="390" alt="Screenshot_20260818_135820" src="https://github.com/user-attachments/assets/91f2a3c0-649a-4662-9083-d8b19782df17" />
<img width="190" height="390" alt="Screenshot_20260818_135152" src="https://github.com/user-attachments/assets/7864cf8c-4219-4bfc-8cd2-d1befae2e8e2" />
<img width="190" height="390" alt="Screenshot_20260818_135755" src="https://github.com/user-attachments/assets/d1492446-126a-4518-aa3e-87e7bf0b57b5" />

## License

MIT © 2026 azahinhasan — see [LICENSE](LICENSE).
