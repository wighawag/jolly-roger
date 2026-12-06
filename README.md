# Full-Stack Onchain App Template

A production-ready template for building full-stack decentralized applications with [SvelteKit](https://svelte.dev/), [Hardhat v3](https://hardhat.org/), and [hardhat-deploy v2](https://github.com/wighawag/hardhat-deploy) with the [rocketh](https://github.com/wighawag/rocketh) deployment system.

## Why This Template?

This template extends the [template-ethereum-contracts](https://github.com/wighawag/template-ethereum-contracts) to include a fully configured web frontend, providing:

### Smart Contract Development

- **Hot Contract Replacement (HCR)**: The equivalent of HMR (Hot Module Replacement) for smart contracts. Edit your contracts and see changes live while developing your app. This uses proxy patterns with a set of conventions to make it work seamlessly.
- **Intuitive Deployment Scripts**: Write deployment logic in plain TypeScript without learning a new DSL.
- **Flexible Proxy Patterns**: Declarative proxy deployment with `deployViaProxy` for upgradeable contracts.
- **Full Control**: Access to all deployment parameters and lifecycle hooks.

### Web Frontend

- **SvelteKit 3**: Modern, fast, and reactive frontend framework with Svelte 5.
- **Tailwind CSS 4**: Utility-first CSS framework for rapid UI development.
- **PWA Ready**: Pre-configured Progressive Web App with service worker support.
- **IPFS Compatible**: Static adapter with relative paths for decentralized hosting.
- **Auto-Generated Deployments**: Contract ABIs and addresses automatically exported to the frontend.

### Development Experience

- **Zellij Layouts**: Multiple pre-configured terminal layouts for different development scenarios.
- **Live Reload**: Changes to contracts automatically trigger recompilation, redeployment, and frontend updates.
- **Type Safety**: Full TypeScript support across contracts and frontend.

## Design Decisions (ADRs)

The non-obvious decisions in this template are written down, with the options that were rejected and why. The code cites them by number, in the form "ADR-0004 (`work` branch)".

They live on the **`work` branch of jolly-roger** (<https://github.com/wighawag/jolly-roger/tree/work/docs/adr>) rather than in the working tree, so that they never reach a project made from this template and never conflict during an update. A citation's "`work` branch" means that branch in whichever repository you read it: a project made from this template has no such branch of its own. In a clone of jolly-roger, read one with `git show`:

```bash
git show origin/work:docs/adr/                                    # list them
git show origin/work:docs/adr/0004-view-and-system-overlays.md    # read one
```

A bare number is jolly-roger's. A template built on this one numbers its own decisions from 0001 and cites them with its name ("ADR-0001 (template-commit-reveal `work`)"). What such a template cites from a `work` branch of its own (its decisions, plans and findings) is on jolly-roger's too, under `repos/<repo>/`: `repos/README.md` there says how to read each form of pointer.

Start with `0001-capabilities-vs-app-context` (how things are passed down the component tree), `0002-synchronous-ssr-inert-app-context` (why the app context is synchronous and renders on the server) and `0004-view-and-system-overlays` (the two kinds of overlay, and the navigation seam). The same branch holds `work/notes/` : findings, observations and open questions accumulated while building this.

## Project Structure

```
.
├── contracts/                    # Smart contracts package
│   ├── src/                      # Solidity source files
│   │   └── GreetingsRegistry/    # Contract organized by feature
│   │       ├── GreetingsRegistry.sol    # Main contract
│   │       └── GreetingsRegistry.t.sol  # Solidity tests (forge-style)
│   ├── deploy/                   # Deployment scripts
│   ├── deployments/              # Deployment artifacts per network
│   ├── generated/                # Auto-generated artifacts and ABIs
│   ├── rocketh/                  # Rocketh configuration
│   │   ├── config.ts             # Account & extension configuration
│   │   ├── deploy.ts             # Deploy script setup
│   │   └── environment.ts        # Environment setup for tests/scripts
│   ├── scripts/                  # Utility scripts
│   └── test/                     # TypeScript tests
│       └── utils/                # Test utilities
├── web/                          # SvelteKit frontend
│   ├── src/
│   │   ├── lib/
│   │   │   ├── core/             # Reusable building blocks, independent of this
│   │   │   │                     #   app's routes: connection, transaction safety,
│   │   │   │                     #   capabilities, navigation, overlays, notifications,
│   │   │   │                     #   service worker, UI primitives, utils
│   │   │   ├── kit/              # The ONLY place that imports $app/* (see its README)
│   │   │   ├── context/          # The app context: what createContext() composes
│   │   │   ├── account/          # Per-account data, operations, connectors
│   │   │   ├── ui/               # This app's UI: navbar, banners, pending operations
│   │   │   ├── view/             # View models derived from onchain + account state
│   │   │   ├── onchain/          # Contract reads
│   │   │   ├── shadcn/           # Vendored shadcn-svelte components
│   │   │   └── deployments.ts    # Auto-generated contract deployments
│   │   ├── routes/               # SvelteKit routes
│   │   ├── service-worker/       # PWA service worker
│   │   └── web-config.json       # Branding: name, description, icon, links
│   ├── static/                   # Static assets
│   └── kit.config.ts             # SvelteKit configuration (its Vite plugin's options)
├── dev/                          # Zellij layout configurations
├── package.json                  # Root monorepo configuration
└── pnpm-workspace.yaml           # PNPM workspace definition
```

## Initial Setup

### Prerequisites

- [Node.js](https://nodejs.org/) (v24+)
- [pnpm](https://pnpm.io/)

### Installation

```bash
pnpm i
```

Installing also generates `web/src/lib/deployments.ts` from the deployment records committed to this repo, so that `pnpm web:check` and the web unit tests work before you have deployed anything. A repo with no committed records gets it from a throwaway deploy instead, onto a chain that exists only for the length of the install (`contracts/scripts/deploy-ephemeral.ts`): the app type-checks against the real ABIs and deploy parameters, and its addresses are on no chain. That file is gitignored (it names a chain and its addresses, so it belongs to whoever deployed rather than to the repo), and deploying overwrites it: an export for your own chain always wins, and nothing regenerates it while it exists. See `scripts/ensure-deployments.mjs`.

We recommend installing [Zellij](https://zellij.dev/) for an optimal development experience with `pnpm start`.

## Quick Start

### Full Local Development

Start everything with a single command (requires Zellij):

```bash
pnpm start
```

This launches:

- A local Ethereum node
- Contract auto-compilation on file changes
- Contract auto-deployment on changes
- Frontend development server with hot reload
- Svelte type checking

### Manual Development

If you prefer running services individually:

1. Start the local Ethereum node:

   ```bash
   pnpm contracts:node:local
   ```

2. In another terminal, compile and deploy:

   ```bash
   pnpm contracts:compile
   pnpm contracts:deploy localhost --skip-prompts
   pnpm contracts:export localhost --ts ../web/src/lib/deployments.ts
   ```

3. Start the web development server:
   ```bash
   pnpm web:dev
   ```

## Usage

### Contract Development

#### Compile Contracts

```bash
pnpm contracts:compile
```

#### Watch Mode (Auto-Rebuild)

```bash
pnpm contracts:compile:watch
```

#### Run Tests

```bash
pnpm contracts:test
```

This runs both:

- **Solidity tests** (forge-style, using `forge-std`)
- **TypeScript tests** (using Node.js test runner with `earl` assertions)

#### Deploy to Networks

1. Configure your environment variables in `.env.local`:

   ```bash
   MNEMONIC_<network>="your mnemonic phrase"
   ETHERSCAN_API_KEY=<api-key>  # For verification
   ```

2. Deploy:
   ```bash
   pnpm contracts:deploy <network>
   ```

#### Verify Contracts

```bash
pnpm contracts:verify <network>
```

### Web Development

#### Development Server

```bash
pnpm web:dev
```

#### Build for Production

```bash
pnpm web:build
```

#### Preview Production Build

```bash
pnpm web:serve
```

### Full Stack Commands

#### Build Everything

Build contracts and web frontend together:

```bash
pnpm build <network>
```

#### Export Contract Deployments

Export contract addresses and ABIs to the frontend:

```bash
pnpm contracts:export <network> --ts ../web/src/lib/deployments.ts
```

## Development Modes

This template provides multiple Zellij layouts for different development scenarios:

### `pnpm start` - Full Local Development

Runs everything locally:

- Local Ethereum node
- Contract compilation, deployment, and TypeScript build (all watching for changes)
- Web development server
- Svelte type checking

The panes run their scripts with `grun` ([ghostrun](https://github.com/wighawag/ghostrun), a devDependency) instead of `pnpm`: grun sets up the script as `pnpm run` would, then becomes its command, so no pnpm process stays alive behind a pane (each `pnpm run` keeps about 145 MB, two for a root script that delegates to a package). The watchers re-run their scripts with `grun` too (a tenth of pnpm's start time), and a root script that delegates to a package is written with it (`grun --filter ./contracts node:local`): grun runs a script line as written, so a `pnpm` in it would be a real pnpm. `web/test/dev-panes.test.ts` checks that no pane, and no script a pane reaches, leaves a pnpm running. Start the layouts with `pnpm start` (or `pnpm localup start`), which puts the project's `node_modules/.bin`, and so `grun`, in the panes' PATH; a session started some other way needs ghostrun installed globally. `start` is `pnpm zellij`, so a pnpm stays in your terminal while the layout runs; with ghostrun installed globally, `grun zellij` opens the same layout without it.

### A local chain restarts empty, and browser wallets do not notice

Every `pnpm start` (and every restart of the `local node` pane) is a NEW chain under the same chain id, 31337. MetaMask and Rabby cache nonces per chain id, so after a restart they sign with a nonce the new chain has not reached and the transaction never mines. The burner wallet (the default) asks the node for every nonce and is not affected.

- **The default**: when a browser wallet is connected and the chain was reset since you last saw it, the app says so before you send ("This dev chain was reset"), with the remedy: in MetaMask, Settings, Advanced, "Clear activity tab data"; in another wallet, its option to reset or clear the account's pending transactions. "Got it" hides it until the next reset.
- **A fresh chain id on every start** (opt-in): put `DEV_CHAIN_ID=fresh` in `contracts/.env.local`. Each start of the node then picks a new id in rocketh's local dev range (`31337` followed by the seconds since 2026-01-01 UTC), so the wallet meets a chain it has no history for. Everything else follows the node: the deploy (the previous records are moved to `contracts/deployments/localhost/.previous/`), the export, the app (a full reload), the faucet. The cost, per restart: the wallet asks to add the network and to connect the site again, and keeps every old network in its list. Each one is named after the project (the root `package.json`'s `name`) and its start time (`<name> (dev) 12-02 09:41`) and has its own RPC URL (`...:8545/?chainId=<id>`). Remove old ones in MetaMask from the network picker (the network's menu, "Delete"), in Rabby from its list of custom networks.
- `DEV_CHAIN_ID` also takes `31337`, `1337` or an id in that range; anything else is refused, so a typo cannot give the dev node a real network's id. The e2e suite pins it empty (31337); `pnpm --filter ./web test:e2e:dev-chain-id` runs a smoke test on `313370000000001`.
- **MetaMask 13.55 and later** give a site no account on a network it added while connected, so every send there was refused ("The requested method and/or account has not been authorized by the user", no prompt; [MetaMask/metamask-extension#47773](https://github.com/MetaMask/metamask-extension/issues/47773), open). A fresh chain id is such a network every time. Since `@etherplay/connect` 0.22 the app handles it: right after MetaMask adds the network, MetaMask asks you to connect the site again ("Connect this website", the app's network window says why); accept and sends work. If you refuse it, sends on that network keep failing until you disconnect the site in MetaMask (the site's menu, "Disconnect") and connect again. Once MetaMask fixes the bug, nothing more is asked.
- **Real wallets in tests**: `pnpm --filter ./web test:e2e:wallets` drives MetaMask (headless, through [dappwright](https://github.com/TenKeyLabs/dappwright)) against a production build on `313370000000001`: connect, the add-network prompt and the first send after it, a network MetaMask already knows, a send, a node swapped under the wallet, and a persistent anvil (when anvil 1.10 or later is on your PATH). On demand and before a release, not part of `test:e2e`; see `web/TESTING.md`.

### Ports, and several checkouts at once

The dev stack's ports are declared once, in `dev/ports.env`: `PORT_RPC` (purgatory, 8545, the endpoint wallets, the app and deploys use), `PORT_NODE` (the node behind it, 8546), `PORT_FAUCET` (34010) and `PORT_WEB` (vite, 5173). Every package's `.env` loads that file through ldenv (`LDENV_EXTRA_FILES=../dev/ports.env,../.localup/env`), so a `.env` value writes `${PORT_RPC}` and a script `@@PORT_RPC`, never with a default of its own; `web/test/dev-ports.test.ts` checks that every port the repo uses is declared there, and that no zellij pane, script, dev `.env` or compose file writes a port of its own (a fixed port `localup` could not move; a deliberate one carries a `dev-ports: fixed <reason>` comment), and that a service's code default holding a port (`env.X ?? 'http://127.0.0.1:8545'`) is backed by an `X=` line in the `.env` ldenv loads for it. To move a port for yourself, set it in the package's `.env.local` (`contracts/.env.local` and `web/.env.local` for the stack's two packages).

To run two projects, or two checkouts of one project, side by side, start the stack with [localup](https://github.com/wighawag/localup) instead (a devDependency, so `pnpm localup ...`): `pnpm localup start` gives this checkout its own block of ports, its own zellij session and a state directory, writes them to `.localup/env` (ignored by git, read by every package through the line above) and runs `pnpm start`. `pnpm stop`, `pnpm contracts:deploy` or `pnpm web:dev` typed in any terminal of that checkout then use the same ports and session; `pnpm localup status` shows them, `pnpm localup stop` stops the stack. Nothing is exported to your shell. Without localup, `.localup/env` does not exist and every port is `dev/ports.env`'s.

With localup the chain is configured by `dev/localup.json`, for [localup-ethereum](https://github.com/wighawag/localup-ethereum) (also a devDependency): each start gets a new state directory (`STATE_DIR`, under `.localup/state/`) and its own chain id in the local dev range (`DEV_CHAIN_ID`, `31337` followed by the seconds since 2026), so a browser wallet never signs with a stale nonce and two checkouts are two networks, at the cost of an add-network and a connect prompt per start. The node runs through `localup-ethereum node` (`contracts`' `node:local`), which is the usual hardhat node unless localup asks for anvil. purgatory keeps its database in `STATE_DIR` (`contracts/purgatory.db` without localup) and wipes it itself when the chain changes; the faucet keeps its limits in `STATE_DIR` too (in memory without localup).

`pnpm localup start --persistent` keeps the chain instead: it runs [anvil](https://getfoundry.sh) in the node pane with its state in the last persistent state directory, so a restart keeps the deployments (the deploy says `reusing`), the accounts' nonces (no stale nonce in a wallet), the faucet's limits and purgatory's history, and needs no new prompt. `pnpm stop` makes anvil save its state, and the next `pnpm localup start --persistent` (remembered, so `pnpm localup start` does) loads it. `pnpm localup reset` throws that chain away (the next start gets a new id and an empty directory), and `pnpm localup clean` deletes the state of old starts. It needs anvil 1.10 or later on your PATH (`foundryup`; nixpkgs' foundry is 1.7.1, too old, and the launcher refuses it). anvil's extra arguments are `ANVIL_ARGS` in `contracts/.env` (set to mine like the hardhat dev node does), overridable in `contracts/.env.local`. Each change of chain id moves rocketh's records of the previous chain to `contracts/deployments/localhost/.previous` and deploys again (at the same addresses, the deployments being deterministic).

### `pnpm attach <network>` - Attach to Existing Deployment

Use when you have contracts already deployed and want to develop the frontend:

- Exports existing deployment info
- Runs web development server

### `pnpm remote-chain <network>` - Remote Chain

Develop against a remote network (testnet/mainnet):

- Watches and deploys to the remote network
- Runs web development server locally

## On a LAN box, with no internet

`nix build .#lan` packages the game for [ethereum-lan-node](https://github.com/wighawag/ethereum-lan-node), a box that runs its own chain and serves games to the phones and laptops on its network, with no internet at all. The package is what the box's game module expects: the static site (`$out/web`), built for same-host urls (the chain at `//:8545`, the faucet at `//:34010`, a burner wallet in every browser, no ENS; a repo's own `web/.env.lan` replaces those), and a deploy command the box runs to put the contracts on its chain.

- **The build is ethereum-lan-node's**, not this repo's: `flake.nix` calls its `lib.mkRockethGame` with this repo, which reads this repo's values from the `"lan"` field of `package.json`, and [its README](https://github.com/wighawag/ethereum-lan-node#a-game-from-the-template-tree) says what it does. A fix to the package lands there and reaches every game with `nix flake update ethereum-lan-node`, without a template cascade.
- **The build has no network.** It compiles with the official solc WASM build, deploys into a throwaway chain with the box's chain id to learn the addresses, and builds the web app against them.
- **The box gets the same addresses**, because every contract goes through the CREATE2 factory the box's genesis predeploys (see "Deterministic deployments" below). The deploy command replays the recorded transactions with `cast`, skipping any contract already there, so the box can run it on every boot.
- **Everything game-specific is in the `"lan"` field of `package.json`**, as plain data: `flake.nix` is the same in every repo of the tree, so it never conflicts in a cascade. `pnpmDepsHash` is required: after any `pnpm-lock.yaml` change, including one merged from the template, set it to `sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=` and run `nix build git+file://$PWD#lan.pnpmDeps`, which fails with the right value (do not rely on a build passing: Nix trusts a hash it has already seen, so a stale one can quietly get another repo's packages). Optional: `preBuild` (shell run from the root before the contracts compile), `deployBin`, `solc` (`{"version", "hash"}` of the WASM build, when `hardhat.config.ts` compiles with another version than 0.8.28), `name`, `title`, `description`.
- **Two hooks stay in this repo**, since nothing outside it can supply them: `path: process.env.SOLC_PATH` in `contracts/hardhat.config.ts`, and `withGuardRecording` in `contracts/rocketh/deploy.ts` (see `contracts/rocketh/guard-recording.ts`).
- **A repo that never goes on a box** drops `flake.nix` and `flake.lock`, listed in `.offshoot-omissions` (the `"lan"` field is inert without them); the two hooks do nothing unless the LAN build switches them on.
- **Add it to a box** as `services.ethereumLanNode.games.<name> = { package = inputs.<this-repo>.packages.x86_64-linux.lan; webPort = <a port of its own>; };`.

The e2e run reads `package.json` the same way: a game whose app imports something it builds (a workspace package's `dist`) names it in an `"e2e": {"linkBuilt": [...]}` field, and the run links it into its worktree (see `web/TESTING.md`, "The run happens in a git worktree").

Anything the game needs at play time must come from the box: a font, an icon or a proving key fetched from a CDN is a page that breaks there.

**Rehearse it before an event** with `bash scripts/rehearse-lan.sh`: it builds the package and runs it as a box does, on this machine's LAN address (geth from the box's genesis, the package's deploy run twice, the box's faucet, caddy with the box's rule), then runs the e2e suite against it in a browser that can resolve no other host. By default that is `faucet.e2e.ts`, a player starting from an empty burner; name a game's own suites as arguments (`bash scripts/rehearse-lan.sh e2e/tests/<game>.e2e.ts`). The suite funds by transfer there, since geth has no `hardhat_setBalance`. It needs ports 8545, 34010 and 28600 free on that address.

## Configuration

### Named Accounts

Configure accounts in [`contracts/rocketh/config.ts`](contracts/rocketh/config.ts):

```typescript
export const config = {
  accounts: {
    deployer: { default: 0 }, // First account from mnemonic
    admin: { default: 1 }, // Second account
  },
  // ...
} as const satisfies UserConfig;
```

### Network Configuration

Networks are configured in [`contracts/hardhat.config.ts`](contracts/hardhat.config.ts) using helper functions:

- `addNetworksFromEnv()`: Auto-configure networks from `ETH_NODE_URI_*` environment variables
- `addNetworksFromKnownList()`: Add configurations for well-known networks
- `addForkConfiguration()`: Enable forking mode via `HARDHAT_FORK` env var

### Web Configuration

Configure the web app in [`web/src/web-config.json`](web/src/web-config.json). This is the single place to rebrand: `name` drives the landing page hero, the document `<title>`, the social/meta tags, and the PWA manifest, and `pnpm generate-pwa-icons` regenerates the icons from `icon`.

```json
{
  "name": "My App",
  "title": "My App",
  "description": "Build and Deploy for Eternity",
  "canonicalURL": "http://localhost:8080",
  "repoURL": "",
  "communityURL": "",
  "themeColor": "#000000",
  "icon": "static/icon.svg"
}
```

Replace `icon` (`web/static/icon.svg`) with your own logo; the landing page and every PWA icon derive from it.

`repoURL` and `communityURL` add the source and community links to the navbar. Both default to empty, which hides the link: a fork should point at its own repository, not at this template's. Set them here rather than in `web/src/routes/+layout.svelte`, which is the most-edited file in the template and therefore the most expensive place to park a constant.

### Reference Features

The frontend ships several ready-made routes you can keep, adapt, or remove:

- **Demo** (`/demo`) - the canonical read/write-a-contract example (GreetingsRegistry).
- **Transactions** (`/transactions`) - the pending-operation / transaction tracker UI.
- **Contracts** (`/contracts`) - a generic read/write UI generated from deployed ABIs.
- **Explorer** (`/explorer`) - a built-in block/transaction/address explorer.

These are wired only through links in [`web/src/lib/ui/navbar/navbar.svelte`](web/src/lib/ui/navbar/navbar.svelte) (and the landing page for Demo). To **disable** a feature, remove its link there; to remove it entirely, also delete its folder under `web/src/routes/`. The reusable building blocks live in `web/src/lib/core/` and are independent of these routes.

## Writing Deploy Scripts

Deploy scripts are located in `contracts/deploy/` and are executed in order (prefixed with numbers):

```typescript
import { deployScript, artifacts } from "../rocketh/deploy.js";

export default deployScript(
  async (env) => {
    const { deployer, admin } = env.namedAccounts;

    // Deploy an upgradeable contract
    const deployment = await env.deployViaProxy(
      "GreetingsRegistry",
      {
        account: deployer,
        artifact: artifacts.GreetingsRegistry,
        args: ["prefix:"],
      },
      {
        owner: admin,
        linkedData: {
          /* metadata stored with deployment */
        },
        deterministic: true,
      },
    );

    // Interact with the deployed contract
    const contract = env.viem.getContract(deployment);
    const message = await contract.read.messages([deployer]);
  },
  { tags: ["GreetingsRegistry"] },
);
```

### Deterministic deployments

Deploy every contract with `deterministic: true` (for `deployViaProxy`, it covers the proxy and the implementation; for `deployViaRouter`, the routes and the router). It deploys through the CREATE2 factory at `0x4e59b44847b379578588920ca78fbf26c0b4956c`, so an address depends only on the init code and not on the deployer's nonce. That is what lets the LAN package know the addresses before the box's chain exists, and what keeps them when anything else (a faucet paying from the deployer) sends a transaction first. Guard every other transaction a deploy script sends. A setup call (one contract told about another, a role granted) goes through rocketh's `execute` with a `guard`, the view call (or storage slot) that says whether it is still needed:

```typescript
await env.execute(Avatars, {
  account: admin,
  functionName: "setMinter",
  args: [Sale.address],
  guard: { kind: "call", functionName: "minter", equals: Sale.address },
});
```

The deploy skips the call when the guard already holds, so a redeploy repeats nothing, and the LAN package records the guard with the call: the box reads it before replaying the call and checks it after. An unguarded call is refused there, since a box running the deploy on every boot would repeat it. When the value can go to a constructor or to the proxy's `execute` instead, that is simpler still. `nix build git+file://$PWD#lan` checks all of this, and names the transaction it refuses. (A contract test used to check it on every run; it went with the LAN package's move to ethereum-lan-node, and rocketh's `work/notes/ideas/replayable-deploys.md` is the idea that would bring it back.)

Under CREATE2 the deploying contract is the factory, so a constructor must never use `msg.sender` as the deployer (an owner, a mint): pass the account explicitly.

## Using Contracts in the Frontend

Contract deployments are automatically exported to `web/src/lib/deployments.ts`. Import them in your Svelte components:

```typescript
import deployments from "#lib/deployments.js";

// Access contract address
const address = deployments.contracts.GreetingsRegistry.address;

// Access contract ABI
const abi = deployments.contracts.GreetingsRegistry.abi;
```

## Environment Variables

Each package loads its own environment with [ldenv](https://github.com/wighawag/ldenv) (0.10): in the package's folder, from lowest to highest priority, `.env`, the files its `.env` lists in `LDENV_EXTRA_FILES` (`dev/ports.env`, then `.localup/env`), `.env.local`, `.env.<mode>` and `.env.<mode>.local` (the `*.local` files are not committed); a variable set in your shell beats every file. The root has no `.env` and only forwards: its scripts (and the `remote-chain` layout) run the packages' scripts through `ldrun`, which takes the same command line as ldenv (the mode after a final `@@`, `-d localhost`, `~~`) but loads no file, so a command gets the same values from the root (`pnpm contracts:deploy sepolia`) as inside its package (`cd contracts && pnpm run deploy sepolia`). A script passes a value as an argument with `@@NAME` (`@@{NAME:-default}` for one with a default).

### Contracts (`contracts/`)

| Variable                 | Description                                                                                                                                                             |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ETH_NODE_URI_<network>` | RPC endpoint for the network                                                                                                                                            |
| `MNEMONIC_<network>`     | Mnemonic for account derivation                                                                                                                                         |
| `MNEMONIC`               | Fallback mnemonic if network-specific not set                                                                                                                           |
| `ETHERSCAN_API_KEY`      | API key for contract verification                                                                                                                                       |
| `DEV_CHAIN_ID`           | The local dev node's chain id: unset (31337), `31337`, `1337`, an id in rocketh's local dev range, or `fresh` (a new one per start; see "A local chain restarts empty") |

Set `SECRET` as the value to use Hardhat's secret store:

```bash
ETH_NODE_URI_mainnet=SECRET  # Uses configVariable('SECRET_ETH_NODE_URI_mainnet')
```

### Frontend (`web/.env`, `web/.env.localhost`)

Every one is inlined at build time, so a change needs a rebuild, and every one is PUBLIC: it ships to the browser. Never put a secret or a key-bearing URL in `PUBLIC_CHAIN_INFO_NODE_URL`, which is handed to the user's wallet.

| Variable                              | Description                                                                                                                            |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_NODE_URL`                     | The app's own RPC. Empty means the app reads the chain only through the connected wallet, and the UI says so instead of reporting a fault. |
| `PUBLIC_CHAIN_INFO_NODE_URL`          | The RPC handed to the WALLET, so it can add/switch to an unknown chain. Deliberately separate from the above, which may be private.        |
| `PUBLIC_WALLET_HOST`                  | Hosted sign-in service. Empty means wallet-only sign-in, which is a supported configuration and not an error.                              |
| `PUBLIC_USE_BURNER_WALLET`            | Node URL to run a dev burner wallet against (`$PUBLIC_NODE_URL` locally). Empty disables it.                                               |
| `PUBLIC_IMPERSONATE_ADDRESSES`        | Comma-separated addresses the burner offers to impersonate. Dev only; e2e runs set it empty.                                               |
| `PUBLIC_USE_INTERNAL_EXPLORER`        | `true` to link addresses and transactions to the built-in `/explorer` instead of an external block explorer.                               |
| `PUBLIC_EXPLORER_BLOCK_INDEX_ENABLED` | `true` to enable the explorer's block-index listing.                                                                                       |
| `PUBLIC_ENS_NODE_URL`                 | Mainnet RPC used for ENS name and avatar lookups. Empty disables ENS resolution, which is a pure enhancement.                              |
| `PUBLIC_FAUCET_LINK`                  | Faucet URL opened in a popup for the user to claim from.                                                                                   |
| `PUBLIC_FAUCET_API`                   | Faucet HTTP API, claimed from directly when set. Takes precedence over the link.                                                           |
| `PUBLIC_OPERATION_RETENTION_DAYS`     | How long finalized operations stay in local account data.                                                                                  |
| `PUBLIC_ENABLE_SW_IN_DEV`             | `true` to register the service worker during development, which is off by default because it caches aggressively.                          |
| `PUBLIC_ERUDA_PLUGINS`                | Mobile console. Substituted into `src/app.html` at build time rather than read as a module. Empty disables it (fail-closed).               |

## Publishing Contracts as Package

The contracts package can be published for external consumption:

### Package Exports

```json
{
  "exports": {
    "./deploy/*": "./dist/deploy/*",
    "./rocketh/*": "./dist/rocketh/*",
    "./artifacts/*": "./dist/generated/artifacts/*",
    "./abis/*": "./dist/generated/abis/*",
    "./deployments/*": "./deployments/*",
    "./src/*": "./src/*"
  }
}
```

### Building for Publication

```bash
pnpm contracts:build
```

### Usage in External Projects

```typescript
// `my-app-contracts` stands for the `name` in contracts/package.json, and
// GreetingsRegistry for any contract the package deploys.

// Import ABIs
import { Abi_GreetingsRegistry } from "my-app-contracts/abis/GreetingsRegistry.js";

// Import deployment info
import GreetingsRegistry from "my-app-contracts/deployments/sepolia/GreetingsRegistry.json";
```

## Linting

### Solidity

Solidity linting is configured with [slippy](https://github.com/astrodevs-labs/slippy):

```bash
pnpm contracts:lint
```

### Code Formatting

```bash
pnpm format        # Format all code
pnpm format:check  # Check formatting
```
