# Plan: the service worker installs where the host does not serve every static file (SW)

Written 2026-12-22 by the session jolly-roger/advance-race-and-toasts, asked by conquest/build-spec/the-table-after-the-fifth-playtest/212. The policy is `docs/plans/README.md`; this file names only what is its own.

**One session, not a relay.** Preview prefix `tf-SW*` (reserved in README.md). **Pushes**: template-svelte, jolly-roger and template-commit-reveal on the human's relayed "Yes"; template-svelte-tailwind and template-svelte-shadcn, which the change passes through, asked.

## Why

The worker precached every file of `static/` with the app's own in one `cache.addAll`. Cloudflare Pages reads `_redirects` itself and answers 404 for its URL, so the install failed, the browser dropped the registration and the site had no worker: no offline use, no notifications (conquest `work/notes/observations/upstream-template-svelte-the-worker-never-installs-on-cloudflare-pages.md`). `registration.update()` on the dropped registration was then an uncaught error at each check. Every host the suites run on serves the file, so none saw it.

## Decisions

1. **`_redirects` and `_headers` are never precached**, by a list of their own (`HOST_FILES` in `precache.ts`), apart from `PRECACHE_EXCLUDED_PREFIXES`, so the line a descendant changes there stays its own.
2. **The app is all or nothing, a static file is not.** The immutable files and the prerendered pages still fail the install together: half an app offline is worse than the version before. A static file answered 403, 404 or 410 is left out with a console warning, since the host is likely to answer the same at every visit; any other failure (network, 5xx, 429) fails the install, which is tried again. Rejected: failing on any file (one file, no worker at all), and tolerating every failure (a file missing offline for an error gone a minute later).
3. **A failed install deletes the cache it opened**, unless it was there before (two builds may share a version's name): storing files one by one lost what `addAll` gave.
4. **The e2e serves the build from a server of its own that refuses files**, on a port the system picks, so no node declares one.

## Steps

| step | home | what | done when |
|---|---|---|---|
| SW1 | template-svelte `main` | the above; cascaded through template-svelte-tailwind and template-svelte-shadcn to every jolly-roger node but `demo` and `website`, and every template-commit-reveal node | each node's `verify` and `offshoot tree check` green on the preview heads, `service-worker-install.e2e.ts` green at the roots, jolly-roger `main` and template-commit-reveal `main` and `with/all-services` |

## Progress log

- 2026-12-23: SW1 built at template-svelte `main` `641fa65` and cascaded with no conflict: template-svelte-tailwind `292a714`, template-svelte-shadcn `8e4b93e`, jolly-roger `main` `7857833c`, `with/services` `aaf62313`, `integration` `911c3470`, template-commit-reveal `main` `cf71086e0`, `with/all-services` `4e47672a1`, and every node between. The e2e written first reproduced the bug (no registration, four uncaught errors) and passes with the fix. Two reviews: the first found that a failed install left a partly filled cache (decision 3), the second two comments' worth, all taken.
- Verified: each node's `verify` and `offshoot tree check`; the whole e2e at the three roots; the worker, notification and hand-off suites (12) at jolly-roger `main`, template-commit-reveal `main` and `with/all-services`. On a machine loaded by other projects some template-commit-reveal verifies failed first and passed alone: `tab-navigation.test.ts` (a timer of the wallet connector's outlives the test's `window`) and 5 s timeouts of the embedded world's tests. Not tried on a real Cloudflare Pages site here; conquest checks it on its next release.
- 2026-12-23: pushed, every push a fast-forward, on the human's relayed "Yes" (template-svelte, jolly-roger, template-commit-reveal) and "Yes push to all cascade actually" (h_gowwEizM, asked for template-svelte-tailwind and template-svelte-shadcn). `demo`, `website` and the repositories below not cascaded.
- 2026-12-23: SW2, on the human's words ("this might result in a broken offline version, while some file can be skipped some other should not"): `PRECACHE_REQUIRED_PREFIXES` in `precache.ts`, the static files an app does not work without. They are precached even under an excluded prefix and fail the install like code, whatever the host answers; empty in the templates, so nothing changes there; `_redirects` and `_headers` stay out whatever is listed; a test refuses an entry that protects nothing. The stem's precache tests now use lists of their own, so an app's lists never break them. A throwaway browser probe with the icon required and refused: no registration, no cache left. Reviewed twice, the second clean. Pushed, fast-forward: template-svelte `af86ae2`, template-svelte-tailwind `50e287a`, template-svelte-shadcn `daa4c10`, jolly-roger `main` `75553808`, template-commit-reveal `main` `18a98f255`, `with/all-services` `406b9de8d`, and every node between. `with/pixi-js` never got one whole green `verify` on the loaded machine: only `tab-navigation.test.ts`'s leaked timer failed it, and each step after it was run alone and passed.
- 2026-12-23: the human's answer on `demo`, `website` and the repositories below (h_hQKNnRvL): "I meant everything but only if there are no other changes coming". Not started: it waits for the conquest session to say none is.
