# Plan: the tree on webevm 0.11 (WV)

Written 2026-12-15 by the session template-tree/webevm-0.11, spawned by conquest/spike-8 on the human's "Start the cascade" (in reply to h_9Fso8jkc). Keep this file SHORT. The policy is `docs/plans/README.md` (worktrees, preview branches, gates, pushes, review, cascade rules, port slots); this plan names only what is its own.

**Not a relay**: one session runs it; every push is asked with `human_ask`, exact refs `old..new` (the relay rule is not granted). Preview prefix `tf-WV*` (reserved in README.md); the plan itself is updated on `tf-WV0/work`.

## Why

webevm 0.11.0 (npm `latest`, 2026-12-15) saves a chain as a log of blocks over a base dump (webevm ADR 0019) instead of the whole dump after every block. Spike 8 measured the old save as the offline world's bottleneck: about 2.2 ms per MB of dump per transaction on desktop, 13 ms per MB at 6x throttling, growing every cycle (conquest-bootstrap-spikes `origin/spike/embedded-table:spikes/8-embedded-table/FINDINGS.md`). 0.11 also brings Solidity `console.log` and fixes reads leaking into the next transaction on the default engine. The tree is on `^0.9.1`, so it also takes 0.10's changes (default fork Osaka, a dump without a fork read as Cancun).

## The tree measured (2026-12-15, origin heads)

- `webevm` `^0.9.1` (lock 0.9.1, revm-wasm 0.3.1) at jolly-roger `with/embedded-chain`, `integration`, `with/services`, `demo`; all ten TCR nodes; template-zk-game; reveal-or-die, bomber-world, stratagems, infinite-gambit, duel-in-the-dark; conquest (consumer). Nothing in the tree uses `@webevm/devnode` or the revm engine.
- jolly-roger's branches are in sync (every stem an ancestor of its child).
- Every node's contracts target Cancun or older (solc 0.8.28 default, TCR's line `london`, stratagems 0.8.24).
- TCR's main checkout and reveal-or-die's carry an uncommitted one-line `pnpm-lock.yaml` change (`@eip-1193/over-port` 0.2.0 to 0.2.1), not this plan's.

## Steps

| step | nodes | what |
|---|---|---|
| WV1 | jolly-roger `with/embedded-chain` (home), then `integration`, `with/services`, `demo` | the bump and what the offline world needs (below), with tests |
| WV2 | TCR, its ten nodes top down | merge `integration`'s preview into `main`, then down; check TCR's own offline code (`offline.ts`, the simulation sandbox) |
| WV3 | template-zk-game, then duel-in-the-dark | merge; duel's LAN hash |
| WV4 | reveal-or-die, then bomber-world; stratagems; infinite-gambit; voxlings | merge; LAN hash at the three LAN leaves |
| WV5 | rocketh-playground | its own use of webevm (a Worker node with IndexedDB persistence), a hand change, not a merge; shipped by its own AGENTS.md |

Each node: its `verify` (with `OFFSHOOT_STEM_REFS` on the stems' preview heads) and its offline e2e (`pnpm test:e2e offline`, or the node's offline specs), in port slots. conquest takes the update by its own cascade (conquest AGENTS.md "Taking an update from the stem"), told when TCR `with/all-services` is pushed.

## What the offline world needed (WV1, found by the tests)

1. **The restore probe wrote an unfunded genesis.** On an empty store 0.11 writes block 0 at construction, and a reload restores exactly the saved state (genesis options apply to a new chain only). `openOfflineWorld`'s probe opened the database first, without the world's `initialBalances`, so every first boot's deploy failed for want of gas (the three `openOfflineWorld` unit tests went red on the bare bump). The probe now opens with the world's balances.
2. **A world saved before 0.10 would not boot**: its dump names no fork, webevm reads it as Cancun and refuses it on Osaka, the new default. Not kept (decision 1); the fork is now pinned (`EMBEDDED_HARDFORK = 'osaka'`), so it moves only when that line does.
3. **A saved chain webevm refuses** ("refusing to load the saved chain", or another fork) failed every boot with webevm's raw message. It now fails with an `UnrestorableWorldError` saying so to the player, marked `unrestorable` on the boot's status, and the page's existing way out (start a fresh chain, confirmed) orphans it (decision 2).
4. **A chain that never mined a block kept its first genesis** (found by the review): a first boot whose deploy failed left block 0 behind, and a fix to the balances never took effect in that browser. Such a chain (coherent, head 0) is now forgotten before the world's node opens it.

