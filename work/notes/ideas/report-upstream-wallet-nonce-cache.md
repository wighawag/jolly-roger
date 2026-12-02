---
title: Report upstream, MetaMask and Rabby key their nonce cache by chain id only (F32 7(d), drafts)
slug: report-upstream-wallet-nonce-cache
type: idea
status: incubating
created: 2026-12-02
---

# Report upstream: a wallet's nonce cache survives a dev chain reset (drafts)

F32's decision 7(d): file the problem with the wallets. Drafted by local-dev step LD9; filing is the human's. The measurement behind it is the spec's question 8 (`work/specs/proposed/dev-chain-fresh-chain-id.md`, 2026-11-30, by hand, fresh browser profiles, a hardhat node on 8545).

## MetaMask (github.com/MetaMask/metamask-extension, issue)

Title: Pending nonce is cached per chain id, so a restarted local dev chain gets transactions with a stale nonce

Body:

Local development nodes (Hardhat, Anvil) restart as a new chain under the same chain id (31337), with every account's nonce back at 0. MetaMask keeps the nonce it last used for that chain id, so after a restart it signs the next transaction with a nonce the new chain has not reached. Hardhat rejects it ("Transaction 2 failed": signed nonce 2 for a chain at nonce 0) and Anvil queues it forever. The only remedy is Settings, Advanced, "Clear activity tab data", by hand, after something got stuck.

Reproduce: start `npx hardhat node`, add it as a network (chain id 31337, RPC http://127.0.0.1:8545), send two transactions, restart the node, send again.

The chain's genesis hash (block 0's hash) changes on every such restart while the chain id does not. Keying the cached nonce and activity by (chain id, genesis hash), or checking block 0's hash when the RPC reconnects, would detect the reset and resynchronise the nonce from the node. A related limitation we met while working around it: `wallet_addEthereumChain` refuses a second network whose RPC URL another network already uses (-32603 "Could not add network that points to same RPC endpoint as existing network for chain 0x7a69"), so a dev chain that changes its id on each start needs a distinct URL per id.

## Rabby (github.com/RabbyHub/Rabby, issue)

Title: "Nonce too high" after a local dev chain restarts on the same chain id

Body:

After restarting a local dev node (Hardhat, chain id 31337), Rabby builds the next transaction with the nonce it used before the restart and fails with "Fail to create: Nonce too high". The node's nonce for the account is back at 0. The chain's genesis hash changes on every restart while the chain id does not; keying the locally tracked nonce by (chain id, genesis hash), or rereading the node's pending nonce when block 0's hash changes, would fix it. Reproduce: hardhat node, add the network, send twice, restart the node, send again.
