# The demo's services: a step-by-step guide for the operator

What the human does for `demo.md` (DM2, DM3, DM5), in order. Each step says where to run it, what to type, and how to check it worked. Every secret stays on your machine or in Cloudflare: never paste one into a session, a file in a repository, or a chat.

The demo's address is **`https://demo.etherplay.io`**. Every service names the app by it (push tokens, missiv, the trigger service), and so does sign-in (an account belongs to the origin it signed in on), so it must be a domain you control. `demo.jolly-roger.eth` serves the same build, but push and messaging work only at `demo.etherplay.io`.

Before you start: a terminal with Node 24 and pnpm, logged in to Cloudflare (`pnpm wrangler login` once, in any of the checkouts below), and the `etherplay.io` zone in that Cloudflare account.

## 1. waxdb at `waxdb.etherplay.io`

1. Cloudflare dashboard: Workers & Pages, the waxdb Worker (the one serving `waxdb.rim.workers.dev`), Settings, Domains & Routes, Add, Custom domain: `waxdb.etherplay.io`.
2. Check: `curl -s -o /dev/null -w '%{http_code}\n' https://waxdb.etherplay.io/` answers (any HTTP code, not a connection error).

Nothing in waxdb names the app: it keys a record by its owner's key and namespace.

## 2. push-notification-server at `push.etherplay.io`

In `~/dev/github/wighawag/push-notification-server/platforms/cf-worker`, after `pnpm install` at the repository root:

1. The database. `pnpm wrangler d1 list` must show `push-notification-db`. If it does not, create it (`pnpm wrangler d1 create push-notification-db`) and put the id it prints in `wrangler.toml` (`database_id`, under `[env.production]`). Then apply the schema to the REMOTE database:
   ```sh
   pnpm wrangler -e production d1 execute push-notification-db --remote --file=node_modules/@push-notification/server/src/schema/sql/db.sql
   ```
   (`pnpm init-db` does the same without `--remote`, so on the local copy only.)
2. The Web Push key pair, once (a new pair orphans every device registered with the old one). This prints two lines; keep them in your password manager:
   ```sh
   node -e "const c=require('crypto');const {privateKey}=c.generateKeyPairSync('ec',{namedCurve:'prime256v1'});const j=privateKey.export({format:'jwk'});console.log('VAPID_PUBLIC_KEY='+Buffer.concat([Buffer.from([4]),Buffer.from(j.x,'base64url'),Buffer.from(j.y,'base64url')]).toString('base64url'));console.log('VAPID_PRIVATE_KEY='+j.d)"
   ```
   ```sh
   pnpm wrangler -e production secret put VAPID_PUBLIC_KEY     # paste the public value
   pnpm wrangler -e production secret put VAPID_PRIVATE_KEY    # paste the private value
   pnpm wrangler -e production secret put VAPID_SUBJECT        # mailto:<your address>
   pnpm wrangler -e production secret put PUBLIC_ORIGIN        # https://push.etherplay.io
   ```
3. Two tokens for the demo, one for each service that pushes for it (the trigger service and missiv). For each, run:
   ```sh
   TOKEN=$(openssl rand -hex 32); echo "token: $TOKEN"; printf %s "$TOKEN" | sha256sum | cut -d' ' -f1
   ```
   Keep each token (the service will need it: missiv in step 3, the trigger service in DM4) and its hash. Then:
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
5. Check: `curl -s https://push.etherplay.io/api/` (or `/`) answers rather than failing to connect. Tell me the VAPID PUBLIC key (it is public): it goes in the demo's `web/.env.demo`.

## 3. missiv at `missiv.etherplay.io`

In `~/dev/github/wighawag/missiv/platforms/cf-worker`:

1. Cloudflare dashboard: the Worker `missiv-server`, Settings, Domains & Routes, Add, Custom domain: `missiv.etherplay.io`.
2. In `wrangler.toml`, under `[vars]` (`pnpm deploy` applies them and replaces what the dashboard holds):
   ```toml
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
4. `pnpm deploy`, then check `curl -s -o /dev/null -w '%{http_code}\n' https://missiv.etherplay.io/api/`.
5. Commit the `wrangler.toml` change in missiv.
6. When nothing uses `api.missiv.dev` any more, remove its route or custom domain.

## 4. The contracts on Sepolia (DM3)

`with/local-signer` has no Sepolia deployment: the one on `main` is main's contracts, without `setMessageFor` or the delegation (that is why `with/local-signer` omits `contracts/deployments/sepolia`). So the demo deploys its own, in its environment `demo`. Every contract is deterministic, so a later Sepolia deployment of `with/local-signer` gets the same addresses.

1. A Sepolia account with some Sepolia ETH (from `faucet.etherplay.io`), its mnemonic in `contracts/.env.local` of a checkout of the `demo` branch (I push the branch for this, or you use my worktree `~/dev/worktrees/jolly-roger/tf-DM1/demo`):
   ```sh
   ETH_NODE_URI_demo=<a Sepolia RPC URL>
   MNEMONIC_demo="<the deployer's mnemonic>"
   ```
2. At the checkout's root: `pnpm install && pnpm contracts:deploy demo`.
3. Check: `contracts/deployments/demo/` now holds the records (`GreetingsRegistry.json` and the others). Tell me, and I commit them on `demo`.

## 5. The site: IPNS, `demo.etherplay.io` and `demo.jolly-roger.eth` (DM5)

After I push `demo` (once step 4 is done), its workflow builds the app and publishes it with pinnace in `ipns` mode, as the site `jolly-roger-demo`; it needs the repository secret `PINNACE_HOST_PUBLISHER_TOKEN`, which jolly-roger already has (the `website` branch uses it). The run's summary prints the site's IPNS name (`k51...`).

1. DNSLink for `demo.etherplay.io`, in the `etherplay.io` zone: a TXT record named `_dnslink.demo` with the value `dnslink=/ipns/<the k51... name>`.
2. Cloudflare dashboard: Web3, Create Gateway: hostname `demo.etherplay.io`, type IPFS DNSLink. (Usage-billed, included up to 50 GB a month on every plan.) Cloudflare then serves the site at `https://demo.etherplay.io`, following the IPNS name on every publish.
3. ENS: in the ENS app, create the subname `demo` of `jolly-roger.eth` and set its content hash to `ipns://<the k51... name>`. Once: a publish never touches it again.
4. Check: `https://demo.etherplay.io` and `https://demo.jolly-roger.eth.limo` both show the demo.

## Then (DM4, written when I have built it)

The indexer at `etherfold.etherplay.io` (a Worker on D1 with the demo's processor), and, on the Hetzner VPS, the fetcher feeding it and the trigger service at `triggers.etherplay.io`. That part needs a Worker I prepare first; its guide will follow the same shape as this one. It will use the trigger service's token from step 2.3.
