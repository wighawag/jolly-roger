# Plan: the demo, every feature against the real services, at demo.etherplay.io and demo.jolly-roger.eth

Written 2026-12-08 from `work/specs/proposed/demo-branch-and-games-opt-in.md` (its decisions 1 to 3) and the human's answers of the same day. Keep this file SHORT. The maintainer's policy is `docs/plans/README.md` (worktrees, gates, pushes, review, cascade rules).

**Run as a relay** (the human, 2026-12-08: "further work (including the plan implementation), need to happen in a fresh session, and you can maybe use ralph for it"): one session per step, each spawning the next with the prompt below. Its pushes are ASKED for (README's "a plan not run as a relay" rule) until the human grants this plan the relay push rule in their own words. A step marked "the human's" is done by them, from `demo-services.md`; a session reaching one asks whether it is done (human_ask) and goes on with the next step it can do meanwhile.

## Decided (the human, 2026-12-08)

- **The branch**: `demo` at jolly-roger, a LEAF (no repo takes it as a stem), its stems `[integration, with/hosted-account, with/messaging]`: the local signer, the chain in the tab, sync, hosted accounts, the indexer, push notifications and messaging. Registered in `origin/offshoot:fanout.config.json`, so a cascade keeps it level.
- **The chain**: Sepolia. The rocketh environment and the build mode are both named `demo` (`pnpm build demo`). The contracts are `with/local-signer`'s, deployed deterministically, so their addresses are the ones that branch would get on Sepolia.
- **Its settings**: the public ones in `web/.env.demo`, committed on the branch (nothing there is secret).
- **Publishing**: pinnace in `ipns` mode, from a workflow on `demo`: a push is a publish. `demo.jolly-roger.eth`'s contenthash is set ONCE to the IPNS name, and never touched again.
- **The demo's address is `https://demo.etherplay.io`** (the human: eth.limo is a third party's, and every service and every account is keyed by the origin), served by Vercel, which builds `demo` on every push through its Git integration (the human, 2026-12-08, after Cloudflare refused an IPFS gateway: "Account is not entitled to create ipfs hostnames", code 1010). The services name the app by it; `demo.jolly-roger.eth.limo` serves the same commit (built separately, by the workflow), without push and messaging.
- **The contracts**: the demo deploys its own in `demo` (`with/local-signer` has no Sepolia deployment: `main`'s is main's contracts).
- **The trigger service**: `triggers.etherplay.io`.
- **Sign-in**: hosted accounts by email and Google, and Facebook once it is set up at the host, at the wallet host `https://accounts.etherplay.io` (h_dsLCN6O2).
- **The Node services** run on a VPS (Hetzner, the human's).
- **The faucet** is a link (`faucet.etherplay.io` serves Sepolia).
- **The indexer is an API too** (h_dsLCN6O2: "we want a indexer api too ... a graphql client as another page, like contracts"), at `etherfold.etherplay.io`. For now on the VPS (h_C-zjCrBy, DM4: a Worker that folds does not exist, etherfold ADR-0091): `etherfold run` per app, behind Caddy. Cloudflare as the read tier, with the VPS writing, is DM9. A later page of the app queries it (DM7).
- **The VPS is a box of `etherplay-boxes`** (h_C-zjCrBy, h_DX-uKDv0), a new private repository on my-boxes' pattern (NixOS, nixos-anywhere, colmena, sops-nix): `etherplay-01` runs the indexers and the trigger service. The demo is its app `jolly-roger-demo` (its indexer's name and its trigger-service app), from `pnpm --filter ./web notifier:build demo`.
- **The services, each one deployment serving several apps, under etherplay.io**:
  - waxdb: `waxdb.etherplay.io` (today `waxdb.rim.workers.dev`);
  - missiv: `missiv.etherplay.io` (today `api.missiv.dev`, which the human then retires);
  - push-notification-server: `push.etherplay.io`, its Cloudflare Worker, not deployed yet;
  - the trigger service: one instance serving several apps (etherfold ADR-0101), `triggers.etherplay.io`, on the VPS;
  - the faucet: `faucet.etherplay.io`.

