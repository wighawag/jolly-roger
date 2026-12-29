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
- 2026-12-29, pushed on the human's "Yes, push all 36" (h_PNDnUc9r), every push a fast-forward, stems first: jolly-roger `main` 251ce33b, `website` c1fdc791, `with/local-signer` 6eccbcf6, `with/embedded-chain` ef0cad6a, `with/hosted-account` 9c59dc26, `with/sync` d3192f9e, `with/push-notifications` 6786d6e1, `with/messaging` 77e6c3b3, `integration` 5fefe7a2, `with/services` 4da51699, `demo` 682968b0; template-commit-reveal `main` 49a44d3d, `with/pixi-js` c7cc6c50, `with/nft-identity` 0a47cc05, `with/fuzd` bd3bd6af, `with/all` 36740367, `with/nft-identity-fuzd` cb09eee9, `with/fuzd-pixi` 1c86d8e4, `upstream/with/services` f60b306b, `with/services` 2418f34a, `with/all-services` 9496c9b7; `main` of template-svelte f63b665a, template-svelte-tailwind f4b5d1e7, template-svelte-tailwind-blog c3d1161d, template-svelte-shadcn d7ddf422, template-svelte-docs d6cb2047, template-zk-game fa5a6214, bleeps 2f7b85b3, mandalas a646d5f9, reveal-or-die ebc4d79b, bomber-world 5b6f049b, stratagems 38d2287d, infinite-gambit 1ed45767, voxlings 237ec413, duel-in-the-dark 1fcedaf2. The tree check against the pushed stems is green. CI green but at bomber-world and voxlings (no job is started, billing); stratagems' two Vercel previews fail as before.
- Seen live in Chromium: demo.etherplay.io (Google's page opens, the new texts, "Back" to the sign-in choice, the offline demo), bleeps.art, infinite-gambit.netlify.app (an offline world), the stratagems documentation. demo.jolly-roger.eth.limo serves it too.
