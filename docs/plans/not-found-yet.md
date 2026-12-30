# Plan: a transaction not found yet, and a table being created (NF)

Written 2026-12-30 by the session template-tree/notfound-fix, spawned by conquest/online-reveals on the human's "yes and bring the fix in the template too through a new session". The policy is `docs/plans/README.md`. Preview prefix `tf-NF*`. Not a relay: the pushes are asked.

## Why

On Sepolia the human created a conquest table and was told "Transaction not found", for a transaction mined 9 seconds after its broadcast: a public RPC is many nodes, and the one asked may not know a new transaction yet. After a reload the creator was left on the lobby with a table nobody opened.

## Decisions

1. **`NotFound` is shown as pending for three minutes after the last broadcast**, then as missing. Three minutes is fifteen Ethereum blocks, and soon enough to send again. `Dropped` and a reverted transaction stay errors at once. The stored state stays what the observer said.
2. **One rule, `web/src/lib/account/not-found-yet.ts`**, for the toast, the inspector, the transactions page, the debug list and the pending greeting. The observer emits nothing while the state stays `NotFound`, so each looks again by a timer of its own. A clock set back is believed only for the same three minutes.
3. **The purchase guard of template-commit-reveal follows it too** (`game/acquire`): it read `NotFound` as not in flight, so after a reload it offered again what had just been paid for.
4. **The table being created is found in the list the lobby polls** (`web/src/lib/game/lobby/created-table.ts`), from a note in the tab's `sessionStorage`, under a key made of the chain id, its genesis hash and the factory's address. The match is the creator, the seats, the cycles and the game's options. `createTablesLobby` ends both ways, receipt and list, in `creating`'s `Created`, on which a page opens the table. Nothing to pass in: a game drops its own copy and listens to `Created`.

## Left

- Two creations that differ in their clock alone, the first still pending at a reload, are not told apart: the list does not carry the clock. The one not opened is in the list.
- A transaction stored as not found, reopened more than three minutes after it was sent, shows the error until the observer's first answer.
- `demo`, `website` and the games below: orchestrator:templates-without-hardhat's next update of every project.

- An index whose contract is older than what its RPC keeps cannot load: publicnode's Sepolia answers "pruned history unavailable" past about two days. It is said now, not repaired: another RPC, or a published snapshot, is what loads it.
- A tab that reads what another tab indexes does not see what the node refuses that one.
- The notifier's stack (`web/notifier`) reads block 0 too (`current-deployment.mjs`, and `genesisHash` in its source), so it would wait for ever on such a node. It runs against dev chains here.
- Each send a node refused leaves a record in the in-flight ledger until its nonce is used, by the ledger's own design.
- Conquest's `web/e2e/fixtures/lagging-node.ts` (one request in three answered by a node a block behind) would be worth having here.

## NF2: a node that refuses the first block, and funds just given (2026-12-30)

On the human's "can you fix it at the right template too ?".

5. **The first block is checked on dev chains only** (`createIndexed`, jolly-roger `main`: etherfold's `skipGenesisCheck`). A public chain's id is its own. The source keeps its `genesisHash`, which names the stored stream, so no index is folded again, and no game changes anything. Rejected: conquest's way, leaving `genesisHash` out of each game's source, which every game would repeat and which would throw away stored indexes.
6. **What the node refuses is said** once the indexer has got no further for 15 seconds: the error `chain` of `createIndexed`, on a game's `status` too (template-commit-reveal's `indexed-state.ts`). etherfold retries for ever and reports nothing; the tab serves the worker's requests, so it is the tab that sees them refused.
7. **An account just funded is asked again for 36 seconds**, about three blocks (`web/src/lib/core/transaction/just-funded.ts`, jolly-roger `main`), only for the key the app signs with itself and only with `fundedAt` given: the estimate, the balance (before the modal is shown) and the send share that one wait. geth's word for it is "gas required exceeds allowance (0)", measured on publicnode. Used by the top-up's registration (`with/local-signer`), a table's creation, a purchase, and the registration paid from a purchase's stipend (template-commit-reveal `main`). It is given up when the run is cancelled or the account changes.

8. **Both waits follow the chain's block time** (the human's choice, h_QDH6G8FP), its declared `averageBlockTimeMs` or twelve seconds (`web/src/lib/core/connection/block-time.ts`, which `resolveAppConfig` reads too): fifteen blocks and a minute at least for a transaction not found, three blocks and ten seconds at least for funds just given. Three minutes and 36 seconds on Ethereum and Sepolia, as decisions 1 and 7 say. The least times are there because nodes lag behind a fast chain too. A game that calls `operationsAsShown` gives it `notFoundYetMs(chain)`.

## Progress log

- 2026-12-30: NF1 built, reviewed three times (the first two found the wrong table opened, a second creation during the first, and a table lost when the lobby was left; fixed) and cascaded. The one conflict was template-commit-reveal `main`'s own `view/index.ts`, kept. `verify`, tree check and format green at the 19 nodes. e2e: jolly-roger `main` 87 of 87, template-commit-reveal `with/all-services` 109 of 109, with new ones for a node that has not heard of a transaction and for a table created on a node that lags, reloaded or not.
- 2026-12-30: NF1 pushed on the human's "Yes, push all 20" (h_9UwJMwyP), CI green.
- 2026-12-30: NF2 built, reviewed four times and cascaded, the only conflicts at template-commit-reveal `main` (its own `view/index.ts` kept, two omitted files dropped again). Checked in a browser against the real publicnode Sepolia: before, one request for block 0, refused, and nothing after it; now a contract three thousand blocks old is indexed to the tip, and one twelve thousand blocks old says "pruned history unavailable". The faucet's half is held by unit tests alone. `verify`, tree check and format green at the 19 nodes (three runs under load had tests over their five seconds, green alone). e2e: jolly-roger `with/services` 120 of 120, template-commit-reveal `with/all-services` 109 of 109.
- 2026-12-30: jolly-roger `main` moved meanwhile (c35a5f31, the automatic account, AA1), merged into this `main` alone: the two meet in the balance check, where the wait for funds just given comes before the automatic account's refill. The nodes below stay without AA1, which its own plan cascades (their tree checks allow it). `main`'s one failing test is AA1's, the name of a store; its fix (e025e585) merges cleanly on top. e2e at the merged `main`: 87 of 87, and the automatic account's 4 of 4.
