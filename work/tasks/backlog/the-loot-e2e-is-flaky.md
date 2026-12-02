---
title: The loot e2e ("A body") fails 40 to 60% of repeats; its copies share one cell and one body owner, and the body's commit races the end of the commit phase
slug: the-loot-e2e-is-flaky
spec: none (test hygiene); the suite came with stake-in-the-avatar and bodies-appear-after-death
blockedBy: []
home: reveal-or-die (the test is this repo's own, web/e2e/tests/loot.e2e.ts; bomber-world inherits it byte-identical and takes the fix by cascade)
---

# The loot e2e is flaky

Recorded 2026-12-02 at the maintainer's request ("record the loot flake"), during the K5 cascade. Recorded, not fixed: nothing below has been changed in the test.

## The evidence

Measured 2026-12-01/02 by the K5e worker (template-tree-features/k5e), port slot 0, `loot.e2e.ts` run on its own with `--repeat-each 10`:

- reveal-or-die origin/main `0b951328` (SvelteKit 2): **6 of 10 failed**.
- K5e's preview (SvelteKit 3), now reveal-or-die main `81180222`: **4 of 10 failed**.
- It also failed once in full suite runs at reveal-or-die and at bomber-world under load, and passes alone most of the time.

So it predates K5 and is not caused by the SvelteKit 3 move. Logs, while `/tmp` keeps them: `/tmp/k5e-e2e-loot-origin.log`, `/tmp/k5e-e2e-loot-k5e.log` (the runner was `/tmp/k5e-loot.sh`).

What the 10 failures were, read from those logs (line numbers are those of each run's own copy of the test; origin's is the older file, so its lines are about 15 higher):

| failure | where | count | duration |
| --- | --- | --- | --- |
| the body's `commit` reverts `InRevealPhase` | K5e, the owner's commit | 2 | 28 s |
| the body's `reveal` reverts `NothingToReveal()` | origin, the owner's reveal | 1 | 32 s |
| `getClaim(ours, body)` is 0 after collecting | both, `expect(...getClaim...).toBeGreaterThan(0)` | 2 | minutes |
| `getCarried(ours)` is 3 stakes, expected 1 | origin, after taking the share | 1 | minutes |
| `CarriedPaid` pays 2 stakes, expected `[stake]` ("taking the avatar out should pay what it collected") | both | 3 | minutes |
| the avatar stays at `{x: 0, y: 2}` after the exit turn | origin, `position` `toBeUndefined()` | 1 | minutes |

## Why, as far as reading says (two causes, not one)

**1. Copies of the test share one place in the world.** This is most of the failures. The test hard-codes the cells (`OURS = (0,1)`, `BODY = (0,2)`) and the body's owner (`BODY_OWNER`, one fixed node account), and every copy runs against the same chain. `--repeat-each 10` does NOT run it alone: `playwright.config.ts` uses `workers: 2` locally, so two copies are always in flight at once, each entering its body on `(0,2)` and its avatar beside it. The collect button calls `game.planning.collect($bodiesHere)`, which collects whatever bodies are on the cell, so a copy collects the other copy's body as well as, or instead of, its own. That is exactly what the numbers say: a carried total of 3 stakes, a payout of 2 stakes, and a claim of 0 on the copy's own body. A repeat that fails also leaves its body lying on `(0,2)` for the next one (the chain is reused), so the collisions compound within a run. Our own account is NOT shared (the burner draws a fresh mnemonic per context, `fixtures/test.ts` `walletAccountIndex`), so it is the cells, not the account. The exit failure is very probably the same collision; it was not traced.

**2. The body's commit races the end of the commit phase.** This is the 28 to 32 s failures, and the one that can hit a single copy in a full run. The test polls `getCycleNumber` until it reads the commit phase, then sends the owner's `commit` with no margin. The reading comes from the latest block, the local node mines a block every second (`contracts/hardhat.config.ts`, `mining.interval: 1000`), and the commit phase is 30 s (reveal 10 s), so when the poll lands in the last second or two of the phase the commit is mined in a block that is already in the reveal phase. The two error names are the same race seen from two sides: either the revert surfaces at send (K5e: `commit` reverts `InRevealPhase`), or the transaction is mined and fails (the e2e node runs `--network local`, which sets `throwOnTransactionFailures: false`) and the test, which never checks `receipt.status`, carries on, so the following `reveal` finds no commitment (origin: `NothingToReveal()`). The second copy running at the same time makes the window wider by loading the node.

The app's own commit in `playTurn` waits for a submission step, not for time left in the phase, so it has the same shape of race; it has not been seen to fail and is worth checking while there.

## Reproduce

From the repo root, on a free port slot (check `ss -ltn` first; 8545/8546 belong to another project):

```sh
cd web
pnpm test:e2e e2e/tests/loot.e2e.ts --repeat-each 10            # two copies at a time: both causes
pnpm test:e2e e2e/tests/loot.e2e.ts --repeat-each 10 --workers 1 # one copy at a time: cause 2, and leftovers of cause 1
```

Each repeat takes 5 to 7 minutes (about nine cycles of 30 + 10 s), so 10 repeats at 2 workers is about 25 to 30 minutes. The second line has not been measured; it is the cheapest way to separate the two causes before fixing.

## What a fix probably looks like (not decided)

- Give each copy its own place: derive the cells from `testInfo.repeatEachIndex` / `workerIndex` (or a free spot found on chain), and its own body owner (a fresh key funded with `hardhat_setBalance`), so nothing a copy collects or reads can belong to another.
- Commit the body only with time left: wait for the START of a commit phase (see it go from reveal to commit) or for a phase with at least a few seconds remaining, and assert `receipt.status === 'success'` on every node transaction the test sends, so a mined revert fails where it happened rather than one step later.
- Do NOT fix it with `--workers 1` or `test.describe.configure({mode: 'serial'})` alone: that hides cause 1 for repeats and leaves the leftover body problem and cause 2.

## Acceptance

- `pnpm test:e2e e2e/tests/loot.e2e.ts --repeat-each 20` is green at the default worker count, at reveal-or-die and at bomber-world (after the cascade).
- The full e2e suite still passes at both.
- No product code changes unless the reading above turns out wrong; if it does, say which claim was wrong in this file.
