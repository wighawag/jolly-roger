# What the branch pages said about maintaining the tree

Moved here by TR5 of `docs/plans/template-tree-review.md` (2026-12-06; decision 14 of `docs/analysis/template-tree-review-2026-12-06.md`, and the human's "go" to TR5's nine decisions, h_9gSCtBmw). A branch page (`README.<variant>.md`, at the root of a variant branch of jolly-roger or template-commit-reveal) now says which branch of which repository it describes, what the variant adds and how a project uses it. What it said about maintaining the tree (the divergence and cascade rituals, the shared-file budgets, dated measurements and run records, the history of moves) left the node branches and is kept below as a record. Since TR5 a branch page also lives in its home repository only: the repositories built on a variant omit it (`.offshoot-omissions`) and link it.

How to read it:

- The quoted text is VERBATIM, so its hard wraps and spaced hyphens are the originals', and "this repo", "this branch", "below" and "above" mean the file it came from, at the commit named.
- It is a record, not the policy. The policy is `docs/plans/README.md` and `~/.agents/skills/reconcile-template-tree/SKILL.md`; where they disagree with a passage here, they win.
- Stale everywhere below: `check-shared-divergence.sh` and the `tooling` branch it is fetched from (jolly-roger `origin/tooling`, last commit 2026-09-20). The `ALLOWED` lists it took became the `[<branch>]` sections of `.offshoot-divergences`, checked by `scripts/check-divergences.mjs` on every verify, which also catches what the script could not say out loud (an entry that stopped differing, a file changed with no entry). A deleted file still imported is caught by `scripts/check-dangling-imports.mjs` from template-commit-reveal down. The `work:` pointers name branches TR2 retired: `repos/README.md` says how to read them.
- The five older pages are quoted whole, since most of each was record (`README.embedded-chain.md` up to the design section that stayed); of the six newer ones, only what was removed. Nothing inside a quoted block is this file's.

## `README.embedded-chain.md` of jolly-roger `with/embedded-chain` (as of 7040f9c0)

Kept in the node: what the branch adds, the three changes from `main`, what `/offline-demo` does, the two words, and "Worlds and identities" (not quoted again below: it stayed, with two dated notes added, one to its chrome trap and one to its burner-wallet bullet, saying what has shipped since; its opening note no longer names the path `docs/worlds-and-identities.md` of the archived `variant/offline` branch, where it came from, and three spaced hyphens in it became punctuation). Stale: "It mounts the world's own `ConnectionFlow`" (it mounts none, as the same page said further down), the test counts, and "UNCHANGED AND UNADDRESSED" for the chrome (ADR-0009 addressed it).

````markdown
# `with/embedded-chain`: the chain runs in the tab

> **This file describes a BRANCH of the jolly-roger template tree.** If you are reading it in a repo built from the template - a game, or another template further down - it is describing where your code came from, not where it is. Nothing in it is a statement about the repo you are in.

One capability added to `main`: a WORLD whose chain is an execution-only EVM in the browser, with the app's own contracts deployed onto it by the app's own deploy scripts. A sibling of `with/local-signer`, not a descendant of it.

Named for the CAPABILITY and not for the library. The library has already been renamed once under this tree (`embedded-eth-node` became `webevm`), and a branch name that carries a package name is a rename waiting to happen.

## What is on the branch

| what | where |
| --- | --- |
| the mechanism | `web/src/lib/embedded/` (chain id, node, deploy, deployment records, wallet, world) |
| its tests | `web/test/lib/embedded/` (20: 18 in node, 2 in a browser) |
| **this app's** offline world | `web/src/lib/offline.ts` |
| the boot every app's world shares: the opener, the boot's memo, the world's connect | `web/src/lib/offline-world.ts` (its tests `web/test/lib/offline-world.test.ts`) |
| the demo end to end | `web/e2e/tests/offline-demo.e2e.ts` |
| the demo that shows it | `web/src/routes/offline-demo/+page.svelte` |
| shared files edited | seven, listed below |

## The shared-file budget, which is N1's and is a budget

Every edit to a file `main` also has is a permanent conflict site, so the list is short on purpose and growing it needs a reason.

| file | why | goes up to `main`? |
| --- | --- | --- |
| `core/connection/remote.ts` | `ConnectableChainInfo`, `establishConnectionOn`, `storagePrefix`, `walletConnector`/`useCurrentAccount`, `walletPrompts` | a candidate, once a second world exists upstream |
| `core/connection/types.ts` | `walletPrompts` on `EstablishedConnection` | with the above |
| `core/tab-leader/TabLeaderService.ts` | the election takes a namespace | **yes, and it is a latent correctness fix** |
| `core/tab-leader/storage-lock.ts` | the lock and channel keys carry it | with the above |
| `context/core.ts` | passes the chain id as that namespace | with the above |
| `routes/+page.svelte` | one `<Button>`: the link | no, it is this app's home page |
| `test/lib/core/tab-leader/storage-lock.test.ts` | four tests for the namespace | with the fix |

**The tab-leader rows are a bug fix and not a feature of this branch**, which is why they are marked to go up. The transaction observer runs only while its `TabLeaderService` says this tab leads, and that election used one channel and one lock per ORIGIN. Two contexts in one tab therefore competed, the layout's won, and the world's observer never processed a tick - so a transaction that had mined, with a receipt and a written message, stayed "pending" forever with nothing reported anywhere. An app with one context cannot reach it, which is the only reason it is not already upstream.

## What `/offline-demo` is, and what it deliberately is not

It boots the world, waits, and renders the app's EXISTING `/demo` page inside a nested `<Context>`. The demo component is imported rather than copied on purpose: that the same page works against two worlds without knowing it is the whole claim a world makes, and a second copy would prove nothing.

Measured in a headless chromium against the production build: **264 ms** from page load to a booted world (chain created, deploy run, wallet announced, context built), and **5.7 s** from page load to a MINED greeting, including the wallet picker.

Two things it has to do that only became visible once a second world existed, and both are one line with a long reason:

- **It mounts the world's own `ConnectionFlow`.** `AcrossPages` mounts one in the LAYOUT, bound to the app context, so a nested world's `ensureConnected()` waits on a wallet picker nobody renders. The symptom is a Send button that does nothing and logs nothing.
- **The world's connection gets its own `storagePrefix`.** Both connections persist "the wallet I last used", so sharing the slot means the app auto-reconnects the player as their offline burner on the next load. This is the payment rail's recorded reason, one world further along.

**The player is never asked which wallet to use.** The world hands its connection a `walletConnector` announcing exactly one wallet, holding exactly one account, so there is nothing to pick. That is the honest shape rather than a suppressed dialog: an offline world did not inherit the player's wallet choice, it made one for them, and every other wallet they own has no account on this chain. The wallet is still announced over EIP-6963 so a player can SEE what is signing.

**The world is persisted by default, and so are the pending transactions - which is one decision, not two.** The chain goes to IndexedDB through webevm's adapter and the deployment records through `@rocketh/web`'s store, both namespaced per world, so a reload restores the chain and SKIPS the deploy instead of building a second game beside the first. The operations ledger always persisted, keyed by chain id; what it lacked was a chain to still be about. Not persisting the chain would leave the app holding transactions on a chain that no longer exists.

**And it can be thrown away from the page.** The banner's "Start a fresh chain" (QA F8) asks first, then stops the world, forgets its chain id and reloads into a new one: `#lib/embedded/reset.js` (the order, and why it reloads rather than booting in place) and `forgetChainId` in `#lib/embedded/chain-id.js` (what is forgotten, and what is only orphaned). Before it, the only way was clearing the site's data, which also wiped the app's own wallet and settings. The page speaks of a "test chain", not a "world": that is the code's word, not the visitor's.

**Three stores, so a restore is CHECKED before anything is deployed** (`restoreIsCoherent`). Records that outlive their chain make rocketh skip a deploy it believes it has done, and the deploy script then reads a contract that is not there: the boot throws while decoding `0x`, so a check placed afterwards never runs. On a mismatch the world mints a NEW chain id and starts clean, because everything the player kept is keyed by that id.

