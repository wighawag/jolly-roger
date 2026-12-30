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

Two more of the same kind, told by conquest's session on 2026-12-30 from the human's test on Sepolia, not checked here and not built, for the next update of every project:

- **An index never loads on publicnode's Sepolia**: it refuses `eth_getBlockByNumber("0x0")` ("Archive requests require a personal token"), which etherfold asks once per load when the source declares `genesisHash`, then retries for ever and reports no error. It keeps about two days of logs. Conquest declares `genesisHash` on dev and embedded chains only (`checkedGenesis` in its `web/src/lib/conquest/indexer/source.ts`); etherfold saying the error is the other half.
- **The key's first transaction right after the faucet paid it** is refused for want of funds by a node that lags. Conquest retries in its seat flow; `claim()` of `createTablesLobby` and the acquisition's have the gap (template-commit-reveal `main`).
- Useful for both: conquest's `web/e2e/fixtures/lagging-node.ts`, where one request in three is answered by a node a block behind, on `conquest-playable-for-a-playtest`.

## Progress log

- 2026-12-30: NF1 built, reviewed three times (the first two found the wrong table opened, a second creation during the first, and a table lost when the lobby was left; fixed) and cascaded. The one conflict was template-commit-reveal `main`'s own `view/index.ts`, kept. `verify`, tree check and format green at the 19 nodes. e2e: jolly-roger `main` 87 of 87, template-commit-reveal `with/all-services` 109 of 109, with new ones for a node that has not heard of a transaction and for a table created on a node that lags, reloaded or not.
