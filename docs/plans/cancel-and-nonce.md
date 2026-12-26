# Plan: a cancel that replaces, and the node's nonce on a dev chain, to every node (CN)

Written 2026-12-26 by the session jolly-roger/cancel-fee, on the human's "can you pass them then", asked of the two fixes merged at jolly-roger `main` that day. The policy is `docs/plans/README.md`. Preview prefix `tf-CN*`. Not a relay: the pushes are asked.

**What travels**: pull request 40 (Cancel raises both fee fields by the replacement minimum, as Resubmit does, and a refused replacement says so) and 41 (on a local dev chain id the account's sends take the node's pending nonce; without a node of its own the app warns before the send, through `PUBLIC_DEV_NODE_URL`). Left out: conquest, which merges by itself, and conquest-spike-4, a finished spike.

## Progress log

- 2026-12-26: every node was level with its stem, so each merge carries only this. No lockfile changed, so no LAN hash. No list changed.
- By hand: `web/src/lib/context/core.ts` at `with/local-signer`, `with/embedded-chain` and `integration` (the ACCOUNT's tracked client alone takes `withNodeNonce`, never the signer's nor the payment rail's); bleeps' `web/.env.localhost`; mandalas' `web/.env`, `web/TESTING.md` and e2e script, and the suites it omits; the games' own READMEs kept.
- **CN0, corrected at `main` because the cascade showed it**: `dev-nonce.test.ts` runs on an app that builds a second connection and on one with several worlds; the Cancel and Resubmit e2e are skipped on a node that mines each transaction at once (bleeps and stratagems do, so nothing ever waits there and those two tests are not exercised); wallet-only also needs `PUBLIC_WALLET_HOST` empty where a node sets it.
- Each node's `verify`, format and tree check green; `pending-operation.e2e.ts` green at the 28 nodes that carry it; the whole e2e suite at jolly-roger `with/services` (119, on its second run: `hosted-signin` timed out once, then passed alone twice) and template-commit-reveal `main` (91); the MetaMask suite at jolly-roger `with/embedded-chain`. Reviewed by a subagent: approved, no must-fix.
- Red and not ours: voxlings' format check (six files of its own); the MetaMask suite from `with/local-signer` down, which stops at the sign-in step it was never taught (the same on `origin/integration`). Seen under load, with several suites at once: `tab-navigation.test.ts` ends before a library timer that needs its `window`, and a few 5 s timeouts at bomber-world, voxlings and gojiras-riposte; each passed alone.
- Left as notes by the review: no context-level test of a world beside the app keeping the wallet's nonce (its connection names no node, so it does); two comments in `buildChainConfig` worded for `main`.
