# `with/sync`: the account's data on every device

> This page describes the `with/sync` branch of [jolly-roger](https://github.com/wighawag/jolly-roger/tree/with/sync), where it is kept. Read anywhere else (a branch that merges this one, a project made from it), it describes where that code came from, and the paths it names are this branch's.

The node for an app whose account data (the operations, and whatever fields the app adds to it, such as a game's commit-reveal secrets) follows the user from one device to the next. It syncs through [waxdb](https://github.com/wighawag/waxdb), a key-value store where a record belongs to an Ed25519 key, with synqable's [`@synqable/waxdb`](https://github.com/wighawag/synqable/tree/main/packages/waxdb) adapter. Each device keeps its own copy and remains the source of truth: the service is a cache that every device merges from and pushes to. [`TEMPLATE-TREE.md`](TEMPLATE-TREE.md) lists the variants.

**It grows from `with/local-signer`**, because the keys come from the sign-in: connect's `account.dataSecret` (32 bytes derived from the account's origin entropy, the same on every device and on both sign-in paths) is the root, and `main` never signs in. The adapter derives the record's Ed25519 key and the payload's AES-256-GCM key from it, each under its own label; the payload is gzipped, then encrypted, so the service stores bytes it cannot read.

**It is a package plugged into a seam** (the template tree's pilot of that shape). The seam is `with/local-signer`'s (`web/src/lib/account/sync.ts`): `createCoreContext` takes an optional `accountDataSync`, handed by the composition root (`web/src/lib/context/index.ts`), and with one, a signed-in account's data syncs through it; without one, nothing changes. This branch adds the service and one line in the composition root.

## What the node adds

- `web/src/lib/sync/waxdb.ts`: the service the seam is handed (`createWaxdbSync`), and the namespace of a deployment's records (`accountDataNamespace`).
- `web/src/lib/sync/index.ts`, `options.ts` and `sync.env.ts`: the app's composition of it, from `PUBLIC_WAXDB_URL`, web-config.json's `name` and the options the app declares; `web/src/lib/context/index.ts` hands it to the context, for the app's own chain only.
- `@synqable/waxdb` (the adapter) and `waxdb` (the local server, a development tool, AGPL) in `web/package.json`; the `waxdb` script.
- `web/test/lib/sync/waxdb.test.ts`: the namespace, and two devices of one account converging both ways through the local waxdb CLI (and an account with another secret reading nothing).

## How it behaves

- **Off until the project chooses a service.** `PUBLIC_WAXDB_URL` is empty in `web/.env`: the app then keeps the data on each device, and the account panel shows no sync row. Set it to a waxdb deployment of your own, or to `https://waxdb.rim.workers.dev`. In the dev stack it is the local waxdb (`web/.env.localhost`).
- **Only a signed-in account syncs**, since only then is there a data secret. Before sign-in there is no account data to sync: on `with/local-signer` it waits for the sign-in.
- **The user can stop it on a device.** The account panel's "Sync across devices" row says what the sync is doing and switches it off (or on again) for this account on this device. Off, the data stays on the device; the record on the service stays as it was.
- **One record per app, deployment and account.** The namespace is `<name>.account-data.<chainId>.<genesisHash>.<scopeAddress>`: the app's name (web-config.json's `name`, lowercased, each character outside `[a-z0-9-]` a dash, cut at 64, `app` if empty), then the scope of the local storage key. A reset dev chain, or another deployment, starts from an empty record instead of pulling another chain's operations. Renaming the app starts a new record too: each device pushes its data again, but a new device finds nothing until one has.
- **Local storage is encrypted**, as on `with/local-signer`, under a key of its own derived from the same secret, whether or not the account syncs. A user who did not tick "do not ask again" at sign-in has nothing on the device that reads it until they sign in again.
- **A push at most every two seconds** (`debounceMs: 2000`): a waxdb deployment takes one write per second per record.

- **Leaving the page asks nothing for a change that is only not sent yet**: it is saved on this device and is sent at the next load. An app that wants the browser to ask exports `ACCOUNT_SYNC = {askBeforeLeaving: true}` from its `#app-specific` module (`web/src/lib/sync/options.ts`), which takes synqable's other sync options too. A change not saved on this device yet always asks, and so does a transaction being sent.

## Upgrading an app that has users

The data secret came with `@etherplay/connect` 0.23. An account signed in under an earlier version cannot have it added (the entropy it comes from is never stored), so connect drops such an account on load: each user signs in once more, and their local data stays. An app that upgrades with users should tell them why they are asked to sign in again.

## Running it

`pnpm start` opens the dev stack with one more pane, "waxdb" (`pnpm --filter ./web waxdb`): the local server on `PORT_WAXDB` (34008, `dev/ports.env`), with its records in `web/tmp/waxdb` (git-ignored). It answers what a deployment answers, reads included (they are signed). The e2e build takes `web/.env.localhost`, so its app points at that port too: with no waxdb listening it runs as without one (the account panel says it cannot sync, and every suite passes), and with a dev stack up its signed-in accounts sync there, under the e2e chain's own namespace.

## What it changes from its stem

Each file is in `.offshoot-divergences`, under `[with/sync]`, with its reason: the composition root's one line (`web/src/lib/context/index.ts`), the dependencies (`web/package.json`, the lockfile), the setting (`web/.env`, `web/.env.localhost`) and the dev stack (`dev/ports.env`, `dev/zellij.kdl`).