## Open (see each step)

- Nothing; DM4 settled the indexer's host (above).

The operator's part is a guide of its own: `demo-services.md`.

## The prompt for a step

`session_spawn(folder: /home/wighawag/dev/github/wighawag/jolly-roger, role: demo/<step id in lower case>, model: aireiter/claude-opus-5-5, prompt: <this block, verbatim>)`.

```
You are a session of the demo relay. Fetch (`git -C ~/dev/github/wighawag/jolly-roger fetch origin --prune`) and read jolly-roger origin/work docs/plans/demo.md in full, and docs/plans/demo-services.md. Take the next step: the first whose box is unticked, is yours (not "the human's") and whose prerequisites hold; for a human's step that blocks it, ask the human with human_ask whether it is done. Call session_register with role demo/<that step id, lower case>. Read origin/work docs/plans/README.md (the maintainer's policy), ~/.pi/agent/AGENTS.md and the AGENTS.md of each repo you touch; for a cascade, /home/wighawag/.agents/skills/reconcile-template-tree/SKILL.md and README's "Cascade rules".

Do that ONE step: re-derive against today's origin heads; bring every open decision to the human with human_ask as numbered recommendations; build test-first where there is behaviour; a read-only reviewer subagent (model aireiter/claude-opus-5-5, with the README's command-cost rules) before each push; ask for every push and every human gate. Record the step on a branch tf-<step id>/work of jolly-roger from the fresh origin/work (tick it, "As built" in ten lines at most, a Progress log entry in five at most, fix any later step it changed), and push it (asked). If a step up to DM6 remains, spawn its session with this prompt (the plan's copy, verbatim), then end your turn; after DM6, notify the human with assistant_notify (DM7 and DM8 start only on the human's word). No em dashes; no hard-wrapped Markdown prose.
```

## Steps

