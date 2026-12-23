# Study Desktop

Local-first learning workspace. Public source; personal data stays in the current browser. React, TypeScript, Dexie/IndexedDB, TipTap and CSS in the original implementation. No authentication or backend is required for the core local workflow. The verified GitHub Pages release is available at https://cdineshdev-cloud.github.io/study-desktop/. The existing private Site remains unchanged.

## Reproducible local verification

Node 22+; tested on Node 24. Install with the lockfiles and run:

```sh
npm ci
npm ci --prefix qa
npm run build
npm test
```

The app is built into `dist/` from source and static assets in `public/`. Vercel static hosting configuration is included. GitHub Actions runs the build, test and real Chromium offline gate; successful release changes on main deploy to GitHub Pages. The connected Vercel Hobby project also builds the same verified main branch using `vercel.json`: `npm ci`, local QA and production build, `dist/` static output; Git deployment is enabled only on `main`. Verify the Vercel production deployment's commit and public URL after each release; a connected Git repository alone does not prove a deployment. No manual deployment or paid service is needed. Draft development branches are not published.

## Local data and origin migration

Your data is stored in the browser's origin-specific local storage, not this repository or a server. Export a complete backup at the current app origin before switching host, and import it on the new origin. Keep both copies until verifying the restored content. Never uninstall or clear site data as a migration step. Browser storage can be evicted and is not guaranteed permanent; keep independent backups. Data is separated by origin, not URL path. GitHub Pages projects under the same owner domain share an origin: do not assume that unrelated code served from that origin is isolated from this local database. Select a primary host for everyday use, and use backups to transfer data between origins. Local storage is not encryption.

## Testing and limits

The automated regression suites use synthetic jsdom and fake IndexedDB data, with additional actual Chromium, Firefox and WebKit CI. Representative native backup trials include 3,200 unique images and 19,585 records; see [performance evidence and limits](docs/PERFORMANCE_REPORT.md) for exact sizes, integrity, timings and limitations. These tests do not establish physical-device or 1 crore editable-record support. Keep independent `.dc` backups, and never clear site data to refresh or migrate. No private user data or credentials in test fixtures, commits or logs.
