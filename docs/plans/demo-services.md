# The demo's services: a step-by-step guide for the operator

What the human does for `demo.md` (DM2, DM3, DM5, DM4b), in order. Each step says where to run it, what to type, and how to check it worked. Every secret stays on your machine or in Cloudflare: never paste one into a session, a file in a repository, or a chat.

The demo's address is **`https://demo.etherplay.io`**. Every service names the app by it (push tokens, missiv, the trigger service), and so does sign-in (an account belongs to the origin it signed in on), so it must be a domain you control. `demo.jolly-roger.eth` serves the same commit, built separately, but push and messaging work only at `demo.etherplay.io`.

Before you start: a terminal with Node 24 and pnpm, logged in to Cloudflare (`pnpm wrangler login` once, in any of the checkouts below), and the `etherplay.io` zone in that Cloudflare account.

## 1. waxdb at `waxdb.etherplay.io`

1. Cloudflare dashboard: Workers & Pages, the waxdb Worker (the one serving `waxdb.rim.workers.dev`), Settings, Domains & Routes, Add, Custom domain: `waxdb.etherplay.io`.
2. Check: `curl -s -o /dev/null -w '%{http_code}\n' https://waxdb.etherplay.io/` answers (any HTTP code, not a connection error).

Nothing in waxdb names the app: it keys a record by its owner's key and namespace.

## 2. push-notification-server at `push.etherplay.io`

In `~/dev/github/wighawag/push-notification-server`, first `pnpm install && pnpm build` at the repository root (the Worker bundles the built server), then in `platforms/cf-worker`:

1. The database. `pnpm wrangler d1 list` must show `push-notification-db`. If it does not, create it (`pnpm wrangler d1 create push-notification-db`) and put the id it prints in `wrangler.toml` (`database_id`, under `[env.production]`; commit that change in push-notification-server). Then apply the schema to the REMOTE database:
   ```sh
   pnpm wrangler -e production d1 execute push-notification-db --remote --file=node_modules/@push-notification/server/src/schema/sql/db.sql
   ```
   (`pnpm init-db` does the same without `--remote`, so on the local copy only.)
2. The Web Push key pair, once (a new pair orphans every device registered with the old one). This prints two lines; keep them in your password manager:
   ```sh
   node -e "const c=require('crypto');const {privateKey}=c.generateKeyPairSync('ec',{namedCurve:'prime256v1'});const j=privateKey.export({format:'jwk'});console.log('VAPID_PUBLIC_KEY='+Buffer.concat([Buffer.from([4]),Buffer.from(j.x,'base64url'),Buffer.from(j.y,'base64url')]).toString('base64url'));console.log('VAPID_PRIVATE_KEY='+j.d)"
   ```
   The Worker does not exist yet, so wrangler asks whether to create it on the first `secret put`: answer yes.
   ```sh
   pnpm wrangler -e production secret put VAPID_PUBLIC_KEY     # paste the public value
   pnpm wrangler -e production secret put VAPID_PRIVATE_KEY    # paste the private value
   pnpm wrangler -e production secret put VAPID_SUBJECT        # mailto:<your address>
   pnpm wrangler -e production secret put PUBLIC_ORIGIN        # https://push.etherplay.io
   ```
3. Two tokens for the demo, one for each service that pushes for it (the trigger service and missiv). For each, run:
   ```sh
   node -e "const c=require('crypto');const t=c.randomBytes(32).toString('hex');console.log('token: '+t);console.log('hash:  '+c.createHash('sha256').update(t).digest('hex'))"
   ```
   (No `openssl` on telemaque: this is node's. The hash is the SHA-256 of the token's text, in hex, as the push server computes it.) Keep each token (the service will need it: missiv in step 3, the trigger service in DM4) and its hash. Then:
   ```sh
   pnpm wrangler -e production secret put PUSH_TOKENS
   # paste: demo.etherplay.io:<hash of the trigger service's token>,demo.etherplay.io:<hash of missiv's token>
   ```
   (Another app later is more entries in the same list: `<its host>:<hash>`.)
