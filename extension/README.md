# Vaultly browser extension

For Chrome, Brave and Edge (Manifest V3). It keeps your vault encrypted in the browser and syncs it with the Vaultly app over your Wi-Fi.

## Features

- **Logins / Wallet / Authenticator:** logins; cards, addresses and secure notes; live 2FA codes.
- **Autofill:** a dropdown on login, checkout and 2FA fields. Typing in a username or email field narrows the logins to those that start with what you typed. Cards are filled only on https pages, and only into visible fields.
- **Saving:** offers to save new logins, and addresses you type into a form (never cards). When you change a password on a site, it offers to update the saved one. The question closes by itself after 8 seconds, except for a password Vaultly made for you. You can keep a never-save list for sites you don't want saved.
- **Strong password on sign-up:** fills the password and confirm fields with a random 20-character password.
- **Fake-site warning:** warns about lookalike sites, and never fills or saves logins on them.
- **Password health:** weak, reused, old and breached passwords.
- **Per-login PIN:** protected logins and self-destruct, the same as in the app.
- **Lock Vaultly:** choose when it locks, from "when the popup closes" to "never".
- **Blur:** site names and usernames stay blurred until you hover over them.
- **Backup:** a backup file locked with your backup code, which restores here or on the phone.
- **Import:** CSV files from browsers, 1Password, LastPass, Proton Pass, Dashlane and KeePassXC, and JSON or CSV from Bitwarden, with duplicates skipped. Delete the file afterwards: it isn't encrypted.
- **Phone sync:** pair with the app once, then sync automatically or by hand.

## Build and load

```bash
npm run build:extension   # type-checks, then bundles to extension/dist/
```

1. Open `chrome://extensions` (or `brave://extensions`) and turn on **Developer mode**.
2. Click **Load unpacked** and pick this `extension/` folder.
3. After changing code, run the build again, then press the reload icon on the Vaultly card.

## How it keeps data safe

- **Storage:** everything is stored in `chrome.storage.local` as one AES-GCM ciphertext. The key comes from your master password (PBKDF2-SHA256, 600,000 rounds).
- **While unlocked:** the key is kept in `chrome.storage.session`, which is in memory only and can't be read by web pages. With the longer lock options it is also kept on disk, and Vaultly warns you when you pick one.
- **What web pages get:** pages only receive data for their own site, and only when you click an item in the dropdown. The background re-checks every request.
- **Sync:** sync is end-to-end encrypted with a key set up when you pair, and stays on your local network. Logins marked "stays here" never sync, and 2FA keys sync only when switched on in the app.
