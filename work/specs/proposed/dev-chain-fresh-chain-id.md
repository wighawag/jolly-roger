---
title: A dev chain that starts with a fresh chain id, so browser wallets stop sending stale nonces
type: prd
status: proposed
created: 2026-11-29
from: the human, during the template-tree QA baseline (finding F32, while testing mandalas)
touches: jolly-roger main (dev stack, contracts config, faucet pane, e2e script, README), cascading to every descendant
builds-on: rocketh `work/specs/proposed/dev-chain-with-a-fresh-chain-id.md` (rocketh's part: dev environments follow the node's id, reset on an id change, export real chain info, the `localDevChainId()` helper); `work/notes/ideas/genesis-hash-nonce-cache-detector.md`
needs-answers: true
---

# PRD: A dev chain with a fresh chain id

## Problem

MetaMask and Rabby cache nonces and activity per chain id and do not notice that the dev chain was reset. In jolly-roger every `pnpm start` IS a reset: the `local node` pane runs an in-memory EDR node (`contracts:node:local`), purgatory starts with `--reset-db`, and the genesis hash changes (that is why the app already keys its storage by chain id AND genesis hash: `AccountData`, `in-flight-store`, the full reload in `deployments-store.ts`). The wallet does not, so after a restart it signs with nonces the new chain has not reached and the transactions never mine. Today the app only explains it after the fact (`web/src/lib/core/connection/nonce-cache.ts`, `NonceCacheBanner.svelte`: "Reset / clear this account's activity data in your wallet"). The fix users actually apply is MetaMask's Settings, Advanced, "Clear activity tab data", by hand, after something got stuck.

## Idea (the human's)

Optionally start the dev node with a NEW chain id, so the wallet sees a new chain with no history, done smoothly: one switch, and everything else (deploy, export, web, faucet, wallet prompt) follows.

## How it would work

