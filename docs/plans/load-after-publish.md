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

## The cascade

After the lagging nodes' pushes: `template-tree/lagging-nodes` holds the slot, does not carry this, and says when it is free. jolly-roger `main` takes the change with no conflict, and the two suites pass there unchanged (measured on a trial merge before the off switch was added). conquest takes it by itself.
