# Plan: the seams conquest's spikes named and that still stand (TS)

Written 2026-12-17 by the session template-tree/conquest-seams-2, spawned by conquest/design on the human's word in that session ("Let's do all, well webevm pruning can wait I think"). The policy is `docs/plans/README.md`; this file names only what is its own.

**One session, not a relay.** Preview prefix `tf-TS*` (reserved in README.md). **Pushes**: granted by the human for this plan under the README's relay rule (h_IAGsrVpV, item 9, "Go"), for jolly-roger `main` and its branches down to `integration`, template-commit-reveal `main` and its eight variants, and jolly-roger `work`.

## Why

conquest's spikes 3, 7, 8 and 12 named seams upstream of conquest (conquest `6bc7818a`, `work/notes/observations/upstream-*.md`; the arguments in conquest-bootstrap-spikes `origin/spike/modes-by-deployment:spikes/7-modes-by-deployment/FINDINGS.md` Q4, `origin/spike/puzzles:spikes/12-puzzles/FINDINGS.md` Q5 B, `origin/spike/embedded-table:spikes/8-embedded-table/FINDINGS.md`). conquest's ADRs 0002, 0006, 0018 and 0020 build on them: a game sets a table's initial state (home systems, a puzzle's board) and follows a creator's forfeit in its own state.

Out of scope, on the human's word: webevm (its revm history bug is another session's, block-body pruning waits), fuzd (paying for a scheduled call is the game's worst-case estimate), and a game-decided early end of a table (described under "Seen, not built").

## The tree measured (2026-12-17)

template-commit-reveal `main` `dbb1b95cb` and `with/all-services` `e37fdd153`, jolly-roger `main` `de8212c2`, `with/embedded-chain` `7d613bf9`, `with/messaging` `be60b9c5`, etherfold `701fed52`, webevm `6721f70`.

| seam (source) | state | shown by |
|---|---|---|
| spike 7 item 1, the clock per table | done | TCR `d4df80224` (`_clock()` virtual, `_tableClock()`, `NotATableClone`) |
| item 2, the routes behind one router agree on the config | stands, less the clock | `contracts/deploy/030_deploy_lobby.ts` still copies the cycle half by hand for `CommitRevealLobby`; no check anywhere |
| item 3, the factory asks the game | done | TCR `d4df80224`: `_openRoster` calls `_checkTable(clock, options)` |
| item 4, a game hook at a table's creation, start, and a creator's forfeit | stands | `UsingCommitReveal.sol`: `_checkTable` is a view, `_startGame` and `_forfeitMember` call nothing of the game's |
| item 5, one factory per kind, one list per kind | stands; not wanted at the contracts | `CommitRevealGameFactory` has one immutable `IMPLEMENTATION`; see TS1 |
| item 6, tables on `InlineRouter` | stands | `030_deploy_lobby.ts` sets no `routerContract`; `@rocketh/router` `^0.21.4` has it |
| item 7, `startTime` and the dummy clock | done | TCR `d4df80224` (every clock field zero with `clockPerTable`) |
| spike 8, the indexer's 4 s rest; fewer requests per send | done | jolly-roger EC1, EC2 (`embedded-chain-fast-path.md`) |
| spike 8, block timestamps pinned under the Manual policy | moot | webevm 0.11 replays each block under the header fields its record holds (webevm `docs/adr/0019-persistence-is-a-log-of-blocks-over-a-base-dump.md`), in the tree since WV |
| spike 8, the save off the path to the board | moot | the same ADR: a block's save is one appended record (0.3 ms desktop, 2 ms at 6x), not a dump |
| spike 8, the view reads the board by what moved | done for TCR's store, conquest's own for its views | TCR EC5 (`web/src/lib/indexer/optimistic.ts`); "ids per fold" waits for an etherfold release (EC plan, Decided 3) |
| spike 8, trusted sender mode for the local table | stands, optional, not built | webevm has `senderMode: 'trusted'`; `web/src/lib/embedded/` never sets it |
| spike 8 (etherfold), the fold's lag growing in a heavy game | done | etherfold `454054da`, `ac0b0b09` (`docs/spikes/what-the-fold-costs-to-write-on-a-phone/README.md`: first and last ten cycles level on spike 8's board), in the tree since EC1 and CK1 |
| spike 8 (etherfold), a refold over a pruned chain | moot until webevm prunes | out of scope |
| spike 3, the messaging stores take handles | stands; not in this plan | jolly-roger `with/messaging` `web/src/lib/messaging/panel.ts` is handle-free on purpose (`1029b556`, `528013f3`: a thread with a handle is one this app does not open) |
| the room panel takes signed, paged rooms | done | jolly-roger `with/messaging` `69044f10`, `98026339` (`@missiv/client` `^0.12.0`, `content`, `hasOlder`, `loadOlder`) |
| `layout-shell.e2e.ts` measures a page the app names | stands | jolly-roger `main` `web/e2e/tests/layout-shell.e2e.ts` goes to `/` three times |

