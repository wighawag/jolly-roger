# Plan: the embedded chain's fast path (EC)

Written 2026-12-15 by the session template-tree/webevm-0.11, on the human's word relayed by conquest/spikes-orchestrator (m_gJiW0lmK, m_QGxnPsWU; the human: "Re jolly-roger agree", "Re TCR agree too", "Yes push and release as long as well reviewed"). It follows `webevm-0.11.md` (WV), which must have landed first so no file has two writers. Keep this file SHORT. The policy is `docs/plans/README.md`; this plan names only what is its own.

**Run as a relay** (one session per step, each spawning the next). Preview prefix `tf-EC*` (reserved in README.md). **Pushes**: the human granted push and release for this plan "as long as well reviewed", so a step pushes WITHOUT asking when the README's relay conditions hold (clean review, "Done when" holds, nothing open, fast-forwards only); anything else is asked with `human_ask`, refs `old..new`. Wanted before Thursday 2026-12-17. When it reaches conquest, `session_tell` conquest/spikes-orchestrator with the refs (conquest takes it by its own cascade, never pushed from the tree).

## Why

Two conquest spikes measured where the offline world's time goes, after webevm 0.11 removed the growing save (WV): the indexer resting 4 s at the tip (3.9 s click to board on any node), three requests per transaction (each 8 to 14 ms on a phone over HTTP, 0.6 ms over a WebSocket), a board listed instead of read by what moved, and webevm always in the bundle (925 KB gzipped against 192 KB) even when a native node serves the chain. Sources, read them before designing a step (`git -C ~/dev/github/wighawag/conquest-bootstrap-spikes show <ref>`): `origin/spike/native-app:spikes/11-native-app/FINDINGS.md` (Q6 and its seams table, the main source) and `origin/spike/embedded-table:spikes/8-embedded-table/FINDINGS.md` (Q5). Their prototypes are on those branches. The native shell is pagurus (`~/dev/github/wighawag/webapp-shell`, not pushed yet; `docs/conquest.md` says what it needs from `with/embedded-chain`, `docs/adr/` its decisions; session webapp-shell/design).

## The tree measured (2026-12-15, after WV)

- `web/src/lib/indexer/host.ts` (`hostWorldIndexer`) and `web/src/lib/core/connection/executor.ts` live at jolly-roger `main` (so every node has them); the embedded world (`embedded/*`, `offline-node.ts`, `offline-node-host.ts`, `offline-world.ts`) at `with/embedded-chain`.
- etherfold at `^0.13.0` (`@etherfold/browser`), `@etherfold/processor-entities` `^0.4.2`, `@etherfold/state-store` `^0.5.1`. Released 2026-12-15 (etherfold/chromium-slowdown, m_45VtPhgR): `@etherfold/browser` 0.14.0 (`IndexerPort.wake()`, `IndexerHost.wake()`, `indexer.wake()` on `createIndexerState`), `@etherfold/core` 0.13.0, `processor-entities` 0.5.0 (`createOptimisticFold(processor, port.reads)`, `createLogDecoder(source)`), `state-store` 0.6.0, `state-store-indexeddb` 0.4.2. All additive. Its guide: etherfold `docs/guide/indexing-in-a-browser-app/index.md` ("Folding your own receipts before the indexer does", the wake paragraph under the worker host). Spike 11's Chromium growth was incognito IndexedDB: benches use `launchPersistentContext`.
- voxlings keeps its own copy of the world opener (`web/src/lib/offline.ts`); a step that changes the opener checks it (or moves voxlings onto `openOfflineWorld`, which takes everything its copy needs).

## Steps

| step | home | what |
|---|---|---|
| EC0 | maintainer side (jolly-roger `work`, `docs/maintaining/bench/`, never carried by a node) | the measure: a Playwright bench of TCR's `/offline` world (persistent context), click to board at cycles 1 and 150, normal and heavy if the game allows, on the current heads. The spikes' numbers are the reference; this is the real world's baseline |
| EC1 | jolly-roger `main` (etherfold bump, `indexer/host.ts`) and `with/embedded-chain` (who wakes it) | etherfold 0.14 adopted; `hostWorldIndexer` woken on each new head when the node is ours (the tab's receipts; a native node's `evmnode_waitForHead` for blocks others mine), with no 4 s rest; polling with a rest stays for a remote RPC |
| EC2 | jolly-roger `main`, `core/connection/executor.ts` | one request per transaction: viem's `writeContractSync` (`eth_sendRawTransactionSync`) where the chain has it (webevm and the native node do; a remote chain only if it answers it: the step decides how that is known, configuration or a probe, and asks if unclear) |
| EC3 | jolly-roger `with/embedded-chain` | the world-node seam takes a native or WebSocket node (a third choice in `offlineWorldNode`, a JSON-RPC node over a loopback WebSocket, opened with pagurus' `evmnode_openWorld {name, chainId, alloc, blockGasLimit, history: 64, pinTime}` and closed on dispose; `dumpState`/`loadState`/`mine` refused), generic (any loopback EVM node), and webevm imported dynamically in `embedded/node.ts`, `offline-node.ts`, `offline-node-host.ts` so it leaves the bundle when unused |
| EC4 | TCR `main` | where a cycle ends (the Manual policy's `advanceCycle`, the played seats): the one commit-reveal-specific point where a wake, a fold or a save per cycle belongs (spike 11's seams table, last row) |
| EC5 | wherever the board is read | the board shown from the tab's own receipts while the indexer catches up (`createOptimisticFold`), reconciled on each `applied` state-moved notification; the step decides its home (TCR's onchain state store if generic, else a requirement on conquest's view) and asks if it is not obvious |
| EC6 | maintainer side | EC0's bench again on the new heads, the numbers recorded here beside EC0's |

One cascade at a time: EC1 to EC3 may be built on one set of previews and cascaded once (to meet Thursday), EC4 and EC5 after. Each step ends with the README's review, its verifies and offline e2e on every touched node, the LAN hash where a lockfile reaches a LAN leaf, and voxlings checked.

## Decided

1. Homes as in the table; a step that finds a better home says why here and asks if it moves a change across a repository.
2. Not in this plan: the pagurus shell itself, conquest's view (it adopts what lands, by its own cascade), the LAN world.

## Open (each step settles or asks)

- EC2: how the connection knows a chain answers `eth_sendRawTransactionSync`.
- EC3: the client for pagurus' WebSocket (`pagurus-client` is not published yet: a small JSON-RPC-over-WebSocket client in the template, or a dependency once published).
- EC5: the home of the optimistic fold.

## Progress log

- 2026-12-15 Plan written (template-tree/webevm-0.11).
