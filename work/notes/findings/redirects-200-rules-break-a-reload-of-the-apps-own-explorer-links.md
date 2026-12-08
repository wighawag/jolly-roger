---
title: The 200 rules of _redirects break a reload of the app's own explorer links on a unique-origin IPFS gateway
type: finding
status: spotted
created: 2026-12-08
source: DM5 of docs/plans/demo.md, measured on `demo` b6fa7376's build with a local server applying the rules, in Chromium
---

# What breaks

`web/static/_redirects` (on `main` and every node below it) rewrites `/explorer/tx/*` and `/explorer/address/*` to the routes' prerendered `index.html`, status 200. That page is built with relative asset paths (`paths.relative: true`), written for `/explorer/tx/`. The app's own links end in a slash (`route()` in `web/src/lib/core/utils/web/path.ts`), so a reload of `/explorer/tx/0x<hash>/` resolves its assets to `/explorer/_app/...`: every script 404s and the page shows "No Transaction Hash". Without the slash (`/explorer/tx/0x<hash>`) it works.

The rule after them, `/* /404.html 404`, does work for both forms: `404.html` is adapter-static's SPA fallback, with absolute asset paths, and renders the dynamic route (measured: the address page rendered, status 404).

# Where it shows

Any unique-origin IPFS gateway that reads `_redirects`, such as `<name>.eth.limo` (so `demo.jolly-roger.eth.limo`, and jolly-roger.eth). `demo.etherplay.io` on Vercel does not read `_redirects`; `demo`'s `vercel.json` rewrites both forms to `/404.html` instead (status 200, measured).

# A likely fix, at `main`

Point the two rules at `/404.html` with status 200 (the fallback the last rule already uses), and check a reload of a slashed explorer link in a test. The e2e's gateway (`ipfs-emulator`, `E2E_GATEWAY_PLAIN_PORT`) does not read `_redirects` (it answers a missing path with a bare "Not Found", `docs/plans/archive/template-tree-features-log.md`), so that check needs either `_redirects` support there or a server applying the rules, as this measurement used. Then cascade.
