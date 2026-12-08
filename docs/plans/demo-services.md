# The demo's services: what the operator runs (DM2 to DM4 of `demo.md`)

Commands for the human, who holds the Cloudflare account, the VPS and every secret. Nothing here is run by an agent, and no secret is written to this repository or passes through a session. `APP` is the demo's canonical origin, the one every service names it by (see `demo.md`, "Open"); written below as `https://demo.jolly-roger.eth.limo`.

## waxdb at `waxdb.etherplay.io` (DM2)

The existing Worker (`waxdb.rim.workers.dev`) gains a custom domain: Cloudflare dashboard, the Worker, Settings, Domains & Routes, Add, Custom domain `waxdb.etherplay.io`. waxdb keys records by their owner key and namespace, so nothing names the demo.

## missiv at `missiv.etherplay.io` (DM2, then DM4)

In `missiv/platforms/cf-worker`:

1. Add the custom domain `missiv.etherplay.io` to the Worker `missiv-server` (as above).
2. `wrangler.toml` `[vars]`: `SERVER_ORIGIN = "https://missiv.etherplay.io"` (request signatures name it, so the clients of `api.missiv.dev` must move with it) and `PUSH_SERVER_URL = "https://push.etherplay.io"`. Then `pnpm deploy`.
3. Once push.etherplay.io exists: `pnpm wrangler secret put PUSH_TOKENS` with `<the demo's host>=<the token the push server issued missiv for it>`, comma-separated beside any other app's (missiv names an app by its bare host: `demo.jolly-roger.eth.limo`).
4. Retire `api.missiv.dev` when nothing uses it.

## push-notification-server at `push.etherplay.io` (DM2)

In `push-notification-server/platforms/cf-worker` (its README):

```sh
# the Web Push keys, once
npx web-push generate-vapid-keys --json
pnpm wrangler -e production secret put VAPID_PUBLIC_KEY
pnpm wrangler -e production secret put VAPID_PRIVATE_KEY
pnpm wrangler -e production secret put VAPID_SUBJECT        # mailto:you@...

# one token per calling service and app domain: the trigger service's and missiv's for the demo
TOKEN=$(openssl rand -hex 32); echo "$TOKEN"                # keep it for that service
printf %s "$TOKEN" | sha256sum | cut -d' ' -f1              # its hash
pnpm wrangler -e production secret put PUSH_TOKENS          # "https://demo.jolly-roger.eth.limo:<hash>,https://demo.jolly-roger.eth.limo:<hash>"

pnpm wrangler -e production secret put PUBLIC_ORIGIN       # https://push.etherplay.io
pnpm init-db
pnpm deploy:production
```

Then add the custom domain `push.etherplay.io` to the Worker. The VAPID PUBLIC key goes in the demo's `web/.env.demo` (`PUBLIC_VAPID_PUBLIC_KEY`), which is public.

## The contracts (DM3)

In a checkout of the `demo` branch, with `contracts/.env.local` holding `ETH_NODE_URI_demo=<a Sepolia RPC>` and `MNEMONIC_demo="<the deployer's mnemonic>"` (funded on Sepolia):

```sh
pnpm contracts:deploy demo
```

Every contract is deterministic, so the addresses are `with/local-signer`'s on Sepolia. Commit `contracts/deployments/demo/` on `demo`.

## The indexer and the triggers (DM4)

To be written when DM4 starts, from etherfold's `platforms/cf-worker` (the indexer-server at `etherfold.etherplay.io`), `etherfold fetch` and `etherfold-triggers` on the VPS. What they will need from the operator: a D1 database, the VPS with Node 24, a Sepolia RPC for the fetcher, and the trigger service's push token above.
