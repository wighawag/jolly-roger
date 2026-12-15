# `#lib/indexer`: an app's indexed state, hosted

**What this is for.** An app whose state is also best built from its events (an aggregate over history the contract does not keep, a board too big to poll) writes an etherfold `EntityProcessor`, and this module runs it in a worker in the tab and reads it back. The processor, its entities and its GraphQL questions are the APP's (an app's indexer logic is its own); what every app would otherwise repeat is here. It needs no backend and no signer: the worker folds the chain through the provider the app already reads with.

**One switch.** `PUBLIC_INDEXER_ENABLED` (declared in `./indexer.env.ts`, read by `indexerEnabled` in `./switch.ts`): `true` runs the indexer; anything else (unset, empty, `false`) and the app composes nothing indexed, no worker starts, and every read is the direct one (eth_call). The composing module reads it through `#lib/kit/env.js` and passes the value on; in jolly-roger, `context/app.ts`, through `composeGreetingView` (absent where the greetings indexer is omitted). jolly-roger turns it on in `web/.env`, and its `main` off for the Sepolia build in `web/.env.sepolia`.

**It augments, it never replaces.** The demo's greetings list is still the poll of `getLastMessages` (`#lib/onchain/state.ts`); each message gains an OPTIONAL `greetingCount`, absent while the indexer has not answered, is syncing, or is unreachable, so the page renders as without it.

## What the framework does

- **`./host.ts`**: the bodies of an app's worker entries. `hostLiveIndexer` for a live chain: ONE TAB INDEXES and the others read, under an election named per deployment; a database per stream; a published snapshot installed when the tab names a publication, the processor then being the published bundle (`processorBundle: {url: new URL('processor.bundle.js', appRoot())}`). `hostWorldIndexer` for a chain in the tab: no election, no publication, its state in memory (`MemoryStateStore`) and its stream on disk in a database named by the world (`<world>-stream`), so a reload re-folds the stream without asking the chain again.
- **`./worker-choice.ts`**: which worker a deployment runs and its name (`<prefix>-<chainId>-<address>` live, `<prefix>-world-<chainId>` for a world). Which chains are a world is the app's to say (`indexerWorkerFor(prefix, deployment, address, {isWorld})`); by default none is. `deleteWorldIndex` for a forgotten world.
- **`./heads.ts`**: the heads a chain this tab runs announces (`announceHead(chainId)`, the offline world's node in `with/embedded-chain`), which wake every indexed store folding that chain: its host folds the new block at once instead of after its rest at the tip (four seconds). A chain nobody announces, any remote one, is polled as before.
- **`./follower.ts`**: one full read, then only the parts whose entities moved, pinned by block HASH so a reorg between the signal and the read is refused and read again rather than composed, serialised so an older answer never lands after a newer one.
- **`./indexed.ts`**: `createIndexed`, the store an app reads: the follower's last read, the worker's progress, and why the read is not to be trusted (`refused`, `stopped`, a failed `query`, which keeps the last good read), started by its first subscriber in the browser and only while its gate (the app's `chainFetchGate`) is open, and woken by this tab's announced heads of the worker's chain (`wake` names another source, or `false` for none).
- **`contracts/utils/indexer.ts`**: `indexInProcess`, the same processor in Node over SQLite (libSQL), for tests and scripts. **`contracts/utils/in-process-chain.ts`**: `deployInProcess`, this repo's contracts deployed by `deploy/` into hardhat's in-process chain, for tests outside the contracts package.

## What an app writes

1. **Its processor** (`declareEntities`, an `on<Event>` handler per event it folds) and its **source**: its contracts and, of each ABI, only the events a handler folds. The source is part of the stream's digest, so it is built in one place.
2. **Its questions**: the parts of its state, which part each entity's move invalidates, and a `read(execute, parts, {account, at, into})` (see `./follower.ts`, `StateFollowerSpec`).
3. **Its worker entry**, about ten lines, because the bundler has to see the processor's import and a literal `new Worker(new URL(...))` in the app's code: `hostLiveIndexer({processor, databasePrefix, finality})`.
4. **The store**, in its composition: `createIndexed({provider: connection.provider, worker: indexerWorkerFor(prefix, deployments, address), startWorker: (w) => new Worker(new URL('./indexer.worker.ts', import.meta.url), {type: 'module', name: w.name}), source, finality, follower, gate: chainFetchGate})`, read beside the app's direct read.

No snapshot is published here (a demo's history is short); an app that publishes one runs `etherfold build --publish` and points the worker at the bundle.

## The worked example: the greetings' counts

`#lib/onchain/indexer/` is the app half, the greetings': `processor.ts` (an entity per account with its greeting count, folded from `MessageChanged`), `source.ts` (GreetingsRegistry, and of its ABI only that event), `queries.ts` (one part, `counts`), `indexer.worker.ts` (the live worker entry), `counts.ts` (`createGreetingCounts`; `withGreetingCounts`, which lays the counts over the view; `composeGreetingView`, which does so only when the switch is on). It is composed in `#lib/context/app.ts`, beside the poll, and shown as a badge beside each message on the demo page. A descendant that drops the greetings drops that folder, its test (`test/lib/onchain/indexer.test.ts`), `test/lib/indexer/indexed.test.ts` (which folds GreetingsRegistry) and `e2e/tests/greeting-counts.e2e.ts` with them.

Tests: `test/lib/indexer/` (the follower, the host, the worker choice, the store and its wake, the switch), `test/lib/onchain/indexer.test.ts` (the processor held to the contract: two accounts, three greetings, counts 2 and 1, in Node and through the app's store), `e2e/tests/greeting-counts.e2e.ts` (a greeting posted, its badge counted, the next one raising it).
