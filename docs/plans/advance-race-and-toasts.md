# Plan: one page of a table advances the cycle, and an app says which failures it is told of and where (AR)

Written 2026-12-22 by the session jolly-roger/advance-race-and-toasts, spawned by conquest/build-spec/the-table-after-the-fifth-playtest/212. The policy is `docs/plans/README.md`; this file names only what is its own.

**One session, not a relay.** Preview prefix `tf-AR*` (reserved in README.md). **Pushes**: fast-forwards of the node branches of jolly-roger and template-commit-reveal, after a clean review, on the human's word relayed to this session; `demo` and `website` publish, so they are not in it.

## Why

At a network table with `auto: 'eagerly'` every page polls each second and sends `advanceCycle` once everyone has acted. Two were mined in one block in conquest's e2e (2026-12-22): the second reverted with `StillWaitingToCommit(0, 2)`, and its player got a red toast that stays until closed, bottom right, over the game's END TURN button (conquest `work/notes/observations/upstream-template-commit-reveal-every-page-advances-the-cycle-and-the-loser-is-told-it-failed.md`). A watcher's page with no account was shown the connection flow for the same reason (`a-watchers-page-raises-the-connection-flow.md`).

## Decisions

1. **The order is a suggestion of the client's, and the contract stays as it is.** A second advance still reverts: `advanceCycle` takes no argument, so it cannot tell "already done" from "not permitted yet". No redeployment.
2. **A member's place** is its index in the contract's roster rotated by the cycle number, so the gas is shared. The first sends at once; each next place waits one block and two polls (3 s with one-second blocks, 14 s with twelve), at most two places and 30 s. After the wait, and before the first's send too, the cycle is read again and nothing is sent if it moved. The block time is the one `chain-time.ts` measured, or the chain's declared one until then. Rejected: a timer per page (the poll asks again, tally and seat included, so a page that slept sends nothing late), and rotating by phase as well (with two members one would always pay for the same phase).
3. **Who waits**: only the pages of a table of the app's own world (`ownWorld`). A world of one page (the chain in the tab, a hotseat) plays every seat, and a world with no table has no list of members to read: both send at once, as before. An ONLINE table on a Manual clock ("At the players' pace") is several pages, so it is ordered too: its first member still sends with no delay.
4. **A page with no key, or whose player holds no seat, sends nothing by itself**, and the advance no longer calls `ensureConnected`. A hand press (`cycleAdvance.advance()`) is sent as before from a page that has a key; a button for it connects first.
5. **A benign failure is declared by the sender, in the operation's metadata** (`failureIsBenign`, type `OperationDeclaration`): metadata is what the app says a transaction means, and it is stored, so the rule holds after a reload. Rejected: a list of function names in the toast connector. The operation stays in the list of transactions.
6. **`TOASTS` of `#app-specific`**, optional, an object (`{position}`) as `MESSAGING_LAUNCHER` is, so the seam conquest asks for beside it (which toasts are shown at all, its `upstream-jolly-roger-a-toast-for-every-operation.md`) has a place. Not built here.

## Steps

| step | home | what | done when |
|---|---|---|---|
| AR1 | jolly-roger `main` | `failureIsBenign` and the toast rule, `TOASTS`; cascaded to every node but `demo` and `website`, whose pushes publish | each node's `verify` and `offshoot tree check` green on the preview heads |
| AR2 | template-commit-reveal `main` | the order of the advance, its failure declared benign, the two-page e2e; cascaded to every node | the same, and `table.e2e.ts` green at `main` and `with/all-services` |

## Progress log

- 2026-12-22: AR1 and AR2 built and cascaded. Heads: jolly-roger `main` `cff2ed9e`, `with/local-signer` `e7f8cc8c`, `with/embedded-chain` `b4725fa8`, `with/hosted-account` `30483ce8`, `with/sync` `bf632bdd`, `integration` `c50d303d`, `with/push-notifications` `de0c0447`, `with/messaging` `4786f86a`, `with/services` `f9982b15`; template-commit-reveal `main` `2edd8db15`, `upstream/with/services` `097ab560b`, `with/pixi-js` `97f4ac964`, `with/nft-identity` `599a2bcbc`, `with/fuzd` `a4467b27e`, `with/all` `f6e70e2c7`, `with/nft-identity-fuzd` `83f28d5ee`, `with/fuzd-pixi` `27faa7c36`, `with/services` `8a861b864`, `with/all-services` `8030e1535`. Each node's `verify` and `offshoot tree check` green. Conflicts only in the header comments of `context/app.ts` (jolly-roger) and `placement/game.ts` (template-commit-reveal), both sides kept.
- The reviewer found nothing above P3, and its three were taken: the block time is asked only for a member's page and kept measured under a Manual clock, two comments corrected.
- e2e (chromium): jolly-roger `main`, the demo, overlays, layout-shell, pending-operation and in-flight suites green, before the last change there (the toast's corners, CSS only), and a throwaway probe with `TOASTS` at the bottom left (one real failure shown, one benign not). template-commit-reveal `main`, the table and offline suites with game and overlays, 20 of 20; `with/all-services`, 91 of 96, `table.e2e.ts` failed and four not run. That failure was the suite's own race (the last member's `Committed` is over within a second), fixed at `main`. After it `table.e2e.ts` passed 2 of 2 at `main`, and at `with/all-services` 1 of 2 then 4 of 4: the one failure was the wallet-connect fixture (`connectWalletDevMode`, an entry button gone before its click), before the table started, not investigated further. A throwaway probe of the chain saw exactly one advance per phase in three plays. The collision itself was never reproduced at template-commit-reveal: four plays of its `origin/main` had none either, so the e2e's "no error toast" is a smoke check and the unit tests hold the order.
- 2026-12-22: pushed on the human's "yes" (relayed by the conquest session, which had asked for the two repositories), every push a fast-forward. `demo` and `website` not cascaded: their pushes publish. No repository below touched.
