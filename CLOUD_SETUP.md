# Study Desktop — Google Drive Auth, Separate Desktops & Cloud Sync Setup

## 1. Place the 4 Files in Your Repository
Create a `src/cloud/` folder in `cdineshdev-cloud/study-desktop` and drop in the four files:

- `src/cloud/google-auth.ts`
- `src/cloud/desktop-registry.ts`
- `src/cloud/drive-backup.ts`
- `src/cloud/cloud-sync-panel.tsx`

## 2. Create a Google Cloud OAuth Client ID (Free, No Billing Card Needed)
1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create a project (e.g., `Study Desktop`).
2. Navigate to **APIs & Services → Library**, search for **Google Drive API**, and click **Enable**.
3. Go to **APIs & Services → OAuth consent screen**:
   - Choose **External**, fill in App Name (`Study Desktop`) and your email.
   - Under **Scopes**, add `https://www.googleapis.com/auth/drive.file`, `openid`, `email`, and `profile`.
   - Under **Test users**, add your own Gmail address (required while the app is in Testing mode).
4. Go to **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Application type: **Web application**
   - Add **Authorized JavaScript origins**:
     - `http://localhost:3000` (or whatever port your local dev server uses)
     - `https://cdineshdev-cloud.github.io`
     - `https://study-desktop-dc.vercel.app`
   - Copy the generated **Client ID** (`xxxxxxxx.apps.googleusercontent.com`).

## 3. Wire Into Study Desktop (3 Small Edits)

### A. Bypass the Offline Service Worker for Google Auth & Drive (`src/pwa/service.txt`)
Inside your `fetch` event listener in `src/pwa/service.txt`, add this early return at the top so offline caching never intercepts OAuth or Drive uploads:

```js
const url = new URL(event.request.url);
if (
  url.hostname === 'accounts.google.com' ||
  url.hostname === 'www.googleapis.com' ||
  url.hostname === 'oauth2.googleapis.com'
) {
  return; // Network-only
}
```

### B. Pass Your Client ID in `build.mjs`
In `build.mjs`, inside the `esbuild.build(...)` config for your main `app` bundle, inject the Client ID via `define`:

```js
define: {
  'globalThis.__STUDY_DESKTOP_GOOGLE_CLIENT_ID__': JSON.stringify(
    process.env.GOOGLE_CLIENT_ID ?? 'YOUR_CLIENT_ID.apps.googleusercontent.com'
  ),
},
```

### C. Mount `<CloudSyncPanel />` in Your UI
Import and render `<CloudSyncPanel />` inside `src/backup/portable-backup-panel.tsx` (or your main Desktop settings/drawer):

```tsx
import { CloudSyncPanel } from '../cloud/cloud-sync-panel';

const GOOGLE_CLIENT_ID =
  (globalThis as { __STUDY_DESKTOP_GOOGLE_CLIENT_ID__?: string })
    .__STUDY_DESKTOP_GOOGLE_CLIENT_ID__ ?? '';

// Inside your component JSX:
<CloudSyncPanel googleClientId={GOOGLE_CLIENT_ID} />
```

## 4. Laptop ↔ Mobile Workflow
1. **On Laptop:** Sign in with Google → create separate desktops (e.g., *DSA*, *College*, *Personal*) → click **Save to Cloud**. Study Desktop automatically creates `Study Desktop Backups/<Desktop Name>/` in your Google Drive and uploads `backup-latest.dc` + `manifest.json`.
2. **On Mobile:** Open `https://cdineshdev-cloud.github.io/study-desktop/` (or your Vercel URL) → sign in with the same Google account → click **Check Drive** → tap **Open on this device** (or **Pull**) to load the latest desktop backup onto your phone.

## 5. Verify Locally
```bash
npm run typecheck
npm run build
npm test
```
