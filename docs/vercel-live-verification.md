# Independent live verification for Study Desktop on Vercel

Canonical public origin: **https://project-8bwkj.vercel.app/**. The Git-connected
Vercel project remains responsible for automatic main-branch deployment. This
QA script does not deploy, promote, roll back, authenticate, access an account,
or retry a deployment. It makes bounded public GETs for exact expected paths
and uses only a fresh disposable Chromium local library.

The optional separate workflow listens for completion of a successful
same-repository main-branch Study Desktop CI/CD push (or dispatch); it can also
be dispatched independently on main. It has only contents-read permission,
pins its checkout to that exact commit, rebuilds with locked dependencies and
compares the served root, worker, manifest and all assets to their expected
bytes. The native Vercel alias may propagate independently: root and SW exact
bytes are retried for no more than 15 attempts / 5 minutes; any redirect or
authentication/protection response fails closed immediately. A newer
deployment, pending build, different build output, or redirect must not be
reported as the expected commit. Exact byte comparison proves equivalence to
the checked-out artifact, not the hosting provider's metadata; verify the
native Git deployment commit in the authorized dashboard separately.

**Direct index route uncertainty:** opening the root proves neither the
/index.html route nor offline readiness. The deployed behavior of this route
has not been measured by this local design. The worker caches ./index.html
and explicitly refuses redirected fetches; therefore /index.html must return
HTTP 200 without redirect and match the built bytes exactly. The existing
Vercel config does not explicitly declare clean URLs. Do not infer actual
behavior from that absence or loosen the verifier. If actual public CI observes
a redirect, report that concrete status/path and investigate configuration
separately before a normal Git deployment. Do not change Vercel settings or
service worker on this test's behalf.

The browser verifies the exact service-worker revision and every cached asset
hash, creates a synthetic Tamil note, performs two offline cold browser
restarts (new persistent Chromium instances using only the disposable test
profile), explicitly saves an offline edit, validates the saved text after the
second restart, and removes the profile. A final public root/worker comparison
detects an alias superseding the expected release during the browser run.
No real user library, external destination, credentials or protected deployment
is involved. This is an actual Chromium host-specific offline test when CI
runs; not a physical Android/iOS or installed native app verification.

GitHub Pages existing verifier and deployment workflow remain unchanged.
A Vercel gate failure does not block, redeploy or roll back Pages. No additional
hosting project, deploy hook, Vercel CLI token, preview alias or API is required.

Local syntax and allowlist-only check (no public requests):

    node --check tests/browser/live-vercel-smoke.mjs
    node tests/browser/live-vercel-smoke.mjs --self-test
