---
title: Report upstream, MetaMask and Rabby key their nonce cache by chain id only (F32 7(d), drafts)
slug: report-upstream-wallet-nonce-cache
type: idea
status: incubating
created: 2026-12-02
updated: 2026-12-04
---

# Report upstream: a wallet's nonce cache survives a dev chain reset (drafts)

F32's decision 7(d): file the problem with the wallets. Drafted by local-dev step LD9; filing is the human's. The first measurement behind it is the spec's question 8 (`work/specs/proposed/dev-chain-fresh-chain-id.md`, 2026-11-30, by hand, fresh browser profiles, a hardhat node on 8545).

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

## MetaMask (github.com/MetaMask/metamask-extension, issue)

Title: Pending nonce is cached per chain id, so a restarted local dev chain gets transactions with a stale nonce

Body:

Local development nodes (Anvil, Hardhat) restart as a new chain under the same chain id (31337), with every account's nonce back at 0. MetaMask keeps the nonce it derived from its own transaction history for that chain id, so after a restart it signs the next transaction with a nonce the new chain has not reached. Anvil queues it forever; Hardhat rejects it ("Transaction 2 failed": signed nonce 2 for a chain at nonce 0). When the restarted chain has no block yet (measured after a restart from block 2), the send sometimes fails earlier with "Internal JSON-RPC error", because the block tracker keeps the old chain's latest block and the requests made to prepare the transaction ask for a block the new chain does not have. The only remedy is Settings, Developer tools, "Delete activity and nonce data" (formerly Advanced, "Clear activity tab data"): it works (measured), but only by hand, after a transaction is stuck, for every account, after every restart.

Reproduction (a static page, anvil, and a dappwright test that fails while the bug is there; manual steps in its README): https://github.com/wighawag/metamask-dev-chain-nonce-repro. Measured with MetaMask 13.60.0 and 13.56.0, anvil 1.10.1, on 2026-12-04: the first send after the restart is signed with nonce 2 while the node expects 0, whether the network was added by the user or by the site. A nonce passed by the dapp is honoured, so dapps can work around it, but a plain `eth_sendTransaction` cannot.

The chain's genesis hash (block 0's hash) changes on every such restart while the chain id does not. Keying the locally tracked nonce and activity by (chain id, genesis hash), or checking block 0's hash when the RPC reconnects or when the latest block number goes backwards, would detect the reset and resynchronise the nonce from the node.

### A separate MetaMask issue, if filed

Not part of the issue above (one problem per issue): `wallet_addEthereumChain` refuses a second network whose RPC URL another network already uses (-32603 "Could not add network that points to same RPC endpoint as existing network for chain 0x7a69"), so a dev chain that changes its id on each start needs a distinct URL per id. Measured by hand on 2026-11-30 (question 8); not part of the standalone reproduction.

## Rabby (github.com/RabbyHub/Rabby, issue)

Title: Stale nonce ("Nonce too high") after a local dev chain restarts on the same chain id

Body:

After restarting a local dev node (Anvil, Hardhat; chain id 31337), Rabby builds the next transaction with the nonce it tracked before the restart, while the node's nonce for the account is back at 0. On Hardhat it fails with "Fail to create: Nonce too high"; on Anvil it is queued and never mines. Waiting does not help, and Rabby ignores a nonce passed by the dapp, so a dapp cannot work around it. Settings, "Clear Pending Locally" fixes it (measured), but only by hand, after the transaction got stuck.

Reproduction (a static page, anvil, and a Playwright test that loads the Rabby release and fails while the bug is there; manual steps in its README): https://github.com/wighawag/rabby-dev-chain-nonce-repro. Measured with Rabby 0.94.19, anvil 1.10.1, on 2026-12-04: after two transactions and a restart, the next one is signed with nonce 2 while the node expects 0.

The chain's genesis hash changes on every restart while the chain id does not; keying the locally tracked nonce by (chain id, genesis hash), or rereading the node's pending nonce when block 0's hash changes, would fix it.
