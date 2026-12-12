# `with/services`: every feature in one app, and the services it needs

> This page describes the `with/services` branch of [jolly-roger](https://github.com/wighawag/jolly-roger/tree/with/services), where it is kept. Read anywhere else (a branch that merges this one, a project made from it), it describes where that code came from, and the paths it names are this branch's.

**It is `integration`, `with/hosted-account` and `with/messaging` merged.** The local signer, the chain in the tab and the synced account data (`integration`), sign-in by email and Google (`with/hosted-account`), push notifications and messaging (`with/messaging`, which carries `with/push-notifications` and its hosted triggers); the indexer is `main`'s. Each feature's page says what it is: [`README.integration.md`](README.integration.md), [`README.sync.md`](README.sync.md), [the indexer in `README.md`](README.md#indexed-state), [`README.push-notifications.md`](README.push-notifications.md), [`README.messaging.md`](README.messaging.md). [`TEMPLATE-TREE.md`](TEMPLATE-TREE.md) lists the variants.

**Its published instance is `demo`** (this repository's `demo` branch, at `https://demo.etherplay.io`), which stems from this one and adds only its deployment: the build mode `demo`, its Sepolia contracts and the workflow that publishes it. A project that wants every feature starts here and writes its own deployment the same way.

## The services it needs

Each is named by a public variable; `web/.env` leaves waxdb, push and missiv empty (the account panel then offers no sync, push and messaging say they are not configured, and the rest works) and points hosted sign-in at the dev wallet host. A deployment names its own in its build mode's file, as `demo`'s `web/.env.demo` does. `pnpm start` runs a local one of each (`web/.env.localhost` points the app at them), and `scripts/run-e2e-tests.sh` starts them for the e2e, waxdb excepted (the e2e runs without sync).

| what                     | the service                                                           | the app's setting                                                  |
| ------------------------ | --------------------------------------------------------------------- | ------------------------------------------------------------------ |
| the chain                | any node (`/offline-demo` runs its own in the tab)                    | `PUBLIC_NODE_URL`                                                  |
| hosted sign-in           | a wallet host (`@etherplay/dev-wallet-host` in dev)                   | `PUBLIC_WALLET_HOST`                                               |
| the synced account data  | waxdb                                                                 | `PUBLIC_WAXDB_URL`                                                 |
| push notifications       | push-notification-server, and etherfold's trigger service and indexer | `PUBLIC_PUSH_SERVER`, `PUBLIC_VAPID_PUBLIC_KEY`, `PUBLIC_NOTIFIER` |
| messaging                | missiv                                                                | `PUBLIC_MISSIV`                                                    |
| gas for the local signer | a faucet                                                              | `PUBLIC_FAUCET_LINK`                                               |

## Where the features meet

Two e2e of this branch's own test what no stem can: `web/e2e/tests/offline-demo-messaging.e2e.ts` (the chain in the tab meeting messaging: no "message this account" on the tab's own account) and `web/e2e/tests/hosted-other-account-dm.e2e.ts` (a hosted account meeting messaging: a direct message's push for another account). `.offshoot-divergences`, under `[with/services]`, lists what composing the three stems changes, each file with its reason.
