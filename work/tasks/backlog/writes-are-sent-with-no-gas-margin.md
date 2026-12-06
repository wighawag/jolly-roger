---
title: The app sends its writes with exactly the estimated gas, so two players whose transactions share a block can revert the second one out of gas
type: task
status: backlog
created: 2026-12-05
from: reveal-or-die's loot e2e flake (reveal-or-die's `work` branch, now `repos/reveal-or-die/work/tasks/done/the-loot-e2e-is-flaky.md` on this branch), the third cause found while fixing it; recorded as its own task by the human's choice of 2026-12-05 ("Record as its own task, keep this test-only")
home: jolly-roger (where the app's wallet client is built); every descendant takes it by cascade
---

# The app's writes carry no gas margin

## Why

Every write the app sends gets its gas limit from viem's own estimate (`eth_estimateGas` against the latest state), with nothing added. The burner wallet (`@etherkit/burner-wallet` 0.2.4, through `eip-1193-accounts-wrapper` 0.3.0) requires the caller to name `gas`, and the estimate is what it is given. An estimate is exact for the state it ran against, so when another transaction that touches the same storage is mined before ours in the same block, ours can need more than its limit and revert out of gas.

Measured on the loot e2e (`web/e2e/tests/loot.e2e.ts`) at reveal-or-die and bomber-world, local hardhat node (`mining.interval: 1000`), 2026-12-04/05, two copies at once; each bullet names its build:

- **A purchase reverted.** Two browsers' `AvatarsSale.purchase` landed in block 0x1d9. The second (tx `0xa0181511...`, from the burner `0x53bf543e...`) was sent with gas 338457, its estimate. Traced with `debug_traceTransaction`, it failed with `OutOfGas` on an SSTORE in the Game (through the Avatars call, depth 6). Traced again with `debug_traceCall` on the block's parent state it succeeds with 326346: the first purchase had set an Avatars slot (`0x57b7c863...`) that ours then changed again, 22100 gas instead of 2200, and the extra pushed the inner call over its 63/64 share. The player sees "The transaction was rejected by the contract."
- **Commits revert the same way.** `GameCommit.commit`, two in one block, the second reverting with "Transaction reverted without a reason" with 72690 of 73953 gas used. At reveal-or-die: 3 in a 4-repeat run of the unmodified main, 4 in a 20-repeat run with the fix's first version (a zone per copy, the run where the purchase above reverted), 5 in a 20-repeat run with its final version (a cell per lane, all 20 green); most are idle avatars' empty turns, which the app absorbs (the turn is missed, not the test). At bomber-world (main 4b39f5c8 with the loot fix's final version merged), whose commit costs more and varies more (74355 to 84861 gas limits): 7 in a 20-repeat run, all of them the commits of the two copies that failed, which planned a turn (step onto the body and collect; walk out by the exit), saw it not happen and timed out. So there it is not absorbed: a real player's planned turn is silently lost.

This is not a test artefact: any two players whose transactions share a block (the norm at the start of a commit phase, when everybody commits) can hit it. Not checked: whether a game's reveal is exposed too (reveal-or-die names a fixed `REVEAL_GAS` in `contracts/js/gas.ts`, which may or may not reach the reveal's send).

## What (not decided)

- Add a margin to the estimate in ONE place, where the app's wallet client is built (jolly-roger `web/src/lib/context/core.ts`, the `createWalletClient` the executors wrap, or `web/src/lib/core/connection/remote.ts`), rather than per call site: the call sites span three levels of the tree (jolly-roger core, template-commit-reveal `game/acquire` and `game/core/commit-reveal/send.ts`, each game's own `writeContract` calls).
- Decide the margin (a percentage, a floor, or both) and whether a call that already names `gas` (the reveal's fixed `REVEAL_GAS` in a game) is left alone.
- Check that a margin does not break the balance checks that price a transaction from its gas (`core/transaction/balance-check-store.ts`), nor the credits a top-up buys.

## Acceptance

- A test at jolly-roger that sends two writes touching the same storage into one block (automine off, or a block interval) and shows the second reverting without the margin and succeeding with it.
- `loot.e2e.ts --repeat-each 20` at two workers green at reveal-or-die AND bomber-world with no purchase or commit reverted out of gas in the node log, after the cascade (bomber-world is the sharper measure: 18 of 20 before).
- Full e2e green on jolly-roger `main` and every descendant after the cascade.
