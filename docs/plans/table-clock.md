# Plan: a clock per table, and the world's snapshots every 140 blocks (CK)

Written 2026-12-16 by the session template-tree/webevm-0.11, on the human's word relayed by conquest/spikes-orchestrator (m_WULAWeJZ; to "Same grant as before: push when well reviewed?" the human answered "yes do it"). Keep this file SHORT. The policy is `docs/plans/README.md`; this plan names only what is its own.

**Run as a relay** (one session per step, each spawning the next). Preview prefix `tf-CK*` (reserved in README.md). **Pushes**: granted for this plan when well reviewed, so README "Pushes" applies as for a relay, each step's "done when" below being the bar; an npm publish, a deletion of what a step did not create, a force or a reset stay gates. Wanted before Thursday 2026-12-17 if possible. Tell conquest/spikes-orchestrator at each push and when it reaches TCR `with/all-services` (conquest takes it by its own cascade, never pushed from the tree).

## Why

Spike 7 (conquest-bootstrap-spikes `origin/spike/modes-by-deployment:spikes/7-modes-by-deployment/FINDINGS.md`, Q3, Q4 item 1 and "What to take into the specs"; its contracts on that branch, `src/tcr/`, `src/mini/Routes.sol`, `deploy/040_*`) found that TCR's clock (start, durations, cycle policy) is an immutable of every route: a table that differs only by its speed redeploys all five routes (7.13M gas), a local table on Manual and an online one on TimedWithEarlyAdvance can never share an implementation, and a table's creator cannot pick its speed. Its measured fix: `_clock()` virtual (one word in `UsingCommitReveal.sol`), the clock read per table from the clone's immutable args (`UsingCloneArgs`, one EXTCODECOPY of the warm clone, the EIP-1167 prefix checked), TCR's lobby route compiled on it, a factory that takes the args and asks the game to check the table first: +14k gas per table and +376 to +752 per transaction, against +30k and +2.1k to +2.9k through `gameOptions`. The world keeps its immutables.

And, batched in the same cascade: etherfold's recommendation for the world's in-memory indexer (etherfold `main` 701fed52, `docs/spikes/what-the-fold-costs-to-write-on-a-phone/README.md`; on a Pixel 8a a 150-cycle heavy reload takes 453 ms with no snapshot, 126 ms from one): `finalityDepth` 12 (already `WORLD_FINALITY`) and a snapshot every 140 blocks (`WORLD_SNAPSHOT_EVERY_BLOCKS`, 256 today).

## The tree measured (2026-12-16)

- `web/src/lib/indexer/host.ts` (`hostWorldIndexer`, `WORLD_FINALITY = 12`, `WORLD_SNAPSHOT_EVERY_BLOCKS = 256`, `stateStore` `'memory'` by default since EC1) is at jolly-roger `main`; etherfold at `@etherfold/browser` `^0.15.0`, `state-store` `^0.8.0` (whose memory store answers GraphQL and saves snapshots; 0.15 also decodes a static event without viem: check the world uses it).
- TCR's base: `contracts/src/commit-reveal/UsingCommitReveal.sol` (`_clock()` at line 528, not virtual; read by `_startGame`, `_advanceCycle` and the cycle), deployed by `contracts/deploy/010_deploy_game.ts` (the world) and `030_deploy_lobby.ts` (the tables: factory and lobby implementation, the cycle half copied by hand). Offline tables run the Manual policy with zero durations (`web/src/lib/offline.ts`, `OFFLINE_DEPLOYMENT.data.Lobby`). The games below TCR (reveal-or-die, bomber-world, stratagems, infinite-gambit, voxlings) carry the base and their own routes and table creation.

## Steps

| step | home | what | done when |
|---|---|---|---|
| CK1 | jolly-roger `main` (`indexer/host.ts`) | the world's snapshot every 140 blocks (the constant, its comment citing etherfold's measure); the static decoder used if the world does not already; a game still overrides both (`snapshotEveryBlocks`, `stateStore`) | a test pins the default; verify green |
| CK2 | TCR `main` (contracts, deploy scripts, the client's table creation and clock reads) | the per-table clock as spike 7 built it, the shape decided in the step (Open below): `_clock()` virtual, the clone-args clock source with the prefix check, the lobby route on it, a factory taking the clock and refusing a table the game cannot play; the world unchanged (its immutables); offline tables and online ones from ONE implementation and factory, the creator choosing the clock; deterministic deploys and guarded transactions kept (jolly-roger AGENTS.md "Contracts") | contract tests show two tables of different clocks (a Manual one and a timed one) from one implementation and one factory, each played through a cycle; the world's tests unchanged and green; gas per table and per transaction measured against spike 7's; TCR's offline table e2e and table e2e green |
| CK3 | the tree | one cascade: CK1 from jolly-roger `main` to every node, CK2 from TCR `main` to TCR's variants and the games, each game's own routes and table creation adapted where the change reaches them | every touched node's verify and offline e2e green, the LAN hash recomputed at the four LAN leaves (the contracts change their artifacts, so also check the LAN packages still build), pushed, conquest/spikes-orchestrator told with the refs |

CK1's session builds `tf-CK1/main`; CK2's builds on TCR after merging it (`tf-CK2/main`); CK3's session owns both sets of previews from then on, cascades, pushes and removes them.

## Decided

1. Homes as in the table; the world keeps its immutables (spike 7: clone-args routes must never sit behind the world's proxy).
2. Not in this plan: the rest of spike 7's seams (a config hash across a router's routes, game hooks at creation or start, `InlineRouter` for tables, one factory list per kind), each to ask for later if wanted.

## Open (the step settles or asks)

- CK2: the shape. Spike 7 compiled the lobby route on clone args as a SECOND route beside `CommitRevealLobby`; TCR may rather make the per-table clock its only table route (one implementation for every speed is the point). And where a table's clock is chosen in the client (the lobby's table creation, offline and online) and how a game that reads the clock (its cycle display, its seats) reads it per table.
- CK2: what the contracts' change costs the games' deployed addresses (deterministic deploys move with the init code), and whether anything deployed is pinned to today's bytecode (jolly-roger AGENTS.md; the template's contracts are templates, a game's deployments are its own).

## Progress log

- 2026-12-16 Plan written (template-tree/webevm-0.11).
