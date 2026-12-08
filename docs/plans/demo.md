# Plan: the demo, every feature against the real services, at demo.jolly-roger.eth

Written 2026-12-08 from `work/specs/proposed/demo-branch-and-games-opt-in.md` (its decisions 1 to 3) and the human's answers of the same day. Keep this file SHORT. The maintainer's policy is `docs/plans/README.md` (worktrees, gates, pushes, review, cascade rules); this plan is NOT a relay, so every push is asked for, and so is every step marked "the human's".

## Decided (the human, 2026-12-08)

- **The branch**: `demo` at jolly-roger, a LEAF (no repo takes it as a stem), its stems `[integration, with/hosted-account, with/messaging]`: the local signer, the chain in the tab, sync, hosted accounts, the indexer, push notifications and messaging. Registered in `origin/offshoot:fanout.config.json`, so a cascade keeps it level.
- **The chain**: Sepolia. The rocketh environment and the build mode are both named `demo` (`pnpm build demo`). The contracts are `with/local-signer`'s, deployed deterministically, so their addresses are the ones that branch would get on Sepolia.
- **Its settings**: the public ones in `web/.env.demo`, committed on the branch (nothing there is secret).
- **Publishing**: pinnace in `ipns` mode, from a workflow on `demo`: a push is a publish. `demo.jolly-roger.eth`'s contenthash is set ONCE to the IPNS name, and never touched again.
- **Sign-in**: hosted accounts by email and Google, and Facebook once it is set up at the host.
- **The services, each one deployment serving several apps, under etherplay.io**:
  - waxdb: `waxdb.etherplay.io` (today `waxdb.rim.workers.dev`);
  - missiv: `missiv.etherplay.io` (today `api.missiv.dev`, which the human then retires);
  - push-notification-server: `push.etherplay.io`, its Cloudflare Worker, not deployed yet;
  - the trigger service: one instance serving several apps (etherfold ADR-0101), the host name to settle (`trigger.etherplay.io` or `push-trigger.etherplay.io`);
  - the faucet: `faucet.etherplay.io`.

## Open (see each step)

- The wallet host's production URL (etherplay-connect's README names `https://wallet.etherplay.io`, which did not resolve on 2026-12-08).
- Where the Node services run (the trigger service and the indexer it follows), and the trigger service's name.
- The indexer the trigger service follows: `etherfold run` beside it (one process, fetch and process), or the split of etherfold ADR-0003 (a Worker at `etherfold.etherplay.io` receiving, a Node fetcher pushing). Recommended: beside it for now, since the trigger service is that feed's only reader (the app indexes in the tab); the split when a second reader comes.

## Steps

- [ ] **DM1**: the `demo` branch (mine): the three stems merged, conflicts by intent, its `.offshoot-divergences` section, the `offshoot` entry, the rocketh environment `demo` (Sepolia), `web/.env.demo` with the endpoints (a placeholder where one is open), the IPNS workflow, a `README.demo.md` (what it shows, the services it needs, not a template to adopt). Every verify and the e2e green. Push: asked.
- [ ] **DM2**: the services' domains (the human's, at Cloudflare): `waxdb.etherplay.io` and `missiv.etherplay.io` as custom domains of the existing Workers (missiv's `SERVER_ORIGIN` if it signs its origin), then `push.etherplay.io`: the push Worker deployed by its README (`platforms/cf-worker`: D1, `pnpm init-db`, the VAPID keys and `PUSH_TOKENS` as secrets, `pnpm deploy:production`). I write the exact commands and the tokens' list (the demo's origin, missiv's, the trigger service's); the secrets never pass through me.
- [ ] **DM3**: the contracts on Sepolia, environment `demo` (the deploy key is the human's: run by the human, or by me through their `.local` file in place, on their word).
- [ ] **DM4**: the trigger service and its indexer (host: the human's), the demo as one app of its config (its triggers from `web/src/lib/onchain/notifier/greetings.ts`, its push token); missiv's push token for the demo's domain.
- [ ] **DM5**: the publish: pinnace site `jolly-roger-demo` in `ipns` mode, `demo.jolly-roger.eth` created and its contenthash set to the IPNS name (the human's), then a push to `demo` publishes.
- [ ] **DM6**: measured on the live site, in two browsers: sign in by email and by wallet, a greeting, a synced account on a second device, a push for a greeting, a direct message and its push, a reload with "do not ask again" off. Findings written here.

## Progress log
