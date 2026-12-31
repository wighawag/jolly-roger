# `demo`: every feature, against the real services, at demo.jolly-roger.eth

> This page describes the `demo` branch of [jolly-roger](https://github.com/wighawag/jolly-roger/tree/demo), where it is kept. Read anywhere else (a branch that merges this one, a project made from it), it describes where that code came from, and the paths it names are this branch's.

**It is `with/services` published: that branch, plus a deployment.** `with/services` ([`README.services.md`](README.services.md)) is `integration`, `with/hosted-account` and `with/messaging` merged: the local signer, the chain in the tab and the synced account data (`integration`), sign-in by email and Google (`with/hosted-account`), push notifications and messaging (`with/messaging`, which carries `with/push-notifications`); the indexer is `main`'s. Each feature's page says what it is: [`README.integration.md`](README.integration.md), [`README.sync.md`](README.sync.md), [the indexer in `README.md`](README.md#indexed-state), [`README.push-notifications.md`](README.push-notifications.md), [`README.messaging.md`](README.messaging.md).

**It is not a template to adopt.** No repository takes it as a stem: it exists to be published. A project that wants every feature starts from `with/services`, one that wants some of them from the branch that has them ([`TEMPLATE-TREE.md`](TEMPLATE-TREE.md) lists them); jolly-roger.eth is `main`, with no backend at all.

## Where it is

At **`https://demo.etherplay.io`**, served by Vercel, and at `demo.jolly-roger.eth` (its IPNS name, through any ENS gateway): two builds of the same commit. The services name the app by `demo.etherplay.io`, and an account belongs to the origin it signed in on, so push and messaging work there and only there.

## What it runs against

The build mode is `demo` (`pnpm build demo`): `web/.env.demo` names the services, and the rocketh environment `demo` is Sepolia (`contracts/rocketh/config.ts`). Each service is one deployment serving several apps, the demo among them:

| what                     | where                                                                                                                                                          | the app's setting                               |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| the chain                | Sepolia, the contracts deployed in the environment `demo`                                                                                                      | `PUBLIC_NODE_URL`                               |
| hosted sign-in           | the wallet host                                                                                                                                                | `PUBLIC_WALLET_HOST`                            |
| the synced account data  | waxdb, `waxdb.etherplay.io`                                                                                                                                    | `PUBLIC_WAXDB_URL`                              |
| push notifications       | push-notification-server, `push.etherplay.io`                                                                                                                  | `PUBLIC_PUSH_SERVER`, `PUBLIC_VAPID_PUBLIC_KEY` |
| the greetings' triggers  | etherfold's trigger service, `triggers.etherplay.io`, this app as `jolly-roger-demo`, following the indexer `etherfold run` serves at `etherfold.etherplay.io` | `PUBLIC_NOTIFIER`                               |
| messaging                | missiv, `missiv.etherplay.io`                                                                                                                                  | `PUBLIC_MISSIV`                                 |
| gas for the local signer | the faucet, `faucet.etherplay.io`                                                                                                                              | `PUBLIC_FAUCET_LINK`                            |

Each service names the demo's origin in its own configuration (the push server's tokens, the trigger service's app, missiv's push token): that is the operator's, not this repository's.

The indexer and the trigger service run on a box of `etherplay-boxes` (the operator's NixOS fleet for these services, a private repository), which takes the app from `pnpm --filter ./web notifier:build demo`: the processor's bundle, `source.json`, and `triggers.js` (`web/notifier/triggers.ts`, the app's triggers as a function of `source.json`).

## Its packaged app

`pnpm build demo`, then `pnpm app build android`: the demo as an Android app, `io.etherplay.jolly_roger_demo` (`appId` in `web/src/web-config.json`), against the same services. The id cannot change once an app is released: its page is at `http://127.0.0.1:57017`, a port that comes from the id, and the accounts it keeps belong to that address.

Direct messages and new greetings notify it: the trigger service lists that address for `jolly-roger-demo` (`pageOrigins`), which `PUBLIC_NOTIFIER_ANSWERS_APP=true` in `web/.env.demo` tells the app. Were the address taken off that list, set it empty again, and the app points to the website for new greetings.

## How it is published

`.github/workflows/ipfs-pin.yml`: every push to `demo` builds it and publishes it with pinnace in `ipns` mode, so a push IS the publish: demo.jolly-roger.eth's contenthash names the IPNS name once, and no deploy touches it again. Vercel builds the same push for `demo.etherplay.io` through its Git integration (its project settings are the operator's). Vercel does not read `web/static/_redirects` and the branch has no `vercel.json`: a path with no file, such as a reload of an explorer tx or address, gets the SPA fallback `404.html`, which renders the route (status 404).

## Running it locally

As `with/services` does: `pnpm start` opens every pane of its stems (the wallet host, waxdb, the push server, the indexer, the trigger service and missiv beside the chain), and `web/.env.localhost` points the app at them. `.offshoot-divergences`, under `[demo]`, lists the two shared files the deployment changes; everything else this branch adds is its own (`web/.env.demo`, `contracts/deployments/demo/`, `.github/workflows/ipfs-pin.yml`, this page).