4. Deploy, then give it its domain:
   ```sh
   pnpm deploy:production
   ```
   Cloudflare dashboard: the Worker `push-notification-cf-worker-production`, Settings, Domains & Routes, Add, Custom domain: `push.etherplay.io`.
5. Check: `curl -s https://push.etherplay.io/api/` (or `/`) answers rather than failing to connect. Give the VAPID PUBLIC key (it is public) to the DM session that asks: it goes in the demo's `web/.env.demo`.

## 3. missiv at `missiv.etherplay.io`

In `~/dev/github/wighawag/missiv`, first `pnpm install && pnpm build` at the repository root, then in `platforms/cf-worker`. If the deployed Worker predates missiv 0.6, first follow `platforms/cf-worker/README.md`'s "Deploying" sections 1 and 2 (the database replaced, `SESSION_SECRET` set: without it every authenticated route is refused). Done for the demo by DM3's session on 2026-12-08 (missiv `main` 60d6246: the 0.6 database, `SESSION_SECRET` unsaved, the `[vars]` below, deployed); the human added the domain (step 1) and set `PUSH_TOKENS` (step 3); what remains is step 6, retiring `api.missiv.dev`.

1. Cloudflare dashboard: the Worker `missiv-server`, Settings, Domains & Routes, Add, Custom domain: `missiv.etherplay.io`.
2. In `wrangler.toml`, a `[vars]` table (add it if absent; a deploy applies it and replaces what the dashboard holds):
   ```toml
   [vars]
   SERVER_ORIGIN = "https://missiv.etherplay.io"
   PUSH_SERVER_URL = "https://push.etherplay.io"
   ```
   Requests are signed for `SERVER_ORIGIN`, so a client still using `api.missiv.dev` stops working at this point: move or retire it.
