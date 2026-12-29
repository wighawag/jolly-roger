# Plan: vite 8.2.6, a packaged app's links and the sign-in texts, to every node (VL)

Written 2026-12-29 by the session templates/cascade-debugger-packaging, on the human's "Yes let's do all and then cascade once all is in". The policy is `docs/plans/README.md`. Preview prefix `tf-VL*`. Not a relay: the pushes are asked.

**What travels**

- **vite 8.2.4 to 8.2.6**, home template-svelte (GHSA-p4f5-76q4-ffq7, critical: a dev server open to the network, `--host`, runs code sent to it). Built sites are not concerned. The fix is in rolldown (1.2.17 and later), so the lockfile is what matters: `^8.2.6` is also met by 8.3.0 to 8.3.6, which are affected. stratagems was on 8.3.1 and comes to 8.2.6; infinite-gambit's spike has a lockfile of its own.
- **jolly-roger** pull requests 49 (`pageAddress`: "Open in Wallet App", "Copy URL"), 50 (tab-navigation test), 51 (the debugger's documentation), 53 (the sign-in texts, "Back" goes to the sign-in choice), into `main`; 52 (the e2e connect helper) and 54 (`fatal.test.ts`) into `with/local-signer`. **template-commit-reveal** 1 (a table's invite) and 2 (a test's time limit), into `main`.
- **On the way**: voxlings' invite and shared pets, bleeps' shared melody, through `pageAddress`; template-zk-game's hide-and-seek e2e, where player B joined the first open match in the list, which another suite can have made.

## Measured

- The advisory's request, against a dev server: 8.2.4 answers 500 (the injected code is taken for code), 8.2.6 answers 200. The file it asks for was not given by either, with the request as written here.
- Lockfiles: at all 35 nodes only vite, rolldown and their own dependencies moved.
- `app-origin.ts` and `page-address.ts` are the same at every node that has them, and so is `TableLobby.svelte`.

## Left

- vite 5.4 under vitest 2 (template-commit-reveal's `helper-services/fuzd`, voxlings, infinite-gambit) and under stratagems' documentation: in the advisory's range (before 6.4.6) with no fix in 5.x. Only a server opened to the network is concerned.
- The other alerts of jolly-roger (74 on 2026-12-28, nearly all in dependencies of dependencies), cross-spawn before 7.1.0 among them (critical, Windows only): a refresh of the lockfile within the present ranges, a piece of its own after this one, so that vite did not wait for it.
- The dev server listens on 127.0.0.1 and takes any host name (`allowedHosts: true`, for tunnels). With `--host` or behind a tunnel, whoever reaches it reads the app's source and, on the debugger's route, the contracts'. Kept as it is.
- Links a player follows inside the app stay the page's (voxlings' `page-offers.ts`).

## Steps

| step | nodes | what |
|---|---|---|
| VL1 | template-svelte and its four (tailwind, blog, shadcn, docs), and the 30 of `debugger-packaging.md` with jolly-roger `main` | merges; the LAN hash at the four LAN leaves |

## Progress log

- 2026-12-29: built and reviewed. The first previews of template-commit-reveal started from a `main` not fetched since its two merges: the review found the invite link missing, and they were redone. Conflicts: `AcrossPages.svelte`, `ConnectionFlow.svelte` and `connection-flow-state.ts` at `with/local-signer` (both sides kept, the payment flow given `website`), `app-origin.ts` at `with/push-notifications` (main's), `AcrossPages.svelte` where messaging is, the e2e fixture at template-commit-reveal `main`. Each node's `verify`, contract tests, tree check and format green but voxlings' format (six files of its own, as before); the four LAN packages built; the whole e2e green at the 30 nodes that have one.