## Steps

| step | home | what | done when |
|---|---|---|---|
| TS1 | template-commit-reveal `main` | the game's hooks at a table's opening, start and a member's forfeit (item 4); the config agreement test (item 2); the lobby implementation on `InlineRouter` (item 6) | the base's tests pin each hook (called once, with what, a revert's effect) through a factory and a clone; the agreement test fails on a lobby route built with another chunk; the contracts suite and the verify are green |
| TS2 | jolly-roger `main` (neither file exists at its stem, template-svelte-shadcn) | `layout-shell.e2e.ts` measures `LAYOUT_SHELL_ROUTE` of `web/e2e/routes.ts` (`/` by default) | the suite passes at jolly-roger `main` and at TCR unchanged, and on another route when the constant names one |
| TS3 | the cascade | TS2 down jolly-roger's `with/local-signer`, `with/embedded-chain`, `with/sync` and `integration`, into TCR `main` with TS1, then TCR's eight variants | `with/all-services` carries both with its verify green; conquest/design told the refs |

## Decided

By the human (h_IAGsrVpV, 2026-12-17, "Go" to each as recommended):

1. **The hooks are internal virtual functions of the base**, empty by default, overridden in the lobby route a game builds on `UsingCommitRevealLobby` (as `_checkTable` is). Rejected: an external `onTableCreated` route called through the router, or a factory `initCall` (a self-call guard or a creator-chosen call to authenticate, about 3k more gas, a selector every game carries).
2. **Three hooks.** `_onTableOpened(creator, seats, cycles, options)`, last in `_openRoster`, in the factory's transaction: it may revert (the clone is undone), the creator pays, and its cost is a function of what the table is opened with, which the game bounds by refusing. `_onTableStarted(firstCycle)`, last in `_startGame`: it may revert (the start is refused, the roster stays open, members may leave), whoever starts pays, bounded by the seats (a uint8). `_onMemberForfeited(player, cycleNumber)`, last in `_forfeitMember`: it must not revert on what the table holds. None runs in a reveal phase.
3. **`_forfeitMember` does not reach `_forfeit`.** Rejected: `_forfeit(player, 0)`, since the avatar variant's `_forfeit` seizes the avatar whatever the amount, which would let a table's creator take a member's stake for one missed commit phase.
4. **Config agreement is a test over the deployment records** (`contracts/test/js/RouterConfig.test.ts`). Rejected: a config-hash view in every route (one selector in every route cannot be routed, and it costs bytecode in each).
5. **The lobby implementation is on `InlineRouter`**; the world keeps `Router` behind its proxy. Its price, accepted: a table's router is verifiable by creation code only.
6. **One factory per kind stays.** A single factory with an allow-list needs an owner (a key and a setup call on something ownerless) or an immutable list (then a new kind is a new factory anyway); the kinds are a handful of route combinations since the per-table clock, a client reads several factories, and a table's kind is in its clone's code.
7. **TS2 is cascaded only down the path to TCR `with/all-services`**; jolly-roger's `with/hosted-account`, `with/push-notifications`, `with/messaging`, `with/services`, `demo` and `website`, TCR's `upstream/with/services`, and every repository below (template-zk-game, the games, bleeps, mandalas, voxlings) take it with their next cascade. TCR `with/services` verifies with `upstream/with/services` behind. **TS1 stops at TCR's eight variants too.** What the next cascade into template-zk-game and the games meets: `RouterConfig.test.ts` runs over THEIR routers for the first time (a route it names as alone, or a field two routes disagree on, is a finding about that game, to fix there), the hooks' suite and stub arrive with the base, and a game whose lobby deploy script is its own (reveal-or-die, bomber-world, stratagems, infinite-gambit) takes `routerContract: 'InlineRouter'` by hand or leaves it.
8. **Not in this plan**: jolly-roger's messaging panel taking member handles (it waits for conquest's messages spec to say whether conquest uses that panel or its own views), and webevm's trusted-sender mode in the offline world.

## As built

