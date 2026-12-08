# `integration`: the local signer, the chain in the tab and the synced account data, together

> This page describes the `integration` branch of [jolly-roger](https://github.com/wighawag/jolly-roger/tree/integration), where it is kept. Read anywhere else (a branch that merges this one, a project made from it), it describes where that code came from, and the paths it names are this branch's.

**It is `with/local-signer`, `with/embedded-chain` and `with/sync` merged, and `with/hosted-account` is deliberately OUT.** That is the one line the name does not carry. [`TEMPLATE-TREE.md`](TEMPLATE-TREE.md) lists the variants.

## What it is for

A project, or a template built on jolly-roger, grows from exactly one branch of it. One that wants these capabilities together therefore needs a branch that already has them, and this is that branch: template-commit-reveal and template-zk-game grow from it. It holds almost no code of its own: every file is one stem's, except the few where two meet, listed in `.offshoot-divergences` under `[integration]`.

## Why `with/hosted-account` is out, which is a judgement and reversible

Hosted sign-in needs a hosted wallet service to be exercised at all, and everything that brings that service would be inherited by every project below: a `@etherplay/dev-wallet-host` devDependency, a `wallet-host` script, its playwright configuration, its part of the e2e runner and its e2e suite. A game that does not want hosted sign-in would delete all of it, and meet a conflict on each file at every later update.

**The asymmetry is the argument, not the size.** Adding a stem to this branch later is cheap (one merge), and removing one is not, because by then every project below has merged the thing being removed and each has to unpick it. So a capability is included the day a project asks for it, rather than in case one does.

## What each stem contributes

| stem | what it adds | the switch |
| --- | --- | --- |
| `with/local-signer` | sign-in derives a key this browser holds, so a move costs no wallet prompt | `TARGET_STEP` in `web/src/lib/core/connection/mode.ts` |
| `with/embedded-chain` | a world whose chain is an EVM in the tab, with the app's own deploy scripts run onto it | `web/src/lib/embedded/`, additive; see [`README.embedded-chain.md`](README.embedded-chain.md) |
| `with/sync` | a signed-in account's data synced across its devices, encrypted, through waxdb (it grows from `with/local-signer`, whose seam it plugs into) | `PUBLIC_WAXDB_URL`, empty by default; see [`README.sync.md`](README.sync.md) |

**They compose rather than overlap.** `web/src/lib/context/core.ts` is the one source file `with/local-signer` and `with/embedded-chain` both edit, and it holds both: the local signer's `signer`, `chainInfo`, `rawPayment` and `hasLocalSigner` beside the embedded world's `walletPrompts`. The two kinds of silence are stated there as a pair, and must stay one: **the local signer's silence is a property of the KEY, and a world client's is a property of the WORLD.** Collapsing them into one flag is the mistake the pair exists to prevent.

`with/sync` meets the other two only through the context: its one line in `web/src/lib/context/index.ts` hands the sync service to the app's own context, and a world (the offline demo's chain in the tab) gets none, so a world's account data stays in the tab.

## Where the world meets the local signer

A world takes the app's `targetStep` rather than choosing one (`request.targetStep` in `web/src/lib/embedded/world.ts`): a world chooses the CHAIN, never how the app authenticates. On this branch that means the embedded world runs with `TARGET_STEP = 'SignedIn'`, a combination neither stem has alone: on `with/embedded-chain` the target is `WalletConnected`, so no sign-in happens and no local signer is derived.

So the world answers both steps itself, at boot, because the offline demo mounts no connection flow and nothing else would: it signs in over its own wallet (`connectTheWorld` in `web/src/lib/offline-world.ts`), and it registers the derived key as its account's delegate (`authoriseTheBrowsersKey` in `web/src/lib/ui/delegation/authorise-here.ts`, called from `web/src/lib/offline.ts`, which is therefore this branch's own version of that file). Without it, `/offline-demo` would stop at `WalletConnected` on its first send. `web/e2e/tests/offline-demo.e2e.ts` sends a greeting on this branch too, and so also pins that the world's signer broadcasts to the world and not to the app's node. `web/src/lib/context/InWorld.svelte` mounts both stems' overlays for the world.
