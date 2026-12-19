# Plan: a game's offline world, its page and its e2e names, reached without a stem file (GC)

Written 2026-12-19 by the session jolly-roger/conquest-seams-3, spawned by conquest/task-core on the human's word in that session ("Spawn a session to do the TCR seam"). The policy is `docs/plans/README.md`; this file names only what is its own.

**One session, not a relay.** Preview prefix `tf-GC*` (reserved in README.md). **Pushes**: granted under the README's relay rule (Decided 7).

## Why

conquest (below template-commit-reveal `with/all-services`) cannot put its own game in the client without editing stem files, which its divergence budget forbids (conquest `docs/adr/0011-ownership-and-the-divergence-budget.md`). The ask, with file and line evidence: conquest `origin/main` f7804d5c, `work/notes/observations/upstream-template-commit-reveal-a-games-offline-world-is-a-stem-file.md`. The task that waits on it: conquest `work/tasks/backlog/conquests-game-on-the-embedded-chain.md` (its Open questions 1 to 4).

## The tree measured (2026-12-19)

Every head is where `conquest-seams-2.md` pushed it: jolly-roger `main` `69969b4c`, `with/local-signer` `aac6d520`, `with/embedded-chain` `3827f1c2`, `with/sync` `22075ffd`, `integration` `974d8a0a`; template-commit-reveal (TCR) `main` `c950bccb7`, `with/all-services` `ca2ffaf82` (conquest has it). The TCR main checkout carries an uncommitted one-line `pnpm-lock.yaml` change (2026-12-14, `@eip-1193/over-port` 0.2.0 to 0.2.1); this plan works in worktrees and never touches it.

| seam (the observation) | where it is | shown by |
|---|---|---|
| 1a, the offline composition | TCR `main` `web/src/lib/offline.ts` (857 lines: deploy scripts, data, stake, identity, played seats' strategy, storage, indexer prefix) | imported by path by stem files: `offline-lobby.ts` (reads `CHAIN_ID_STORAGE_KEY`, `startOfflineWorld` and five optional exports off the module), `offline-exits.ts`, `ui/offline-world/OfflineWorldBar.svelte`, `OfflineWorldNavbar.svelte`, `routes/offline/+page.svelte`, and the tests `offline-lobby`, `offline-world-failed`, `offline-tables-boundary`. Modified at `with/nft-identity` (avatars), so at `with/all`, `with/nft-identity-fuzd`, `with/all-services`. jolly-roger has an `offline.ts` too (`with/embedded-chain`, the greetings world) but only its demo route imports it, so the seam's home is TCR `main` |
| 1b, the played seats | TCR `main` `web/src/lib/offline-players.ts` (635 lines) | imported only by `offline.ts` and two reference-game tests: it follows 1a |
| 1c, the game's page | TCR `main` `web/src/routes/play/+page.svelte` imports `#lib/placement/ui/GameHud.svelte`, `render/index.js`, `stake.js` | also rendered INSIDE the offline world (`routes/offline/+page.svelte` imports `../play/+page.svelte`), and `/play/?game=<address>` is where the lobby sends a table, so the route is the framework's and only its content is the game's. Byte-identical at every TCR variant |
| 2, the e2e suites' main page | jolly-roger `main` `web/e2e/routes.ts` (`MAIN_PAGE`, `LAYOUT_SHELL_ROUTE`, `SMOKE_ROUTES`), read by six files (`fixtures/contracts-page.ts`, `contracts`, `home`, `hydration`, `layout-shell`, `overlays`) | modified by every node with a page of its own (TCR, template-zk-game, the four games); conquest omits `layout-shell.e2e.ts` today because naming its page there is editing this file |
| 3, how an offline table starts | TCR `main` `startOfflineTableOnce` in `web/src/lib/game/lobby/offline-table.ts` sends the base's `start()`, reached by `seatTheOfflineTable` from `openTheWorldsTable` (`game/offline/table.ts`); the game supplies only `stake` | conquest's `start(systems)` reverts with no map; its workaround (its `stake` also joins and starts) needs no stem edit |

Measured too: a package.json subpath import may target a `.ts` file for Playwright (a probe suite passed; a `.js` target naming a `.ts` source fails there, and `web/e2e` is not type-checked), and `svelte-check` resolves a subpath import to a `.svelte`, a `.ts` or a `.js`-named `.ts` file. `scripts/subpath-imports.mjs` leaves `#app-specific/<x>` alone. `#app-specific` is in every page's bundle (the context imports it), while `offline.ts` (every deploy script, so every contract's bytecode) loads only on `/offline/`.

## Steps

