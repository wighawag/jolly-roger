# Plan: the embedded chain's fast path (EC)

Written 2026-12-15 by the session template-tree/webevm-0.11, on the human's word relayed by conquest/spikes-orchestrator (m_gJiW0lmK, m_QGxnPsWU; the human: "Re jolly-roger agree", "Re TCR agree too", "Yes push and release as long as well reviewed"). It follows `webevm-0.11.md` (WV), landed 2026-12-15 (voxlings included). Keep this file SHORT. The policy is `docs/plans/README.md`; this plan names only what is its own.

**Run as a relay** (one session per step, each spawning the next). Preview prefix `tf-EC*` (reserved in README.md). **Pushes**: granted for this plan "as long as well reviewed", so README "Pushes" applies as for a relay (each step's "Done when" below is the bar). "Release" here means the node branches pushed; an npm publish stays a gate. Wanted before Thursday 2026-12-17. When it reaches conquest, `session_tell` conquest/spikes-orchestrator with the refs (conquest takes it by its own cascade, never pushed from the tree).

## Why

Two conquest spikes measured where the offline world's time goes once webevm 0.11 removed the growing save (WV): the indexer resting 4 s at the tip (3.9 s click to board on any node), three requests per transaction (each 8 to 14 ms on a phone over HTTP, 0.6 ms over a WebSocket), and webevm always in the bundle (925 KB gzipped against 192 KB) even when a native node serves the chain. Sources, read them before designing a step (`git -C ~/dev/github/wighawag/conquest-bootstrap-spikes show <ref>`): `origin/spike/native-app:spikes/11-native-app/FINDINGS.md` (Q6 and its seams table, the main source; its table puts `indexer/host.ts` at `with/embedded-chain`, it is at `main` since CB1) and `origin/spike/embedded-table:spikes/8-embedded-table/FINDINGS.md` (Q5). The native shell is pagurus (`~/dev/github/wighawag/webapp-shell`, not pushed yet; `docs/conquest.md` says what it needs from `with/embedded-chain`; session webapp-shell/design).

## The tree measured (2026-12-15, after WV)

- `web/src/lib/indexer/host.ts` (`hostWorldIndexer`; line 33 still describes the whole-dump save) and `web/src/lib/core/connection/executor.ts` are at jolly-roger `main`, so every node has them; the embedded world (`embedded/*`, `offline-node.ts`, `offline-node-host.ts`, `offline-world.ts`) is at `with/embedded-chain`.
- TCR's seats and table setup send through their own viem clients, not the executor: `game/core/played.ts` (`wallet.client.writeContract`, then `waitForTransactionReceipt`), `game/lobby/offline-table.ts`, `context/sender-registry.ts`. The executor's account mode hands sending to a wallet.
- etherfold at `^0.13.0` (`@etherfold/browser`), `@etherfold/graphql` `^0.2.2`, `processor-entities` `^0.4.2`, `state-store` `^0.5.1`. Released 2026-12-15 (m_45VtPhgR), all additive: `@etherfold/browser` 0.14.0 (`IndexerPort.wake()`, `IndexerHost.wake()`, `indexer.wake()`), `@etherfold/core` 0.13.0 (`createLogDecoder`), `processor-entities` 0.5.0 (`createOptimisticFold(processor, port.reads)`), `state-store` 0.6.0, `state-store-indexeddb` 0.4.2, `@etherfold/graphql` 0.2.3. Guide: etherfold `docs/guide/indexing-in-a-browser-app/index.md`. Not in 0.14: "ids per fold" (`applied.entities` carries entity names, not ids; no `getMany`).
- voxlings keeps its own copy of the world opener (`web/src/lib/offline.ts`): a step that changes the opener changes it too, or moves voxlings onto `openOfflineWorld`, which takes everything its copy needs.

## Steps

| step | home | what | done when |
|---|---|---|---|
| EC0 | the bench: a script under jolly-roger `work` `docs/maintaining/bench/` (never carried by a node), run from a TCR worktree with that worktree's Playwright, in a README port slot | the measure: TCR's `/offline` world in a persistent Chromium context (`launchPersistentContext`), desktop and at 6x CPU throttling (the phone's stand-in), click to board at cycles 1 and 150, normal (and heavy if the game allows) | the script is committed on `work` and the baseline numbers are in this file's Progress log |
| EC1 | etherfold bump and `indexer/host.ts` at jolly-roger `main`; who wakes it at `with/embedded-chain` (the node layer that mines, so every receipt wakes it, the seats' included) | etherfold 0.14 (one copy of each `@etherfold/*` in every lockfile); `hostWorldIndexer` woken on each new head when the chain is ours, with no 4 s rest; polling with a rest stays for a remote RPC; `host.ts`'s save comment corrected | a test that fails on the old code shows the in-tab indexer reaching a new head without the rest; a remote RPC still polls with it |
| EC2 | `executor.ts` at jolly-roger `main` (signer mode), and TCR `main` for the seats and the table (`played.ts`, `offline-table.ts`) | one request per transaction: viem's `writeContractSync` (`eth_sendRawTransactionSync`) where the chain has it (webevm and the native node do); a remote chain unchanged unless it is known to answer it | tests show one request per transaction on the in-tab chain for the executor's signer mode and for the seats, and the remote path unchanged |
| EC3 | jolly-roger `with/embedded-chain` | the world-node seam takes a native or WebSocket node (a third choice in `offlineWorldNode`: JSON-RPC over a loopback WebSocket, opened with pagurus' `evmnode_openWorld {name, chainId, alloc, blockGasLimit, history: 64, pinTime}`, closed on dispose, `dumpState`/`loadState`/`mine` refused, its wake from `evmnode_waitForHead`), generic (any loopback EVM node); webevm imported dynamically in `embedded/node.ts`, `offline-node.ts`, `offline-node-host.ts` | a build that does not choose webevm carries none of it (measured), and the offline world plays on a WebSocket node in a test (a stub node over a socket is enough) |
| EC4 | TCR `main` | where a cycle ends (the Manual policy's `advanceCycle`, `game/core/advance.ts`, and the played seats): the one commit-reveal-specific point where a wake, a fold or a save per cycle belongs (spike 11's seams table, last row) | the hook exists with a test, and its use (if any) by EC1's wake or EC5 is stated |
| EC5 | the step decides (TCR's onchain state store if generic, else a requirement written for conquest's view) and asks if not obvious | the board shown from the tab's own receipts while the indexer catches up (`createOptimisticFold`, `createLogDecoder` from `@etherfold/core`, a new direct dependency), reconciled on each `applied` state-moved notification | the optimistic board equals the indexed one at every checkpoint of a test, or the requirement is written and handed to conquest |
| EC6 | the bench | EC0's bench on the new heads | the numbers beside EC0's here, against spike 11's phone budget (under 150 ms normal, 300 ms heavy, at cycles 1 and 150) as a report, not a gate |

**Cascades.** A change at jolly-roger `main` reaches every node of the tree (each repository's `origin/offshoot:fanout.config.json`; WV's list is the model: jolly-roger's branches, TCR's ten nodes, template-zk-game, duel-in-the-dark, reveal-or-die, bomber-world, stratagems, infinite-gambit, voxlings), with the LAN hash at the four LAN leaves; a change at `with/embedded-chain` reaches `integration` and below. Every node takes it in the same cascade. EC1 to EC3 may share ONE cascade to meet Thursday: EC1's session builds `tf-EC1/*`, EC2 and EC3 build on those heads (`tf-EC1/*` carries all three), and EC3's session reviews, cascades and pushes them; EC4 and EC5 cascade from TCR after. Each step ends with the README's review, its verifies and the offline e2e on every touched node.

## Decided

1. Homes as in the table; a step that finds a better home says why here and asks if it moves a change across a repository.
2. Not in this plan: the pagurus shell itself, conquest's view (it adopts what lands, by its own cascade; reading its board by what moved is its own requirement), the LAN world, and "ids per fold" (not in etherfold 0.14; it waits for an etherfold release, asked of etherfold, not built here).

## Open (each step settles or asks)

- EC2: how the connection knows a remote chain answers `eth_sendRawTransactionSync` (configuration or a probe).
- EC3: the client for pagurus' WebSocket (`pagurus-client` is not published: a small JSON-RPC-over-WebSocket client in the template, or the dependency once published; publishing it is a gate).
- EC5: the home of the optimistic fold.

## Progress log

- 2026-12-15 Plan written (template-tree/webevm-0.11), reviewed (P1s: a "done when" per step, ids per fold, the seats' sends, the cascade's reach; fixed).