Confirmed unchanged: two tabs cannot open one world (jolly-roger's tab claim, a Web Lock, `embedded/claim.ts`); nothing reads webevm's IndexedDB record directly. Comments that described the whole-dump save were updated (`STATE_HISTORY_BLOCKS`' sizing, the probe, the save barrier in `claim.ts` and `offline-node.ts`); `web/src/lib/indexer/host.ts` still says "webevm saves its dump after every mined block and awaits the save", left as it is because it lives at jolly-roger `main` (a cascade over every node for one comment whose conclusion still holds).

## Decisions

By the human's answer to h_kVlASZzg (2026-12-15): "We should not care of current save but we should support such future breakage. We could simply orphan like you said ambit probably tell the user first. Else I think we should update rocket-playground and voxlings".

1. **Saved worlds are not kept across this upgrade.** The tab's chains run Osaka, pinned (`EMBEDDED_HARDFORK`), not left to webevm's default.
2. **A world that cannot be loaded is told to the player first**, then orphaned on their word (the page's "Start a fresh chain"; TCR's "Leave this table"), never replaced silently and never deleted.
3. **Scope**: the tree, plus rocketh-playground and voxlings. Out: conquest (a consumer, see above), conquest-spike-4 (a spike, no `fanout.config.json`), digital-pet (no stem).
4. The uncommitted lockfile lines in TCR's and reveal-or-die's main checkouts are left alone (asked as D, not objected to): the work happens in worktrees only.

Not handled, by the review: a future webevm that silently stopped reading an old store (showing an empty chain instead of refusing) would trip the incoherent-restore check and mint a new id without telling the player; webevm promises to refuse instead.

## Progress log

- 2026-12-15 WV1 built on previews: `tf-WV1/with/embedded-chain` (the change 7307f055, the review's fixes 1dcff940 and b112e750, the human's decisions 8c934c26 and its review c7317bd5), merged into `tf-WV1/integration`, `tf-WV1/with/services`, `tf-WV1/demo`. Reviewed (verdict clean, P2 findings fixed). Each verify green, tree check green, offline e2e green (the e2e now reloads and finds its greeting on the restored chain). `with/services`' lockfile also re-resolves `@standard-community/standard-json`'s optional `zod` peer from 3 to 4, which pnpm does for the bumped manifest alone (checked on a clean `origin/with/services`).
- 2026-12-15 WV3 built on previews (while WV1's push was asked): template-zk-game `tf-WV3/main` (5a3e9432, merging jolly-roger `tf-WV1/integration`; the offline world's files are omitted there, resolved by `apply-omissions`), duel-in-the-dark `tf-WV3/main` (85a1a036, then the LAN hash 86d00a2e, `nix build` of `#lan.pnpmDeps` green). Both verifies and tree checks green. Neither has an offline world, so no offline e2e.
- 2026-12-15 Decisions answered (h_kVlASZzg); WV1 reworked (8c934c26, c7317bd5: Osaka pinned, the player told), reviewed, merged down again; WV3 re-merged (template-zk-game 745deaf1, duel-in-the-dark 96947828, lockfile unchanged so the LAN hash 86d00a2e stands). Every verify, tree check and offline e2e green again; the e2e now damages a saved chain in the browser and checks the page says so and starts a fresh chain only when asked.
- 2026-12-15 The unrestorable message names no button (734892fa), each app words its own way out. WV2: TCR's ten nodes built (`tf-WV2/*`; TCR's own d59ec9be: an unrestorable world offers only "Leave this table"); WV4: reveal-or-die, bomber-world, stratagems, infinite-gambit, voxlings (`tf-WV4/main`), LAN hashes recomputed at bomber-world, stratagems, infinite-gambit (each `nix build` green). Every verify and tree check green; every offline e2e green except voxlings', which cannot run at all on its `origin/main` (`web/e2e/fixtures/contracts-page.ts` declares `fillWrite` twice, left by its merge of 2026-12-13, 5a2bdf32), not this plan's to fix. Reviewed: TCR's change clean; every preview a fast-forward carrying only the bump, the jolly-roger offline files, TCR's exits and the LAN hashes, with no list changed and no conflict marker (checked mechanically). One quirk met: stratagems' merge conflicted on `web/package.json`, and `apply-omissions`' import check failed on the generated `#lib/manifest.json` until a vite run made it (pre-existing, `with/pixi-js`'s sprite pipeline).
- 2026-12-15 WV5 built: rocketh-playground `tf-WV5/main` (ca9d338, 3d8c61e): Reset on the log adapter (`clear()` then create), the fork pinned (`EVM_HARDFORK`, Osaka), a saved chain that cannot be loaded said in the header and the transcript with "Start a fresh chain" (`session.startFresh()`, files kept), a shared link waiting through it. Reviewed (clean, P2 findings fixed); `pnpm verify` green (budgets included). How it lands asked (h_Jmppx5mG).
- 2026-12-15 Pushed on the human's "go" (h_Frj1Jb29): jolly-roger with/embedded-chain 734892fa, integration 621133c8, with/services 471a57ef, demo 9f8e2a91, work 7e26be52; TCR main c9584f0fb, upstream/with/services 4ea168661, with/pixi-js cc3750e19, with/nft-identity d1fae3356, with/fuzd 68c684409, with/all f8e13326d, with/nft-identity-fuzd d27c994af, with/fuzd-pixi 221383e1c, with/services c8c5cefd5, with/all-services 7c93c37c2; template-zk-game 767bfb42, duel-in-the-dark 1a635d8c, reveal-or-die 533b1433, bomber-world cdbb982f, stratagems a7bf8ce57, infinite-gambit e9311ff3, voxlings 476a7e4f; rocketh-playground main 3d8c61e (h_Jmppx5mG). conquest told (it takes TCR with/all-services by its own cascade). Previews removed. voxlings: the fillWrite duplicate fixed (f75577a4), which let its e2e run and showed its own world opener failing on 0.11 (it never adopted `openOfflineWorld`): fixed the same way (6e6b5511); e2e 78 passed, `overlays.e2e` "the back gesture" failing on the old origin too; push asked (h_dJRQtVoW), pushed on the human's "go": voxlings main 476a7e4f..6e6b5511. Done. Next: `embedded-chain-fast-path.md`.
