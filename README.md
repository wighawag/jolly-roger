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
- **Indexed State, in the Tab**: an app's state folded from its events by an [etherfold](https://github.com/wighawag/etherfold) processor in a worker, read beside the direct reads, with no backend (see [Indexed State](#indexed-state)).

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
│   ├── utils/                    # The indexer and the contracts in a Node process, for tests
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
│   │   │   ├── onchain/          # Contract reads, and the greetings' indexer logic
│   │   │   ├── indexer/          # An app's indexed state: the worker, the follower, the store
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
- [pnpm](https://pnpm.io/) 11. The exact version is `packageManager` in `package.json`; `corepack enable` (corepack ships with Node 24) makes `pnpm` that version in this folder.
- Optional: [Zellij](https://zellij.dev/), for `pnpm start` and the other layouts.
- Optional: [anvil](https://getfoundry.sh) 1.10 or later, only for a local chain that survives a restart (`pnpm localup start --persistent`, see [`dev/README.md`](dev/README.md)).

### Installation

```bash
pnpm i
```

Installing also generates `web/src/lib/deployments.ts` from the deployment records committed to this repo, so that `pnpm web:check` and the web unit tests work before you have deployed anything. A repo with no committed records gets it from a throwaway deploy instead, onto a chain that exists only for the length of the install (`contracts/scripts/deploy-ephemeral.ts`): the app type-checks against the real ABIs and deploy parameters, and its addresses are on no chain. That file is gitignored (it names a chain and its addresses, so it belongs to whoever deployed rather than to the repo), and deploying overwrites it: an export for your own chain always wins, and nothing regenerates it while it exists. See `scripts/ensure-deployments.mjs`.

We recommend installing [Zellij](https://zellij.dev/) for an optimal development experience with `pnpm start`.

### Checking, and updating from the template

`pnpm verify` is what a green tree means (the type check, the web unit tests, the contracts' types and tests), and `.github/workflows/test.yml` runs it with `pnpm format:check` on every push and pull request. In a fresh clone, run `pnpm exec offshoot tree fetch-stems` once before it: one of its tests compares this repository with the template it grows from, and fails until that has been fetched. A project made with `npm create offshoot` has no such comparison.

This template is one of a tree. [`TEMPLATE-TREE.md`](TEMPLATE-TREE.md) says what a project made from it inherits and how it takes the template's later improvements (`npx offshoot update`), and [`TEMPLATE-TREE-NODE.md`](https://github.com/wighawag/template-svelte/blob/main/TEMPLATE-TREE-NODE.md) how a repository that shares this one's history merges from it.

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

If you prefer running services individually, run each in its own terminal the scripts the panes of `dev/zellij.kdl` run. On `main` they are these; a branch that adds a service (a wallet host, a notifier, fuzd) adds its pane there, and its script is to run too:

```bash
pnpm contracts:node:local        # a local chain
pnpm contracts:node:purgatory    # the endpoint the app and the deploy use, in front of it
pnpm contracts:faucet            # the dev faucet
pnpm contracts:compile:watch     # compile, again on every change
pnpm contracts:deploy:watch localhost --ts ../web/src/lib/deployments.ts   # deploy, again on every change
pnpm contracts:build:watch       # the contracts package's TypeScript, which the app imports
pnpm web:dev                     # the web application
pnpm web:check:watch             # the type checker, again on every change
```

The local chain alone is not enough: it listens on `PORT_NODE`, behind purgatory on `PORT_RPC`, which is what the deploy and the app reach ([`dev/README.md`](dev/README.md) says more about the ports).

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

#### Packages the App Builds, in E2E

The e2e run happens in a git worktree. A game whose app imports something it builds (a workspace package's `dist`) names it in an `"e2e": {"linkBuilt": [...]}` field of the root `package.json`, and the run links it into its worktree (see `web/TESTING.md`, "The run happens in a git worktree").

#### Real Wallets in Tests

`pnpm --filter ./web test:e2e:wallets` drives MetaMask (headless, through [dappwright](https://github.com/TenKeyLabs/dappwright)) against a production build on `313370000000001`: connect, the add-network prompt and the first send after it, a network MetaMask already knows, a send, a node swapped under the wallet, and a persistent anvil (when anvil 1.10 or later is on your PATH). On demand and before a release, not part of `test:e2e`; see `web/TESTING.md`.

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

The app is at <http://localhost:5173>. [`dev/README.md`](dev/README.md) has the rest of the dev stack:

- how the panes run their scripts, and how the session stops;
- the ports (`dev/ports.env`) and how to move one;
- two projects, or two checkouts of one, side by side: `pnpm localup start`;
- a chain that survives a restart: `pnpm localup start --persistent`, with anvil 1.10 or later;
- a local chain that restarts empty while a browser wallet (MetaMask, Rabby) still signs with its old nonce, and the opt-in `DEV_CHAIN_ID=fresh`.

### `pnpm attach <network>` - Attach to Existing Deployment

Use when you have contracts already deployed and want to develop the frontend:

- Exports existing deployment info
- Runs web development server

### `pnpm remote-chain <network>` - Remote Chain

Develop against a remote network (testnet/mainnet):

- Watches and deploys to the remote network
- Runs web development server locally

## Debugging a Failed Transaction

In development, a **Debug** button stands beside a transaction that failed (in its details, in the transactions page and in the explorer) and beside a call that was refused before it was sent (in the error's details and in the contracts page). It opens the transaction in its Solidity source, at the line that failed: the variables, the calls, the state, and one line at a time in both directions. It is [`@webevm/debugger`](https://github.com/wighawag/webevm/tree/main/packages/debugger#readme), over the app.

- On the dev server the sources are also what `contracts` compiled last, read each time it opens. When the contract that ran is another version, it says so: deploy it again (`pnpm start` does, on every edit).
- **Variables need a build whose optimizer leaves them in place**, as the template's `default` profile in `contracts/hardhat.config.ts` does by not using it. A project whose contracts are too large for that has it on there, and sees lines and calls but no variables; it can turn off three passes of the optimizer instead: `details: {cse: false, deduplicate: false, inliner: false, yul: true, constantOptimizer: true}`.
- The node has to serve `debug_traceTransaction`: Hardhat's does, and anvil when it is started with `--steps-tracing`. It is asked by its URL, so an app that has no node of its own (`PUBLIC_NODE_URL` and `PUBLIC_DEV_NODE_URL` empty) has no button. A chain in the tab (an offline world) is asked directly.
- Contracts compiled by forge work too, with `extra_output = ["storageLayout"]` and `use_literal_content = true` in `foundry.toml`.
- The dev server gives the sources to whoever can reach it, as `--host` lets a phone do.
- The contracts of the network the app is of are shown as they were deployed, from the records in `contracts/deployments/<network>`, whatever the project has become since. Each is compiled again from its record with the version of solc it names, downloaded the first time, and proxies are among them.
- **A build has none of it**, since it shows the whole source of the contracts, unless it is made with `SOLIDITY_DEBUGGER=true`. Every visitor then has the button. It needs a `PUBLIC_NODE_URL` that serves traces, as Reth and Geth do where they are told to.
- **Variables on a live network** need contracts whose variables the optimizer left in place (above): `pnpm contracts:deploy:debug <network>`, which deploys what the `default` profile compiles, for a testnet or a demo, in place of `pnpm contracts:deploy <network>`. They cost more gas.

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

Configure the web app in [`web/src/web-config.json`](web/src/web-config.json). This is the single place to rebrand: `name` drives the landing page hero, the document `<title>`, the social/meta tags, and the PWA manifest, and `pnpm --filter ./web generate-pwa-icons` regenerates the icons from `icon`.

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

The demo also shows how many greetings each account has sent, from the indexer (below).

These are wired only through links in [`web/src/lib/ui/navbar/navbar.svelte`](web/src/lib/ui/navbar/navbar.svelte) (and the landing page for Demo). To **disable** a feature, remove its link there; to remove it entirely, also delete its folder under `web/src/routes/`. The reusable building blocks live in `web/src/lib/core/` and are independent of these routes.

### Indexed State

Some state no direct read gives: the contract keeps each account's LAST greeting, and how many each account has sent is an aggregate over its history. The app folds it from the chain's events with an [etherfold](https://github.com/wighawag/etherfold) processor, in a worker in the tab (one tab indexes, the others read), and reads it back with GraphQL. No backend is involved, and the worker reads through the provider the app already uses.

It augments the direct read, it never replaces it: the greetings list is still the poll of `getLastMessages` (`web/src/lib/onchain/state.ts`), and each message gains an optional count, shown as a badge only once the indexer has answered.

- The framework half, app-agnostic: [`web/src/lib/indexer/`](web/src/lib/indexer/README.md) (its README says what an app writes: a processor, its questions, a ten-line worker entry, the store in its composition).
- The app half, the greetings': `web/src/lib/onchain/indexer/`, composed in `web/src/lib/context/app.ts`.
- In Node, for tests and scripts: `contracts/utils/indexer.ts` (`indexInProcess`, over SQLite) and `contracts/utils/in-process-chain.ts` (`deployInProcess`).

It is behind ONE switch, the public variable `PUBLIC_INDEXER_ENABLED` (`web/src/lib/indexer/switch.ts`): `true` runs it; anything else composes nothing indexed, starts no worker, and every read is the direct one (eth_call), so a project can run on the chain's RPC alone. It is on in `web/.env` (the counts are this template's demo); a build mode turns it off in its own file, as jolly-roger `main`'s `web/.env.sepolia` does for its Sepolia build (`pnpm build sepolia` reads it over `web/.env`).

An app that does not want it at all removes `web/src/lib/onchain/indexer/`, its composition in `context/app.ts`, the badge on the demo page and their tests; a template that drops the greetings drops the app half with them and keeps the switch for its own indexer.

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
        linkedData: {/* metadata stored with deployment */},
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

Deploy every contract with `deterministic: true` (for `deployViaProxy`, it covers the proxy and the implementation; for `deployViaRouter`, the routes and the router). It deploys through the CREATE2 factory at `0x4e59b44847b379578588920ca78fbf26c0b4956c`, so an address depends only on the init code and not on the deployer's nonce. That keeps the addresses when anything else (a faucet paying from the deployer) sends a transaction first, and it is what lets a LAN package know them before the box's chain exists. Guard every other transaction a deploy script sends. A setup call (one contract told about another, a role granted) goes through rocketh's `execute` with a `guard`, the view call (or storage slot) that says whether it is still needed:

```typescript
await env.execute(Avatars, {
  account: admin,
  functionName: "setMinter",
  args: [Sale.address],
  guard: { kind: "call", functionName: "minter", equals: Sale.address },
});
```

The deploy skips the call when the guard already holds, so a redeploy repeats nothing. When the value can go to a constructor or to the proxy's `execute` instead, that is simpler still.

These two rules are what a box of [ethereum-lan-node](https://github.com/wighawag/ethereum-lan-node) needs, a box that runs its own chain and serves games to the phones and laptops on its network with no internet: its `lib.mkRockethGame` packages a game whose repo adds a `lan` output to a flake (this template has no `lan` output; [its README](https://github.com/wighawag/ethereum-lan-node#a-game-from-the-template-tree) says what to add), records each guard with its call, replays the deploy on the box on every boot, and refuses an unguarded call, naming it. The two hooks it needs stay in this template, inert without it: `path: process.env.SOLC_PATH` in `contracts/hardhat.config.ts`, and `withGuardRecording` in `contracts/rocketh/deploy.ts`. (A contract test used to check the rules on every run; rocketh's `work/notes/ideas/replayable-deploys.md` is the idea that would bring it back.)

**Rehearse a game's package before an event** with `bash scripts/rehearse-lan.sh`, once the game has added its `lan` output (or with `E2E_LAN_PACKAGE` naming a built package): it runs the package as a box does, on this machine's LAN address (geth from the box's genesis, the package's deploy run twice, the box's faucet, caddy with the box's rule), then runs the e2e suite against it in a browser that can resolve no other host. By default that is `faucet.e2e.ts`, a player starting from an empty burner; name a game's own suites as arguments (`bash scripts/rehearse-lan.sh e2e/tests/<game>.e2e.ts`). The suite funds by transfer there, since geth has no `hardhat_setBalance`. It needs ports 8545, 34010 and 28600 free on that address.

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

## Playing without a Wallet

On a chain whose money is worth nothing, a player can open the page and act, with no wallet, no dialog and no faucet to find. Set in the environment of that chain's build (`web/.env.<mode>`):

```bash
PUBLIC_AUTO_ACCOUNT=7529638        # the id of the chain the app is built for, or `dev`: any local dev chain
PUBLIC_FAUCET_API=https://...      # a faucet that asks for no captcha, and allows this page's origin
```

On the first `connection.ensureConnected()`, which every send here opens with, the browser gets an account of its own (the burner wallet's), and gas for it. It is a whole account: it can stake, approve and hold tokens. No call site changes, and with the setting empty nothing does.

- **Only where the money is worth nothing.** The key is kept unencrypted in the browser, and clearing the browser loses it. The app refuses to start when the setting does not name its own chain.
- **What an app adds**: an `AUTO_ACCOUNT` export in its `#app-specific` module (`web/src/lib/context/auto-account.ts` says what it takes): how much gas its players need, and a `setup` run before their first transaction, to mint a test token for example.
- **What a page reads**: `autoAccount` in the app context, undefined where the setting is empty. `givesAccount` says whether players are given their account. Its store says which step is under way, and what went wrong in words for the player.
- **Players who sign in themselves**: with `playersSignIn: true` in `AUTO_ACCOUNT`, players are given no account. They get the ordinary sign-in choice, then gas from the faucet and the app's `setup`, with the same variable as the only switch. The burner wallet is then up to `PUBLIC_USE_BURNER_WALLET` alone. A faucet that refuses does not stop them: the store says why beside `ready`, the ordinary funds dialog opens when a send is short, and the faucet is asked again as they go on.
- **Playing as a guest, where players sign in**: with `guests: true` beside `playersSignIn`, the sign-in choice also has "Play as guest". One press, and the player has an account kept by this browser, with gas, and no other window. `guests: (page) => page.pathname.startsWith("/play/")` offers it in some places only. A guest is there again after a reload, and "Continue as guest" goes back to them after they left or signed in with something else: they are never deleted, and never the same player as a signed-in account. `autoAccount.isGuest` tells an app to ask for a sign-in where a guest will not do, since one who walks there is still connected. An app with its own sign-in views reads `$flow.guest` and calls `flow.playAsGuest()`.
- **Offering a wallet beside it**: `connection.connect({type: 'wallet', name})` goes to that wallet as before. The two accounts are two players, and nothing is moved from one to the other.
- **`?burner=false`** opens the same build without it, except where players sign in themselves: there it takes only the guests away.

### Continuing on Another Device

A player who was given their account, or plays as a guest, has it in one browser only. The account menu then has one more line, "Continue on another device", whose window gives them a private link that carries it, and the way back to the other players that browser had. Opened where nobody has played yet, the link is that player at once; where somebody has, it asks first, and keeps them.

Whoever has the link is the player: it holds the account's key. It is in the fragment, which no server gets, and leaves the address bar as soon as it is read. Never log it, or put it in a query.

An app shapes it from its `#app-specific` module, and edits no shared file (`web/src/lib/context/device-link.ts` lists all of it):

```ts
export const DEVICE_LINK = {
  words: { menu: "Your player", title: "Your player" }, // its own words, for any of them
  menu: false, // no line in the menu: context.overlays.use(deviceLinkPrompt).open() from your own button
  adds: YourComponent, // what your game adds at the end of the window
  query: () => "?match=7", // what else the link opens
  busy: yourTurnIsBeingSent, // no switching meanwhile
  beforeSwitch: ({ accountData }) => sendWhatIsLeft(accountData),
} satisfies DeviceLinkDeclaration;

export const DEVICE_LINK = false; // or none of it
```

## Packaging as an Android or Linux App

```bash
pnpm build <mode> && pnpm app build android    # dist/<name>-<version>.apk
pnpm build <mode> && pnpm app build linux      # dist/<name>-linux-x64/
```

[pagurus](https://github.com/wighawag/pagurus) wraps the last build in a native window, with the name, icon and colour of `web/src/web-config.json`. It needs [Flutter](https://docs.flutter.dev/get-started/install) (and the Android SDK for Android), or gets them by itself where there is `nix-shell`. Before you release an app, choose its id for good: `"appId": "com.example.game"`, with a domain of yours, in `web-config.json`.

**There is no wallet extension in an app.** jolly-roger's `main` stops at a connected wallet, so on its own it makes an app that only reads, and only with `PUBLIC_NODE_URL` set at build time (without a wallet it has no other way to the chain). Players of an app sign in by email or a social account, which the `with/hosted-account` branch adds (it sets `PUBLIC_WALLET_HOST`): the sign-in opens in their own browser, and the app uses the accounts of the website named by `canonicalURL` in `web-config.json`, which has to be the root of a public https site. On Android that needs the website to serve `web/static/_etherplay_accounts.html` (it does, being part of the build) and the `dist/assetlinks.json` the packaging wrote, as `/.well-known/assetlinks.json`: put it in `web/static/.well-known/`. On Linux the wallet host has to allow the app's own origin for the website, which any program on the machine could then use too, with only the approval screen in its way: weigh that first.

## Environment Variables

Each package loads its own environment with [ldenv](https://github.com/wighawag/ldenv) (0.10): in the package's folder, from lowest to highest priority, `.env`, the files its `.env` lists in `LDENV_EXTRA_FILES` (`dev/ports.env`, then `.localup/env`), `.env.local`, `.env.<mode>` and `.env.<mode>.local` (the `*.local` files are not committed); a variable set in your shell beats every file. The root has no `.env` and only forwards: its scripts (and the `remote-chain` layout) run the packages' scripts through `ldrun`, which takes the same command line as ldenv (the mode after a final `@@`, `-d localhost`, `~~`) but loads no file, so a command gets the same values from the root (`pnpm contracts:deploy sepolia`) as inside its package (`cd contracts && pnpm run deploy sepolia`). A script passes a value as an argument with `@@NAME` (`@@{NAME:-default}` for one with a default).

### Contracts (`contracts/`)

| Variable                 | Description                                                                                                                                                                              |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ETH_NODE_URI_<network>` | RPC endpoint for the network                                                                                                                                                             |
| `MNEMONIC_<network>`     | Mnemonic for account derivation                                                                                                                                                          |
| `MNEMONIC`               | Fallback mnemonic if network-specific not set                                                                                                                                            |
| `ETHERSCAN_API_KEY`      | API key for contract verification                                                                                                                                                        |
| `DEV_CHAIN_ID`           | The local dev node's chain id: unset (31337), `31337`, `1337`, an id in rocketh's local dev range, or `fresh` (a new one per start; see `dev/README.md`, "A local chain restarts empty") |

Set `SECRET` as the value to use Hardhat's secret store:

```bash
ETH_NODE_URI_mainnet=SECRET  # Uses configVariable('SECRET_ETH_NODE_URI_mainnet')
```

### Frontend (`web/.env`, `web/.env.localhost`)

Every one is inlined at build time, so a change needs a rebuild, and every one is PUBLIC: it ships to the browser. Never put a secret or a key-bearing URL in `PUBLIC_CHAIN_INFO_NODE_URL`, which is handed to the user's wallet.

| Variable                              | Description                                                                                                                                                                                           |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_NODE_URL`                     | The app's own RPC. Empty means the app reads the chain only through the connected wallet, and the UI says so instead of reporting a fault.                                                            |
| `PUBLIC_CHAIN_INFO_NODE_URL`          | The RPC handed to the WALLET, so it can add/switch to an unknown chain. Deliberately separate from the above, which may be private.                                                                   |
| `PUBLIC_DEV_NODE_URL`                 | Dev only: the node a stale wallet nonce is checked against when `PUBLIC_NODE_URL` is empty, and the one the Solidity debugger asks for traces then. The app reads nothing else from it, and no nonce. |
| `PUBLIC_WALLET_HOST`                  | Hosted sign-in service. Empty means wallet-only sign-in, which is a supported configuration and not an error.                                                                                         |
| `PUBLIC_USE_BURNER_WALLET`            | Node URL to run a dev burner wallet against (`$PUBLIC_NODE_URL` locally). Empty disables it.                                                                                                          |
| `PUBLIC_IMPERSONATE_ADDRESSES`        | Comma-separated addresses the burner offers to impersonate. Dev only; e2e runs set it empty.                                                                                                          |
| `PUBLIC_USE_INTERNAL_EXPLORER`        | `true` to link addresses and transactions to the built-in `/explorer` instead of an external block explorer.                                                                                          |
| `PUBLIC_EXPLORER_BLOCK_INDEX_ENABLED` | `true` to enable the explorer's block-index listing.                                                                                                                                                  |
| `PUBLIC_INDEXER_ENABLED`              | `true` to run the in-browser indexer ([Indexed State](#indexed-state)); else every read is by eth_call, with no worker. On in `web/.env`.                                                             |
| `PUBLIC_ENS_NODE_URL`                 | Mainnet RPC used for ENS name and avatar lookups. Empty disables ENS resolution, which is a pure enhancement.                                                                                         |
| `PUBLIC_FAUCET_LINK`                  | Faucet URL opened in a popup for the user to claim from.                                                                                                                                              |
| `PUBLIC_FAUCET_API`                   | Faucet HTTP API, claimed from directly when set. Takes precedence over the link.                                                                                                                      |
| `PUBLIC_AUTO_ACCOUNT`                 | Gives players an account with nothing asked, on a chain whose money is worth nothing: the id of that chain, or `dev` for any local dev chain. Empty means players connect a wallet. See [Playing without a Wallet](#playing-without-a-wallet). |
| `PUBLIC_OPERATION_RETENTION_DAYS`     | How long finalized operations stay in local account data.                                                                                                                                             |
| `PUBLIC_ENABLE_SW_IN_DEV`             | `true` to register the service worker during development, which is off by default because it caches aggressively.                                                                                     |
| `PUBLIC_ERUDA_PLUGINS`                | Mobile console. Substituted into `src/app.html` at build time rather than read as a module. Empty disables it (fail-closed).                                                                          |
| `PUBLIC_LOAD_RECOVERY`                | On unless `false`: a page whose files did not all arrive (the first seconds after a publish) reloads once they answer, or says so with a button. Substituted as the one above.                        |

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
