# Plan: a page opened by an address with a query works offline (OQ)

Written 2027-01-02 by the session template-tree/offline-page-query, started on the human's words: "I think this pretty urgent, so we should start a session on template-svelte on this and cascade once ready". The policy is `docs/plans/README.md`. Preview prefix `tf-OQ*`. Not a relay: the pushes are asked.

## The bug

An app opened by `/?ref=whatsapp` (or with any other query, the template's own `globalQueryParams` included) and reloaded with no connection showed "Could Not fetch", though every file was cached. The worker looked the page up with its query, and the precache holds it without one. Urgent since games get links with `?ref=` (debrief 0.6.0). First met and fixed in uk-love-genocide, with `ignoreSearch`.

## Decisions (OQ1, template-svelte `main`)

1. **A prerendered page is looked up by its address without the query**, and only a prerendered page (`pageWithoutQuery` in `web/src/service-worker/cached.ts`). Rejected: `ignoreSearch` for every page being opened. At an address that is not a page of the app the query may say what is asked for (`/download?id=1`), and it finds a page kept under any other query, whichever was stored first. It also left one copy of the page in the cache for each link.
2. **The refresh behind such a page asks for it without its query too**, and stores it there, exactly as a visit to `/` does. Rejected, each found in review: to drop the refresh (who always opens the link keeps an old page), and to store the answer of `/?ref=x` under `/` (a browser may still hold the version before under that query, and the old page then replaces the new one; a test reproduces it).

## Measured

`web/e2e/tests/offline-page-query.e2e.ts`, in Chromium, Firefox and WebKit: at the root and under `/ipfs/<cid>/`, the host stopped; a page changed without a new version; an update that waits and then takes over, on a host that lets the browser keep pages. A packaged app refuses the worker, so nothing changes there. No node renders a page by its query on a server.

## Left as it is

While an update is not installed yet, the refresh of a page may store the next version's page in the running worker's cache, with or without a query. Online, or once the update is installed, its files are found; offline between the two, they are not. Found by reading, never seen. To refuse such a page in the refresh, as the install does (load-after-publish), would leave someone whose installs always fail (a full disk) on the old version for good, so it is a decision of its own.

## The two games with such links online

- **gojiras-riposte** takes the template's updates by itself, and its next one conflicts in 13 files. So the fix alone is ported to its worker, with three lines in `.offshoot-divergences` that say to take the stem's at that update.
- **uk-love-genocide** has no stem to merge from (the game was moved into a copy of the template). Its `ignoreSearch` version is replaced by the template's text, so that a later update meets no other version of it.

## Progress log

- 2027-01-02: OQ1 built at template-svelte on load-after-publish's preview head, reviewed three times, the last clean.
- 2027-01-02: cascaded on load-after-publish's pushed heads to the 36 branches of its list, no conflict, the same five files everywhere and no lockfile. Every `verify` green but two that were red before: voxlings' formatting and private-dual-in-the-dark's port check. The worker, recovery, notification and hand-off suites pass at all of them (40 tests each), and the whole browser suite at jolly-roger `main` and infinite-gambit.
- 2027-01-02: pushed on the human's "Go: all three, and publish Riposte" (h_sXdm0Pyo), every push a fast-forward: template-svelte `5a26629`, jolly-roger `main` `f78ff366`, template-commit-reveal `main` `b025abbd`, and every node and repository below; private-dual-in-the-dark `03d84264`, merged again over a push of its own; gojiras-riposte `a8b5f046`, published; uk-love-genocide `1f6b3514`. Opened by a link with a query, then again with no network, in Chromium at phone size, on the live sites of Roar & Riposte, Deeply Concerned, demo.etherplay.io, bleeps.art, demo.bleeps.art and infinite-gambit: each starts. CI green but for three that were red before: voxlings (formatting), gojiras-riposte (templint's port check) and private-dual-in-the-dark (three `offshoot tree` tests, since it has no `offshoot` branch: TODO item `duel-stem-remote`; they pass when given the stem).