**No wallet UI, and no modals.** A connection flow exists to relay a wallet's questions - which wallet, which account, approve this - and a wallet this world GENERATED has none. Mounting one produced three modals that flash past describing decisions nobody was making ("Waiting for Wallet Connection", "Please Accept Connection Request", "Getting your transaction ready"); with none mounted, none appear and the send is unaffected. The rule the two states give between them: a nested world using the PLAYER's wallet needs its own flow, and one that brings its own must not have it.

## The three wrappers are GONE, because the packages took the changes

Every adapter in `lib/embedded` was working around a TYPE that had not caught up with what the library underneath already did, and all three libraries are ours. All three shipped, and `wallet.ts` now holds no wrappers at all: `@etherkit/burner-wallet` 0.1.0 takes a provider as its `nodeURL` and an `accountCount`, and `@etherplay/connect` 0.14.0 takes `wallets` directly. The table is kept as a record of what they were, because a wrapper that survives is indistinguishable from a decision and these were not decisions.

| wrapper (now deleted) | why it existed | what deleted it |
| --- | --- | --- |
| `asNodeURL` cast in `wallet.ts` | `initBurnerWallet({nodeURL: string})`, and a chain in the tab has no URL. The implementation already takes either: it builds its RPC with `createCurriedJSONRPC`, which accepts a URL or anything with `.request`. Measured against a webevm node. | widen `nodeURL` to `string \| EIP1193Provider` in `@etherkit/burner-wallet`. No behaviour change. |
| `firstAccountOnly` Proxy | the burner derives `ACCOUNT_COUNT` (10) accounts, and a wallet offering several makes the connection show an account picker. | an `accountCount` (or `accounts`) option on `createBurnerWalletProvider`. The derivation already takes an index. |
| `SoleWalletConnector` | the connection's universe of wallets comes from EIP-6963 announcements on `window`, and a world's wallet is not an ambient page wallet. | let `createConnection` take the wallets directly - `wallets: WalletHandle[]`, or an `only` - so supplying one needs no connector subclass. |

**And the fourth item, which was not a wrapper, is the valuable one and it also shipped.** `WalletInfo.autoApproves` lets a wallet declare that it answers by itself, and `@etherplay/connect` acts on it by not announcing a `PendingRequest` for such a wallet. Measured here: with a connection flow mounted, that removes "Getting your transaction ready" entirely. What it does NOT remove is the connect step - "Waiting for Wallet Connection" and "Please Accept Connection Request" still flash, because those render a STEP rather than a request, and connecting a wallet that answers itself is instantaneous. So this route still mounts no flow, and the remaining half is a small change wherever a flow lives: skip the connect modal when `walletPrompts(info)` is false, since there is nothing for the user to accept.

The app still carries `walletPrompts` on `EstablishedConnection`, and it is not redundant: `guardDispatch` is applied ONCE when the client is built, so it needs a static answer, while `connection.wallet.info` is a store that changes with the wallet. For a world the answer is static by construction. An app whose remote connection could select an auto-approving wallet would want the dynamic version, and that is a different change.

What it does not do is fix the chrome. In the same screenshot the page transacts on the embedded chain while the navbar offers "Connect" for the remote one and a banner reports that RPC as down. The page says so in a strip above the demo, which is honesty rather than a fix; see the trap at the end of this file.

**The mechanism is in `lib/` and any route is only its demo.** This is not tidiness. A descendant of this template deletes the demo routes it inherits (`template-commit-reveal` deleted `web/src/routes/demo/` and pays for it with a recurring `CONFLICT (modify/delete)` on every merge), so anything world-building written inside a route is thrown away by the repos that most want the world. What a route may hold is the choosing: a page that says "play offline", boots a world and provides it.

## The one shared file it edits, and why it is one rather than three

`core/connection/remote.ts` gains three things and changes nothing:

- `ConnectableChainInfo`, the chain a connection is made TO, which is either an endpoint or a provider. `@etherplay/connect`'s `ChainInfo<P>` has always been `{rpcUrls}` OR `{provider}`; this names the same choice in this app's own vocabulary so that WHERE the chain runs is not a second way to authenticate.
- `establishConnectionOn({chainInfo, deployments, ...})`, which is `establishRemoteConnection` with the two world-shaped facts taken out. The remote factory is now three lines on top of it and behaves identically.

- `storagePrefix` on `ChainConnectionOptions`, forwarded to `createConnection`. Not tidiness: every connection persists "the wallet I last used", and two sharing the slot reconnect as each other. `createPaymentConnection` already had its own for exactly this; a world needs one for a sharper version of it, since the two chains do not even have the same accounts.

It is an EXTRACTION rather than a second copy on purpose. The fault injection, the two derived stores and the exact shape of `EstablishedConnection` are things every world has to get identically, or the app behaves differently depending on which world it is pointed at. A second copy is the input-recogniser failure this tree has already paid for twice.

It is a plausible candidate to go up to `main` later, which would take this branch's shared-file edit count to zero. It has not, because on `main` it would be a seam with one implementation.

## The divergence ritual

`check-shared-divergence.sh` lives on the local `tooling` orphan branch. Run it from any checkout:

```sh
# this branch against main, over the DEFAULT watch paths
FEATURES="with/embedded-chain" \
ALLOWED="web/src/lib/core/connection/remote.ts web/src/lib/core/connection/types.ts" \
  bash <(git show tooling:check-shared-divergence.sh)

# and over the whole of core/, which is where this branch's other edits are
WATCH="web/src/lib/core" FEATURES="with/embedded-chain" \
ALLOWED="web/src/lib/core/connection/remote.ts web/src/lib/core/connection/types.ts web/src/lib/core/tab-leader/TabLeaderService.ts web/src/lib/core/tab-leader/storage-lock.ts" \
  bash <(git show tooling:check-shared-divergence.sh)

# and the runs that prove the rest are clean because they are IDENTICAL
FEATURES="with/embedded-chain" ALLOWED= \
  bash <(git show tooling:check-shared-divergence.sh)
WATCH="web/src/lib/core" FEATURES="with/embedded-chain" ALLOWED= \
  bash <(git show tooling:check-shared-divergence.sh)
```

Expected: **40 shared files** over the default paths with two allowed differences, and **101** over `core/` with four. Each empty run must name exactly those files and nothing else.

**These are this branch's blocks; the whole tree's are on `tooling`, in `divergence-ritual.md`.** That file carries a block per branch, at three widths, with the counts each last produced - which is what this repo lacked, and what made the script's own `FEATURES` default go two branches stale without anything reporting it.

WATCH THE WIDER PATH AND NOT JUST THE DEFAULT, which this branch is the reason for: the script's default watches `core/connection` and `core/transaction`, and the tab-leader edit is in neither. A branch whose edits fall outside the watched paths has a divergence check that cannot see its own budget.

**And the same instruction found a second one on a branch that had never been run wide.** `with/local-signer` edits `core/ui/faucet/faucet-actions.ts`, which is in neither default path either, so it had no declared budget until 2026-09-20. Read that as evidence for the instruction rather than as a fact about that branch: the default width is not where a shared-file edit is most likely to be, it is only where the first two happened to be.

**Two counts here were wrong and are corrected above, both measured 2026-09-20.** The budget line said five shared files when the table beneath it has listed seven since `types.ts` joined, and the expected `core/` total said 100 against a measured 101. Neither broke anything, which is the point worth keeping: the script counts and this file only describes, so a number in prose beside a checker is the half that rots.

`ALLOWED` is a two-sided contract: everything off it must be identical, and everything ON it must DIFFER. An entry that has stopped differing fails with `ALLOWED BUT IDENTICAL`, which is the script telling you a cascade resolved the branch's own switch in `main`'s favour.

## Two words, and the rule they come from

`embedded-chain` is the MECHANISM and belongs to the framework. `offline` is the EXPERIENCE a player chooses and belongs to the game, exactly as `turn` does. Nothing under `lib/embedded/` says `offline`; a game's launch menu should.

---
````

Here followed "Worlds and identities: how to grow past one connection", which stays in the node.

## `README.integration.md` of jolly-roger `integration` (as of 97695863)

Kept in the node: the membership, what the branch is for, why `with/hosted-account` is out, what each stem contributes, where the world meets the local signer. Stale: the line counts of the hosted-account layer, and `divergence-ritual.md` on `tooling`.

````markdown
# `integration`: the node a descendant repo points at

