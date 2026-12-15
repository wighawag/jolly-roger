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
| WV4 | reveal-or-die, then bomber-world; stratagems; infinite-gambit | merge; LAN hash at the three leaves |

Each node: its `verify` (with `OFFSHOOT_STEM_REFS` on the stems' preview heads) and its offline e2e (`pnpm test:e2e offline`, or the node's offline specs), in port slots. conquest takes the update by its own cascade (conquest AGENTS.md "Taking an update from the stem"), told when TCR `with/all-services` is pushed.

## What the offline world needed (WV1, found by the tests)

1. **The restore probe wrote an unfunded genesis.** On an empty store 0.11 writes block 0 at construction, and a reload restores exactly the saved state (genesis options apply to a new chain only). `openOfflineWorld`'s probe opened the database first, without the world's `initialBalances`, so every first boot's deploy failed for want of gas (the three `openOfflineWorld` unit tests went red on the bare bump). The probe now opens with the world's balances.
2. **A world saved before 0.10 would not boot**: its dump names no fork, webevm reads it as Cancun and refuses it on Osaka, the new default.
3. **A saved chain webevm refuses** ("refusing to load the saved chain") failed every boot, for good.
4. **A chain that never mined a block kept its first genesis** (found by the review): a first boot whose deploy failed left block 0 behind, and a fix to the balances never took effect in that browser. Such a chain (coherent, head 0) is now forgotten before the world's node opens it.

Confirmed unchanged: two tabs cannot open one world (jolly-roger's tab claim, a Web Lock, `embedded/claim.ts`); nothing reads webevm's IndexedDB record directly. Comments that described the whole-dump save were updated (`STATE_HISTORY_BLOCKS`' sizing, the probe, the save barrier in `claim.ts` and `offline-node.ts`); `web/src/lib/indexer/host.ts` still says "webevm saves its dump after every mined block and awaits the save", left as it is because it lives at jolly-roger `main` (a cascade over every node for one comment whose conclusion still holds).

## Decisions (asked at WV1's push)

1. **Every chain in the tab runs Cancun** (`EMBEDDED_HARDFORK` in `embedded/node.ts`): returning players' worlds restore, and it is what every contract targets. Rejected: Osaka with saved worlds discarded (every returning player loses their world on the upgrade), or Osaka with a retry on Cancun (two forks among players, for no gain).
2. **A refused chain starts a fresh world on a new id**, as an incoherent restore does; the refused database is orphaned, never cleared. Rejected: failing the boot (the player is stuck until they clear site data), or keeping the chain as of its last compaction (webevm's recipe; the deployment records would then be ahead of the chain, the incoherent case anyway).
3. **Out of scope**: conquest (a consumer, see above); conquest-spike-4 (a spike, no `fanout.config.json`); rocketh-playground (pins `webevm` 0.9.1 itself, built on template-svelte-shadcn, not on the embedded chain); digital-pet (no stem); voxlings.

## Progress log

- 2026-12-15 WV1 built on previews: `tf-WV1/with/embedded-chain` (the change 7307f055, the review's fixes 1dcff940 and b112e750), merged into `tf-WV1/integration`, `tf-WV1/with/services`, `tf-WV1/demo`. Reviewed (verdict clean, P2 findings fixed). Each verify green, tree check green, offline e2e green (the e2e now reloads and finds its greeting on the restored chain). `with/services`' lockfile also re-resolves `@standard-community/standard-json`'s optional `zod` peer from 3 to 4, which pnpm does for the bumped manifest alone (checked on a clean `origin/with/services`).
- 2026-12-15 WV3 built on previews (while WV1's push was asked): template-zk-game `tf-WV3/main` (5a3e9432, merging jolly-roger `tf-WV1/integration`; the offline world's files are omitted there, resolved by `apply-omissions`), duel-in-the-dark `tf-WV3/main` (85a1a036, then the LAN hash 86d00a2e, `nix build` of `#lan.pnpmDeps` green). Both verifies and tree checks green. Neither has an offline world, so no offline e2e.