- `contracts/hardhat.config.ts`, `local` network: `chainId: localDevChainId()` (rocketh spec, question 5; EDR's `edr-simulated` config takes `chainId`). `DEV_CHAIN_ID` unset keeps 31337.
- The id is chosen where the node starts (`node:local`), so restarting only the `local node` pane gets a new id too. Everything downstream reads it from the node: the deploy (hardhat-deploy's provider; rocketh then follows the node, resets `deployments/localhost` on the id change and exports the real chain info, all in the rocketh spec), `web/src/lib/deployments.ts` (the export; the existing HMR full reload on a chain id change picks it up), and the wallet (`PUBLIC_CHAIN_INFO_NODE_URL` already gives the exported chain an RPC so connect can `wallet_addEthereumChain` after the switch fails with 4902).
- The faucet is the one pane keyed by id (`CHAIN_31337=...` in `contracts/.env`, faucet-server's `CHAIN_<id>`). It has to learn the id: wait for the node, ask `eth_chainId`, set `CHAIN_<id>` (a wrapper script here, or a faucet-server option to take the id from its RPC).
- `localhost` keeps `chain: 31337` in `contracts/rocketh/config.ts`: under the rocketh spec that declares a dev environment, whatever id the node reports. `ETH_NODE_URI_localhost` already keeps hardhat-deploy's `localhost` free of the 31337 pin.

## Open questions

Each has a recommendation; the human decides.

1. **Id scheme: random, counter or derived.** Random: stateless, unreadable, and the wallet's network list fills with numbers nobody can date. Counter: readable and bounded, but needs a state file, and a fresh clone restarts at 1 and REUSES an id whose wallet cache is stale, which is the bug again. Derived from the start time: stateless, never reused, sortable. **Recommendation: derived, `31337` then 10 digits of seconds since 2026-01-01 UTC (313370000000000 to 313379999999999), the rocketh spec's question 6:** under MetaMask's maximum 4503599627370476, and no registered chain in that range today.
2. **Every start, or only an explicit fresh start.** Here every node start is a new genesis, so the stale nonce exists after every start; an id that changes only on `pnpm start --fresh` leaves the ordinary restart broken. **Recommendation: every node start, once the option is on.**
3. **Opt-in or default.** Each new id costs a wallet prompt (add and switch network) on the next connect, and one more entry in the wallet's network list that only the user can remove (there is no `wallet_removeEthereumChain`). The burner, the default dev wallet, has no stale nonce problem at all and would pay nothing but gains nothing. **Recommendation: opt-in, `DEV_CHAIN_ID=fresh` in `contracts/.env.local` (or a `pnpm start:fresh-id` script setting it), default stays 31337; reconsider the default after question 8's measurement.**
4. **The network's name in the wallet.** Every fresh id would show as the same `localhost` (viem's hardhat entry), and the user cannot tell which entries are dead. **Recommendation: the exported name carries the start time, e.g. `localhost 11-29 10:16`, set from the id when the export runs (a small step in `:deploy:dev+export`, or a rocketh option if the rocketh spec's question 4 goes that way).**
5. **The burner wallet.** It is bound to its node and, since F24 (`@etherkit/burner-wallet` 0.2.4), remembers the node's FIRST `eth_chainId` answer for the page's life. A restart with a new id while a page is open: the burner keeps the old id until the page reloads, which the export's chain id change triggers (`requiresFullReload`); its localStorage (mnemonic, selected account) is not keyed by chain. **Recommendation: no burner change; one e2e check that a node restarted with a new id followed by the export reload leaves the burner on the new id.**
6. **The e2e.** Each run is its own fresh chain in its own worktree, so it never has the wallet problem. **Recommendation: `scripts/run-e2e-tests.sh` pins `DEV_CHAIN_ID=` empty (31337, deterministic, as it pins `PUBLIC_IMPERSONATE_ADDRESSES`), plus ONE e2e project that runs a smoke (connect, send, see it mined) with a fixed non-31337 id such as 313370000000001, to prove nothing assumes 31337.** The faucet path needs the same check. Unit tests use 31337 as data only and stay.
7. **Alternatives that avoid a new id.**
   - (a) **Warn proactively on a genesis change** (`work/notes/ideas/genesis-hash-nonce-cache-detector.md`): remember the genesis hash per chain id; on a changed one, a dev-only notice "this chain was reset; clear your wallet's activity data before sending". No prompts, no clutter, covers everyone who does not opt in; still a manual reset.
   - (b) **Only explain after the fact**: today's `NonceCacheBanner`.
   - (c) **A persistent dev chain**: keep the chain across restarts (anvil `--state`), so there is no reset to notice; changes the node from EDR and makes a clean chain an explicit step.
   - (d) **Report upstream**: ask MetaMask and Rabby to key the nonce cache by genesis hash.
   **Recommendation: build (a) regardless and first (cheap, default-on in dev, no wallet cost), file (d), and build the fresh id as the opt-in on top; not (c) now.**
8. **Measure before building.** Not verified here, and each changes the cost: whether MetaMask and Rabby accept `wallet_addEthereumChain` for a new id whose RPC URL (`127.0.0.1:8545`) an existing network already uses; what the old entry (old id, same URL, now answering the new id) shows; whether the site's connection permission must be granted again per chain (MetaMask's per-chain permissions); and whether the new id really clears the stale nonce. **Recommendation: a first task measures these on both wallets and records a finding; the rest waits on it.**

## Scope

In: jolly-roger `main`'s dev stack (`contracts/hardhat.config.ts`, `contracts/package.json` `node:local` and `faucet`, `contracts/.env`, `dev/zellij.kdl` only if the faucet needs ordering), the export name step, `scripts/run-e2e-tests.sh`, one e2e project, README (the option, its prompts, how to remove old networks), and 7(a). Cascades to every descendant (variants that edit the zellij layout or the contracts config resolve it in the cascade). Depends on the rocketh spec landing and being released first.

Out: `with/embedded-chain`'s chain in the tab (no browser wallet caches its nonces), `attach` and `remote-chain` modes (real chains), the LAN package's node (ethereum-lan-node), and wallet-side fixes.
