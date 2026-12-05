---
title: The loot e2e ("A body") fails 40 to 60% of repeats; its copies share one cell and one body owner, and the body's commit races the end of the commit phase
slug: the-loot-e2e-is-flaky
spec: none (test hygiene); the suite came with stake-in-the-avatar and bodies-appear-after-death
blockedBy: []
home: reveal-or-die (the test is this repo's own, web/e2e/tests/loot.e2e.ts; bomber-world inherits it byte-identical and takes the fix by cascade)
---

# The loot e2e is flaky

Recorded 2026-12-02 at the maintainer's request ("record the loot flake"), during the K5 cascade. Recorded, not fixed at the time: nothing below had been changed in the test. Fixed 2026-12-05: see "Done" at the end, which also says where the reading below was incomplete.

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

## Done, 2026-12-05 (fix/loot-flake, promoted and built at the human's word, 2026-12-04: "Promote and build")

Test-only, as the task asked: `web/e2e/tests/loot.e2e.ts` on reveal-or-die `main` (e6ecefb1, 042a33db and a comment-only 10a6ed45, over dc65ff44), and bomber-world by merging them (merges 6f626edd, f9db55d4, 4899ba5c over 4b39f5c8; its copy was byte-identical and stays so). No product code changed.

- **A place of its own per copy (cause 1).** The body's cell is no longer hard-coded. Every copy that can be on the chain at once (each repeat, each retry) has a lane, and takes only its lane's cells among the centre zone's floor cells one turn's walk from the exit (42 of them at `numMoves` 10, farthest from the origin first, where the other suites enter), and of those the first where nothing stands or lies (`getAvatarsInZone`), so a leftover body is stepped around rather than collected. Its own avatar enters on a floor neighbour, and the walk out is computed (breadth first over `isObstacle`). The body has an owner of its own: a fresh key funded with `hardhat_setBalance`, which also keeps two copies off one nonce.
- **The body's commit with time left (cause 2).** It now waits to SEE the clock turn from reveal to commit, so it is sent at the start of a 30 s phase. Every transaction the test sends to the node asserts `receipt.status === 'success'`, so a mined revert fails where it happened.
- **The app's own commit in `playTurn`** (the reading's "worth checking while there") was left as it is: in the 60 copies measured with the fix, no turn commit of the app reverted `InRevealPhase`; every one the node log shows reverting ran out of gas, which is the third cause below.
- **Known limits, left as they are:** only the BODY cells are split into lanes, so a copy whose turn is lost (the third cause) can leave its own avatar to die on its entry cell, which may be another lane's body cell, and fail that copy too (a cascade after a failure, never a first cause). And lanes are reserved for retries that may never run, so with CI's `retries: 2` a `--repeat-each` of 15 or more asks for more lanes than the 42 cells and the extra copies fail at once with "no free cell"; local runs (no retries) and CI's plain run (3 lanes) are far from it.
- **Rejected on the way: a zone per copy.** The first version gave each copy its own walled zone (all zones share one layout). reveal-or-die took it, but bomber-world lets an avatar enter only in the centre zone (its `web/src/lib/world/spawn.ts`, a client rule), so every copy failed there. Hence lanes of cells inside the centre zone.

## Where the reading was incomplete: a third cause, not the test's

Causes 1 and 2 hold. Cause 2 was reproduced on the unmodified main (dc65ff44): 1 of 10 failed with the body's `commit` reverting `InRevealPhase`, exactly as read; 4 of 4 had passed in a first, shorter run.

The reading missed a THIRD cause, in the product: the app sends every write with exactly its gas estimate, so when two players' transactions land in one block and the first changes storage the second touches, the second can run out of gas. Traced on the node (`debug_traceTransaction` and `debug_traceCall` on the parent state): one copy's avatar PURCHASE reverted that way at reveal-or-die, and at bomber-world the two failures below are copies whose own turn COMMITS reverted that way, so a planned step and collect, then a planned walk out, never happened. By the human's choice of 2026-12-05 ("Record as its own task, keep this test-only") it is NOT fixed here: it is jolly-roger `work`: `work/tasks/backlog/writes-are-sent-with-no-gas-margin.md`, whose home is where the app's wallet client is built, with the evidence.

## Measured (local hardhat node, port slots 2 and 3, `pnpm test:e2e e2e/tests/loot.e2e.ts --repeat-each N`, default 2 workers)

| run | result |
| --- | --- |
| reveal-or-die main dc65ff44 (before), N=4 | 4 passed |
| reveal-or-die main dc65ff44 (before), N=10 | 9 passed, 1 failed: the body's `commit` reverts `InRevealPhase` (cause 2) |
| reveal-or-die, a zone per copy (first version), N=20 | 19 passed, 1 failed: the copy's own avatar purchase out of gas (third cause) |
| bomber-world, a zone per copy, N=20 | 20 failed: entering outside the centre zone is refused (spawn.ts) |
| **reveal-or-die, lanes in the centre zone, N=20** | **20 passed** (1.0 h) |
| **bomber-world (main 4b39f5c8 + the merge), N=20** | **18 passed, 2 failed, both the third cause** (the copies' commits reverted out of gas, 7 reverts in the node log, all theirs) |

So the acceptance's "green at bomber-world" waits on the gas-margin task; none of the 40 copies failed from cause 1 or cause 2.

The full e2e suite still passes at both, with the change: reveal-or-die 76 passed, 2 skipped (11.3 min); bomber-world 79 passed, 2 skipped (13.6 min).