- [x] **DM1**: the `demo` branch (mine): the three stems merged, conflicts by intent, its `.offshoot-divergences` section, the `offshoot` entry, the rocketh environment `demo` (Sepolia), `web/.env.demo` with the endpoints (a placeholder where one is open), the IPNS workflow, a `README.demo.md` (what it shows, the services it needs, not a template to adopt). Every verify and the e2e green. Pushed after DM3, since `pnpm build demo` (the workflow's) needs the deployment. Push: asked.
- [x] **DM2**: the services' domains (the human's, at Cloudflare, by `demo-services.md` sections 1 to 3): `waxdb.etherplay.io`, `push.etherplay.io` (the push Worker deployed, its schema applied with `--remote`, the VAPID keys and two tokens for `demo.etherplay.io`, the trigger service's and missiv's), `missiv.etherplay.io` (`SERVER_ORIGIN`, its push token). The human sends back the VAPID PUBLIC key, which a DM session puts in `web/.env.demo`. No secret passes through a session.
- [x] **DM3**: the contracts on Sepolia, environment `demo` (the human's, `demo-services.md` section 4, in the worktree of `tf-DM1/demo`). Then a DM session commits `contracts/deployments/demo/` (and the VAPID key, if DM2 is done) on `demo` and pushes it (asked: the first push PUBLISHES, through `ipfs-pin.yml`), and reads the run's IPNS name for DM5.
  - As built (DM2 and DM3, 2026-12-08): the human set up `waxdb.etherplay.io` and `push.etherplay.io` (VAPID keys, `PUSH_TOKENS`) and the missiv domain. DM3's session did missiv's part on the human's word: the 0.5 `missiv-db` replaced by a migrated 0.6 one, `SESSION_SECRET` set unsaved, `[vars]` `SERVER_ORIGIN` and `PUSH_SERVER_URL`, deployed (missiv `main` 60d6246, whose `pnpm dev` and tests unset both vars). The human then set missiv's `PUSH_TOKENS`.
  - The human deployed GreetingsRegistry on Sepolia, environment `demo` (`0x6e930C995CB20aDFfC5653de535a51F18Ad7C000`, block 0xbb9f46). `demo` was pushed at b6fa7376 with that deployment and the VAPID key in `web/.env.demo`.
  - The first publish needed a one-time `pinnace authorize jolly-roger-demo` by the human (a new `ipns` site; the master stays theirs). It then published: IPNS name `k51qzi5uqu5djkv9gnl4xruzpr1gaphnduj5lk3bujijvhzpufa2743wce5sb9` (CID bafybeidjalckgwazswttml4eype7ivvmi25tg7iircdngtmopjliy6vdly).
  - Later (the human: "later"): `ipfs-pin.yml` publishes even when `test.yml` is red, and uses pinnace's action at `@main`, unpinned.
- [x] **DM4**: the indexer and the triggers, written: the box `etherplay-01` of `etherplay-boxes` runs `etherfold run` of the demo's processor (`etherfold.etherplay.io/jolly-roger-demo/...`) and the trigger service with the demo as its app (`triggers.etherplay.io/jolly-roger-demo/...`); `demo` names it in `PUBLIC_NOTIFIER`.
  - As built (2026-12-08): the planned Worker that folds does not exist (etherfold `platforms/cf-worker` hosts no processor; ADR-0091), so on the human's word (h_C-zjCrBy, h_DX-uKDv0) everything runs on the VPS, declared in a new private repo `etherplay-boxes` (AGPL-3.0) on my-boxes' pattern.
  - `demo` (69f8c0a8): `web/notifier/triggers.ts`, the app's triggers as a function of `source.json`, bundled by `build.mjs` to `.generated/triggers.js` (imports nothing), used by `serve.ts` too; `PUBLIC_NOTIFIER=https://triggers.etherplay.io/jolly-roger-demo`; three `[demo]` divergences. Unit 1784 + 89, check, e2e (notifications, click, hand-off) green.
  - `etherplay-boxes` (ff65a09): `modules/etherfold.nix` (per app `etherfold run` on 127.0.0.1, one `etherfold-triggers` for all, Caddy routes, `/<app>/ingest` and `/admin` not public), `packages/etherfold-services` (etherfold 0.13.0, triggers 0.3.1, from npm), `apps/jolly-roger-demo/`, `provision/` (birth, Hetzner, `mint-host-key.sh`), secrets as sops placeholders. `nix flake check` green; measured locally against Sepolia: the indexer folds and serves, the trigger service follows it and answers CORS for `https://demo.etherplay.io`, Caddy's routes as intended.
  - Its gate is 2 blocks below the tip (a push in seconds, not after Sepolia's finality).
- [x] **DM4b**: the box (the human's), by `etherplay-boxes` README "Birth of a box": mint its host key, fill `secrets/etherplay-01/etherfold.env` (a Sepolia RPC URL, the trigger service's push token of DM2), birth `etherplay-01` on Hetzner, the DNS-only records `etherfold`, `triggers` and `etherplay-01` of `etherplay.io`. Then `https://etherfold.etherplay.io/jolly-roger-demo/status` is healthy.
- [x] **DM5**: the names (the human's, `demo-services.md` section 5), from the IPNS name of DM3's first publish (`k51qzi5uqu5djkv9gnl4xruzpr1gaphnduj5lk3bujijvhzpufa2743wce5sb9`): `demo.etherplay.io` on Vercel, building `demo` on every push, and `demo.jolly-roger.eth` created with its contenthash `ipns://k51qzi5uqu5djkv9gnl4xruzpr1gaphnduj5lk3bujijvhzpufa2743wce5sb9`. From then on a push to `demo` updates both (IPNS through the workflow, Vercel by its own build).
  - As built (DM4b and DM5, the human's, checked by DM6's session 2026-12-09): `etherfold.etherplay.io/jolly-roger-demo/status` healthy, `triggers.etherplay.io` answers CORS for `https://demo.etherplay.io`, `demo.jolly-roger.eth.limo` serves the IPNS build. `demo.etherplay.io` first answered behind Vercel Authentication (turned off by the human).
  - Vercel's builds after the first fail: its cached `node_modules` skips `web`'s `prepare`, so the PWA icons (`static/pwa`, gitignored) are missing and prerendering fails on `/pwa/favicon.svg`; and its checkout is `-dirty` (`.pnpm-store/`, `.vercel/`, and `vercel.json`, which Vercel rewrites). On the human's word: no `vercel.json` (as `main` decided in e8eed245; `demo` 530c3225, a reload of an explorer link then gets `404.html`, status 404), no `SVELTEKIT_VERSION_NAME`, and DM11 before DM6.
- [x] **DM11** (before DM6, on the human's word, 2026-12-09: "this is the real solution"): at template-svelte, the root of the tree, `web`'s `build` generates the PWA icons itself (before `vite build`; each node keeps its own `pwag` source, jolly-roger's is `static/icon.svg`), so a build with a cached install works; and `.pnpm-store/` and `.vercel/` in the root `.gitignore`, so a Vercel build is not `-dirty`. Test-first where it can be, then ONE cascade down to `demo` and every node below template-svelte (README's "Cascade rules"; voxlings excluded). Then the Vercel Build Command is `pnpm build demo` again (the human's, `demo-services.md` section 5), and `demo.etherplay.io` serves the latest `demo` without `-dirty`.
  - As built (2026-12-09): template-svelte 036f2ee: `web`'s script is `generate-pwa-icons` (was `generate-pwa-icons-and-tags`, the jolly-roger line's name already), `build` is `pnpm generate-pwa-icons && vite build`, and the root `.gitignore` lists `.pnpm-store/` and `.vercel/`; `web/test/build-makes-pwa-icons.test.ts` pins both (red first, 4 of 4).
  - One cascade, 41 nodes, previews `tf-DM11/*`: every node's `build` starts with `pnpm generate-pwa-icons &&` (its own source kept: svg from jolly-roger down, png at reveal-or-die, bomber-world and stratagems); jolly-roger's stale `-and-tags` line and its `.offshoot-omissions` note about it gone; stratagems' `build` calls it instead of `pnpm run prepare`; wabisabi-website's `branding` and conquest-demo's `nix/lan.nix` renamed with it (ethereum-lan-node already called `generate-pwa-icons`).
  - Every verify green with `OFFSHOOT_STEM_REFS` (rocketh-website against a rocketh `origin/main` worktree); no lockfile changed, so no LAN hash. Measured: `pnpm build demo` with `static/pwa` deleted and `.pnpm-store/`, `.vercel/` present makes the icons, version `48445168` without `-dirty`.
  - Then (DM6's session): the human's Build Command is `pnpm build` (`ldrun --git` takes the mode `demo` from the branch). Still `-dirty`: Vercel writes an untracked `vercel.json` into its checkout (the human's one-off `git status --porcelain`); `demo` 3527e012 ignores `/vercel.json` (a `[demo]` divergence), and `demo.etherplay.io` serves `3527e01`, clean.
- [x] **DM6** (after DM4b, DM5 and DM11; with `demo-fixes.md`'s DF6): measured on the live site, in two browsers: sign in by email and by wallet, a greeting, a synced account on a second device, a push for a greeting, a direct message and its push, a reload with "do not ask again" off, a reload of an explorer tx link as the app makes it (`/explorer/tx/0x.../`, trailing slash) at `demo.etherplay.io` (`404.html`, status 404, since there is no `vercel.json`), and at `demo.jolly-roger.eth.limo` (expected broken until DM10: `work/notes/findings/redirects-200-rules-break-a-reload-of-the-apps-own-explorer-links.md`). Findings written here.
  - As built (2026-12-09, demo/dm6): every service answers (indexer healthy, triggers CORS for the origin, push, missiv, waxdb, accounts, faucet); an explorer tx reload at `demo.etherplay.io` is status 404 (both slash forms), at eth.limo 200. The human's first pass, triaged by an `etherplay-boxes` session: in Chrome missiv and the trigger service delivered pushes; in a hardened Firefox (`Sec-GPC: 1`) `pushManager.subscribe` fails (AbortError, Mozilla's push service) and missiv's register shows a 503 that is the app's service worker masking a network failure (a service worker fix in jolly-roger, that session's); waxdb's 404 `{"found":false}` is a fresh account's normal answer. Then the human: sign-in by email and sync on a second device work; DF1, DF2a, DF2b, DF3, DF4, DF5a, DF5b and DF7 hold. Found: Enter in the email field does not submit (DF8); iOS Safari in a tab says "cannot receive push" (Web Push needs a Home Screen app, DF9); from the Home Screen app, push register fails 400 on `subscription.expirationTime` (DF10); a direct message's push for another account says "Switch account" with nobody connected, and its button does nothing (DF12); "Join the chat" blanks the room's list while it reloads (DF13). Then the human: wallet sign-in, a greeting's push and its tap, a direct message and its push, a reload with "do not ask again" off, and the explorer reloads behave as expected at both sites (eth.limo with the slash broken until DM10). iOS push from a Home Screen app is DF10's check (the human's "go", h_avrrDvM6).
- [ ] **DM7** (later, not part of this demo's first publish): a page that queries the indexer's GraphQL API, beside the contracts page, at the branch that carries the indexer (`main`, since the conquest-tree plan's CB1a), so the demo and every node below it gain it. The demo's API is `https://etherfold.etherplay.io/jolly-roger-demo/graphql`; whether `etherfold run` answers CORS for `https://demo.etherplay.io` (or Caddy must) is to check then.
- [ ] **DM8** (later): push and messaging at `demo.jolly-roger.eth.limo` too. Possible, not free: the app there sets connect's `signingOrigin` to `https://demo.etherplay.io` (the wallet host then asks the user to let that page act for the demo, once `demo.etherplay.io` has recorded its consent, etherplay-connect's "Signing for another origin"; a wallet signs a message naming `demo.etherplay.io`), so the account is the same one; the app names its domain to the services by the signing origin rather than the page's (`#lib/push/sources.js`, `#lib/messaging/sources.js`); each service accepts requests from that second origin (CORS, and whatever origin check it makes, to verify per service). The Web Push subscription stays the page's own, so a push lands there.
- [ ] **DM10** (later, the human's choice 2026-12-09 over detecting `.eth.<tld>` hosts for the fragment form): at jolly-roger `main`, `web/static/_redirects` sends the explorer tx and address rules to `/404.html` (status 200), the fix of `work/notes/findings/redirects-200-rules-break-a-reload-of-the-apps-own-explorer-links.md`, with a check of a slashed reload; then a cascade.
- [ ] **DM9** (later): Cloudflare as the indexer's read tier, the VPS writing (the human: "worker to be dumb reader ... either a D1 remote-sql implementation or use a external db"), etherfold's idea note `a-worker-serves-reads-from-d1-while-node-folds-into-it`; then `etherfold.etherplay.io` moves to the Worker. And load balancing if the box is outgrown (h_DX-uKDv0).

## Progress log

### 2026-12-08, DM1

- Built in the planning session: `tf-DM1/demo` (local, 12fe3a0d; worktree `~/dev/worktrees/jolly-roger/tf-DM1/demo`): the three stems merged (unions in `dev/`, `web/package.json`, `web/.env.localhost`, the lists), its `[demo]` section, the environment `demo` (Sepolia), `web/.env.demo`, the IPNS workflow, `README.demo.md`. Verify green; e2e 96 of 96 after a fix at `with/messaging` (its panel test assumed the wallet-only first dialog).
- Pushed: the plan, the `offshoot` entry, the `with/messaging` fix. `demo` itself is pushed after DM3 (its workflow builds against the deployment); a DM session pushes it.
- `web/.env.demo` still lacks `PUBLIC_VAPID_PUBLIC_KEY` (DM2) and `PUBLIC_NOTIFIER` (DM4).

### 2026-12-08, DM2 and DM3

- DM2 done by the human, missiv's part (database, secret, vars, deploy) by DM3's session on their word; pushed missiv `main` f95fc65..60d6246.
- DM3: `demo` pushed (new branch, b6fa7376: the deployment and the VAPID key); published after the human's `pinnace authorize`, IPNS `k51qzi5uqu5djkv9gnl4xruzpr1gaphnduj5lk3bujijvhzpufa2743wce5sb9`.
- `web/.env.demo` still lacks `PUBLIC_NOTIFIER` (DM4). Next: DM4 (mine), DM5 (the human's) can start now.

### 2026-12-08, DM5 prepared (DM3's session)

- Cloudflare refused an IPFS gateway (code 1010); the human chose Vercel's Git integration for `demo.etherplay.io`. Plan and `demo-services.md` section 5 corrected.
- `demo` b6fa7376..9158d10a: `vercel.json` rewrites a reload of an explorer tx or address (both slash forms) to `404.html`, kept in step with the routes by a test; measured in Chromium against a local server applying it. The same reload breaks on IPFS gateways: `work/notes/findings/redirects-200-rules-break-a-reload-of-the-apps-own-explorer-links.md`.
- DM5 itself (Vercel project, DNS, ENS) stays the human's.

### 2026-12-08, DM4

- The Worker fold of the plan does not exist; on the human's word the indexer and the trigger service run on a VPS declared in a new private repo, `etherplay-boxes` (ff65a09), and the demo's app is `jolly-roger-demo` (`demo` 69f8c0a8, `PUBLIC_NOTIFIER`).
- Pushed (asked): `demo`, this plan, and `etherplay-boxes` created on GitHub (private).
- Next: DM4b and DM5 (the human's), then DM6.

### 2026-12-09, DM6 started (demo/dm6)

- DM4b and DM5 done by the human; the services answer. Measured headless: the explorer reload renders at `demo.etherplay.io` (both slash forms) and breaks at eth.limo with the slash (DM10).
- Vercel's builds fail after the first (no PWA icons from a cached install) and are `-dirty`. Pushed (asked) `demo` cfac805e..471137ef: no `vercel.json`, and `web/notifier/tsconfig.json` formatted (`test.yml` was red since DM4). The reviewer subagent hit rate limits (429) three times and never ran; the human said push.
- On the human's word DM11 (template-svelte: `build` makes the icons, `.gitignore`) comes before DM6; DM10 recorded. Next: DM11, then DM6 with the human's interactive checklist.

### 2026-12-09, DM11 (demo/dm11)

- template-svelte's `build` makes the PWA icons and its `.gitignore` lists `.pnpm-store/` and `.vercel/`, test-first; one cascade over 41 nodes, every verify green; pushed (asked).
- Next: the human sets Vercel's Build Command to `pnpm build demo`; then DM6 (its session is spawned).

### 2026-12-09, DM6 continued (demo/dm6)

- The human's Build Command is `pnpm build`; the build was `-dirty` from the `vercel.json` Vercel writes, now ignored at `demo` (3527e012, pushed on the human's word, reviewed clean); `demo.etherplay.io` serves `3527e01`, clean.
- A 13-line checklist given to the human; their first pass found Firefox-only failures (push subscribe, a 503 the service worker makes), triaged in an `etherplay-boxes` session, which fixes the service worker in jolly-roger. DM6 stays open for the rest of the checklist.
- The human's checks: email sign-in, sync, DF1 to DF7 hold; three new fixes added to `demo-fixes.md` (DF8 Enter submits email, DF9 Home Screen hint, DF10 iOS push register). DM6 waits for the rest and for DF10 (iOS push).

### 2026-12-09, DM6 done (demo/dm6)

- The human's remaining checks pass; DM6 ticked, iOS push moved to DF10's "done when" (h_avrrDvM6). DF10's session runs; DM7 and DM8 start only on the human's word.