3. Its push token for the demo (missiv's token from step 2.3):
   ```sh
   pnpm wrangler secret put PUSH_TOKENS
   # paste: demo.etherplay.io=<missiv's token>
   ```
   (missiv writes `<host>=<token>`, with `=`; the push server writes `<host>:<hash>`.)
4. `pnpm migrate:remote && pnpm run deploy` (`pnpm run deploy`, not `pnpm deploy`, which is pnpm's own command), then check `curl -s -o /dev/null -w '%{http_code}\n' https://missiv.etherplay.io/api/`.
5. Commit the `wrangler.toml` change in missiv.
6. When nothing uses `api.missiv.dev` any more, remove its route or custom domain.

## 4. The contracts on Sepolia (DM3)

`with/local-signer` has no Sepolia deployment: the one on `main` is main's contracts, without `setMessageFor` or the delegation (that is why `with/local-signer` omits `contracts/deployments/sepolia`). So the demo deploys its own, in its environment `demo`. Every contract is deterministic, so a later Sepolia deployment of `with/local-signer` with the same deployer mnemonic gets the same addresses (the proxies' owner is the deployer's admin account).

1. A Sepolia account with some Sepolia ETH (from `faucet.etherplay.io`), its mnemonic in `contracts/.env.local` of the worktree `~/dev/worktrees/jolly-roger/tf-DM1/demo` (the `demo` branch; done 2026-12-08, and `demo` pushed at b6fa7376):
   ```sh
   ETH_NODE_URI_demo=<a Sepolia RPC URL>
   MNEMONIC_demo="<the deployer's mnemonic>"
   ```
2. At the checkout's root: `pnpm install && pnpm contracts:deploy demo`.
3. Check: `contracts/deployments/demo/` now holds the records (`GreetingsRegistry.json` and the others). Say so: a DM session commits them and pushes `demo` (on your word, since that push publishes).

## 5. The site: IPNS, `demo.jolly-roger.eth`, and `demo.etherplay.io` on Vercel (DM5)

After `demo` is pushed (once step 4 is done), its workflow builds the app and publishes it with pinnace in `ipns` mode, as the site `jolly-roger-demo`; it needs the repository secret `PINNACE_HOST_PUBLISHER_TOKEN`, which jolly-roger already has (the `website` branch uses it). The run's summary prints the site's IPNS name (`k51...`). A new `ipns` site first needs `pinnace authorize jolly-roger-demo` once, from your machine with the master. Both done 2026-12-08: the name is `k51qzi5uqu5djkv9gnl4xruzpr1gaphnduj5lk3bujijvhzpufa2743wce5sb9`, the one to use below.

1. `demo.etherplay.io` on Vercel (Cloudflare refuses an IPFS gateway on this account: "Account is not entitled to create ipfs hostnames", code 1010). Vercel builds `demo` itself on every push, through its Git integration; no token goes in the repository. A new Vercel project, imported from `wighawag/jolly-roger`:
   - Root directory: the repository root. Framework preset: Other. Install command: `pnpm install --frozen-lockfile`. Build command: `pnpm build` (`ldrun --git` takes the mode `demo` from the branch; the build's version is the commit, read from git by `web/kit.config.ts`, and `demo` ignores the `vercel.json` Vercel writes, so it is not `-dirty`). Vercel's cached install skips `web`'s `prepare`, so `build` makes the PWA icons itself (since DM11). Output directory: `web/build`. Node.js 24 (the root `package.json` asks `>=24`). Environment variable `ENABLE_EXPERIMENTAL_COREPACK=1`, so Vercel uses the root `package.json`'s `packageManager` (pnpm 11) rather than the pnpm it guesses from the lockfile.
   - Git: production branch `demo`. Ignored Build Step, so the other branches of jolly-roger build nothing: `if [ "$VERCEL_GIT_COMMIT_REF" = "demo" ]; then exit 1; else exit 0; fi` (exit 0 skips the build).
   - Domains: add `demo.etherplay.io`, then at Cloudflare (zone `etherplay.io`) the DNS record Vercel shows, DNS only (grey cloud: Vercel issues the certificate).
   - There is no `vercel.json` (Vercel does not read `web/static/_redirects`): a path with no file, a reload of an explorer tx or address included, gets the SPA fallback `404.html`, which renders the route, with status 404.
   - The import screen sets neither the production branch nor the Ignored Build Step, so the deploy it starts builds `main` and fails (no `deployments/demo` there): expected. Once both are set, Redeploy (or push to `demo`).
2. ENS: in the ENS app, create the subname `demo` of `jolly-roger.eth` and set its content hash to `ipns://<the k51... name>`. Once: a publish never touches it again.
3. Check: `https://demo.etherplay.io` and `https://demo.jolly-roger.eth.limo` both show the demo, and both print `VERSION:` with the same commit in the browser console.

## 6. The indexer and the trigger service: the box `etherplay-01` (DM4b)

They run on a NixOS box declared in `etherplay-boxes` (private, `~/dev/github/wighawag/etherplay-boxes`), whose README is the guide: its "Birth of a box" (mint the host key, fill the secrets, birth it on Hetzner, the DNS records) and its "Converge". For the demo you need:

1. In `secrets/etherplay-01/etherfold.env` (with `sops`, never in a chat): `RPC_URL_11155111`, a Sepolia JSON-RPC URL that allows `eth_getLogs` over ranges (the indexer fetches from it, the trigger service's gate reads its tip), and `PUSH_TOKEN_JOLLY_ROGER_DEMO`, the trigger service's token of step 2.3 (the token itself; its hash is already in the push server's `PUSH_TOKENS`).
2. In Cloudflare, the `etherplay.io` zone: `A` records `etherfold`, `triggers` and `etherplay-01` to the box's IPv4, DNS only (grey cloud), so Caddy gets their certificates.
3. Check: `curl -s https://etherfold.etherplay.io/jolly-roger-demo/status` answers `"healthy":true`, and on the box `sudo etherfold-triggers-ctl status` names `jolly-roger-demo`.

When the demo's contracts or its processor change, refresh the box's copy of the app (`etherplay-boxes` README, "jolly-roger's demo") and converge; once the new generation is promoted, the trigger service pauses the app until `sudo etherfold-triggers-ctl resume --app jolly-roger-demo` on the box.
