# The dev stack

What `pnpm start` runs, on which ports, and what a browser wallet makes of a local chain. The root [`README.md`](../README.md) covers the rest of the project.

This folder holds its pieces: the Zellij layouts (`zellij.kdl` for `pnpm start`, `zellij-attach.kdl` and `zellij-remote-chain.kdl` for `pnpm attach` and `pnpm remote-chain`), `session.mjs`, which names, opens and stops their sessions, `ports.env`, the ports, and `localup.json`, the chain as [localup](https://github.com/wighawag/localup) runs it.

## `pnpm start`: everything, locally

Runs everything locally:

- Local Ethereum node
- Contract compilation, deployment, and TypeScript build (all watching for changes)
- Web development server
- Svelte type checking

The app is at <http://localhost:5173> and the chain's RPC at `http://localhost:8545`, unless you moved them (see "Ports" below). It needs [Zellij](https://zellij.dev/); `pnpm stop` closes the session, from any terminal of the checkout.

The panes run their scripts with `grun` ([ghostrun](https://github.com/wighawag/ghostrun), a devDependency) instead of `pnpm`: grun sets up the script as `pnpm run` would, then becomes its command, so no pnpm process stays alive behind a pane (each `pnpm run` keeps about 145 MB, two for a root script that delegates to a package). The watchers re-run their scripts with `grun` too (a tenth of pnpm's start time), and a root script that delegates to a package is written with it (`grun --filter ./contracts node:local`): grun runs a script line as written, so a `pnpm` in it would be a real pnpm. No pane, and no script a pane reaches, leaves a pnpm running: the template's CI checks that with [templint](https://github.com/wighawag/templint), the maintainer's tool rather than a dependency (`npx -y templint@0.1` runs it in a checkout). Start the layouts with `pnpm start` (or `pnpm localup start`), which puts the project's `node_modules/.bin`, and so `grun`, in the panes' PATH; a session started some other way needs ghostrun installed globally. `start` is `pnpm zellij`, so a pnpm stays in your terminal while the layout runs; with ghostrun installed globally, `grun zellij` opens the same layout without it.

## A local chain restarts empty, and browser wallets do not notice

Every `pnpm start` (and every restart of the `local node` pane) is a NEW chain under the same chain id, 31337. MetaMask and Rabby cache nonces per chain id, so after a restart they sign with a nonce the new chain has not reached and the transaction never mines. The burner wallet (the default) asks the node for every nonce and is not affected. With a browser wallet it depends on whether the app has a node of its own:

- **With one (`PUBLIC_NODE_URL`, the dev stack's default)**, the app gives each of its sends the node's nonce on a local dev chain id, and MetaMask uses it, so they mine. A wallet that ignores that nonce still strands them, and a banner says so after the send. What you send from the wallet itself is not covered.
- **Without one (wallet-only, below)**, the wallet's nonce is used, as on a live network, and a banner says it is stale, before the send when the wallet reports its own count (MetaMask does).

What else helps:

- **The default**: when a browser wallet is connected and the chain was reset since you last saw it, the app says so before you send ("This dev chain was reset"), with the remedy: in MetaMask, Settings, Advanced, "Clear activity tab data"; in another wallet, its option to reset or clear the account's pending transactions. "Got it" hides it until the next reset.
- **A fresh chain id on every start** (opt-in): put `DEV_CHAIN_ID=fresh` in `contracts/.env.local`. Each start of the node then picks a new id in rocketh's local dev range (`31337` followed by the seconds since 2026-01-01 UTC), so the wallet meets a chain it has no history for. Everything else follows the node: the deploy (the previous records are moved to `contracts/deployments/localhost/.previous/`), the export, the app (a full reload), the faucet. The cost, per restart: the wallet asks to add the network and to connect the site again, and keeps every old network in its list. Each one is named after the project (the root `package.json`'s `name`) and its start time (`<name> (dev) 12-02 09:41`) and has its own RPC URL (`...:8545/?chainId=<id>`). Remove old ones in MetaMask from the network picker (the network's menu, "Delete"), in Rabby from its list of custom networks.
- `DEV_CHAIN_ID` also takes `31337`, `1337` or an id in that range; anything else is refused, so a typo cannot give the dev node a real network's id. The e2e suite pins it empty (31337); `pnpm --filter ./web test:e2e:dev-chain-id` runs a smoke test on `313370000000001`.
- **MetaMask 13.55 and later** give a site no account on a network it added while connected, so every send there was refused ("The requested method and/or account has not been authorized by the user", no prompt; [MetaMask/metamask-extension#47773](https://github.com/MetaMask/metamask-extension/issues/47773), open). A fresh chain id is such a network every time. Since `@etherplay/connect` 0.22 the app handles it: right after MetaMask adds the network, MetaMask asks you to connect the site again ("Connect this website", the app's network window says why); accept and sends work. If you refuse it, sends on that network keep failing until you disconnect the site in MetaMask (the site's menu, "Disconnect") and connect again. Once MetaMask fixes the bug, nothing more is asked.

## The app as its users run it: wallet-only

A deployed app may have no node of its own and read the chain only through the user's wallet. To run the dev stack that way, empty the app's node in `web/.env.localhost.local` (`web/.env.local` is not enough: `.env.localhost` ranks above it):

```bash
PUBLIC_NODE_URL=
```

Where `web/.env` sets `PUBLIC_WALLET_HOST` (hosted sign-in, by email or a social account), empty it there too: such an account has no wallet to send through, so the app refuses to start without a node of its own. The burner wallet goes with it (it needs that node), so use a browser wallet. The app then reads nothing until the wallet is connected, and everything through the wallet after that. While the wallet is on another network, before you accept the switch, reads still go to the URL the wallet is given for the chain (`PUBLIC_CHAIN_INFO_NODE_URL`).

Two things still ask the dev node directly, at `PUBLIC_DEV_NODE_URL`: the check for a stale wallet nonce (above), which compares and warns, and the Solidity debugger, for its traces. The app gets no data and no nonce from it. Empty it as well (`PUBLIC_DEV_NODE_URL=`) to switch both off.

## Ports, and several checkouts at once

The dev stack's ports are declared once, in `dev/ports.env`: `PORT_RPC` (purgatory, 8545, the endpoint wallets, the app and deploys use), `PORT_NODE` (the node behind it, 8546), `PORT_FAUCET` (34010) and `PORT_WEB` (vite, 5173). Every package's `.env` loads that file through ldenv (`LDENV_EXTRA_FILES=../dev/ports.env,../.localup/env`), so a `.env` value writes `${PORT_RPC}` and a script `@@PORT_RPC`, never with a default of its own. Every port the repo uses is declared there; no zellij pane, script, dev `.env` or compose file writes a port of its own (a fixed port `localup` could not move; a deliberate one carries a `dev-ports: fixed <reason>` comment); and a service's code default holding a port (`env.X ?? 'http://127.0.0.1:8545'`) is backed by an `X=` line in the `.env` ldenv loads for it. templint checks these rules too, in the template's CI. To move a port for yourself, set it in the package's `.env.local` (`contracts/.env.local` and `web/.env.local` for the stack's two packages).

To run two projects, or two checkouts of one project, side by side, start the stack with [localup](https://github.com/wighawag/localup) instead (a devDependency, so `pnpm localup ...`): `pnpm localup start` gives this checkout its own block of ports, its own zellij session and a state directory, writes them to `.localup/env` (ignored by git, read by every package through the line above) and runs `pnpm start`. `pnpm stop`, `pnpm contracts:deploy` or `pnpm web:dev` typed in any terminal of that checkout then use the same ports and session; `pnpm localup status` shows them, `pnpm localup stop` stops the stack. Nothing is exported to your shell. Without localup, `.localup/env` does not exist and every port is `dev/ports.env`'s.

With localup the chain is configured by `dev/localup.json`, for [localup-ethereum](https://github.com/wighawag/localup-ethereum) (also a devDependency): each start gets a new state directory (`STATE_DIR`, under `.localup/state/`) and its own chain id in the local dev range (`DEV_CHAIN_ID`, `31337` followed by the seconds since 2026), so a browser wallet never signs with a stale nonce and two checkouts are two networks, at the cost of an add-network and a connect prompt per start. The node runs through `localup-ethereum node` (`contracts`' `node:local`), which is the usual hardhat node unless localup asks for anvil. purgatory keeps its database in `STATE_DIR` (`contracts/purgatory.db` without localup) and wipes it itself when the chain changes; the faucet keeps its limits in `STATE_DIR` too (in memory without localup).

`pnpm localup start --persistent` keeps the chain instead: it runs [anvil](https://getfoundry.sh) in the node pane with its state in the last persistent state directory, so a restart keeps the deployments (the deploy says `reusing`), the accounts' nonces (no stale nonce in a wallet), the faucet's limits and purgatory's history, and needs no new prompt. `pnpm stop` makes anvil save its state, and the next `pnpm localup start --persistent` (remembered, so `pnpm localup start` does) loads it. `pnpm localup reset` throws that chain away (the next start gets a new id and an empty directory), and `pnpm localup clean` deletes the state of old starts. It needs anvil 1.10 or later on your PATH (`foundryup`; nixpkgs' foundry is 1.7.1, too old, and the launcher refuses it). anvil's extra arguments are `ANVIL_ARGS` in `contracts/.env` (set to mine like the hardhat dev node does), overridable in `contracts/.env.local`. Each change of chain id moves rocketh's records of the previous chain to `contracts/deployments/localhost/.previous` and deploys again (at the same addresses, the deployments being deterministic).

When `MNEMONIC` is set (in `contracts/.env.local` or your shell), the dev node funds that mnemonic's accounts, hardhat and (since `localup-ethereum` 0.3) anvil alike. The local deploy signs with `MNEMONIC_localhost` and the faucet with `FAUCET_PRIVATE_KEY`, both of the test mnemonic in `contracts/.env`, so either leave `MNEMONIC` unset or set those two to match. Keep a mnemonic that holds anything real in `MNEMONIC_<network>`, which the node never reads: anvil shows its own in the process list. `MNEMONIC=SECRET` stops anvil from starting.
