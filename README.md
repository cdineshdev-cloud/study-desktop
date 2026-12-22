# Study Desktop — Ultimate development candidate

Local-first learning workspace. Public source; personal data stays in the current browser. React, TypeScript, Dexie/IndexedDB, TipTap and CSS in the original implementation. No authentication or backend is required for the core local workflow. The V3-derived source is currently a development candidate, not a released or migrated database. The existing private Site remains unchanged.

## Reproducible local verification

Node 22+; tested on Node 24. Install with the lockfiles and run:

\`\`\`sh
npm ci
npm ci --prefix qa
npm run build
npm test
\`\`\`

The app is built into \`dist/\` from source and static assets in \`public/\`. Vercel static hosting configuration is included. GitHub Actions runs the build, test and real Chromium offline gate; successful release changes on main deploy to GitHub Pages. A separate Vercel Hobby project may also build the same verified main revision. No manual deployment or paid service is needed. Development branch is never published.

## Local data and origin migration

Your data is stored in the browser's origin-specific local storage, not this repository or a server. Export a complete backup at the current app origin before switching host, and import it on the new origin. Keep both copies until verifying the restored content. Never uninstall or clear site data as a migration step. Browser storage can be evicted and is not guaranteed permanent; keep independent backups. Data is separated by origin, not URL path. GitHub Pages projects under the same owner domain share an origin: do not assume that unrelated code served from that origin is isolated from this local database. Select a primary host for everyday use, and use backups to transfer data between origins. Local storage is not encryption.

## Testing and limits

The automated regression suites use synthetic jsdom and fake IndexedDB data. They are not substitutes for a real browser, actual airplane-mode install/relaunch, physical-device testing or a 1,000 image/1 crore workload. Inspect project evidence and known limitations before release. No private user data or credentials in test fixtures, commits or logs.