- **TS1** (TCR `main`, `e722f3407`, `8c82ebe86` and `c950bccb7`). `contracts/src/commit-reveal/UsingCommitReveal.sol`: the three hooks and their calls; nothing else of the base changes (no storage, no event, no external function, no persisted name). A game uses them by building its lobby route as `contract MyLobby is UsingCommitRevealLobby, UsingMyGame` and overriding them there, then naming that route in place of `CommitRevealLobby` in its lobby deploy script. Pinned by `contracts/test/js/CommitRevealHooks.test.ts` over `contracts/src/commit-reveal/test/CommitRevealHookedStubLobby.sol`, through `CommitRevealGameFactory` and a clone (each hook's order against the base's events, what the table held when it ran, the two reverts, `start`'s return value); removing any hook call fails it. `RouterConfig.test.ts` names no deployment: it reads every `<router>_Router_<route>_Route` record, decodes its constructor arguments, and requires each field two routes of one router share (struct members by their own name, to any depth) to be equal; it asserts it matched every route record, found the routes of every `<router>_Router` record, and names any route that takes arguments and shares no field with another (compared with nothing). `contracts/deploy/030_deploy_lobby.ts`: `routerContract: 'InlineRouter'`, 2,664 to 2,965 gas less on a table's start, first commit and worst reveal (unoptimised test build; `rocketh/config.ts` has the figures). **For a game already deployed**: taking this gives a new `GameLobbyImplementation` and a new `GameFactory`, whose list does not hold the old factory's tables, and keeping `Router` would not avoid it: the base's source changed, the compiler's metadata hash is in the bytecode of every route built on it (the world's included, as with any change to the base), and the factory's address follows the implementation's.
- **TS2** (jolly-roger `main`, `75841361` and `69969b4c`). `LAYOUT_SHELL_ROUTE` in `web/e2e/routes.ts`; the suite opens it through `openTheMeasuredPage`, which fails with what to do when the page named has floating chrome. An app whose home page is full-bleed names another page there and drops the suite from its `.offshoot-omissions`.
- **TS3.** Every merge clean; no node's `.offshoot-divergences` or `.offshoot-omissions` changed. Each node's verify green with `OFFSHOOT_STEM_REFS` on the previews (three TCR verifies run side by side failed once on the known wallet-connector timer after `tab-navigation.test.ts`, every test passing; green alone); the contracts suite green at each TCR node (106 tests, 108 with the avatar routes); the e2e suites `table`, `offline-table`, `offline` (TCR `main` and `with/all-services`) and `layout-shell` (jolly-roger `main`, on `/` and on `/demo/`; TCR `with/all-services`) green.

## Seen, not built

- **A game-decided early end of a table.** The end is one number, `cycleState.lastCycleNumber`, written once by `CommitReveal.start` and compared by `commit`, `advance`, `forfeitMember` and `isPastTheEnd` (nothing runs when a game ends). The natural seam is a library function that LOWERS it to the current cycle or a later one (never raises it, never below the current cycle), reached through an internal `_endAfter(cycleNumber)` of `UsingCommitReveal`, with an event, since a client reads the end from `GameStarted` today. Called from a reveal it keeps the order-independence guarantee only if no reveal of the same cycle reads the end, which holds in the base (`openChunk` does not read it) and is the game's to keep.

## Progress log

- 2026-12-17: the tree measured (the table above); the hook shapes and the rest asked of the human (h_IAGsrVpV), answered "Go".
- 2026-12-17: TS1 and TS2 built and reviewed (no P1; two P2 in the config test, fixed: it could pass on the world's routes alone, and it read one level of a struct; the notes taken); TS3 merged and verified on `tf-TS1/main`, `tf-TS2/main` and `tf-TS3/*`; a second review of the fixes, the leaf and this file (no P1; the lobby's gas figures said to be `main`'s, the config test tightened and its nested read pinned, this file's notes), fixed and merged down again.
- 2026-12-17: pushed, all fast-forwards: jolly-roger `main` `de8212c2..69969b4c`, `with/local-signer` `d259ad45..aac6d520`, `with/embedded-chain` `7d613bf9..3827f1c2`, `with/sync` `465f3efd..22075ffd`, `integration` `1c65cbdb..974d8a0a`; template-commit-reveal `main` `dbb1b95cb..c950bccb7`, `with/pixi-js` `27d10a5fc..1be75a871`, `with/nft-identity` `9a6293e49..98577d08c`, `with/fuzd` `ccbcd9cfb..c2fb726e2`, `with/all` `9983fe145..f1da03ea7`, `with/nft-identity-fuzd` `2bffd0332..d3c7fb464`, `with/fuzd-pixi` `1f1f1615c..46633463e`, `with/services` `d5d43d5ac..06e587d67`, `with/all-services` `e37fdd153..ca2ffaf82`. `offshoot tree check` green on the fourteen nodes with `OFFSHOOT_STEM_REFS` empty. conquest/design told; previews removed.
