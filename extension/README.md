# Vaultly browser extension

Chrome / Brave / Edge (Manifest V3). Saves logins encrypted in the browser, fills them on login pages, and offers to save new ones.

## Build and load

```bash
npm run build:extension   # type-checks, then bundles to extension/dist/
```

1. Open `chrome://extensions` (or `brave://extensions`) and turn on **Developer mode**.
2. Click **Load unpacked** and pick this `extension/` folder.
3. After changing code: run the build again, then press the reload icon on the Vaultly card.

## How it keeps logins safe

- Everything is stored in `chrome.storage.local` as one AES-GCM ciphertext. The key comes from your master password (PBKDF2-SHA256, 600,000 rounds).
- While unlocked, the key sits in `chrome.storage.session`: memory only, cleared when the browser closes, not readable by web pages. It auto-locks after 15 minutes without use.
- Web pages can only ask for logins that match their own site, and get a password only when you click a login in the dropdown.

## Sync

Not built yet. Each login has `updatedAt` and a **Sync with my phone** switch (`noSync`), ready for syncing over the same Wi-Fi with the app.
