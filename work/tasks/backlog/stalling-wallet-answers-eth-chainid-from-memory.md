---
title: The e2e stalling wallet answers eth_chainId from memory, so heavy node calls stop timing out other suites' connects
type: task
status: backlog
created: 2026-12-01
from: QA baseline 2026-11-24, finding F24's remainder (the human, 2026-12-01: "F24 should be also attended to")
---

# The e2e stalling wallet answers eth_chainId from memory

## Why

`web/e2e/fixtures/stalling-wallet.ts` (jolly-roger `main` 2b9971bc, inherited unchanged by every descendant) forwards every read, `eth_chainId` included, to the node with a bare `fetch`. The dev node (EDR/hardhat) serves one call at a time, so while a heavy `eth_call` runs (seconds), the wallet's `eth_chainId` waits, and `@etherplay/connect`'s 5 s wallet timeout fires: "Your wallet is not responding".

QA F24 (2026-11-28) found this in bleeps and fixed it for the BURNER wallet (`@etherkit/burner-wallet` 0.2.4 remembers the chain id after the first answer), with connect 0.20.0's `wallet-unresponsive` reason and jolly-roger's "Your wallet is not responding" modal (main ae6ed8ab, d2ece3a7). The stalling wallet was left forwarding, deliberately, "as a real extension does". The cost is in bleeps: its editor preview renders (tens of millions of gas each) still run in their own Playwright project after all the others (`chromium-heavy-renders` in bleeps' `web/playwright.config.ts`, commit 2d1358c3), because run alongside, account-panel and escape-hatch (both on the stalling wallet) failed on "Your wallet is not responding" (2026-11-28). Any descendant with heavy reads would meet the same thing.

## What

1. In the stalling wallet, answer `eth_chainId` from memory once the node has answered it once (the burner 0.2.4 behaviour: remember the ANSWER, not the first ask, so an ask held while the chain boots does not hold every later one).
2. Keep `holdChainId` / `releaseChainId` (`holdStallingChainId`, `releaseStallingChainId`, `stallingChainIdAsksHeld`) working exactly as now: `wallet-unresponsive.e2e.ts` needs a wallet that does NOT answer, and a held `eth_chainId` must still be held even when it is remembered.
3. Update the fixture's doc comment (it says reads are forwarded to the node) to say why `eth_chainId` is not.
4. Cascade from jolly-roger `main` as usual (the file is identical in the descendants; check `.offshoot-divergences`).
5. In bleeps, after the cascade: try the editor renders alongside the other suites (fold `chromium-heavy-renders` back into `chromium`) and run the full e2e several times; keep the separate project only if something else still times out, and update its comment either way. bleeps' side is in its `work/tasks/backlog/editor-render-e2e-back-with-the-other-suites.md`.

Trade-off to keep in mind: the stalling wallet then no longer reproduces a real extension that forwards `eth_chainId` to a busy node. That case stays covered on purpose by the hold (`wallet-unresponsive.e2e.ts`), so nothing is lost that a test relies on.

## Acceptance

- Full e2e green on jolly-roger `main` and every descendant after the cascade, `wallet-unresponsive.e2e.ts` included.
- bleeps' editor renders run with the other suites (or a recorded reason why not), its full e2e green.