> **This file describes a BRANCH of the jolly-roger template tree.** If you are reading it in a repo built from the template - a game, or another template further down - it is describing where your code came from, not where it is. Nothing in it is a statement about the repo you are in.

**Membership is `with/local-signer` and `with/embedded-chain`, and `with/hosted-account` is deliberately OUT.** That is the one line the name does not carry, and it is here because the absence of such a line is exactly what made `with/all` mislead one level down.

## What it is for

`stem: [with/local-signer, with/embedded-chain]`. It holds no code of its own: every line on it comes from one parent or the other, and the one file it had to compose is `context/core.ts`.

It exists because the tool forces it. `offshoot-fanout`'s cross-repo edge is `stemBranch`, which is a single string and cannot be combined with `stem`, so a DESCENDANT REPO cannot integrate two parent branches itself - it can name exactly one. A repo that wants both capabilities therefore needs a branch here that already has both, and pointing its `stemBranch` at this one is the whole mechanism. `template-commit-reveal@main` is the first such repo.

## Why `with/hosted-account` is out, which is a judgement and reversible

It needs a hosted wallet service to be exercised at all, and everything that brings that service is inherited by every repo below: a `@etherplay/dev-wallet-host` devDependency, a `wallet-host` script, 28 lines of playwright config, 101 lines of e2e runner and a 293-line e2e suite. A game that does not want hosted sign-in deletes all of it, and pays a `modify/delete` conflict on each file for as long as it lives.

**The asymmetry is the argument, not the size.** Adding a stem to an integration node later is cheap - one array entry, one merge - and removing one is not, because by then every descendant has merged the thing being removed and each has to unpick it. So the default is to include a capability the day a game asks for it, rather than to include it in case one does.

## What each parent contributes

| parent | what it adds | the switch |
| --- | --- | --- |
| `with/local-signer` | sign-in derives a key this browser holds, so a move costs no wallet prompt | `TARGET_STEP` in `core/connection/mode.ts` |
| `with/embedded-chain` | a world whose chain is an EVM in the tab, with the app's own deploy scripts run onto it | `lib/embedded/`, additive; see `README.embedded-chain.md` |

**They compose rather than overlap, and the one place they meet is worth knowing before you read a merge here.** `context/core.ts` is the only file both parents edit, so it is the only conflict this node has ever had. Both sides were additive in four of the five hunks - the local signer's `signer` / `chainInfo` / `rawPayment` / `hasLocalSigner` beside the embedded world's `walletPrompts`, as a return member, a destructure, a parameter and a call argument.

The fifth is a comment on the same `{prompts: ...}` argument, and neither side survived the other unedited. `with/local-signer` says this client prompts "which is the default and therefore unwritten"; on this node it is not a default, it is `walletPrompts`, and the world supplies it. So both facts are now stated as a pair: **the local signer's silence is a property of the KEY, and this client's is a property of the WORLD.** Collapsing them into one flag is the mistake the pair exists to prevent, and a future merge that simplifies it has reintroduced it.

## Where the world meets the local signer, and it is the first thing a descendant will meet

A world takes the app's `targetStep` rather than choosing one (`request.targetStep` in `lib/embedded/world.ts`), which is deliberate: a world chooses the CHAIN, never how the app authenticates. On this node that means the embedded world runs with `TARGET_STEP = 'SignedIn'`, which is a combination neither parent could have: on `with/embedded-chain` alone the target is `WalletConnected`, so no sign-in happens and no local signer is derived.

