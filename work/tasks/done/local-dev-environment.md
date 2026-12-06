---
title: An optional local dev environment and real-wallet smoke tests, built across the packages and the template tree
type: task
status: done
created: 2026-12-04
from: the decided spec `work/specs/proposed/local-dev-environment.md`, built as Phase 1 (LD1 to LD7) and Phase 2 (LD8 to LD18) of `docs/plans/archive/local-dev-log.md`
---

# An optional local dev environment, and real-wallet smoke tests

## Why

The dev stack restarted on a new chain every time (wallets then signed stale nonces, F32), bound fixed ports (one project at a time), and wiped its services' state on every start; and no test ran the wallet users actually use. The spec decided per-checkout ports and sessions, a persistent anvil as a choice, services keyed by chain identity, and a real-wallet suite, all optional: without the tool every value resolves as before.

## Done, by the spec's order of steps (each step's section and "As built" in the plan say how)

- **Step 0, F32** (LD2, LD7, LD9): rocketh 0.27.0, `@rocketh/node` 0.23.0, `@rocketh/export` 0.22.0 (the project-named dev chain), hardhat-deploy 2.5.0; jolly-roger `main` 811d6146 and its cascade (the reset notice, the per-id RPC URL, the export name). The F32 spec is `implemented` on its own (`work/tasks/done/dev-chain-fresh-chain-id.md`).
- **Step 1, ldenv** (LD1, the tree moved by LD10, LD16 and LD15): 0.7.0 (the tree on ^0.7.0 with step 4, `main` bc917ab9), then 0.8.1 (`main` aa620273), then 0.10.0 (`main` e425b096).
- **Step 2, the services' packages** (LD4 to LD6): purgatory 0.0.9 and `purgatory-core` 0.0.8 keyed by chain identity (the tree later on purgatory 0.1.1, LD12); `faucet-server` and `faucet-server-app` 0.3.0 following the node's id; `fuzd` and `@fuzd/server` 0.14.0 reading their chain id from the RPC.
- **Step 3, the project-named dev chain** (LD7): `@rocketh/export` 0.22.0, `--dev-chain-name`.
- **Step 4, the conventions** (LD10, then LD16 and LD17): `dev/ports.env`, ports through ldenv with no inline default, the session script, `node:local` on `@@PORT_NODE`, the consistency check (`scripts/check-dev-ports.mjs`), which since LD17 also refuses a fixed port in panes, scripts, dev `.env` and compose files and service-code defaults; jolly-roger `main` bc917ab9, then 5ba94150, at all 26 nodes.
- **Step 5, the `localup` core** (LD3, LD11): `wighawag/localup` (AGPL-3.0-only), `localup` 0.1.0, then 0.1.1 (exec-replacing on Linux and macOS).
- **Step 6, the Ethereum preset** (LD11, LD12): `wighawag/localup-ethereum` (AGPL-3.0-only), `localup-ethereum` 0.1.0; jolly-roger `main` d74951ed: `dev/localup.json`, the node through the launcher, `ANVIL_ARGS` per node, purgatory and the faucet under `STATE_DIR`; persistent mode measured; at all 26 nodes.
- **Step 7, the branches' services** (LD13): the notifier, missiv, fuzd and the booking service keyed under `STATE_DIR`, bleeps' externals on `dev/ports.env`; 8 nodes (jolly-roger `with/messaging` d0c4679f, template-commit-reveal `with/fuzd-pixi-indexer` de84a07b, bleeps 3d08222d).
- **Step 8, the real-wallet suite** (LD14, LD18): `pnpm test:e2e:wallets` at jolly-roger `main` 2a785382 (MetaMask 13.56 through dappwright, on a fresh dev chain id behind purgatory), carried by every node that keeps `web/e2e/wallets` (mandalas omits it); it found MetaMask #47773, which `@etherplay/connect` 0.22.0 works around, the app explaining MetaMask's account grant after an add (`main` 2e689f18; connect 0.22.0 at all 26 nodes).

Two plan steps went beyond the spec: LD8 (the svelte line's four tailwind leaves, a K5 follow-up) and LD15 (the house conventions: pnpm 11.29.0, TypeScript ^6, Node >=24, CI, licences, at 38 nodes; it also carried ldenv 0.10.0, above).

**Measured**: each step's "As built" in the plan records its verify, e2e, `dev-chain-id`, real-wallet and `nix build #lan` runs and every push; at the end (LD18) `pnpm verify` green at all 26 nodes and divergence checks clean on `origin`.

## Not done here

- The gateway routing `/<chainId>` (the spec's decision 5, "later" in its order of steps): a separate spec.
- Rabby has no maintained automation: a manual check.
- Part 5's stale-nonce test as written (the app's `NonceCacheBanner` appearing): MetaMask 13.56 no longer strands a nonce after a node swap, so the node-swap test asserts the send mines with no false alarm, and no real-wallet test shows the banner (LD14).
- bleeps' graph state is still wiped at each start under localup, by decision (LD13-9, the spec amended).
- Left open by the steps, recorded in the plan: the web pane's `ldenv -w` chain still waits after `pnpm stop` (LD12, LD15); template-commit-reveal's fuzd READMEs say nothing of fuzd's chain (LD9, LD13); `localup reset` right after its own stop refuses once, a second one works (LD12); pid reuse can make a dead lock look live, and localup's child fallback on Windows still only waits out SIGINT (LD11, pre-existing). mandalas' `web/TESTING.md` documenting the real-wallet run (LD15, LD18) is fixed on mandalas `main` 96032c8b (52bd453a.., the cleanup that wrote this record).
