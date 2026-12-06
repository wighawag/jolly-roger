---
title: A dev chain with a fresh chain id, and a notice when a dev chain was reset (F32)
type: task
status: done
created: 2026-12-02
from: the decided spec `work/specs/proposed/dev-chain-fresh-chain-id.md`, built as step LD9 of `docs/plans/archive/local-dev-log.md` (decisions LD9-1 to LD9-13, the human: "go", inbox h_MxggQgUt)
---

# A dev chain with a fresh chain id (F32)

## Why

Browser wallets cache nonces per chain id and do not notice that a local dev chain was reset, so after `pnpm start` they sign with nonces the new chain never reaches (F32). The spec decided: say so before a send (7(a), default-on), and offer a fresh chain id on every node start as an opt-in, with one RPC URL per id and a recognisable name in the wallet.

## Done, 2026-12-02, at jolly-roger `main` (preview `tf-LD9/main`), cascaded to every node below

- **7(a), the reset notice** (d3cf7e83, 811d6146): `web/src/lib/core/connection/chain-reset.ts` remembers the exported genesis hash per chain id in `localStorage`; a different one on a local dev id (31337, 1337, rocketh's range, `core/connection/dev-chain-id.ts`) shows the `chain-reset` chrome bar while a wallet that prompts is in use (never the burner, never a hosted account), until "Got it" records the new hash. A first visit records silently. Not gated on a dev build (a production build against a local chain resets too).
- **The bump** (d7ee6a8a): rocketh 0.27.0, `@rocketh/node` 0.23.0, `@rocketh/export` 0.22.0, hardhat-deploy 2.5.0, the other `@rocketh/*` on their 2026-12-01 patches (one `@rocketh/core`); faucet-server 0.3.0 with `CHAIN_FROM_NODE` in `contracts/.env` (it serves whatever id the node reports). `with/embedded-chain` and `integration` also move `@rocketh/web` to 0.20.0.
- **The opt-in** (291b2299): `contracts/hardhat.config.ts`' `local` network takes `chainId: localDevChainId()`; `DEV_CHAIN_ID=fresh` in `contracts/.env.local` gives a new id per node start; a non-dev id is refused.
- **One RPC URL per id** (537b364a): `core/connection/chain-rpc-url.ts` adds `?chainId=<id>` to the `PUBLIC_CHAIN_INFO_NODE_URL` override for an in-range id, as rocketh-export does for its own URLs.
- **The name** (fcca07b8): `contracts/scripts/export-dev.ts` replaces rocketh-export in `:deploy:dev+export` and passes `--dev-chain-name "<root package name> (dev) MM-DD HH:MM"` (the id's time, local) for an in-range id.
- **The e2e** (b5b98b1b, 14313232, 3ee0d7c3): `run-e2e-tests.sh` pins `DEV_CHAIN_ID` to `E2E_DEV_CHAIN_ID` (empty by default); with it set, `playwright.config.ts` runs only `e2e/tests/dev-chain-id.e2e.ts` (`pnpm test:e2e:dev-chain-id`, on 313370000000001).
- **README** (3f54cc44): "A local chain restarts empty, and browser wallets do not notice".

**Measured** (slot 0 ports, 2026-12-02): by hand, a dev stack with `DEV_CHAIN_ID=fresh` (node, purgatory 0.0.8 in front, faucet, vite dev) started on 313370028990221, exported `jolly-roger (dev) 12-02 12:50` with the wallet-facing URL `http://127.0.0.1:8558/?chainId=313370028990221`, the faucet paid on it; the node restarted (313370028990296), the deploy moved the old records to `deployments/localhost/.previous` with its notice, the dev server reloaded the page in full, and the burner answered the new id (decision 5's check, measured rather than committed). Full e2e and the `dev-chain-id` run at the nodes the plan lists (see the plan's Progress log).

**Not done here**: 7(d), reporting upstream, is drafted in `work/notes/ideas/report-upstream-wallet-nonce-cache.md` for the human to file. `iconUrls` not tried (MetaMask 13.50 ignores them). template-commit-reveal `with/fuzd` still passes fuzd `31337=`, so `fresh` does not work there until local-dev step LD13.
