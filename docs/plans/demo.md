# Plan: the demo, every feature against the real services, at demo.jolly-roger.eth

Written 2026-12-08 from `work/specs/proposed/demo-branch-and-games-opt-in.md` (its decisions 1 to 3) and the human's answers of the same day. Keep this file SHORT. The maintainer's policy is `docs/plans/README.md` (worktrees, gates, pushes, review, cascade rules); this plan is NOT a relay, so every push is asked for, and so is every step marked "the human's".

## Decided (the human, 2026-12-08)

- **The branch**: `demo` at jolly-roger, a LEAF (no repo takes it as a stem), its stems `[integration, with/hosted-account, with/messaging]`: the local signer, the chain in the tab, sync, hosted accounts, the indexer, push notifications and messaging. Registered in `origin/offshoot:fanout.config.json`, so a cascade keeps it level.
- **The chain**: Sepolia. The rocketh environment and the build mode are both named `demo` (`pnpm build demo`). The contracts are `with/local-signer`'s, deployed deterministically, so their addresses are the ones that branch would get on Sepolia.
- **Its settings**: the public ones in `web/.env.demo`, committed on the branch (nothing there is secret).
- **Publishing**: pinnace in `ipns` mode, from a workflow on `demo`: a push is a publish. `demo.jolly-roger.eth`'s contenthash is set ONCE to the IPNS name, and never touched again.
- **The demo's address is `https://demo.etherplay.io`** (the human: eth.limo is a third party's, and every service and every account is keyed by the origin), served by a Cloudflare IPFS DNSLink gateway following the same IPNS name. The services name the app by it; `demo.jolly-roger.eth.limo` serves the same build, without push and messaging.
- **The contracts**: the demo deploys its own in `demo` (`with/local-signer` has no Sepolia deployment: `main`'s is main's contracts).
- **The trigger service**: `triggers.etherplay.io`.
- **Sign-in**: hosted accounts by email and Google, and Facebook once it is set up at the host, at the wallet host `https://accounts.etherplay.io` (h_dsLCN6O2).
- **The Node services** run on a VPS (Hetzner, the human's).
- **The faucet** is a link (`faucet.etherplay.io` serves Sepolia).
- **The indexer is an API too** (h_dsLCN6O2: "we want a indexer api too ... a graphql client as another page, like contracts"): etherfold's split deployment (its ADR-0003), the indexer-server as a Cloudflare Worker at `etherfold.etherplay.io` (D1; it hosts the demo's greetings processor as a named indexer, and serves GraphQL and the canonical feed the trigger service follows), and a Node fetcher on the VPS reading Sepolia and pushing to it. Cloudflare serves the data, the VPS writes it. A later page of the app queries it (DM7).
- **The services, each one deployment serving several apps, under etherplay.io**:
  - waxdb: `waxdb.etherplay.io` (today `waxdb.rim.workers.dev`);
  - missiv: `missiv.etherplay.io` (today `api.missiv.dev`, which the human then retires);
  - push-notification-server: `push.etherplay.io`, its Cloudflare Worker, not deployed yet;
  - the trigger service: one instance serving several apps (etherfold ADR-0101), the host name to settle (`trigger.etherplay.io` or `push-trigger.etherplay.io`);
  - the faucet: `faucet.etherplay.io`.

## Open (see each step)

- Whether etherfold's Worker can host several apps' processors at once (one bundle per named indexer) or needs one Worker per app: to read in etherfold when DM4 starts.

The operator's part is a guide of its own: `demo-services.md`.

## Steps

- [ ] **DM1**: the `demo` branch (mine): the three stems merged, conflicts by intent, its `.offshoot-divergences` section, the `offshoot` entry, the rocketh environment `demo` (Sepolia), `web/.env.demo` with the endpoints (a placeholder where one is open), the IPNS workflow, a `README.demo.md` (what it shows, the services it needs, not a template to adopt). Every verify and the e2e green. Pushed after DM3, since `pnpm build demo` (the workflow's) needs the deployment. Push: asked.
- [ ] **DM2**: the services' domains (the human's, at Cloudflare): `waxdb.etherplay.io` and `missiv.etherplay.io` as custom domains of the existing Workers (missiv's `SERVER_ORIGIN` if it signs its origin), then `push.etherplay.io`: the push Worker deployed by its README (`platforms/cf-worker`: D1, `pnpm init-db`, the VAPID keys and `PUSH_TOKENS` as secrets, `pnpm deploy:production`). I write the exact commands and the tokens' list (the demo's origin, missiv's, the trigger service's); the secrets never pass through me.
- [ ] **DM3**: the contracts on Sepolia, environment `demo` (the deploy key is the human's: run by the human, or by me through their `.local` file in place, on their word).
- [ ] **DM4**: the indexer and the triggers. (a) `etherfold.etherplay.io`: etherfold's `platforms/cf-worker` with the demo's greetings processor (the bundle `web/notifier/build.mjs` makes) as a named indexer, D1, its schema by `POST /admin/setup`; deployed by the human. (b) On the VPS (the human's): `etherfold fetch` against Sepolia pushing to it (`--ingest-endpoint`), and the trigger service with the demo as one app of its config (its triggers from `web/src/lib/onchain/notifier/greetings.ts`, its feed `etherfold.etherplay.io`'s canonical one, its push token). I write the config and the commands. (c) missiv's push token for the demo's domain.
- [ ] **DM5**: the publish: pinnace site `jolly-roger-demo` in `ipns` mode, `demo.jolly-roger.eth` created and its contenthash set to the IPNS name (the human's), then a push to `demo` publishes.
- [ ] **DM6**: measured on the live site, in two browsers: sign in by email and by wallet, a greeting, a synced account on a second device, a push for a greeting, a direct message and its push, a reload with "do not ask again" off. Findings written here.
- [ ] **DM7** (later, not part of this demo's first publish): a page that queries the indexer's GraphQL API, beside the contracts page, at the branch that carries the indexer (`with/indexer`), so the demo and every node below it gain it.

## Progress log