So the world answers both steps itself, at boot, because the offline demo mounts no connection flow and nothing else would: it signs in over its own wallet (`connectTheWorld` in `lib/offline-world.ts`, `with/embedded-chain`'s), and it registers the derived key as its account's delegate (`authoriseTheBrowsersKey` in `lib/ui/delegation/authorise-here.ts`, this node's own, called from `lib/offline.ts`, which is therefore this node's second modified file). Until it did, `/offline-demo` hung at `WalletConnected` on its first send. `web/e2e/tests/offline-demo.e2e.ts` (`with/embedded-chain`'s) sends a greeting there and on this node, where it runs under the e2e script's `PUBLIC_NODE_URL`, so it also pins that the world's signer broadcasts to the world and not to the app's node.

## The divergence ritual

On `tooling`, in `divergence-ritual.md`, which has a block for this branch: the two `ALLOWED` lists, the three-way runs against each parent and against `main`, and the counts each last produced. The three-way form is the one that matters here and it is the same shape `template-commit-reveal@with/all` uses, because it is the claim this branch makes: against `with/local-signer` it differs in exactly what the embedded axis contributes, against `with/embedded-chain` in exactly what the signer axis contributes, and against `main` in exactly the union.

Measured on creation, 2026-09-20: 2, 1 and 3 files at the default width with `ALLOWED=` empty, and 6 of 101 over `core/`. At the wide width the union is 43, which is `with/local-signer`'s 37 plus `with/embedded-chain`'s 7 less the one file both edit.

**Holding no code of its own is the acceptance criterion rather than a description**, and it is checkable in one command, which is why it is written as three runs rather than as a sentence.
````

## `README.pixi-js.md` of template-commit-reveal `with/pixi-js` (as of 7714f736)

Kept in the node: what the branch adds, the two files that differ on purpose, what stays identical to `main`. Stale: the count of four (the section in `.offshoot-divergences` lists six, `pnpm-workspace.yaml` and `package.json` included), conquest-v1 as a pending half of the move, and the last paragraph's "`main` currently unmergeable into reveal-or-die" (reveal-or-die merges `with/all` on every cascade).

````markdown
# `with/pixi-js`

The pixi host, this game's pixi board, and the sprite pipeline. Everything that
needs a rendering library installed, and nothing else.

`main` carries the render SEAM and the host that needs no install (the immediate
renderer on a canvas-2d surface). This branch carries the LIBRARY and its build.
The choice of renderer was already a seam and stays one; what earns a branch is
the 79M install, which is the largest single one in the tree and the cost a
non-adopter would otherwise pay. See D11 in
`work:work/specs/proposed/games-on-this-foundation.md`.

## The shared-file edit list

This is rule **N1**'s budget, and the number this branch is judged on. Every
file here also exists on `main`, so every one of them is a place a future
cascade can conflict. Growing the list needs a reason.

| file | what the branch changes | kind |
| --- | --- | --- |
| `web/src/lib/placement/render/index.ts` | selects the pixi host instead of the canvas-2d one | **the point of the branch** |
| `web/vite.plugins.ts` | adds `assetpackPlugin()` beside the inherited `tailwindcss()` | **a file that exists to differ** |
| `web/package.json` | `pixi.js`, `@assetpack/core` | dependency |
| `pnpm-lock.yaml` | generated | dependency |

**None of those is a file this branch has to fight for.** The lockfile and
`package.json` are what any branch that adds a dependency must touch; both are
generated or append-only and merge without a human. The other two are files
whose whole purpose is to differ.

**`web/vite.config.ts` USED TO BE ON THIS LIST AND WAS THE ONE REAL HAZARD.**
It is byte-identical to jolly-roger's, developed two repos up, and restructured
wholesale in a descendant, so the two lines this branch kept there were a
conflict site on every cascade forever. It came off the list by fixing the cause
where it lived: `template-svelte`, the root of the tree, now spreads
`extraPlugins()` from `web/vite.plugins.ts` into its plugin list, so a
descendant, a variant or a branch adds a plugin by editing a small file instead
of a large shared one. Every level of the tree had been paying that tax to say
the same one thing.

`.gitignore` came off earlier, when the pipeline's entries moved to `main` -
they belong there anyway, because a checkout that has been on this branch leaves
generated files behind and `format:check` went red on a generated manifest.

**The COUNT is still four, and saying otherwise would be the wrong claim.** The
list went five to four when `.gitignore`'s entries moved to `main`; the vite
change did not shorten it, it swapped one entry for a better one. What improved
is the KIND of file the branch holds a difference in:

| before | after |
| --- | --- |
| `web/vite.config.ts` - 108 lines, byte-identical to jolly-roger's, developed two repos up, restructured wholesale in a descendant | `web/vite.plugins.ts` - a few lines, exists in order to differ, nothing upstream will ever change it for another reason |

That is the whole difference between a conflict site and a switch, and it is
worth more than a smaller number would have been. Both removals were fixes
upstream rather than workarounds here.

- **`placement/render/index.ts` is the intended difference** and is close to
  free: it is this repo's own file, nothing upstream develops it, and it is the
  one file the template already documented as "the one file to edit to change
  the renderer". This is the `mode.ts`/`TARGET_STEP` shape from N2 applied to a
  different axis.
- **`web/vite.plugins.ts` is where the pipeline is wired**, and it is cheap for
  the same reason `mode.ts` is cheap upstream: it is a few lines that exist to
  be different, not a hunk inside something else. The entry is one
  unconditional line, because `assetpackPlugin()` returns `false` when there is
  no art and under vitest and vite filters falsy plugins - so the decision
  stays with the paths it depends on. Both copies this was reconciled from put
  that `existsSync` check in `vite.config.ts` and paid four lines for it.

### What is NOT on the list, and why that took work

- **`web/src/routes/play/+page.svelte`.** It mounts whichever host the selector
  names and passes `cellSize` and `gridCells`, which only a scene-graph host
  uses. The canvas-2d host on `main` accepts and ignores them, which is what
  keeps this route byte-identical on both nodes. `web/test/render-host-boundary.test.ts`
  fails if the page passes a prop the selected host does not declare, and it
  binds to whichever host is selected, so it protects the invariant from BOTH
  sides.
- **`web/src/lib/game/render/README.md`.** It describes both nodes, deliberately,
  and lives on `main`.
- **The loading gate.** reveal-or-die's splash covers the whole application,
  which would mean editing a layout or a route. This one is rendered by
  `PixiCanvas.svelte`, a file only this branch has, so it costs nothing. It also
  covers the region that is actually unpainted.
- **`stateful.ts` and `reconcile.ts`.** They import no rendering library and stay
  on `main`, where a three.js or twgl host finds them. Shared machinery
  exercised by a feature branch rather than by the base is the normal shape of a
  fan.

## What is on the branch

```
web/vite.assetpack.ts                            the pipeline
web/src/lib/game/render/pixi/PixiCanvas.svelte   the host
web/src/lib/game/render/pixi/world.ts            camera -> pixi container
web/src/lib/game/render/pixi/surface.ts          pixel art (default) or smooth art
web/src/lib/game/render/pixi/assets.ts           bundle loading + progress
web/src/lib/game/render/pixi/LoadingGate.svelte  progress -> something on screen
web/src/lib/placement/render/board-renderer.ts   this game's board, diffed
web/src/lib/placement/render/CellObject.ts       one cell, drawn with the sprite
web/test/vite-assetpack.test.ts                  the workaround that earned the node
assets/sprites/cell.png                          one sprite
```

**The sprite has a consumer on purpose.** A pipeline whose output nothing draws
would type-check, build, emit a manifest and prove nothing, which is precisely
the unexercised code D11 exists to remove. `CellObject` draws the tile for a
claimed cell and falls back to vector graphics when there is no sheet, so both
paths are reachable in an ordinary checkout and a clone without `../assets`
still builds and plays.

**Pixel art is the default, smooth art is a prop.** The host renders at one pixel per CSS pixel, without antialiasing and with positions rounded, because the reference game's sprite is pixel art. A game drawing smooth art (gradients, fine rings) passes `smooth` and gets the device ratio and antialiasing (`surface.ts`), and sets `linear` filtering on the textures it makes, since `assets.ts` makes `nearest` the default for every texture. The canvas-2d host on `main` accepts `smooth` and ignores it, so the props stay identical.

## The pipeline is a MOVE, and its second half is not done yet

`vite.assetpack.ts` is the reconciliation of two independently authored copies -
`reveal-or-die/web/vite.assetpack.ts` (139 lines) and
`conquest-v1/web/vite-assetpack.ts` (117) - which is what earned this node: two
people wrote it twice and reached the same two workarounds.

**reveal-or-die's copy is GONE; conquest's remains, and that is tracked rather
than forgotten.** Deleting a descendant's copy is only safe once it INHERITS
this branch. reveal-or-die now does: its `stemBranch` was re-pointed at
`with/all` on 2026-09-11 and its own 139-line `web/vite.assetpack.ts` was
deleted in the same change, replaced by this branch's 225-line reconciliation
(verified 2026-09-23: same blob in both repos, so it is inheriting rather than
holding a copy that merely resembles it). What it gained in the swap is
conquest's `fixManifest` and the self-disable.

conquest still stems from jolly-roger directly and keeps its own
`web/vite-assetpack.ts`, so that half of the move is still pending. The exact
deletion list and what the diff actually decided - including the one item the
list got wrong, `ui/loading/`, which is a game's BRAND rather than a second
copy of the framework's gate and was correctly kept - are in
`work:work/notes/observations/the-asset-pipeline-move-cannot-complete-until-the-repoint.md`.

## Cascade ritual

```sh
git merge main
pnpm --filter ./web check
pnpm --filter ./web run test:unit
BASE=main FEATURES=with/pixi-js EXT="ts svelte" \
  WATCH="web/src web/test" \
  ALLOWED="web/src/lib/placement/render/index.ts" \
  bash <(git show tooling:check-shared-divergence.sh)
```

`tooling` is a LOCAL orphan branch here, adopted verbatim from jolly-roger's
(N6), so the command needs no sibling checkout on disk. It shares history with
nothing and is not in `fanout.config.json`, so it can never arrive through a
merge or be cascaded into.

**It is deliberately NOT pushed to this repo's origin**, which is the whole
point rather than an oversight. jolly-roger's copy is the only canonical one; a
pushed copy here would be a second place it can drift, which is exactly the
failure the script exists to catch, one level up. It is a cache, and it is
rebuilt in one command:

```sh
git fetch stem tooling && git branch -f tooling stem/tooling
```

Run that on a fresh clone, and again whenever jolly-roger's moves. **Do not edit
it here.** If the script needs changing, change it on jolly-roger's `tooling`
branch and re-fetch, or the next person to re-fetch silently loses the fix.

The `ALLOWED` entry is the renderer selector, and it is the exact analogue of
`mode.ts` upstream: the one file that is SUPPOSED to differ, because it is the
switch this branch exists to flip. Anything else drifting under those paths is
the failure the script is for - a cascade whose conflicts were all resolved
correctly and which still left a shared file holding two versions of the same
logic.

`EXT="ts svelte"` matters here and is why the command above is not the upstream
default. The script watched `.ts` only, which is right for jolly-roger's
connection layer (apps restyle their own wallet flows) and wrong for a renderer
swap, where the shared file this branch most depends on staying identical is
`routes/play/+page.svelte`. That is now a variable upstream, with `ts` still the
default; the run covers 530 shared files rather than 367.

**One thing it still will not tell you: a DELETION.** It compares files two
branches SHARE, so a file removed on one side and still imported on the other
leaves nothing to diff. That is the shape that makes `main` currently
unmergeable into reveal-or-die - the pixi host was deleted upstream and is still
imported there, and the merge reports success on that hunk while conflicting on
three unrelated files. What catches that is the cascade's `verify` step.
````

## `README.nft-identity.md` of template-commit-reveal `with/nft-identity` (as of 5a94056f)

Kept in the node: the three differences, what the branch adds, the kinds of shared file it changes, the acquisition and custody rules, the unfunded reserve and its `numClaimants` defect. Stale: the list of twenty (the section in `.offshoot-divergences` lists 26, the lobby's among them), `context/game.ts` (it is `placement/context.ts`), `AvatarSale.sol` (it is `GameAvatarSale.sol`), `work:HANDOFF.md`.

````markdown
# `with/nft-identity`

The reference game, keyed by a token instead of by an account. Same game, same
board, same round: what changes is who a player IS, how they get one, and what
they lose by going quiet.

`main` is deliberately an address game (decision 3 in `work:HANDOFF.md`), so
that `PlayerIdentity` is exercised as a type parameter rather than assumed.
That is right and it leaves identity ACQUISITION with no user upstream, which
is the gap this branch fills: four of the five games this template exists for
identify a player by a token they own (`avatarID`, `characterID`, `empireID`).
See D2 and rules N1 to N6 of Decision 3 in
`work:work/specs/proposed/games-on-this-foundation.md`.

## The three things it changes, and nothing else

| | `main` | here |
| --- | --- | --- |
| **the identity** | the account, widened | an ERC721 token id |
| **acquisition** | one call that mints an ERC20 and stakes it | one call that mints an avatar INTO the game |
| **what is at stake** | a bond taken out of a reserve | custody of the avatar itself |

It does **not** add several tokens per account. That is D6, deferred but not
precluded, and both of D6's architectural rules are kept: the identity arrives
through an active-identity STORE rather than being derived from the account,
and everything keyed by "the player" is keyed by the identity. The provider
here picks the first avatar still in custody; making that a choice is a UI and
a remembered preference, not a change of shape.

## The shared-file edit list

This is rule **N1**'s budget, and the number this branch is judged on. Every
file here also exists on `main`, so every one of them is a place a future
cascade can conflict. Growing the list needs a reason, and each entry below
gives one.

**The plan predicted TWO** (`game/identity.ts`, and one line in
`context/game.ts`). The prediction was right about identity and counted only
identity; D2 lists three differences, and the other two have designated files
of their own. The list is **twenty**, and it splits into six groups that are
worth reading separately, because they are not the same kind of cost.

### The seams: files that exist in order to differ (5)

| file | what the branch changes | lines |
| --- | --- | --- |
| `web/src/lib/game/identity.ts` | the alias is `bigint`; the provider reads custody | whole file |
| `web/src/lib/placement/stake.ts` | the stake's vocabulary: an avatar, not a bond | whole file |
| `web/src/lib/placement/reserve.ts` | what is at stake: custody, derived from the identity | whole file |
| `web/src/lib/placement/acquisition.ts` | names `AvatarSale`, and reserves more gas for a mint | 3 |
| `web/src/lib/context/game.ts` | the provider is handed what a chain read needs | 6 |

Four of the five say so in their own doc comments on `main`, before this branch
existed. `identity.ts` is N2's designated seam; `reserve.ts` says "a game that
gates differently (holding custody of an item the player bought, say) replaces
this file"; `acquisition.ts` says "a game that gates differently replaces this
file and nothing else"; `stake.ts` was extracted upstream **for** this branch,
which is why `placement/ui/hud.ts` and `routes/play/+page.svelte` are not on
this list. That matters more than the count: those two are a 523-line HUD
assembler and a route, both of which `main` keeps developing, and between them
they held six sentences about the stake.

`context/game.ts` is the one to watch, because it is the composition root and
the most conflicted file in the tree. Six lines, all in one hunk, and all of
them the same idea: an avatar game has to LOOK UP who is playing where an
address game already knows.

### The contracts (2 + 3 test files)

Contracts are not inherited between repos (decision 1 in `work:HANDOFF.md`),
but they ARE cascaded within this one, so N4 applies: a game varies by
overriding a virtual internal and never by editing a store.

| file | what the branch changes | lines |
| --- | --- | --- |
| `contracts/deploy/010_deploy_game.ts` | deploys the avatar routes; `placementCost: 0` | 41 |
| `contracts/deploy/020_deploy_stake_sale.ts` | deploys `AvatarSale` and wires the minter | whole file |
| `contracts/test/js/utils/index.ts` | `enterGame` buys an avatar | 1 function |
| `contracts/test/js/Game.test.ts` | the assertions that are about the STAKE | ~90 |
| `contracts/test/js/StakeSale.test.ts` | the sale's suite, for a different sale | whole file |

**`UsingGameStore.sol`, `UsingGameInternal.sol`, `IGame.sol`,
`UsingGameEvents.sol` and all four of `main`'s routes are byte-identical.** The
whole contract difference is `src/game/avatar/`, which is new: two overrides
(`_playerOf`, `_forfeit`) and the custody they read.

`Game.test.ts` is the honest cost, and it is smaller than it looks. Every
structural test in it - order independence, the delegation rules, the router's
selectors, the zone listing - is **unchanged**, and passes here against a
different identity model with the same words. What differs is the assertions
that name the stake, because the stake is different. That the two suites share
their structure is stronger evidence that the seam is in the right place than
either run is on its own, and it is what `enterGame` bought.

`020_deploy_stake_sale.ts` keeps `main`'s filename deliberately: renaming is a
delete plus an add, which arrives in every future cascade as a modify/delete
conflict, the most expensive shape there is. The alternative - leaving `main`'s
script alone and adding a second one - would ship a deployment offering a
purchase that does nothing, and a misleading contract is worse than a
misleading filename.

### Test fixtures that name an identity concretely (4)

| file | what the branch changes | lines |
| --- | --- | --- |
| `web/test/lib/placement/commit-reveal.test.ts` | one fixture: the identity is `255n` | 7 |
| `web/test/lib/placement/missed-reveal.test.ts` | one fixture, and the sentence about what was lost | 16 |
| `web/test/lib/placement/acquisition.test.ts` | the sale's name | 18 |
| `web/test/lib/placement/config.test.ts` | the sale's name, and a placement costing nothing | 8 |

`config.test.ts` is the newest and the one whose entry needs the least argument:
it is a test OF `placement/config.ts`, which is already on this list, so its
fixture necessarily names the same two things that file does - `GameAvatarSale`
rather than `StakeSale`, and a `placementCost` of zero. `reserve.test.ts` and
`acquisition.test.ts` are on the list for exactly that reason already. It
arrived with the chunked reveal, which made the deployment's chunk size
something the client reads and therefore something worth a test.

These are the boundary doing its job rather than failing: a suite that
instantiates the round with a concrete identity cannot be identity-agnostic,
and `web/test/identity-boundary.test.ts` exists to make sure there are no
OTHERS. The framework's own suites (`test/lib/game/core/`) are exempt and
unchanged, which is what keeps the address half of `PlayerIdentity` covered
even here.

### What is at stake, tested (1)

| file | what the branch changes |
| --- | --- |
| `web/test/lib/placement/reserve.test.ts` | custody, and the loading state that upstream does not have |

### The offline world, which hands the player that stake (2)

| file | what the branch changes | lines |
| --- | --- | --- |
| `web/src/lib/offline.ts` | a fourth deploy script, and provisioning mints an avatar | ~60 |
| `web/test/lib/embedded/world.test.ts` | asserts custody rather than a reserve | ~50 |

**THE THIRD ENTRY IN D2'S TABLE, arriving in the only place it had not yet.**
`what is at stake` differs on this branch, and an offline world is the one
thing in the app that has to HAND a player their stake before they start:
upstream it buys a bonded ERC20 through `StakeSale`, and here it mints an
avatar into the game through `GameAvatarSale`. The mechanism it sits on
(`#lib/embedded`) is byte-identical on all four branches and stays that way,
which is what the provisioning HOOK was for - the cost of the difference is
two of this game's own files rather than an edit to the framework.

The deploy script list is the half that is easy to lose in a cascade: this
branch has four scripts and `main` has three, and a world missing
`005_deploy_avatars` deploys a game with no identity to play as. The failure
arrives at the first click rather than at the deploy, which is why the omission
is called out at the line.

### The e2e, where the board is different (2)

| file | what the branch changes | lines |
| --- | --- | --- |
| `web/e2e/fixtures/game.ts` | `stakeOnCell` counts CLAIMS, not stake | 1 |
| `web/e2e/tests/game.e2e.ts` | the assertion that a reveal reached the board | 8 |

A placement costs nothing here, so the stake on a cell never moves and an
assertion against it would be trivially true of a board nothing had reached.
The claim count is the right quantity here for a reason that does not hold
upstream, which is why this is a swap rather than a fix: the e2e chain is
shared and reused, and upstream the same burner ACCOUNT plays every run, so its
second placement on a cell adds stake without adding a claimant.

**THE REASON THIS PARAGRAPH USED TO GIVE WAS THE WRONG ONE, and the right one
is a defect.** It said "every run buys an avatar, so the identity is new and a
claim is always a new claim", which is true and is not what makes the swap
work. `_place` counts a claimant when the player's stake on the cell was zero -
and at a placement cost of zero it is still zero afterwards, so EVERY placement
counts again, by the same identity, on the same cell, for ever. Measured in a
browser on the offline world: nine claimants for three rounds of three players
here against seven upstream, for the same nine placements. So `numClaimants` is
a placement count on this branch and `Cell.numClaimants` ("how many distinct
players have placed here") is false here. The e2e assertion is a change and a
floor, so it is unaffected, and nothing else reads the number today. It is not
fixed here because the fix is a new storage slot in a contract file that is
byte-identical across all four branches; see the finding of that name on the
`work` branch.

**Everything else in the suite is inherited unchanged**, including the setup
gate, the missed reveal and the round recovery. Two of those were made to work
by fixing `main` rather than this branch: the `stake()` fixture pressed a
button by its LABEL (which says what the game sells) and now presses a testid,
and the stalling-wallet fixture filled an address into a `uint256`. Both fixes
are upstream, so every future branch and descendant gets them.

## What is on the branch

```
contracts/src/tokens/GameAvatars.sol              the ERC721, mintable by ONE address
contracts/src/tokens/AvatarSale.sol               one payable call: mint into the game + stipend
contracts/src/game/avatar/UsingAvatarIdentity.sol  _playerOf, _forfeit, and custody
contracts/src/game/avatar/AvatarRoutes.sol        the routes that inherit them
contracts/deploy/005_deploy_avatars.ts            the NFT
web/test/lib/game/identity.test.ts                the provider, which upstream does not have
README.nft-identity.md                            this file
```

## Acquisition costs something, and so does going quiet

This is the rule the branch inherits from reveal-or-die, where the same NFT
shipped with an open `mint` for months: **a stake that costs nothing to acquire
is not a stake**, and a free mint voids the invariant the whole framework rests
on. A player who disliked what they had committed to could go quiet, lose the
avatar and mint another one for gas.

Three things make it real here, each with a test that fails when it is removed:

- **`GameAvatars.mint` reverts unless the caller is `minter`**, and `minter` is
  zero until wired, so a deployment that forgets the sale mints nothing rather
  than minting for free. The suite asserts both halves: a stranger cannot mint,
  and the minter really is the sale the deploy script created.
- **`AvatarSale.purchase` charges exactly**, price plus stipend, checked in
  both directions. What paying MEANS lives in the sale, so charging in an ERC20
  later is a new sale contract and one `setMinter` call.
- **Custody, not ownership.** The avatar lives in the game while it plays. If
  the game merely READ `ownerOf`, a player could sell the avatar inside the
  reveal window and walk away whole, leaving the buyer to be seized from -
  which is a costless exit with an extra step. `withdrawAvatar` refuses while a
  commitment is open, in the current cycle (you committed) and in a past one
  (you are already forfeit).

## The reserve is still there, and is never funded

`placementCost` is `0` on this branch's deployment, which is what "custody
instead of the bond" means in one number: a bond of zero is what lets a
commitment be made against a reserve nothing ever fills. `GameToken` and the
reserve mapping still exist, unused, because deleting them would mean editing
shared contracts to remove something a cascade will keep bringing back.

The visible consequence: a placement costs nothing, so this branch's board is
claimed rather than bought, and the HUD's cost line always reads "none". The
game is still a commit-reveal game, and what is at risk is the avatar.

## Cascade ritual

```sh
git merge main
pnpm --filter ./web check
pnpm --filter ./web run test:unit
BASE=main FEATURES=with/nft-identity EXT="ts svelte" \
  WATCH="web/src web/test web/e2e" \
  ALLOWED="web/src/lib/game/identity.ts web/src/lib/placement/stake.ts web/src/lib/placement/reserve.ts web/src/lib/placement/acquisition.ts web/src/lib/context/game.ts web/src/lib/placement/config.ts web/src/lib/offline.ts web/test/lib/embedded/world.test.ts web/test/lib/placement/commit-reveal.test.ts web/test/lib/placement/missed-reveal.test.ts web/test/lib/placement/acquisition.test.ts web/test/lib/placement/config.test.ts web/test/lib/placement/reserve.test.ts web/e2e/fixtures/game.ts web/e2e/tests/game.e2e.ts" \
  bash <(git show tooling:check-shared-divergence.sh)
```

`tooling` is a LOCAL orphan branch here, adopted verbatim from jolly-roger's
(N6), so the command needs no sibling checkout on disk. **It is deliberately
not pushed to this repo's origin**: jolly-roger's copy is the only canonical
one, and a pushed copy here would be a second place it can drift. Rebuild it
with

```sh
git fetch stem tooling && git branch -f tooling stem/tooling
```

**The `ALLOWED` list is this README's table, in a shell variable, and the two
must be kept in step.** Anything that drifts under those paths and is NOT on it
is the failure the script exists for: a cascade whose conflicts were all
resolved correctly and which still left a shared file holding two versions of
the same logic. Run it once with `ALLOWED=` empty as well - that run is the one
that proves the clean files are clean because they are identical, rather than
because the script matched nothing.

`EXT="ts svelte"` for the reason `with/pixi-js` needs it: the default watches
`.ts` only, which is right for jolly-roger's connection layer and blind to a
component. This branch has no `.svelte` difference at all, and that is a claim
worth checking rather than remembering: the whole point of `stake.ts` is that
`GameHud.svelte` and `routes/play/+page.svelte` are byte-identical here.

**One thing it will not tell you: a DELETION.** It compares files two branches
SHARE, so a file removed on one side and still imported on the other leaves
nothing to diff. What catches that is the cascade's `verify` step.

## e2e

Not covered by `verify`, which is deliberate (it is too slow to be a gate) and
is its one blind spot: it proves the text compiles and the units pass, and
nothing about a browser. Run it by hand for this node:

```sh
cd web && CI=1 E2E_RPC_PORT=8638 E2E_PORT=4638 pnpm test:e2e
```

**51 passed, no retries, 14.0 minutes, at load average 5.7** (2026-09-10).
That is the strongest single thing this branch has to say: the same 51 tests
that click a real board, miss a reveal, run out of gas and recover a lost round
pass against a game whose players are tokens, whose entry is a mint and whose
stake is custody. Two of them assert on the board and are listed in the budget
above; the other 49 are inherited byte-for-byte.

**One thing that run is NOT evidence for.** The `/contracts` page opens on
whichever contract sorts first, so this branch's sale is called
`GameAvatarSale` in order to sort after `Game`. That is a workaround, and the
real fix already exists downstream: reveal-or-die has a `selectContract`
fixture and a `contracts-page.ts` beside it, neither of which was ever
backported. See
`work:work/notes/observations/the-contracts-suite-assumes-which-contract-sorts-first.md`.
````

## `README.all.md` of template-commit-reveal `with/all` (as of 9775c28d)

Kept in the node: what it combines, that it is not "the games branch", that it carries no code of its own (the empty `[with/all]` section says so, checked), the e2e as where the two axes meet. Stale: the diagram (stratagems grows from `with/fuzd-pixi-indexer`, catacombs and conquest-v1 are not in the tree), the counts.

````markdown
# `with/all`

This repo's single integration branch: `with/pixi-js` and `with/nft-identity`,
merged. It is D11's node, and it is where a game that needs BOTH axes stems
from: a renderer and a token identity, the fan holding one axis each.

**It is not "the games branch", and reading it that way is how a two-axis fan
turns into the lattice Decision 4 exists to prevent.** A game takes the node
that supplies what it actually needs. `with/pixi-js` is one host of three, so a
game using pixi with an ADDRESS identity stems from THERE and never sees the
identity axis; a twgl game brings its own host and stems from `main`. What earns
a node is install weight rather than architecture (D11's deciding number is 79M,
for `pixi.js`), so a capability that is only code needs no branch at all.

```
template-commit-reveal@main          the seam, and the host that needs no install
├─ stratagems                        twgl, own host, ERC20 reserve: needs neither axis
├─ with/pixi-js                      pixi + assetpack + one sprite
│  └─ (a pixi game with an address identity stems HERE, not below)
├─ with/nft-identity                 identity is a token; acquisition proven
└─ with/all                          ← here: both, and nothing else
   ├─ reveal-or-die                  stemBranch points here
   ├─ catacombs                      for the IDENTITY axis; it is twgl and brings its own host
   └─ conquest-v1
```

## It carries no code of its own, and that is the acceptance criterion

An integration branch exists to prove the fan COMPOSES. The moment it holds a
line that is on neither parent, it has stopped being an integration of them and
become a third place to maintain something, which is the lattice Decision 4 of
the plan exists to prevent. So the rule for this branch is sharper than N1's
budget: **its diff against the union of its parents is empty.**

Measured rather than asserted, on creation (2026-09-11), with
`check-shared-divergence.sh` run three ways:

| run | what it proves | result |
| --- | --- | --- |
| `BASE=with/pixi-js` | everything the identity axis changes arrived | exactly `with/nft-identity`'s **15** |
| `BASE=with/nft-identity` | everything the renderer axis changes arrived | exactly `with/pixi-js`'s **1** |
| `BASE=main` | nothing else changed at all | exactly the **16**, which is the union |

(13, 1 and 14 on creation. The identity axis gained two when the offline world
landed: what a world HANDS a player before they start is what is at stake, and
that is the axis's whole subject.)

All three with `ALLOWED=` empty, which is the run that proves the other 541 of
555 shared files are clean because they are IDENTICAL rather than because the
script matched nothing.

**The identity axis was twelve when this branch was made and is fifteen now.**
The chunked reveal gave `placement/config.ts` a test, and a test of a file on
the list is on the list; the offline world then added `lib/offline.ts` and its
world test, because what a world hands a player before they start is what is at
stake, which is this axis's subject. The argument is in
`README.nft-identity.md`; it is not re-litigated here, which is what the next
section says about all fourteen.

**The merge itself was clean in every file**, which was the prediction and is
worth recording as a number: **0 conflicts**, against the `with/hosted-account`
shape of 3 conflict events in 24 merges that Decision 3 sets as the bar. The two
axes turn out to be disjoint at file granularity - the renderer touches
`placement/render/`, `vite.plugins.ts` and the two dependency files; the identity
touches the contracts, the identity seam and what is at stake - and the one file
either might have fought over, `web/package.json`, is edited by only one of them.

Do not read the zero as luck. It is what the two branches were shaped for: N1's
"the branch ADDS files" and N2's "shared files change by ONE LINE" are exactly
the properties that make two branches mergeable without a human, and this is the
first thing in the tree that tests them TOGETHER rather than each against `main`.

## The shared-file budget is the union, and it is not re-litigated here

Fourteen files, and every one of them is on a parent's list with a reason there.
Read `README.pixi-js.md` and `README.nft-identity.md` for the arguments; this
table exists so the `ALLOWED` list below has a home.

| from | count | files |
| --- | --- | --- |
| `with/pixi-js` | 1 | `placement/render/index.ts` |
| `with/nft-identity` | 15 | `game/identity.ts`, `placement/{stake,reserve,acquisition,config}.ts`, `context/game.ts`, `offline.ts`, five `test/lib/placement/*.test.ts`, `test/lib/embedded/world.test.ts`, two `e2e/` files |

The dependency files (`web/package.json`, `pnpm-lock.yaml`) are not counted, on
both parents' own reasoning: they are what any branch adding a dependency must
touch, and they are generated or append-only.

## Cascade ritual

`main` reaches here through its two parents, never directly. `offshoot-fanout`
knows that - `with/all` is configured with `stem: ["with/pixi-js",
"with/nft-identity"]` and is reported as an integration node - so the ordinary
run is just the fanout. By hand it is two merges, in either order:

```sh
git merge with/pixi-js
git merge with/nft-identity
pnpm --filter ./web check
pnpm --filter ./web run test:unit
```

Then the three divergence runs, which are the thing that makes this node worth
having. The first is the ritual; the other two are what a plain
`BASE=main` run cannot tell you, because a merge that silently dropped one
parent's change looks identical to one that carried it:

```sh
PIXI="web/src/lib/placement/render/index.ts"
NFT="web/src/lib/game/identity.ts web/src/lib/placement/stake.ts \
web/src/lib/placement/reserve.ts web/src/lib/placement/acquisition.ts \
web/src/lib/context/game.ts web/src/lib/placement/config.ts \
web/src/lib/offline.ts web/test/lib/embedded/world.test.ts \
web/test/lib/placement/commit-reveal.test.ts web/test/lib/placement/missed-reveal.test.ts \
web/test/lib/placement/acquisition.test.ts web/test/lib/placement/config.test.ts \
web/test/lib/placement/reserve.test.ts \
web/e2e/fixtures/game.ts web/e2e/tests/game.e2e.ts"

check() { BASE="$1" FEATURES=with/all EXT="ts svelte" WATCH="web/src web/test web/e2e" \
  ALLOWED="$2" bash <(git show tooling:check-shared-divergence.sh); }

check main             "$PIXI $NFT"   # the union: sixteen, and nothing else
check with/pixi-js     "$NFT"         # exactly what the identity axis contributes
check with/nft-identity "$PIXI"       # exactly what the renderer axis contributes
```

**EACH RUN TAKES ITS OWN LIST, and passing the union to all three is wrong in a
way the script now says out loud.** `ALLOWED` is a two-sided contract: everything
off it must be identical, and everything ON it must DIFFER. Against
`with/pixi-js`, the renderer selector is identical - that is the whole point,
since this branch inherits it - so listing it there is a claim that is false, and
the run fails with `ALLOWED BUT IDENTICAL`. Measured when the two-sided check
landed: the earlier version of this README prescribed the union for all three and
the second run failed on exactly that entry.

That is the check earning its keep rather than an inconvenience. Green on run two
now means "`with/all` differs from `with/pixi-js` in exactly the identity axis's
fifteen files, ALL of them" - which is the claim this README makes - where
before it only meant "nothing unexpected differs".

Run the `BASE=main` one once more with `ALLOWED=` empty. That is the run that
checks the checker, and on this branch it should name exactly fourteen files and
no others. **Those three numbers in this section said twelve and thirteen until
2026-09-18, and they were the pre-`placement/config.ts` counts**: when the
identity axis went from twelve to thirteen, the table above and the paragraph
under it were updated and the worked commands were not. Nothing failed, because
the script counts and this file only describes - which is the argument for
re-running the three commands and reading their output rather than for trusting
the comment beside them. (That run also means what it says now: `ALLOWED=` used to fall back to
the script's default rather than allowing nothing.) `tooling` is a local orphan
branch adopted verbatim from jolly-roger's and deliberately not pushed;
`README.pixi-js.md` explains why and how to rebuild it.

**What none of it will tell you is a DELETION**, which is the shape that has
already bitten this tree once: a file removed on one side and still imported on
the other leaves nothing to diff. `verify` is what catches that, and on this
node it is the only thing that does.

## e2e

`verify` is deliberately not an e2e gate (too slow to be a gate), so its one
blind spot is a browser. Run it by hand for this node:

```sh
cd web && CI=1 E2E_RPC_PORT=8638 E2E_PORT=4638 pnpm test:e2e
```

**51 of 51, with ONE RETRY, 18.1 minutes at load average 8.0 to 10.0**
(2026-09-11). The retried test is the round test, failing with `Idle` where it
wanted `Revealed` after 120 seconds, which is the exact family the plan's load
finding names; it passed on the retry and the other 50 passed first time.

**Reported as "one retry" rather than "51 passed" deliberately.** The plan's own
note says the retry `CI=1` enables is doing real work and must not be read as
the suite being clean, and this run is also a small correction to it: that note
records the documented failures as being at load 20 and above, and this one is
at 8 to 10.

That is the whole point of running it here. The same 51 tests that click a real
board, miss a reveal, run out of gas and recover a lost round pass against a
game that is BOTH pixi-rendered and token-keyed, which is the only evidence
available that the two axes compose in a browser rather than merely in a type
checker.
````

## Removed from the six newer pages

Each lost its own tree diagram (`TEMPLATE-TREE.md` lists the variants; jolly-roger's three diagrams had drifted apart, `README.indexer.md`'s lacking `with/push-notifications` and `with/messaging`) and its "Cascade ritual" line, quoted here per page with any other sentence removed.

### `README.indexer.md` of jolly-roger `with/indexer` (as of 264b3d2b)

The paragraph "Why from `main`" was reworded in the node (it said template-commit-reveal "is to take it" through `upstream/with/indexer`, which it has since done).

````markdown
```
jolly-roger@main
├─ with/local-signer
│  └─ with/hosted-account
├─ with/embedded-chain
├─ with/indexer          ← here
├─ integration           [with/local-signer, with/embedded-chain]
└─ website
```

**Why from `main`**: indexing is read-only and needs no signer, so an adopter of this node carries no signing layer and no chain in the tab it did not ask for (the service-layers spec, `work/specs/proposed/service-layers.md` on `work`). It is not in `integration`, so it reaches no game by that edge: template-commit-reveal is to take it through a second root of its own, `upstream/with/indexer`, fed from this branch.

**Cascade ritual**: `main` into this node. Below jolly-roger it travels through template-commit-reveal's `upstream/with/indexer`, never through `integration`.
````

### `README.push-notifications.md` of jolly-roger `with/push-notifications` (as of bd6fc15c)

````markdown
```
jolly-roger@main
├─ with/local-signer
│  └─ with/hosted-account
├─ with/embedded-chain
├─ with/indexer
├─ integration                [with/local-signer, with/embedded-chain]
├─ with/push-notifications    [with/indexer, with/local-signer]   ← here
└─ website
```

**Cascade ritual**: `with/indexer`, then `with/local-signer`, into this node. A conflict on `.offshoot-divergences` keeps both stems' sections and this one's; on `impersonate-addresses.json`, the superset.
````

### `README.messaging.md` of jolly-roger `with/messaging` (as of efbe0560)

````markdown
```
jolly-roger@main
├─ with/local-signer
│  └─ with/hosted-account
├─ with/embedded-chain
├─ with/indexer
├─ integration                [with/local-signer, with/embedded-chain]
├─ with/push-notifications    [with/indexer, with/local-signer]
│  └─ with/messaging          ← here
└─ website
```

**Cascade ritual**: `with/push-notifications` into this node. A conflict on `.offshoot-divergences` keeps the stem's sections and this one's; on `impersonate-addresses.json`, the superset.
````

### `README.indexer.md` of template-commit-reveal `with/indexer` (as of 4455e672)

The plan it names is `docs/plans/template-tree-features.md` here (its archive holds F1-2). The ritual's last sentence ("A change to the framework half is made at jolly-roger, never here") stays in the node, in the paragraph about the second root.

````markdown
```
jolly-roger@main ─ jolly-roger@with/indexer          the framework half, game-agnostic
                       │
template-commit-reveal@upstream/with/indexer          a second root, fed from it, carrying nothing of this repo's
template-commit-reveal@main                           fed from jolly-roger@integration
├─ with/pixi-js
├─ with/nft-identity
├─ with/fuzd
├─ with/indexer            [main, upstream/with/indexer]   ← here
├─ with/all                [with/pixi-js, with/nft-identity]          reveal-or-die, bomber-world
└─ with/fuzd-pixi-indexer  [with/fuzd, with/pixi-js, with/indexer]    stratagems and infinite-gambit stem from it
```
````

"How the first half arrives", reworded in the node without the fanout's wiring and the merge order:

````markdown
**How the first half arrives: a second root, `upstream/with/indexer`.** A branch of this repo has either in-repo stems or one cross-repo `stemBranch`, never both (offshoot-fanout refuses the combination), and `main` is fed from jolly-roger's `integration`. A jolly-roger layer beside `integration` would otherwise reach this repo only by entering `integration`, and so every game and template-zk-game, including the fast games that do not index (they would carry etherfold's install, its CLI and libSQL). Instead `upstream/with/indexer` is a root of this repo fed from jolly-roger `with/indexer` (`{"stemBranch": "with/indexer"}` on the `offshoot` branch), holding jolly-roger's branch exactly, and `with/indexer` merges `main` then `upstream/with/indexer`. Any later jolly-roger layer a game wants comes the same way (`upstream/with/messaging`). Decided in the tree's plan (jolly-roger `work`, `docs/plans/template-tree-features.md`, F1-2), replacing stratagems' step X decision (PX6 and PX7) that the indexer was "not jolly-roger": that was right while a jolly-roger layer could reach the games only through `integration`.

**Cascade ritual**: jolly-roger `with/indexer` into `upstream/with/indexer` (its tree stays jolly-roger's: nothing of this repo's is committed there), then `main` and `upstream/with/indexer` into this node, then this node into `with/fuzd-pixi-indexer` beside `with/fuzd` and `with/pixi-js`. A change to the framework half is made at jolly-roger, never here.
````

### `README.fuzd-pixi-indexer.md` of template-commit-reveal `with/fuzd-pixi-indexer` (as of bcd1e92b)

Quoted whole (17 lines). Stale: "its diff against the union of its parents is empty, but for `web/package.json` and `pnpm-lock.yaml`" (its section in `.offshoot-divergences` lists six files, `web/src/lib/placement/context.ts` among them), and it pointed at `README.all.md`, which that branch does not carry.

````markdown
# `with/fuzd-pixi-indexer`

`with/fuzd`, `with/pixi-js` and `with/indexer`, merged: the node for a game that wants fuzd's automatic reveal, the pixi host AND its state from its own etherfold processor. stratagems is that game. It replaced `with/fuzd-pixi` (`with/fuzd` and `with/pixi-js`), which stratagems alone stemmed from, when stratagems' indexer hosting moved into the template tree (its step X1, PX6 of its plan).

```
template-commit-reveal@main
├─ with/pixi-js
├─ with/nft-identity
├─ with/fuzd
├─ with/indexer
├─ with/all                [with/pixi-js, with/nft-identity]          reveal-or-die, bomber-world
└─ with/fuzd-pixi-indexer  [with/fuzd, with/pixi-js, with/indexer]    ← here; stratagems stems from it
```

**It carries no code of its own**, the rule `README.all.md` gives an integration node: its diff against the union of its parents is empty, but for `web/package.json` (every parent's dependency lines) and `pnpm-lock.yaml` (regenerated by `pnpm install`). So this file is the node's one addition. Its history starts from `with/fuzd-pixi`'s, which is exactly `with/fuzd` merged with `with/pixi-js`.

**Cascade ritual**: `main` into `with/fuzd`, `with/pixi-js` and `with/indexer` first, then all three into this node, in any order; a conflict here should only ever be the lockfile, resolved by taking either side and running `pnpm install`.
````

### `README.nft-identity-fuzd.md` of template-commit-reveal `with/nft-identity-fuzd` (as of 9550f8f3)

````markdown
```
template-commit-reveal@main
├─ with/pixi-js
├─ with/nft-identity
├─ with/fuzd
├─ with/indexer
├─ with/all                [with/pixi-js, with/nft-identity]          reveal-or-die, bomber-world
├─ with/fuzd-pixi-indexer  [with/fuzd, with/pixi-js, with/indexer]    stratagems
└─ with/nft-identity-fuzd  [with/nft-identity, with/fuzd]             ← here; Voxlings stems from it
```

## Conflicts

**The merge had no textual conflict.** `web/src/lib/placement/context.ts`, the one file both parents edit, merged cleanly: `with/nft-identity` changes how the provider looks up who plays, `with/fuzd` adds the scheduler beside it.
````

The two semantic conflicts stay in the node, under "Where the two meet", less this sentence of the second:

````markdown
This one is identity-agnostic (it holds on `with/fuzd` too), so it is a candidate to move up into `with/fuzd`, after which it leaves this list.

Everything else follows a parent unchanged:

| file | taken from | why |
| --- | --- | --- |
| `web/src/lib/placement/context.ts` | both, merged | identity lookup from one, scheduler from the other |
| `web/e2e/fixtures/fuzd-game.ts` | `with/fuzd` | it polls `reserve !== '0'`, which `with/nft-identity`'s `reserve.ts` reports as `1` once an avatar is in custody |
| `.offshoot-omissions` | `with/fuzd` | the faucet suite stays omitted for its account budget |
| `pnpm-lock.yaml`, `web/package.json`, `package.json` | `with/fuzd` | `with/nft-identity` adds no dependency; `lan.pnpmDepsHash` recomputed and equal to `with/fuzd`'s |

## Cascade ritual

`main` into `with/nft-identity` and `with/fuzd` first, then both into this node, in either order. A conflict here should be the lockfile (take either side, run `pnpm install`, recompute `lan.pnpmDepsHash`) or the fuzd e2e lines above. Then:

```sh
pnpm install && pnpm --filter ./web check && pnpm --filter ./web run test:unit
pnpm contracts:test && node scripts/check-dangling-imports.mjs
nix build git+file://$PWD#lan
```

The fuzd suite, which is what proves a commit is scheduled in clear on the local chain and revealed with the page closed, is not in `verify`. Run it by hand on a port slot of its own:
````

The fuzd suite's command stays in the node.
