# Plan: the demo, every feature against the real services, at demo.etherplay.io and demo.jolly-roger.eth

Written 2026-12-08 from `work/specs/proposed/demo-branch-and-games-opt-in.md` (its decisions 1 to 3) and the human's answers of the same day. Keep this file SHORT. The maintainer's policy is `docs/plans/README.md` (worktrees, gates, pushes, review, cascade rules).

**Run as a relay** (the human, 2026-12-08: "further work (including the plan implementation), need to happen in a fresh session, and you can maybe use ralph for it"): one session per step, each spawning the next with the prompt below. Its pushes are ASKED for (README's "a plan not run as a relay" rule) until the human grants this plan the relay push rule in their own words. A step marked "the human's" is done by them, from `demo-services.md`; a session reaching one asks whether it is done (human_ask) and goes on with the next step it can do meanwhile.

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
  - the trigger service: one instance serving several apps (etherfold ADR-0101), `triggers.etherplay.io`, on the VPS;
  - the faucet: `faucet.etherplay.io`.

## Open (see each step)

- Whether etherfold's Worker can host several apps' processors at once (one bundle per named indexer) or needs one Worker per app: to read in etherfold when DM4 starts.

The operator's part is a guide of its own: `demo-services.md`.

## The prompt for a step

`session_spawn(folder: /home/wighawag/dev/github/wighawag/jolly-roger, role: demo/<step id in lower case>, model: etherplay/claude-opus-5-5, prompt: <this block, verbatim>)`.

```
You are a session of the demo relay. Fetch (`git -C ~/dev/github/wighawag/jolly-roger fetch origin --prune`) and read jolly-roger origin/work docs/plans/demo.md in full, and docs/plans/demo-services.md. Take the next step: the first whose box is unticked, is yours (not "the human's") and whose prerequisites hold; for a human's step that blocks it, ask the human with human_ask whether it is done. Call session_register with role demo/<that step id, lower case>. Read origin/work docs/plans/README.md (the maintainer's policy), ~/.pi/agent/AGENTS.md and the AGENTS.md of each repo you touch; for a cascade, /home/wighawag/.agents/skills/reconcile-template-tree/SKILL.md and README's "Cascade rules".

Do that ONE step: re-derive against today's origin heads; bring every open decision to the human with human_ask as numbered recommendations; build test-first where there is behaviour; a read-only reviewer subagent (model etherplay/claude-opus-5-5, with the README's command-cost rules) before each push; ask for every push and every human gate. Record the step on a branch tf-<step id>/work of jolly-roger from the fresh origin/work (tick it, "As built" in ten lines at most, a Progress log entry in five at most, fix any later step it changed), and push it (asked). If a step up to DM6 remains, spawn its session with this prompt (the plan's copy, verbatim), then end your turn; after DM6, notify the human with assistant_notify (DM7 and DM8 start only on the human's word). No em dashes; no hard-wrapped Markdown prose.
```

## Steps

- [x] **DM1**: the `demo` branch (mine): the three stems merged, conflicts by intent, its `.offshoot-divergences` section, the `offshoot` entry, the rocketh environment `demo` (Sepolia), `web/.env.demo` with the endpoints (a placeholder where one is open), the IPNS workflow, a `README.demo.md` (what it shows, the services it needs, not a template to adopt). Every verify and the e2e green. Pushed after DM3, since `pnpm build demo` (the workflow's) needs the deployment. Push: asked.
- [ ] **DM2**: the services' domains (the human's, at Cloudflare, by `demo-services.md` sections 1 to 3): `waxdb.etherplay.io`, `push.etherplay.io` (the push Worker deployed, its schema applied with `--remote`, the VAPID keys and two tokens for `demo.etherplay.io`, the trigger service's and missiv's), `missiv.etherplay.io` (`SERVER_ORIGIN`, its push token). The human sends back the VAPID PUBLIC key, which a DM session puts in `web/.env.demo`. No secret passes through a session.
- [ ] **DM3**: the contracts on Sepolia, environment `demo` (the human's, `demo-services.md` section 4, in the worktree of `tf-DM1/demo`). Then a DM session commits `contracts/deployments/demo/` (and the VAPID key, if DM2 is done) on `demo` and pushes it (asked: the first push PUBLISHES, through `ipfs-pin.yml`), and reads the run's IPNS name for DM5.
- [ ] **DM4**: the indexer and the triggers. (a) `etherfold.etherplay.io`: etherfold's `platforms/cf-worker` with the demo's greetings processor (the bundle `web/notifier/build.mjs` makes) as a named indexer, D1, its schema by `POST /admin/setup`; deployed by the human. (b) On the VPS (the human's): `etherfold fetch` against Sepolia pushing to it (`--ingest-endpoint`), and the trigger service with the demo as one app of its config (its triggers from `web/src/lib/onchain/notifier/greetings.ts`, its feed `etherfold.etherplay.io`'s canonical one, its push token). I write the config and the commands. (c) missiv's push token for the demo's domain.
- [ ] **DM5**: the names (the human's, `demo-services.md` section 5), from the IPNS name of DM3's first publish: the Cloudflare DNSLink gateway `demo.etherplay.io`, and `demo.jolly-roger.eth` created with its contenthash `ipns://<name>`. From then on a push to `demo` is a publish.
- [ ] **DM6**: measured on the live site, in two browsers: sign in by email and by wallet, a greeting, a synced account on a second device, a push for a greeting, a direct message and its push, a reload with "do not ask again" off. Findings written here.
- [ ] **DM7** (later, not part of this demo's first publish): a page that queries the indexer's GraphQL API, beside the contracts page, at the branch that carries the indexer (`with/indexer`), so the demo and every node below it gain it.
- [ ] **DM8** (later): push and messaging at `demo.jolly-roger.eth.limo` too. Possible, not free: the app there sets connect's `signingOrigin` to `https://demo.etherplay.io` (the wallet host then asks the user to let that page act for the demo, once `demo.etherplay.io` has recorded its consent, etherplay-connect's "Signing for another origin"; a wallet signs a message naming `demo.etherplay.io`), so the account is the same one; the app names its domain to the services by the signing origin rather than the page's (`#lib/push/sources.js`, `#lib/messaging/sources.js`); each service accepts requests from that second origin (CORS, and whatever origin check it makes, to verify per service). The Web Push subscription stays the page's own, so a push lands there.

## Progress log

### 2026-12-08, DM1

- Built in the planning session: `tf-DM1/demo` (local, 12fe3a0d; worktree `~/dev/worktrees/jolly-roger/tf-DM1/demo`): the three stems merged (unions in `dev/`, `web/package.json`, `web/.env.localhost`, the lists), its `[demo]` section, the environment `demo` (Sepolia), `web/.env.demo`, the IPNS workflow, `README.demo.md`. Verify green; e2e 96 of 96 after a fix at `with/messaging` (its panel test assumed the wallet-only first dialog).
- Pushed: the plan, the `offshoot` entry, the `with/messaging` fix. `demo` itself is pushed after DM3 (its workflow builds against the deployment); a DM session pushes it.
- `web/.env.demo` still lacks `PUBLIC_VAPID_PUBLIC_KEY` (DM2) and `PUBLIC_NOTIFIER` (DM4).
