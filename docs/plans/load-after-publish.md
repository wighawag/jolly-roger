# Plan: a page whose files did not all arrive (LP)

Written 2027-01-01 by the session template/stuck-loading, asked for by conquest's session. The human approved the proposal: "Go, build it as described" (inbox item h_3qoIYezw). The policy is `docs/plans/README.md`. Preview prefix `tf-LP*`. Not a relay: the pushes are asked.

## The cause

For the first seconds after a publish, Cloudflare can serve the new page while some of its new scripts still answer 404. One missing module stops the app for good.

- **Measured** on a throwaway Pages project (deleted since), 9 publishes of 30 scripts by direct upload, from London only. Scripts were missing in 7 of them, seen up to about 3 s after wrangler said "Deployment complete". The page before was still served to some requests up to 8 s after. The 404 is `text/html`, `no-store`.
- **The duel's log of 2026-12-31** (a Cloudflare Worker with static assets) shows the same: the new page, two of its new scripts 404. Conquest's case of 2027-01-01 left no log, so for it this is very likely, not proven. It was about 15 s after the publish, longer than anything measured here.
- **A browser does not ask again**: a second `import()` is refused without a request in Chromium 151, Firefox 153 and WebKit 26.5. Chrome does ask again from 156 on. SvelteKit's inline `import()` has no `catch`.
- **Old tabs**: `pages.dev` answers 404 for the files of the build before. conquest's own domain still served them, from the zone's cache in London. SvelteKit makes the navigation a full load when `_app/version.json` has changed, and a test now holds that.

## What was built (LP1, template-svelte `main`)

- An inline script in `web/src/app.html`. What it does and why is at the top of `web/e2e/tests/load-recovery.e2e.ts`. It adds about 2 KB compressed to a page, and no request to one that loads.
- On by default. An app that does not need it sets `PUBLIC_LOAD_RECOVERY=false` in `web/.env` (asked by the human, 2027-01-02). The script then does nothing, though its bytes stay in the page, and the worker's check below stays on.
- The worker's install fails on a prerendered page of another version (`web/src/service-worker/fill-precache.ts`), and the next check or load tries again. Found by reading, never seen happen.

Known limits: in Firefox, a stylesheet that never answers still holds the page back until the host gives up. In WebKit, a route's own script answered with an HTML page and a 200 leaves SvelteKit's error page, which has its own button. On the `404.html` fallback, the route's own file is not among those checked. A stylesheet that fails late is missed when another file already made the same load recover (two faults on one load, found in review, left as it is).

## Not done

- No Cloudflare setting that closes the gap is known. `cf-sites wait` could ask for the new files before it says "deployed", which would help our own tests and not the players: left out, with the human's agreement.
- Not tried on eth.limo.

## The cascade (LP2)

To every node and project the lagging nodes' update covered, and through template-svelte's own line (tailwind, blog, shadcn, docs), which the merges pass: 34 nodes, previews `tf-LP2/*`. On by default everywhere.

- **No conflict but in five games' own README**, no lockfile, no LAN hash, and the same change at every node (its diff against `origin` is the home's, line for line).
- **Two corrections of the suite, at its home**: Playwright's trace counts as the player's own use of the page (`navigator.userActivation`), and the script does not reload a page in use, so three tests failed in mandalas, whose config traces every run, and would have failed on any retry elsewhere (`trace: 'off'` in the suite). A docs site has one route for every page, so the test of an old tab is skipped there.
- jolly-roger `main`'s README lists `PUBLIC_LOAD_RECOVERY`.
- Every project renders `NavigationProgress` in its root layout, outside what may be waiting, so `#app-loader` goes as soon as the app is up; no page has another layout.
- **Left out**: arts, palestine, rocketh-playground, rocketh-website, ronan-eth, conquest-website-2, wabisabi-website and web-ai-exploration stand on the template of 2026-12-23 and no update took them since (they got vite by hand). They have the fault, and take the fix with their next update. conquest and gojiras-riposte take it by themselves.

## A turn is committed once (LP3, template-commit-reveal `main`)

Found by conquest on playnet and added to this cascade: an automatic commit was sent 4 to 6 times for one turn, in 37 turns of 344, each paying gas and the reveal scheduler. `commit()` awaited the secret before its state said `Committing`, and the clock asks several times a second.

- One ask at a time while the secret is made, per account and per cycle; the last ask decides whether an empty turn is meant; what is sent is the plan once the secret is there. `reveal()` has no such gap.
- Reviewed twice, read-only. Previews `tf-LP3/*`: template-commit-reveal `main` and its variants, reveal-or-die, bomber-world, stratagems, infinite-gambit, voxlings.
- **Open**: a failed AUTOMATIC commit is not tried again, before this as after it. The several sends hid it: when one failed on a passing network error, another could land. A retry has to tell a commit that never went out from one that failed on chain or is still on its way, or it pays twice.
