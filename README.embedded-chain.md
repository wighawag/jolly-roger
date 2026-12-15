# `with/embedded-chain`: the chain runs in the tab

> This page describes the `with/embedded-chain` branch of [jolly-roger](https://github.com/wighawag/jolly-roger/tree/with/embedded-chain), where it is kept. Read anywhere else (a branch that merges this one, a project made from it), it describes where that code came from, and the paths it names are this branch's.

One capability added to `main`: a **world** whose chain is an execution-only EVM in the browser ([webevm](https://github.com/wighawag/webevm)), with the app's own contracts deployed onto it by the app's own deploy scripts. It grows from `main`, beside `with/local-signer` and not on top of it; `integration` is the branch that has both. [`TEMPLATE-TREE.md`](TEMPLATE-TREE.md) lists the variants.

The branch is named for the capability and not for the library, which has already been renamed once.

## What the branch adds

| what | where |
| --- | --- |
| the mechanism: a chain in the tab, a deploy onto it, its deployment records, a wallet for it, one tab per world, starting afresh | `web/src/lib/embedded/` |
| its tests | `web/test/lib/embedded/` |
| **this app's** offline world: which deploy scripts, which accounts, what a player is given before they start | `web/src/lib/offline.ts` |
| the boot every app's world shares: the opener, the boot's memo, the world's connect | `web/src/lib/offline-world.ts` (its tests in `web/test/lib/offline-world.test.ts`) |
| the world's node in a Worker, so that running the chain never blocks the page | `web/src/lib/offline-node.ts`, with `offline-node-host.ts` and `offline-node-worker.ts` beside it |
| or the world's node outside the tab: any EVM node reached over a loopback WebSocket (a native node, a pagurus shell's `evm_chain` module), chosen by the app (`openOfflineWorld`'s `node`) | `web/src/lib/embedded/websocket-node.ts`, with `json-rpc-websocket.ts` beside it; its tests in `web/test/lib/embedded/websocket-node.test.ts` and `web/test/lib/offline-world-websocket.test.ts` |
| webevm imported only when a world runs in the tab, and none of it in a build made with `IN_TAB_CHAIN=false` | `web/src/lib/embedded/webevm.ts`, `no-webevm.ts`; `web/vite.in-tab-chain.ts` |
| the page that shows it | `web/src/routes/offline-demo/+page.svelte` |
| that page end to end | `web/e2e/tests/offline-demo.e2e.ts` |

The header of each file says more, at the place it applies.

## Two words

`embedded-chain` is the MECHANISM and belongs to the framework. `offline` is the EXPERIENCE a player chooses and belongs to the app, exactly as `turn` belongs to a game. `web/src/lib/embedded/` is written for any world a chain in the tab can serve, and nothing there is named for `offline` (the default display name of its wallet aside); an app's launch menu is where the word belongs.

**The mechanism is in `lib/` and any route is only its demo.** A project built on this template usually deletes the demo routes it inherits, so anything world-building written inside a route would be thrown away by the projects that most want the world. What a route may hold is the choosing: a page that says "play offline", boots a world and provides it. A project replaces `web/src/lib/offline.ts` with its own composition and keeps `web/src/lib/embedded/` and `web/src/lib/offline-world.ts` as they are.

## What it changes from `main`

Each file is in `.offshoot-divergences`, under `[with/embedded-chain]`, with its reason. Besides the dependencies (webevm, comlink for its node in a Worker, and `@rocketh/web`; the lockfile; the contracts package, built at install because the app imports its deploy scripts), there are four changes:

- **A connection can be made to a chain that is not an endpoint** (`web/src/lib/core/connection/remote.ts`, `types.ts`). `ConnectableChainInfo` is the chain a connection is made TO, either an endpoint or a provider. `establishConnectionOn({chainInfo, deployments, ...})` is `establishRemoteConnection` with the two world-shaped facts taken out, so the remote factory is a few lines on top of it and behaves as before. It is an extraction rather than a second copy on purpose: the fault injection, the derived stores and the exact shape of `EstablishedConnection` are things every world has to get identically, or the app behaves differently depending on which world it is pointed at. `storagePrefix` is forwarded to `createConnection` because every connection persists "the wallet I last used", and two sharing the slot reconnect as each other. `walletPrompts` says whether the world's wallet asks the player anything.
- **The tab-leader election takes a namespace** (`web/src/lib/core/tab-leader/`, and `web/src/lib/context/core.ts`, which passes the chain id). The transaction observer runs only while its `TabLeaderService` says this tab leads, and the election used one channel and one lock per origin. Two contexts in one tab therefore competed, the layout's won, and the world's observer never processed a tick: a mined transaction stayed "pending" for ever. An app with one context cannot reach it, which is the only reason the fix is on this branch and not on `main`.
- **The home page links to the demo** (`web/src/routes/+page.svelte`, one button).
- **A build can leave webevm out** (`web/vite.plugins.ts`, one plugin, inert unless built with `IN_TAB_CHAIN=false`; `web/vite.in-tab-chain.ts` says what it does). A resolve rather than a flag in the code, because the bundler decides its chunks before it folds a constant, so a flag left webevm's chunks in the output, never fetched.

## What `/offline-demo` is, and what it deliberately is not

It claims the world, boots it, and renders the app's EXISTING `/demo` page inside a nested `<Context>`. The demo component is imported rather than copied on purpose: that the same page works against two worlds without knowing it is the whole claim a world makes, and a second copy would prove nothing.

- **The player is never asked which wallet to use.** The world hands its connection exactly one wallet, holding exactly one account, so there is nothing to pick. An offline world did not inherit the player's wallet choice, it made one for them, and every other wallet they own has no account on this chain. The wallet is still announced over EIP-6963 so a player can see what is signing.
- **No connection flow is mounted, and no modal appears.** A flow exists to relay a wallet's questions (which wallet, which account, approve this), and a wallet this world generated has none. The rule: a nested world that uses the PLAYER's wallet needs its own flow, and one that brings its own must not have one. The app-wide overlays are mounted for this world's context by `web/src/lib/context/InWorld.svelte`.
- **The world's connection has its own `storagePrefix`**, so the app does not reconnect the player as their offline burner on the next load.
- **The world is persisted, and so are its pending transactions, which is one decision and not two.** The chain goes to IndexedDB through webevm's adapter and the deployment records through `@rocketh/web`'s store, both namespaced per world, so a reload restores the chain and skips the deploy instead of building a second app beside the first. The operations ledger always persisted, keyed by chain id; what it lacked was a chain to still be about.
- **A restore is checked before anything is deployed** (`restoreIsCoherent`). Records that outlive their chain make rocketh skip a deploy it believes it has done, and the deploy script then reads a contract that is not there. On a mismatch the world mints a NEW chain id and starts clean, because everything the player kept is keyed by that id.
- **One tab per world** (`web/src/lib/embedded/claim.ts`). A second tab on the page would restore the same chain and each would save over the other's, so a tab holds a Web Lock for as long as it has the world, and a second tab is refused and may ask to take it over.
- **It can be thrown away from the page.** The banner's "Start a fresh chain" asks first, then stops the world, forgets its chain id and reloads into a new one (`web/src/lib/embedded/reset.ts`, and `forgetChainId` in `web/src/lib/embedded/chain-id.ts`). The page speaks of a "test chain", not of a "world": that is the code's word, not the visitor's.
- **The navbar above it is still the app's, by choice.** The page is the app's, showing one panel that runs against a chain in the tab, and it says so in a strip above the demo. A world that owns the whole page declares a chrome of its own instead (`web/src/lib/ui/chrome.ts`).

---

# Worlds and identities: how to grow past one connection

> MOVED HERE from the design note of the archived `variant/offline` branch, which was the last survivor of the old `variant/*` naming and held nothing else of its own. Its design is this branch's rationale, so it lives with the branch. The verified facts below are as they were recorded, with a dated correction under each one that measurement has since changed: kept rather than rewritten, because what a claim was worth and what it turned out to be worth are both useful.

The template has exactly one connection: a remote chain, wired in `createContext`. That is deliberate, and this file exists so the first person who needs more does not have to rediscover the shape.

## The two needs are not the same need

Growth past one connection comes in two flavours, and they want different mechanisms.

**An extra wallet role.** The user's account is an email or social login, but they pay from a builtin wallet. Two connections to the _same chain_, differing only in which wallet they prioritise. This is what bomber-world's `paymentConnection` is: the same `chainInfo`, with `prioritizeWalletProvider: true` and `alwaysUseCurrentAccount: true`. It needs a connection and a thin client. It does **not** need `onchainState`, `viewState` or `accountData`, so giving it a whole context would double a store suite to use a fraction of it.

**An extra world.** An offline in-browser chain, or a second network. Everything that describes the world has to follow it, so this needs the full suite, which means a context.

So: **a world gets a context, an identity or wallet role gets a connection.** Conflating them is what makes this look harder than it is.

## The shape a game is likely to want

A menu that instantiates a world. The player picks online (and then a specific network) or offline, and that choice constructs the world's context, much as `createContext` is constructed today.

Alongside it, a long-lived identity connection that is not a world: the main online account, always present, so the app can show what the player owns. That ownership can then influence what an offline world offers, which is precisely why identity must not be scoped to a world.

## The one change that unlocks it

`createContext` currently imports `establishRemoteConnection` and calls it. For a second world to exist, **the connection has to become a parameter**. That is the whole architectural requirement; everything else is composition on top.

It is not done here on purpose. With a single world there is exactly one caller, so injecting it now would be a parameter that exists for nobody, and the template's job is to be readable.

> **DONE, upstream on `main`, 2026-09-18.** `createContext({establishConnection})` takes a `ConnectionFactory` defaulting to `establishRemoteConnection`, and `EstablishedConnection` is the complete list a world supplies, `deployments` included. The objection above was answered rather than ignored: the parameter shipped with a test (`web/test/lib/context/world-connection.test.ts`) asserting that nothing inside `core.ts` reaches for the remote connection behind it. THIS BRANCH IS THAT TEST'S SECOND CALLER, which is what the entry was waiting for.

## Verified facts, so nobody has to re-derive them

- `createConnection` is **synchronous**, and returns at `{step: 'Idle', loading: true}`, resolving into itself in the background. It is safe to construct during SSR (probed in Node: no timers left, process exits).

  > STILL TRUE, and now pinned by `web/test/lib/context/ssr-context.test.ts` rather than by a probe.

- `createConnection` accepts a **provider object** in `chainInfo` (`endpoint: string | UnderlyingEthereumProvider`), and a _deferred_ provider works: constructing is synchronous, and a request issued before the underlying node exists queues and lands on it once ready. This is what would let a world's context exist before its chain does, if that is ever wanted.

  > **THE SPELLING MOVED AND THE CONCLUSION DID NOT SURVIVE, 2026-09-19.** `@etherplay/connect` 0.13's `ChainInfo<P>` is `{rpcUrls}` OR `{provider: P}`; the field is `provider`, and `endpoint` is now an internal name inside the wallet connector. The deferral itself still works and was re-read at the line that does it: the chain info's provider is handed to `createAlwaysOnProvider` as an `endpoint`, and `remote-procedure-call` only ever calls `endpoint.request({method, params})`, per call, lazily. So a provider that queues is fine.
  >
  > **But a deferred provider does not buy what this bullet says it buys, and that is the load-bearing correction.** A world's context cannot exist before its chain, because the thing that blocks is not the provider, it is the DEPLOYMENT RECORDS. `DeploymentsStore.get()` is synchronous by contract and `createCoreContext` reads a contract ADDRESS out of it while constructing, to scope the operations ledger (`operationScopeAddress`). Before the in-tab deploy has run there is no address to answer with, and inventing one keys a player's history to a contract that does not exist. So an embedded world is BUILT asynchronously and its context is constructed synchronously afterwards. ADR-0002 is untouched: the app-level context is still synchronous and SSR-inert, because it is the remote world.

- `embedded-eth-node`'s `chainId` is an **option, not a discovery**, so an embedded world's chain identity is known before the node exists. This is why an embedded chain does not reopen ADR-0002: the async part is availability, not identity.

  > TRUE, and it has a consequence this bullet reads as pure good news. Because the id is an option, every fresh embedded chain would carry the SAME id, and both persistences a player relies on key by it. So the id is MINTED per world (`lib/embedded/chain-id.ts`), from the top 2^20 ids below EIP-2294's `2^53 - 3` ceiling, clear of 1337, of 31337, and of the highest registered chain id there is (2,716,446,429,837,001; chainid.network, 2,763 chains, read 2026-09-19). The genesis hash is NOT the discriminator: genesis is the block before any transaction, so two worlds seeded identically have identical genesis.

- `embedded-eth-node` is **execution-only**: it holds no keys, and `eth_sendTransaction` / `eth_accounts` / `eth_sign` return a real `-32601`. An offline world therefore needs its own in-memory wallet that signs locally and sends `eth_sendRawTransaction`. That wallet is deliberately **not** the player's real account, which has no keys there.

  > TRUE of `webevm` 0.5.0 as well, and the wallet is a BURNER rather than a local signer. The local signer's value is that it is RECOVERABLE (D9): derived from a wallet signature, so the same account re-derives the same key anywhere. In an embedded world the chain and the key die together (a browser that has lost its storage has not lost access to a world, it has lost the world), so there is nothing to recover TO, and the whole D9/D10 recovery family is inapplicable here rather than merely unused.
  >
  > **`@etherkit/burner-wallet` cannot be pointed at the in-tab node yet, and the fix is one line in a package we own.** `initBurnerWallet({nodeURL})` types `nodeURL` as a `string`, and there is no URL for a node that is an object. Its internals already cope: it builds its RPC with `createCurriedJSONRPC(nodeURL)`, and `remote-procedure-call` takes either a URL string or anything with `.request({method, params})`. So the change is to widen the type, not to write code. Until then an embedded world needs its own announced wallet, which is the same code twice and is why this is recorded as the next thing to do rather than done here.
  >
  > SHIPPED SINCE (noted 2026-12-06): `@etherkit/burner-wallet` takes a provider as its `nodeURL` and an `accountCount` since 0.1.0, and `@etherplay/connect` takes `wallets` directly since 0.14.0, so `web/src/lib/embedded/wallet.ts` holds no wrapper and the world uses the burner wallet itself.

- Persisting an offline world is native: `dumpState` / `loadState` plus `createIndexedDBPersistence`, so "continue where you left off" needs no invention.

  > TRUE. Note what it does NOT cover: the chain persists, and so do the deployment records (`@rocketh/web`'s IndexedDB store), and the SUBMISSION a commit-reveal game holds in localStorage persists separately from both. Three stores, restorable to different points. Minting the chain id is what keeps two worlds' records apart; nothing keeps ONE world's three stores in step, and rewinding a chain under a stored submission is a documented feature of the thing rather than an accident.

## Two traps

**The chrome lies if a world is nested.** Navbar and banners live in `+layout.svelte`, outside any route subtree. A world provided only to a route's subtree leaves the navbar describing a different chain than the page, and `showRpcBanner` (`page.route.id !== '/'`) will complain about a chain the player deliberately is not using. Either a world takes over the app-level context, or the chrome has to be told which world it is describing.

> UNCHANGED AND UNADDRESSED. This is acceptance clause two of the phase that produced this branch, and it is the harder half. The consumers to look at are the ones that read the GLOBAL deployments store rather than the context's: `core/transaction/InsufficientFundsModal.svelte`, `core/utils/ethereum/blockExplorer.ts`, `core/ui/faucet/index.ts`, `ui/pending-operation/operation-actions.ts`, `ui/navbar/navbar.svelte`. Most are in `lib/core`, which every repo in this tree inherits, so fixing them is upstream work with more than one caller to satisfy.
>
> ADDRESSED SINCE (noted 2026-12-06), by letting each surface say which case it is in: the chrome stays the app's where its claims remain true of what the player is looking at, and a world that owns the page declares a chrome of its own (`web/src/lib/ui/chrome.ts`, and jolly-roger's ADR-0009 on its `work` branch). `/offline-demo` is in the first case and says so in its banner.

**Account-shaped state follows the world.** `accountData`'s storage key embeds chain id, genesis hash and contract address, so each world gets its own operations history. That is almost certainly what you want, but it is worth knowing rather than discovering.

> TRUE, and it is the half that already worked. The half that did not is a game's own submission storage, which keys by chain id and contract address and NOT by genesis hash - which is why the chain id is minted rather than fixed.
