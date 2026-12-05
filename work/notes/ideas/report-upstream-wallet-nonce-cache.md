---
title: Report upstream, MetaMask and Rabby key their nonce cache by chain id only (F32 7(d), reported)
slug: report-upstream-wallet-nonce-cache
type: idea
status: done
created: 2026-12-02
updated: 2026-12-05
---

# Report upstream: a wallet's nonce cache survives a dev chain reset (reported)

F32's decision 7(d): file the problem with the wallets. Drafted by local-dev step LD9; posted by wallets/nonce-repro on the human's word (2026-12-05). The first measurement behind it is the spec's question 8 (`work/specs/proposed/dev-chain-fresh-chain-id.md`, 2026-11-30, by hand, fresh browser profiles, a hardhat node on 8545).

## Existing upstream issues (searched 2026-12-05)

Searched before filing, on the human's word. Each wallet already has the problem on record:

- MetaMask: [#12211](https://github.com/MetaMask/metamask-extension/issues/12211), opened by wighawag in 2021, OPEN (Sev2-normal, area-devmode, team-core-platform): exactly this bug. MetaMask's team refined it on 2025-01-28 ("detect when the network nonce has backtracked, and clear pending transactions automatically", limited by chain id or a toggle); on 2025-02-07 a maintainer added that the tracked block head must be reset too, which [#16332](https://github.com/MetaMask/metamask-extension/issues/16332) (OPEN, "Add a toggle in settings to never cache the nonce for development") tracks. wighawag's older [#11298](https://github.com/MetaMask/metamask-extension/issues/11298) (the genesis hash idea) was closed as stale in 2023. So: no new issue; a comment on #12211 with the reproduction and current measurements.
- Rabby: [#3396](https://github.com/RabbyHub/Rabby/issues/3396) (anvil resets, "Sync nonce with chain") and [#3706](https://github.com/RabbyHub/Rabby/issues/3706) ("Nonce too high" on a Hardhat 31337 localnet), both closed as completed in 2026 by a maintainer pointing at Settings, "Clear Pending Locally". Nothing asks for automatic detection, so the request below (filed as #4394) is a short feature request that cites them.

## Re-measured on 2026-12-04, with a standalone reproduction per wallet

Each wallet has its own minimal reproduction, with no template tree code: a static page, a `serve.mjs`, and a Playwright test that restarts anvil itself and FAILS while the bug is there (it asserts the expected behaviour). Each README has the manual steps and the measured table.

- MetaMask: [wighawag/metamask-dev-chain-nonce-repro](https://github.com/wighawag/metamask-dev-chain-nonce-repro), driven by dappwright 2.13.20.
- Rabby: [wighawag/rabby-dev-chain-nonce-repro](https://github.com/wighawag/rabby-dev-chain-nonce-repro), the official release zip loaded into Playwright's Chromium and driven through Rabby's own pages (no maintained automation library exists, so the test does it itself).

Measured (anvil 1.10.1, Playwright 1.62.1, two sends mined before a restart on the same id 31337):

- MetaMask 13.60.0 (the latest, released 2026-12-04) and 13.56.0: the first send after the restart is signed with nonce 2 while the node expects 0, and never mines; the same whether the network was added by the user or by the site (both measured on both releases). When the new chain has no block yet (measured: a restart from block 2), MetaMask fails even earlier in about half of the runs, with "Internal JSON-RPC error": its block tracker keeps the old latest block and pins its requests to it (anvil: "BlockOutOfRangeError: block height is 0 but requested was 2").
- MetaMask signs with a nonce the dapp passes in `eth_sendTransaction` (the send then mines). That is why local-dev LD14 saw MetaMask 13.56 "no longer strand its nonce" after a node swap (`work/notes/findings/metamask-refuses-sends-on-a-network-the-site-added.md`, "Two more things"): jolly-roger's sends go through `@etherkit/viem-tx-tracker`, which reads the pending nonce through its public client and passes it. MetaMask's own nonce is still stale.
- Rabby 0.94.19 (the latest, released 2026-12-03): signed with nonce 2, never mines, with or without blocks mined on the new chain, after a 5 s or a 30 s wait, and even when the page passes nonce 0 (Rabby ignores a dapp's nonce).
- The manual remedies work. MetaMask 13.60.0, Settings, Developer tools, "Delete activity and nonce data" (the former "Clear activity tab data"): the next send is signed with nonce 0 and mines, and the one after with nonce 1 (user- or site-added network, with or without blocks on the new chain). Rabby 0.94.19, Settings, "Clear Pending Locally" (even without its "Also reset my local nonce data" box): the next send is signed with nonce 0 and mines, and later sends follow the node. On anvil the stale transaction stays queued and mines once the account reaches its nonce; on Hardhat it is rejected outright.
- Asked `eth_getTransactionCount(account, "pending")` right after, Rabby answers the node's 0 and MetaMask 0, 1 or 2 depending on the run; neither signs with the node's value.

## Other MetaMask caching reports by wighawag (re-measured 2026-12-05)

The human: "I believe there [are] other issues that I reported that affect the cache, find them and try to reproduce them too". Searched every MetaMask issue by wighawag; two are about the cache, both now reproduced by `cached-reads.spec.ts` in the MetaMask repro repo (45a9c8e), on 13.60.0 and 13.56.0:

- #12211's comment of 2023-05-15: `eth_getBlockByNumber("earliest")` through MetaMask is cached, so a dapp cannot detect the reset through the wallet. Still true, most likely only while MetaMask's latest block is the old chain's: with no block mined since the restart, the old genesis hash 30 to 60 s later in 4 of 5 runs (`"0x0"` the same); with 5 blocks mined, the new hash at once in 5 of 6 runs. `eth_blockNumber` stays at the old height with no block mined (`0x2` on a chain at 0 after 60 s); with 5 mined it moved to `0x5` within 30 s. "Delete activity and nonce data" does not refresh the genesis hash.
- [#19183](https://github.com/MetaMask/metamask-extension/issues/19183) (closed by the stale bot after a maintainer called it a duplicate of [#5845](https://github.com/MetaMask/metamask-extension/issues/5845), itself closed by the stale bot in 2023; the fix, pull request [#14822](https://github.com/MetaMask/metamask-extension/pull/14822), has been open since 2022, and a maintainer said fixing it "would result in a breaking API change"): `eth_getTransactionCount(..., "pending")` returns a JavaScript number, not a hex string. Still true in every run. For `"latest"` it returns a hex string, and MetaMask's API documentation specifies hex for both. Its second point, a cached answer or not depending on the address's case, did NOT reproduce: lowercase and checksummed always got the same answer. The pending value after a restart was 0, 1 or 2 by run and stayed (up to 60 s, as long as measured) until "Delete activity and nonce data" made it 0.

A follow-up outside this note's F32 scope. On the human's "1 2 3" (2026-12-05): the block-0 hash result was posted as a follow-up on #12211 (https://github.com/MetaMask/metamask-extension/issues/12211#issuecomment-7433658361); the number type was to go on the fix's pull request #14822, but that pull request is a draft locked by MetaMask's bot since 2022-06-01, so no comment could be posted there; instead, on the human's "post it", a new issue: https://github.com/MetaMask/metamask-extension/issues/48536 .

## MetaMask: a comment on #12211

Posted on 2026-12-05 (the human: "1 2 3, you post"): https://github.com/MetaMask/metamask-extension/issues/12211#issuecomment-7432780955

Posted text:

Still reproduces on MetaMask 13.60.0 (and 13.56.0), measured 2026-12-04 with anvil 1.10.1. Minimal reproduction, a static page plus a dappwright test that fails while the bug is there: https://github.com/wighawag/metamask-dev-chain-nonce-repro

After two transactions and a restart of anvil on chain id 31337, the next `eth_sendTransaction` is signed with nonce 2 while the node expects 0, so it never mines (Hardhat rejects it). Same whether the user or the site added the network. When the restarted chain has no block yet, about half of the runs fail earlier with "Internal JSON-RPC error": the block tracker keeps the old head and MetaMask asks for block 2 on a chain at block 0 (anvil: `BlockOutOfRangeError`), which is #16332's point that the block head needs resetting too.

Settings, Developer tools, "Delete activity and nonce data" fixes it (the next sends use 0, then 1), but only by hand, after a transaction is stuck, per account, after every restart. A nonce passed by the dapp is honoured, so dapps can work around it; a plain `eth_sendTransaction` cannot.

For the refined solution (detect the nonce backtracking): the genesis hash is an exact signal here, since it changes on every such restart while the chain id does not, and a latest block number going backwards would catch the block head side.

### A separate MetaMask issue, if filed

Not part of the comment above (one problem per issue): `wallet_addEthereumChain` refuses a second network whose RPC URL another network already uses (-32603 "Could not add network that points to same RPC endpoint as existing network for chain 0x7a69"), so a dev chain that changes its id on each start needs a distinct URL per id. Measured by hand on 2026-11-30 (question 8); not part of the standalone reproduction.

## Rabby (github.com/RabbyHub/Rabby, feature request)

Filed on 2026-12-05 (the human: "1 2 3, you post"): https://github.com/RabbyHub/Rabby/issues/4394

Posted text (title and body):

Title: Detect a reset local dev chain and resync the nonce automatically

Body:

Local dev nodes (Anvil, Hardhat) restart as a new chain under the same chain id (31337), with every nonce back at 0. Rabby keeps its locally tracked nonce, so the next transaction is signed with a nonce the new chain has not reached: queued forever on Anvil, "Fail to create: Nonce too high" on Hardhat. Waiting does not help, and a nonce passed by the dapp is ignored. #3396 and #3706 were answered with Settings, "Clear Pending Locally", which works (measured), but only by hand and only after a transaction got stuck, on every restart.

Request: detect the reset and resync from the node. The chain's genesis hash (block 0's hash) changes on every such restart while the chain id does not, so remembering it per custom network and rereading the pending nonce when it changes would make this automatic.

Reproduction (a static page, anvil, and a Playwright test that loads the Rabby release and fails while the bug is there): https://github.com/wighawag/rabby-dev-chain-nonce-repro. Measured with Rabby 0.94.19 and anvil 1.10.1 on 2026-12-04: after two transactions and a restart, the next one is signed with nonce 2 while the node expects 0.
