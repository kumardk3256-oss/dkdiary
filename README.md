# DKDiary: diary and task manager (PWA)

Runs in the browser on Android, iPhone, iPad and laptops, installs to the home screen, works offline, and keeps its data in your own Google Drive. There is no server, no build step and no subscription. You can do the whole setup from a browser; nothing has to be installed on your PC.

## Setup

### 1. Put the files online (about 5 minutes)
Installing, offline use and Google sign-in all need an `https://` address. Opening `index.html` by double-click will not work.

With GitHub Pages (free):
1. Sign in at github.com and create a new **public** repository named `dkdiary`. It holds only the app's code, never your diary.
2. Choose **uploading an existing file** and drag in everything inside this folder, including the sub-folders. Commit.
3. Open **Settings > Pages**, set the source to the `main` branch and `/ (root)`, and save.
4. After a minute the app is at `https://YOUR-NAME.github.io/dkdiary/`.

The app already works at this point. It just stores everything on that one device.

### 2. Connect Google Drive (about 10 minutes, once)
1. Go to console.cloud.google.com and create a project.
2. In **APIs & Services > Library**, enable **Google Drive API**.
3. Set up the **OAuth consent screen**: audience *External*, your email as the contact. Add the scope `https://www.googleapis.com/auth/drive.file`. While the app is in *Testing*, add your own Gmail address under **Test users**.
4. In **Credentials**, create an **OAuth client ID** of type **Web application**:
   - Authorized JavaScript origin: `https://YOUR-NAME.github.io`
   - Authorized redirect URI: `https://YOUR-NAME.github.io/dkdiary/` (used by the installed iPhone app; the last `/` matters)
5. Copy the client ID into `js/config.js`. Do not copy the client secret; the app does not use one.
6. In `sw.js`, change `dk-1` to `dk-2`, so devices that already opened the app pick up the change.
7. Open the app, go to **Settings** and tap **Connect Google Drive**. Repeat this tap on each device.

Google's screens are renamed from time to time, so labels may differ slightly.

### 3. Install it
- **Android (Chrome):** menu > **Install app**
- **iPhone / iPad (Safari):** Share > **Add to Home Screen**
- **Laptop (Chrome or Edge):** install icon in the address bar

On an iPhone, install first and connect Drive afterwards. The installed app keeps its own storage, separate from Safari.

### 4. App lock (optional)
**Settings > Set a PIN**, then **Use fingerprint or face**.

### 5. Email reminders when the app is closed (optional)
A web app cannot wake itself up without a server. This small script runs in your own Google account instead:
1. Sync the app once, so the data file exists in Drive.
2. Go to script.google.com > **New project**, and paste in `extras/email-reminders.gs`.
3. Choose the function `setup`, press **Run**, and approve. It asks for Drive and email access because it reads the data file and sends you mail.

It checks every 10 minutes. It sees a task only after the device that holds it has synced.

## Tech stack

| Part | Choice | Why |
|---|---|---|
| Interface | HTML, CSS and JavaScript modules, no framework | Nothing to build or install; edit a file and upload it |
| Offline | Service worker and web manifest | Whole app cached; install, shortcuts and share-to-app |
| Local storage | IndexedDB | Every save lands here first |
| Cloud | Google Identity Services and Drive API v3 | `drive.file` scope: sees only files the app created |
| Voice | Web Speech API; MediaRecorder for memos | Built into the browser |
| Export | ExcelJS, docx, jsPDF with AutoTable (all in `vendor/`) | Loaded only when you export; works offline |
| Reminders | Notifications API, `.ics`, Google Calendar link, Apps Script email | |

## Database schema

Drive holds `DKDiary/dkdiary-data.json`, plus `Attachments/` and `Backups/` folders. Each table is an array of records.

Every record: `id`, `created_at`, `updated_at` (milliseconds), `device_id`, `deleted_at` (only when deleted).

| Table | Fields |
|---|---|
| `events` | `kind` "event", `text`, `entry_timestamp` (when typed, UTC), `event_date` (when it happened, YYYY-MM-DD), `event_time`, `tag_ids[]` |
| `tasks` | `kind` "task", `text`, `entry_timestamp`, `due_date`, `due_time`, `priority` low/medium/high, `status` open/done, `completed_at`, `repeat` none/daily/weekly/monthly, `repeat_anchor_day`, `series_id`, `next_id`, `tag_ids[]` |
| `tags` | `name`, `keywords[]` (words that trigger the suggestion) |
| `reminders` | `task_id`, `lead_minutes`, `remind_at` (UTC) |
| `attachments` | `owner_id`, `name`, `mime`, `size`, `drive_id` |

**Conflicts.** Records merge one by one. If one device changed a record, that change wins. If two did, the later edit wins and the other version is listed in Settings on the device that found the clash, where you can restore it. Deletions are kept as small markers so they reach every device.

## Files

- `js/app.js` screens
- `js/dates.js` date parser
- `js/tags.js` tags
- `js/speech.js` voice
- `js/db.js` local storage
- `js/merge.js` conflict rules
- `js/drive.js` sign-in and sync
- `js/reminders.js` notifications and calendar
- `js/export.js` exports
- `js/insights.js` charts and summary
- `js/lock.js` PIN and biometrics
- `sw.js` offline cache

After changing any file, raise the version in `sw.js`.

## Limits worth knowing

- **Google sign-in lasts about an hour.** That is Google's rule for apps without a server. Entries keep saving on the device; when the top right says "Tap to sign in and sync", one tap continues.
- **Syncing happens while the app is open**, not in the background.
- **Notifications appear only while the app is running.** Use the calendar or email options for anything important.
- **The PIN is a screen lock, not encryption.** Someone with full access to the unlocked device or your Google account could read the data.
- **Voice typing** varies by browser. Chrome and Edge usually send the audio to their own speech service and need internet. Firefox has none, and iPhone home-screen apps can be unreliable. The keyboard's microphone works in all of them.
- **The installed iPhone app signs in by an older Google method** (full-page redirect), because the normal pop-up cannot report back there. Google discourages it and may withdraw it. If that happens, use the app in Safari.
- **PDFs with Hindi text** go through the browser's print window (choose *Save as PDF*), because the PDF library cannot shape Devanagari.
- **"Kal"** means yesterday in the Diary tab and tomorrow in the Tasks tab.