| step | home | what | done when |
|---|---|---|---|
| GC1 | jolly-roger `main` | `#app-specific/e2e` in `web/package.json`, `./e2e/routes.ts` by default; the six importers read it; `routes.ts` says how a game names its own pages (its own module, the alias pointed at it); `alias-targets.test.ts` names the key | jolly-roger's e2e suites that read it green unchanged |
| GC2 | TCR `main` | `#app-specific/offline` (`./src/lib/placement/offline.js`, `offline.ts` and `offline-players.ts` moved there by `git mv`) and `#app-specific/play` (`./src/lib/placement/ui/Play.svelte`, the page's body; `routes/play/+page.svelte` renders it); the stem's importers read the aliases, the reference game's own tests import `#lib/placement/*`; `lib/offline.ts` from TCR's divergences to its omissions (jolly-roger's greetings world); `placement/game.ts` names what each alias must provide; a boundary test that nothing outside `placement/` imports it; and, test first, the game's start of an offline table (Decided 4) | check, unit, contracts and the e2e suites `offline`, `offline-table`, `offline-hotseat`, `offline-ai`, `game`, `table`, `home` green; the boundary test fails on a stem file importing `#lib/placement` |
| GC3 | the cascade, every node (Decided 5) | GC1 down jolly-roger's ten branches, bleeps, mandalas, template-zk-game and duel-in-the-dark; into TCR `main` with GC2, then its nine variants (nft-identity's `offline.ts` follows the move, its list entries retargeted); reveal-or-die, bomber-world, stratagems, infinite-gambit and voxlings adapted by hand ("What the cascade meets below"); a throwaway clone of conquest takes the `with/all-services` preview (Decided 6) | every node's verify green with `OFFSHOOT_STEM_REFS`; the human told the refs for conquest |

## Decided

By the human (h_VaOE23jH, 2026-12-19): "Go but for 5 I disagree, the cascade should reach all nodes". So 1 to 4, 6 and 7 as recommended, and 5 as the human corrected it.

1. **The seams are three subpath imports beside `#app-specific`**, which the game points at its own modules in `web/package.json` (already a divergence of every game, conquest's included, so none is added): `#app-specific/offline`, `#app-specific/play`, `#app-specific/e2e`. Rejected: exports of the `#app-specific` module itself (it is in every page's bundle: the offline composition would bring every contract's bytecode to every page, and the page its HUD), and a lazy loader there (the offline UI reads the world synchronously: its status store, its keys and the lobby's options at module load).
2. **The composition moves whole** to `placement/offline.ts` beside its played seats (the game's composition stays the game's, on the framework's steps, as `game/offline/index.ts` already says). Rejected: a generic composition in the stem with a dozen game hooks (each of the four games composes differently: avatars, presets, armies, settled tables).
3. **The e2e alias targets `routes.ts` itself**, so every node that modified it keeps working with no change and a game writes its own module and points the alias at it. Rejected: a new data module with `routes.ts` re-exporting it (one more file for the same concept).
4. **The game may supply how its offline table starts**: an optional `startCall(table)` beside `stake` (the call its creator sends, so the framework keeps "unless it has started" and the receipt check), the base's `start()` when omitted. Rejected: leaving conquest's workaround (its `stake` would start the table).
5. **The cascade reaches every node** (the human's correction; recommended was the path to TCR `with/all-services` only): jolly-roger's eleven, bleeps, mandalas, template-zk-game, duel-in-the-dark, TCR's ten, reveal-or-die, bomber-world, stratagems, infinite-gambit and voxlings, as `webevm-0.11.md` and `table-clock.md` did. The nodes left out by `conquest-seams-2.md` Decided 7 take TS1, TS2 and JX with it. conquest is a consumer and takes it by its own cascade; conquest-spike-4 is a spike.
6. **A conquest check in a throwaway clone** (`/tmp`, never pushed, conquest's repository only read): it merges the `with/all-services` preview, points the three aliases at copies of the reference's modules, and runs check, unit and `offshoot tree check` (only `web/package.json` conflicts, no divergence added).
7. **Pushes**: granted under the README's relay rule for this plan, for every node of Decided 5 and jolly-roger `work` (the grant named the path's nodes; its extension to every node with the cascade was told to the human, h_YUgSauZy).

## What the cascade meets below

The games list `offline.ts` as a divergence, and stratagems, infinite-gambit and reveal-or-die omit `placement/`: git pairs the move with their own `lib/offline.ts` and would carry their composition into an omitted directory, which `apply-omissions` then deletes. Merge them with `-X no-renames` (as CB2b did), move their composition and page body to their own folder, take the stem's thin `routes/play/+page.svelte` where theirs was only the page, and point `#app-specific/offline` and `#app-specific/play` at their modules (`alias-targets.test.ts` names a target left in `placement/`), so each sheds the divergences the seam makes unnecessary. template-zk-game, duel-in-the-dark and the games keep their `routes.ts`; only their divergent suites meet the import line. From TS1 (`conquest-seams-2.md` Decided 7): `RouterConfig.test.ts` runs over their routers, and a game whose lobby deploy script is its own takes `routerContract: 'InlineRouter'` by hand or leaves it.

## Seen, not asked

- The online table client sends `start()` with no arguments and seats by staking (`game/lobby/table.ts`); conquest sends its own `join` and `start(systems)` (the observation's last paragraph).
- TCR's `home.e2e.ts` looks for a canvas on the main page and an "Offline" link on the home page; conquest's home is its own (one listed divergence).
- `web/test/lib/app-world.ts`, the unit tests' world (the reference game's deploy scripts), is a file a game edits once its contracts replace the reference game's (conquest's `the-reference-game-leaves`): the same kind of seam, when it is needed.

## Progress log

- 2026-12-19: the tree measured (the table above); the plan put to the human (h_VaOE23jH): go, the cascade to every node.
