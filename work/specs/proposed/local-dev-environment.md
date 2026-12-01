---
title: An optional local dev environment (per-checkout ports and sessions, a persistent anvil as a choice, services that key their own state) and real-wallet smoke tests
type: prd
status: proposed
created: 2026-12-01
from: the human, as the follow-up of F32 in the template-tree QA baseline (research `research-local-dev-experience.md` rounds 1 to 3 and spike `spike-local-dev.md`, both in `~/dev/qa/baseline-2026-11-24/`, kept outside the repo; the prototype on local jolly-roger branches `tf-QA25/main` bebe16ec and `tf-QA25/push` 2f8eceb1, never pushed)
touches: jolly-roger main (dev stack, env files, root and package scripts, a node script, a new Playwright project), with/push-notifications, with/messaging, with/hosted-account, template-commit-reveal with/fuzd, bleeps, cascading to every descendant; packages ldenv, purgatory, faucet-server, rocketh, and a new tool
builds-on: dev-chain-fresh-chain-id.md (this branch, decided; stays for deliberate resets and the hardhat path); rocketh `work/specs/proposed/dev-chain-with-a-fresh-chain-id.md` (decided, merged a476df66)
companions: rocketh `work/specs/proposed/dev-chain-named-after-the-project.md` (the export's project-named dev chain); faucet `docs/specs/follow-the-dev-chain.md` (the faucet keys by chain identity and follows the node's id); ldenv, purgatory and the tool have no spec convention, so their parts are sections of THIS spec (see "The packages")
decided: 2026-11-30 and 2026-12-01 (the human, after the research and the spike; inbox h_4mz4acGy "Yes, write the spec"; quoted under "Decided")
needsAnswers: true
---

# PRD: An optional local dev environment, and real-wallet smoke tests

## Problem

The template tree's dev stack (`pnpm start`: a zellij session with the node, purgatory, the faucet, vite, the watchers, and per branch the notifier, missiv, fuzd, a booking service, graph-node) has four limits that the research and the spike measured:

1. **Every restart is a new chain.** The node is Hardhat 3's in-memory EDR (`contracts:node:local`), which cannot persist state ([hardhat#3599](https://github.com/NomicFoundation/hardhat/issues/3599), blocked). Browser wallets keep their nonce cache per chain id, so after a restart MetaMask and Rabby sign stale nonces (F32, reproduced by the human by hand and by an automated MetaMask run). The F32 fresh-id spec (`dev-chain-fresh-chain-id.md`) fixes the wallet side at the cost of two prompts and one more look-alike network per restart; it cannot keep the chain.
2. **One project at a time.** Every repo binds 8545 (purgatory), 8546 (node), 34010 (faucet), and its variants add 34002 to 34007, 50000, 8787, graph-node's 8000 to 8040, ipfs 5001, postgres 5432. The zellij session is named after the package, so a second checkout of the same project attaches to the first one's session instead of starting.
3. **Services wipe their state on every start**, because nothing tells them which chain they belong to: purgatory runs with `--reset-db`, the notifier's `reset-data.mjs` wipes `web/notifier/.data` (F20), bleeps' `externals up` wipes graph-node's volumes, and fuzd hardcodes `--chain "31337=..."`.
4. **No automated test runs a real wallet.** The 73 e2e tests use the burner wallet, which asks the node for every nonce and so never sees F32. Users run MetaMask and Rabby.

## Decided (by the human)

Recorded here as decisions, not questions. Quotes are the human's words, relayed through `qa/template-tree-baseline`.

1. **Real wallets in tests (E).** "Real wallets are what users run": a few real-wallet smoke tests (dappwright + MetaMask, headless, measured working in research section 5 and the spike) as their own Playwright project, not in every cascade.
2. **A persistent anvil per project is a CHOICE, not the default.** "A should be about choice". The per-run hardhat node stays the default. anvil is installed NATIVELY (foundryup or nix; npm's `@foundry-rs/anvil` is frozen at 1.7.1), version >= 1.10, because 1.7.1 sometimes reloads `--state` with a different genesis hash ([foundry#16187](https://github.com/foundry-rs/foundry/issues/16187); 2 of 9 restarts on 1.7.1, 0 of 40 on 1.10.1). anvil stays in its zellij pane, since 1.10 dumps its state on SIGHUP (what `pnpm stop` sends; measured in research round 3).
3. **Chain state keyed by the chain id only.** `CHAIN_DIR` is `<tool dir>/chains/<chainId>/`. The chain id comes from the F32 convention range (313370000000000 to 313379999999999), is generated ONCE per state, is stored with it and dies with it (spike finding 5: an id kept across a lost state gives a new genesis under an old id, which rocketh refuses and wallets cache). A small PER-USER registry of used ids avoids same-second collisions (spike finding 4: two checkouts started together got the same id). Two checkouts sharing an id "is acceptable" (MetaMask merges them into one network), but the registry avoids it anyway.
4. **Conventions, no hooks.** One OPTIONAL shared tool, its own small package, which only provides ENVIRONMENT: per-checkout ports (declared in the root `package.json` `dev.ports`), a per-checkout zellij session name, a lock, and `CHAIN_DIR`, written to a generated env file. Services read env vars with today's values as inline defaults, so "WITHOUT the tool everything is exactly as today". Each service keys its own state (under `CHAIN_DIR`, and by contract address where it must reset on a redeploy); old directories are garbage for a clean verb. Several projects can run at once through the per-checkout ports. The tool's name is not `ldev` (too close to `ldenv`).
5. **A gateway later.** One port routing `/<chainId>` to each project's chain (prool as inspiration; a 20-line prototype measured in research round 3, MetaMask fine with path URLs) is a LATER, separate step. Once a gateway exists the human prefers `/<chainId>` to `?chainId=`.
6. **Purgatory and the faucet learn to key by chain identity themselves**, as their own step, removing the spike's `sh -c` one-liners (POSIX only) so the scripts stay Windows-friendly. Both are wighawag packages.
7. **ldenv 0.7.0**: (1) dotenv-expand from ^10 to ^12, so a value from a `.env` file beats an inline `${X:-default}`; (2) an `ENV_EXTRA_FILES` declaration read from the package's `.env` / `.env.local` exactly like `ENV_ROOT_FOLDER`, paths relative to the declaring file, comma-separated, a missing file silently ignored, ranked above `.env` and below `.env.local`, the process env still highest; (3) the lookup default UNCHANGED (only the command's folder unless `ENV_ROOT_FOLDER`). Each package's `.env` in the templates declares `ENV_EXTRA_FILES=../<tool dir>/env`.
8. **rocketh**: the decided F32 spec stays as it is; one addition, the export names a dev chain after the project (e.g. `<package name> (dev)`), so wallet networks are recognisable. EIP-3085 `iconUrls` was measured ignored by MetaMask 13.50 (never fetched), and MetaMask's avatar is the name's first letter, so the name is what distinguishes entries.

## Solution, from the developer's side

- `pnpm start` with nothing else installed behaves exactly as today: hardhat node, ports 8545/8546/34010/5173, session named after the package, services wiping per start as they do now.
- `localdev start` (the tool; name open, question 1) in a checkout gives that checkout its own block of ports and its own zellij session, writes them to `.localdev/env`, and runs `pnpm start`. Every package reads that file through ldenv, so `pnpm stop`, `pnpm contracts:deploy` or `pnpm web:dev` typed in ANY terminal of that checkout use the same ports. Two projects, or two checkouts of one project, run side by side.
- `localdev start --persistent` additionally runs anvil (>= 1.10, from the host) in the node pane with a chain id of its own and its state under `.localdev/chains/<chainId>/`. Restarts keep the chain, the deployments (`reusing ...`), the wallet's nonces, the faucet's limits and every service's state. `localdev reset` throws that chain away: the next start gets a new id and an empty directory, so a wallet sees a new network and never a stale nonce.
- Each project's chain shows in the wallet under the project's name (rocketh companion spec), with an RPC URL unique to the port and the id.
- `pnpm test:e2e:wallets` runs a handful of MetaMask smoke tests, on demand and before a release, not in every cascade.

## How it fits together

```
root package.json  "dev": {"ports": {...}, "anvil": [...]}     (declaration, today's values)
        |
localdev start [--persistent]  ->  .localdev/env   (PORT_* , DEV_SESSION, and when persistent DEV_NODE, DEV_CHAIN_ID, CHAIN_DIR)
        |                                  ^
        v                                  | ENV_EXTRA_FILES=../.localdev/env in each package's .env (ldenv 0.7.0)
pnpm start -> zellij session $DEV_SESSION -> panes: every script reads its values through ldenv,
                                             with today's value as the inline default
```

Without `.localdev/env` the declaration line in each `.env` points at a missing file (ignored), every `${X:-default}` and `@@X@:default@:` falls back to today's value, and nothing else differs.

## Part 1: the conventions in the repos (work without the tool)

### Where a value comes from

| Kind of place | Form | Example |
| --- | --- | --- |
| A `.env` / `.env.<mode>` value | `${X:-default}`, expanded by ldenv (dotenv-expand 12) | `ETH_NODE_URI_localhost="http://127.0.0.1:${PORT_RPC:-8545}"` |
| A command argument in a `package.json` script | ldenv's `@@X@:default@:` (cross-platform, no shell) | `purgatory --port @@PORT_RPC@:8545@:` |
| A root script that starts or stops the session | `ldenv`, which reads the root `.env` (new) declaring `ENV_EXTRA_FILES=.localdev/env` | `ldenv zellij kill-session @@DEV_SESSION,npm_package_name` |
| A service's own code | `process.env.X ?? <today's default>` | the notifier's `serve.ts` |
| A zellij pane | nothing: pane `args` are literal (spike finding 8), so the ports move from `dev/zellij.kdl` into the scripts | |

No `sh -c` and no `expand-vars` with POSIX defaults in the scripts that change here: the spike's `sh -c` one-liners for purgatory and the faucet are replaced by the packages' own keying (Part 4, decision 6). `expand-vars` stays where it is used today for `$npm_package_name` only.

### The per-repo edits on `main` (the spike's 6 files, in their final form)

| File | Change |
| --- | --- |
| root `package.json` | `"dev": {"ports": {"PORT_RPC": 8545, "PORT_NODE": 8546, "PORT_FAUCET": 34010, "PORT_WEB": 5173}, "anvil": ["--block-time", "3"]}`; `zellij` and `stop` read `DEV_SESSION` with `$npm_package_name` as the fallback, through ldenv; `ldenv` bumped to `^0.7.0` (then recompute the `lan.pnpmDepsHash`, AGENTS.md "Contracts") |
| root `.env` (new, committed) | `ENV_EXTRA_FILES=.localdev/env` |
| `contracts/.env`, `web/.env` | `ENV_EXTRA_FILES=../.localdev/env` |
| `contracts/.env` | `ETH_NODE_URI_localhost` uses `${PORT_RPC:-8545}`; the faucet's chain line becomes the faucet's follow-the-node form (faucet companion spec) with `${PORT_RPC:-8545}` |
| `web/.env.localhost` | `PUBLIC_NODE_URL`, `PUBLIC_CHAIN_INFO_NODE_URL` = `//:${PORT_RPC:-8545}`, `PUBLIC_FAUCET_LINK` = `//:${PORT_FAUCET:-34010}` |
| `web/package.json` `dev` | `vite dev --host --port @@PORT_WEB@:5173@: @@` (vite's own default port, still non-strict, so it still moves on when 5173 is taken: measured) |
| `dev/zellij.kdl` | the node and purgatory panes lose their literal `--port 8546` / `--rpc-url http://localhost:8546` |
| `contracts/package.json` `node:local` | runs the node script below |
| `contracts/package.json` `node:purgatory` | `ldenv purgatory --port @@PORT_RPC@:8545@: --rpc-url http://localhost:@@PORT_NODE@:8546@: --db @@CHAIN_DIR@:.@:/purgatory.db` (no `--reset-db` once purgatory keys by chain identity; until that release, today's `--reset-db` stays) |
| `contracts/package.json` `faucet` | `ldenv -w faucet --no-captcha --port @@PORT_FAUCET@:34010@: --db @@CHAIN_DIR@:.@:/faucet.db` (faucet companion spec: `--db`, and keying by chain identity so a db file is safe on every mode) |

The faucet line is the ONE deliberate default-mode difference: today the faucet keeps its rate limits in memory, afterwards in `contracts/faucet.db` (gitignored by the task). Behaviour is the same, because the faucet then keys its rows by chain identity and every hardhat restart is a new genesis; the file only makes a faucet restart WITHOUT a chain restart keep its limits, which the human asked for.

### The node script

`node:local` runs a small Node script of the template (no dependency, Windows-safe; its location, e.g. `dev/node.mjs`, is the task's choice) under `ldenv -d localhost`:

- `DEV_NODE` unset or `hardhat`: exec `hardhat --network local node --port <PORT_NODE, default 8546>`. That is today's command (the F32 spec's `DEV_CHAIN_ID=fresh` keeps working through `hardhat.config.ts`).
- `DEV_NODE=anvil` (written by the tool in persistent mode, or set by hand): check `anvil --version` >= 1.10 and refuse otherwise with the install line (`foundryup`, or `pkgs.foundry` from nix); refuse when `PORT_NODE` already answers JSON-RPC (another node is there); refuse `DEV_CHAIN_ID=fresh` (persistent mode chooses its own id; `.env.local` ranks above the tool's file, so a leftover `fresh` there would otherwise give the state a new id on every start); then run `anvil --port <PORT_NODE> --chain-id <DEV_CHAIN_ID> --state <CHAIN_DIR>/anvil-state.json --state-interval 1 <dev.anvil args>` in the SAME process group (no `detached`), forward SIGINT/SIGTERM, ignore SIGHUP itself and wait for anvil to exit, so anvil receives the pane's SIGHUP, dumps its state (>= 1.10) and the script exits after it.

`--state-interval 1` bounds what a crash (SIGKILL, power loss) loses to one second (research A3: a crash 1 s after a send with interval 5 lost that transaction). `-b 3` (the `anvil` declaration) mirrors the `local` network's 3 s interval mining.

### Without the tool: exactly as today

Every pane's resolved command and every value ldenv resolves (`ETH_NODE_URI_localhost`, the faucet's chain line, the six `PUBLIC_*` URLs) must equal today's, apart from the argument order of purgatory and vite's explicit `--port 5173` (measured in the spike, before the packages' keying) and the faucet's db file above.

## Part 2: the tool

A separate small npm package with one bin, optional: a repo without it runs exactly as today. Name and home are open (question 1; `localdev` is used below as the working name, so its directory is `.localdev/`). It has no runtime dependency on the template, rocketh or ldenv: it reads the root `package.json`, writes files, checks ports, and runs `pnpm` and `zellij`.

### Verbs

| Verb | What it does |
| --- | --- |
| `localdev start [--persistent \| --fresh]` | Reads `dev` from the root `package.json`; allocates or rechecks the ports; in persistent mode, checks anvil and prepares the chain (below); writes `.localdev/env` atomically (tmp + rename); takes the lock; runs `pnpm start`. The mode is remembered in `.localdev/mode` (`--fresh` = the hardhat node per run, the default). While this checkout's stack is running, `start` only attaches to its session. |
| `localdev stop` | `pnpm stop` (which reads `DEV_SESSION` through ldenv like any terminal would); the panes get SIGHUP, anvil dumps; releases the lock. A plain `pnpm stop` does the same, minus the lock (taken over as stale on the next start). |
| `localdev run -- <cmd>` | Runs a command with `.localdev/env` in its environment, for commands that do not go through ldenv (`cast`, a one-off script). |
| `localdev env` | Prints the values as shell assignments (`eval "$(localdev env)"`). |
| `localdev status` | Mode, ports, session, chain id, `CHAIN_DIR`, and whether the session and the node are alive. |
| `localdev reset` | Persistent mode only: after a confirmation, stops the stack if running, deletes the current chain's directory and releases its id; the next start mints a new id (a deliberate reset). |
| `localdev clean [--all]` | Deletes chain directories other than the current one and releases their ids; `--all` removes `.localdev/` entirely (ports, session, chain) after a confirmation. Address-keyed leftovers inside the CURRENT chain (e.g. `notifier/<old address>/`) are left alone: they are small and a project may want them; a later `clean --stale` can be added if they turn out to matter. |

### The declaration

Root `package.json`:

```json
"dev": {
  "ports": {"PORT_RPC": 8545, "PORT_NODE": 8546, "PORT_FAUCET": 34010, "PORT_WEB": 5173},
  "anvil": ["--block-time", "3"]
}
```

Each key of `ports` is the env var name the services read; each value is today's default, which is what every service falls back to without the tool. The tool always writes ALLOCATED ports, so the values serve as documentation and as the no-tool defaults. A branch adds its own names (`with/push-notifications`: `NOTIFIER_INDEXER_PORT`, `NOTIFIER_PUSH_PORT`, `NOTIFIER_TRIGGERS_PORT`, the names its notifier already reads; `with/fuzd`: `FUZD_PORT`; bleeps: its booking and graph-node ports). The format is open (question 5).

### What it writes

`.localdev/` at the checkout root, containing a `.gitignore` of `*` so no repo needs an ignore entry, and kept in the checkout (not in `~/.local/state`) so a removed worktree takes its state with it and the developer can see it:

| File | Content |
| --- | --- |
| `env` | dotenv syntax: one line per declared port; `DEV_SESSION`; in persistent mode `DEV_NODE=anvil`, `DEV_CHAIN_ID`, `CHAIN_DIR` (absolute). Nothing else, and no references (`$X`) inside, so its values expand the same wherever it is loaded. |
| `ports.json` | the allocation, reused while free |
| `mode` | `fresh` or `persistent` |
| `chain-id` | persistent mode: the current chain's id |
| `chains/<chainId>/` | persistent mode: `anvil-state.json`, then whatever each service keys there (Part 4) |
| `lock.json` | `{session, mode, ports, chainId, pid, startedAt}` while a stack runs |

### Allocation rules

- **Ports**: one block of consecutive ports per checkout, its start derived from a hash of the checkout's absolute path inside 20000 to 39999, stored in `ports.json`. On every `start` that is not an attach, every port is rechecked (bind test); if any is taken, the next free block is chosen and stored, and the change is printed. The spike's version only rechecked when the stack was down; this is the stored-and-rechecked rule its "what I would NOT do" asked for.
- **Session**: `<package name>-<checkout folder name>-<4 hex of the path hash>`, e.g. `jolly-roger-main-7068`.
- **Lock**: `lock.json`. A live lock (its session exists, or its node port answers with its chain id) means `start` attaches and `reset` / `clean --all` refuse; a dead one is taken over. The node script's own refusal (port already answering) covers a node started outside the tool.
- **Chain id (persistent)**: on `start --persistent`, if `chain-id` names a chain whose `anvil-state.json` exists, reuse it. Otherwise (first start, after `reset`, after a crash before the first dump, after the file was deleted by hand) mint a new id: `31337` + 10 digits of seconds since 2026-01-01 UTC (rocketh's `freshLocalDevChainId(nowMs)`, so the tool imports nothing from rocketh but must produce the same range; the tool may depend on `rocketh` for that one pure function, or copy the 5-line rule with a test that pins it to the range), then claim it in the per-user registry with an exclusive create (`O_EXCL`), taking the next second on a clash. The id and its directory are created together, and an id is never reused after its state is gone.
- **Per-user registry**: one empty file per claimed id, holding the checkout path, in a per-user state directory (location open, question 4). `reset` and `clean` release their ids; `clean` also drops registry entries whose checkout no longer exists.

### What the tool does not do

No hooks into services, no knowledge of purgatory, the faucet, the notifier or rocketh, no service supervision (zellij stays the supervisor), no node process of its own (anvil runs in its pane, spike finding 9), no gateway (later, decision 5). It injects nothing into the process environment of `pnpm start`: every value reaches every process through the file, so a terminal opened later sees exactly what the panes saw.

## Part 3: persistent mode

- **Install**: anvil from the host (foundryup, or nix: `pkgs.foundry`; telemaque's anvil is the nixpkgs one). Not from npm: `@foundry-rs/anvil` is frozen at 1.7.1 since Foundry stopped publishing to npm on 2026-05-18 ([foundry#14811](https://github.com/foundry-rs/foundry/pull/14811)), and 1.7.1 has the genesis flip. The README section states the version floor and the two install lines; the node script enforces the floor.
- **Default unchanged**: hardhat stays the default for the reasons research A1 lists (zero install for a newcomer, artifact-aware node logs: contract and function names, decoded custom errors). Persistent mode is one flag away and remembered per checkout.
- **What a developer gives up in persistent mode**: hardhat's artifact-aware log lines (anvil prints `console.log` and revert strings, custom errors as selectors; `--print-traces` or `cast run <tx>` give call trees, research section 3). Contract tests keep Hardhat's in-process runner either way. `cast` works against anvil (it does not against the hardhat node).
- **Growth**: about 2 MB per hour of `-b 3` uptime (measured), so a state file reaches hundreds of MB after weeks of daily use. `localdev status` prints the size; `reset` is the remedy. Automine (dropping `-b 3`) is a per-repo choice in `dev.anvil`.
- **anvil upgrades**: the state format has broken across versions before (foundry#7502, #10363, #10501, #16187). The state is disposable: a load failure in the node pane prints "run `localdev reset`".
- **rocketh records are per checkout, not per chain** (spike finding 7): switching one checkout between `--fresh` (31337) and `--persistent` (its own id) makes rocketh move the records aside to `.previous` under the decided F32 rule, and switching back redeploys, which deterministic deploys turn into adoption of the same addresses. Accepted; the README says it in one sentence.
- **The e2e is unaffected**: `scripts/run-e2e-tests.sh` runs in its own worktree (no `.localdev/` there) on its own ports (`E2E_*_PORT`) with its own node, and the F32 spec pins `DEV_CHAIN_ID=` empty there.

## Part 4: services key their own state

### The rule

A service's state belongs to a chain identity and lives under `CHAIN_DIR` when it is set; where it describes a CONTRACT (an indexer's progress, triggers on a contract's events, a booking service generated from the sale's address), it lives one level further under that contract's address. Then a persistent restart keeps everything, a redeploy (new address) gives the service a fresh directory with no hook, and a reset (new id, new `CHAIN_DIR`) gives everything a fresh start. Old directories are garbage for `localdev clean`. When `CHAIN_DIR` is not set, each service does exactly what it does today, including its wipe.

Measured in the spike on `with/push-notifications`: an upgrade (same proxy) kept the notifier's indexer directory; a redeploy to a new proxy gave a new `notifier/<address>/` with its own `greetings.db` and `triggers.db`, the indexer followed the new contract, and `push.db`, `purgatory.db` and `faucet.db` were untouched.

### Migration of today's wipe-on-start services

| Service (branch) | Today | With `CHAIN_DIR` | Without `CHAIN_DIR` |
| --- | --- | --- | --- |
| purgatory (all) | `--reset-db --db purgatory.db` | db at `$CHAIN_DIR/purgatory.db`; purgatory itself clears held transactions when the node's chain identity changes (purgatory section below), so no `--reset-db` | `./purgatory.db`; the identity check clears it on every hardhat restart (new genesis), which is what `--reset-db` did |
| faucet (all) | in memory, `CHAIN_31337=` | `$CHAIN_DIR/faucet.db`; follows the node's id; rows keyed by chain identity (faucet companion spec) | `./faucet.db`, same behaviour as today (see Part 1) |
| notifier: push, indexer, triggers (with/push-notifications, F20) | `reset-data.mjs` wipes `web/notifier/.data` on every start unless `NOTIFIER_KEEP_DATA=1` | `push.db` (devices) in `$CHAIN_DIR/notifier/`; `greetings.db` and `triggers.db` in `$CHAIN_DIR/notifier/<GreetingsRegistry address>/` (the address from the `source.json` the notifier already builds); `reset-data.mjs` has nothing to wipe and skips | unchanged (wipe, `NOTIFIER_KEEP_DATA`) |
| missiv (with/messaging) | `missiv.db` in the same `.data`, wiped with it | `$CHAIN_DIR/missiv/` (rooms and messages are not on chain, so chain-level, not address-level) | unchanged |
| fuzd (template-commit-reveal with/fuzd) | `--chain "31337=${FUZD_CHAIN_RPC:-http://127.0.0.1:8545}"` hardcodes 31337 | the id from `DEV_CHAIN_ID` (default 31337) and the RPC from `PORT_RPC`, written as ldenv `@@` arguments or `.env` values (not `sh`), its port already read from `FUZD_PORT`; its state, if it keeps any, under `$CHAIN_DIR/fuzd/` (not inspected yet: the task checks) | unchanged |
| booking service (bleeps) | `wrangler dev --port 8787`, config generated from the sale's address at start, Durable Object state in `.wrangler/state` | port from a declared name; `--persist-to $CHAIN_DIR/booking/<sale address>/` | unchanged |
| graph-node + ipfs + postgres (bleeps `externals`) | volumes wiped on every `externals up`; polls the node on 8546; fixed ports 8000 to 8040, 5001, 5432 | volumes kept per chain (compose project or volume names carrying the chain id), the node URL from `PORT_NODE`, the ports declared (compose interpolates `${X:-default}` natively) | unchanged (wipe) |
| dev wallet host (with/hosted-account) | port 50000 | a declared port; state not inspected yet: the task checks | unchanged |
| the web app's browser stores | IndexedDB / localStorage keyed by chain id AND genesis hash | nothing to do: a new id or genesis is a new key | unchanged |

## Part 5: real-wallet smoke tests (E)

A Playwright project of its own in `web/` (e.g. `real-wallets`), run by its own script (e.g. `pnpm test:e2e:wallets`), NOT part of `test:e2e` and NOT run in a template cascade: run on demand, before a release, and by a task that touches the connection or the dev stack. It uses dappwright (`@tenkeylabs/dappwright`, 2.13.17 measured) with MetaMask (13.50.0 measured), headless through full Chromium's `--headless=new` (no xvfb), bootstrapped with the test mnemonic.

Tests (each measured feasible in the research or the spike, about 20 s each once the helper waits are tuned):

1. Connect: open `/demo/`, pick MetaMask in the app's wallet picker, approve; the app shows the account.
2. Add network: on a chain MetaMask does not know, the app's connect triggers `wallet_addEthereumChain`; the network appears under the exported name.
3. Send: a greeting through MetaMask's confirmation, read back from the page and from the chain.
4. Stale nonce (F32) is detected: send, replace ONLY the node with a fresh one on the same id behind a running purgatory (the shape that reproduces it; a whole-stack restart lets MetaMask 13.50 resynchronise, spike control), send again: the app's `NonceCacheBanner` appears.
5. Persistent mode keeps the nonce: send, restart the stack in persistent mode, send again: mined. Needs anvil >= 1.10 on the machine; skipped with a clear message otherwise.

Known costs: MetaMask is downloaded on the first run (network, cacheable), one full Chromium per worker, selectors track MetaMask's UI (dappwright pins a `recommendedVersion` per release), and dappwright 2.13.17's `createAccount` fails on MetaMask 13.50 (use `importPK`). Rabby has no maintained automation and stays a manual check. Adding the dependency changes the lockfile: recompute `lan.pnpmDepsHash`.

## The packages

### ldenv 0.7.0 (no spec convention in wighawag/ldenv, so specified here)

Repo `wighawag/ldenv` (main 951b649, `v0.6.0`); the change is in `src/index.ts`'s `_loadEnvInternal`.

1. **dotenv-expand ^10 to ^12.** In 10, `${X:-d}` resolves as `process.env[X] || d || parsed[X]`, so an inline default beats a value another file defines (spike finding 2). 12 (12.0.3 read) expands PROGRESSIVELY: each value sees the process env and the values expanded BEFORE it, in the merged object's key order. Ordering caveat, measured on 12.0.3: with `URL=http://localhost:${PORT_RPC:-8545}` iterated before `PORT_RPC=29280`, `URL` gets 8545; with `PORT_RPC` first it gets 29280; a process env `PORT_RPC` wins either way. Because ldenv merges files with `Object.fromEntries`, a key keeps the position of its FIRST occurrence, so a key defined first in `.env` would be expanded before the extra file's keys. Requirement: ldenv puts the keys of the `ENV_EXTRA_FILES` files FIRST in the merged key order (seed the map with them), while their VALUES keep their rank (above `.env`, below `.env.local`); the README states the remaining rule: a reference sees the process env, the extra files, and keys defined earlier. Also breaking in 11 and 12, to note in the changelog: 12 no longer expands values that come from the process env, and 11 added `${X-default}` (dash without colon), so a variable NAME containing `-` cannot be referenced.
2. **`ENV_EXTRA_FILES`**: read like `ENV_ROOT_FOLDER` (process env first, else the command folder's `.env`, then `.env.local`, the later winning); a comma-separated list; each path relative to the file that declares it (relative to the current directory when it comes from the process env); a missing file silently ignored; loaded after `.env` and before `.env.local`; the process env still highest. Every loaded extra file appears in `loadedFiles`, so `ldenv -w` restarts its command when the tool rewrites the file (the faucet and vite run under `-w`).
3. **Lookup default unchanged**: only the command's folder unless `ENV_ROOT_FOLDER`; `ENV_EXTRA_FILES` is the only new way a file outside the folder is read.

Tests (vitest, `test/unit`): the precedence ladder (`.env` < extra < `.env.local` < `.env.<mode>` < `.env.<mode>.local` < process env) for a plain key; a `${X:-d}` in `.env` and in `.env.<mode>` resolving to the extra file's value; a missing extra file; two extra files (the later wins); relative paths from `.env` and from the process env; `loadedFiles` includes the extra file; and today's behaviour for every `.env*` of jolly-roger `main` byte-identical with no extra file (the regression guard for the dotenv-expand bump).

### purgatory: key by chain identity (no spec convention in wighawag/purgatory, so specified here)

Repo `wighawag/purgatory` (nodejs CLI in `platforms/nodejs/src/cli.ts`, core in `packages/server`, published as `purgatory` / `purgatory-core`). Its mempool rows already carry `chain_id`; nothing records the genesis.

- On start and whenever it (re)connects to the upstream, and before forwarding held transactions, purgatory reads `eth_chainId` and block 0's hash from the upstream (cached; rechecked at most every few seconds and after an upstream error), and stores the pair in `MempoolState` (e.g. key `chain_identity`). When the stored pair differs from the node's, it drops every held transaction (status `dropped`, reason `chain reset`, so the UI can show why) and stores the new pair. No CLI flag: the check is always on, because a held transaction for another chain can never be valid.
- `--reset-db` stays as it is (explicit wipe), but the template stops passing it.
- The node can be replaced while purgatory runs (the node pane restarted alone): the research measured purgatory surviving anvil restarts behind it, so the check must not need a purgatory restart.
- Out of scope here: path routing (`/<chainId>`); the gateway, when it comes, strips the prefix.

Tests: a held transaction survives a node restart with the same identity (persistent mode); is dropped with reason `chain reset` after a restart with a new genesis on the same id (hardhat, 31337) and after a new id; nothing is forwarded to the wrong chain.

### faucet-server: its own spec

`wighawag/faucet`, `docs/specs/follow-the-dev-chain.md` (the repo keeps specs in `docs/specs/`): a chain entry that takes its id from the node, rate limits and the nonce lock (`ChainLocks.last_nonce`, which would be stale after a reset on the same id) keyed by chain identity, and a `--db` option.

### rocketh: its own spec

`wighawag/rocketh`, `work/specs/proposed/dev-chain-named-after-the-project.md`: on a dev run with an in-range id, the export names the chain after the project, default `<root package name> (dev)`. It builds on the decided F32 spec, which this spec needs in full for persistent mode (today rocketh 0.26.4 warns on an in-range id, exports the name `unknown` with an EMPTY RPC list, and throws when records meet another id; research R3.4).

### The tool: section "Part 2" above

Until its name and home are chosen (question 1), Part 2 is its spec. If it gets its own repo with a `work/` convention, Part 2 moves there and this section points to it.

## Relation to the F32 fresh-id spec

`dev-chain-fresh-chain-id.md` stays as decided, for the hardhat path and for deliberate resets:

- It is the default path's remedy: `DEV_CHAIN_ID=fresh` (opt-in) gives the per-run hardhat node a new id on every start. Persistent mode does not use `fresh` (the node script refuses the combination) because it keeps its id until a reset.
- Its rocketh dependency is this spec's too: a stored per-checkout id is an in-range id, so rocketh's dev-run rule, the `chains[31337]` bucket, the move-aside to `.previous` and the export's per-id URL all apply unchanged.
- Its "one RPC URL per chain id" requirement (`?chainId=<id>` for an in-range id) still applies in persistent mode: after `localdev reset` the SAME ports serve a NEW id, and MetaMask refuses a second network on an identical URL. Per-checkout ports make URLs distinct between checkouts; the query makes them distinct between a checkout's successive chains. When the gateway arrives (decision 5), `/<chainId>` replaces the query for gateway URLs.
- Its decision 7(c) ("a persistent dev chain ... not (c) now") is superseded by this spec as an OPT-IN; its 7(a) (the genesis-change warning, first, default-on) is unchanged and still comes first.
- Its decision 4 (the exported name carries the start time, a jolly-roger export step) composes with the rocketh companion: rocketh gives `<project> (dev)`, the jolly-roger step appends the id's time, e.g. `jolly-roger (dev) 11-30 22:34`, which also tells two checkouts of one project apart in the wallet.

## Order of steps

| Step | Where | Depends on | Release needed by the next steps |
| --- | --- | --- | --- |
| 0 | F32 7(a) genesis-change warning (jolly-roger main), and the decided rocketh F32 spec | nothing new (already decided) | rocketh, `@rocketh/node`, `@rocketh/export`, hardhat-deploy |
| 1 | ldenv 0.7.0 | nothing | ldenv 0.7.0 |
| 2 | purgatory chain identity; faucet companion spec | nothing (independent of each other) | purgatory (+ purgatory-core), faucet-server |
| 3 | rocketh companion (project-named dev chain) | step 0's rocketh work (same code paths) | `@rocketh/export` |
| 4 | jolly-roger main conventions (Part 1): ports, sessions, `ENV_EXTRA_FILES` lines, root `.env`, the node script's hardhat branch | step 1 for values to reach plain terminals; can land BEFORE it (the declaration is inert under ldenv 0.6 and every default applies) | none |
| 5 | the tool, ports and sessions (`start`, `stop`, `run`, `env`, `status`, `clean`) | steps 1 and 4 | the tool's first release |
| 6 | persistent mode: the node script's anvil branch (jolly-roger main) and the tool's `--persistent`, `reset`, registry; purgatory and faucet scripts switched to their new releases | steps 0 and 3 (rocketh), 2 (purgatory, faucet), 5 | the tool |
| 7 | the branches' services (Part 4 table): with/push-notifications, with/messaging, with/hosted-account, template-commit-reveal with/fuzd, bleeps | step 6 cascaded to them | none |
| 8 | E, the real-wallet project (Part 5) | nothing for tests 1 to 4; step 6 for test 5 | none |
| later | the gateway routing `/<chainId>` (decision 5) | step 6 | its own spec |

Every jolly-roger step lands on `main` and cascades (AGENTS.md: a change meaningful for a sibling belongs at its template home); each dependency bump recomputes `lan.pnpmDepsHash` and is checked with `nix build git+file://$PWD#lan`.

## Testing decisions

- **No-tool equivalence (Part 1)**: a check that resolves every pane's command and each package's ldenv env with no `.localdev/`, against today's values (the spike's method: pnpm's `script-shell` pointed at a wrapper with printing shims for `hardhat`, `purgatory`, `faucet`, `vite`). It belongs with the step 4 task, and is re-run in step 6.
- **The tool**: unit tests for allocation (a stored block reused while free, a taken port moving the block), session naming, the id rule (range, registry clash takes the next second, id minted when the state file is missing, never reused), the env file's content per mode, and `reset` / `clean` releasing ids. An integration test on a scratch project with a fake `pnpm` that records its environment.
- **Persistent mode, end to end** (step 6 acceptance, from the spike): two checkouts at once on their own ports and ids; a restart keeps the deployments (`reusing`), a wallet nonce (test 5 of Part 5), the faucet's limit and every service directory; `pnpm stop` (SIGHUP) keeps the state; a second start attaches; `reset` gives a new id and a fresh `CHAIN_DIR`.
- **Services (step 7)**: per branch, a redeploy to a new address gives the address-keyed service a new directory and leaves the chain-level ones; without `CHAIN_DIR` the wipe behaves as today.
- **E**: the Playwright project itself (Part 5).

## Out of scope

- The gateway (decision 5): a separate later spec.
- One node shared by all projects (research section 2): measured collisions (identical deterministic deployments adopt each other's contracts, global `evm_revert`/`evm_increaseTime`, deployer nonce races) for a small memory saving once on anvil.
- Making persistent mode the default (decision 2), anvil from npm, a node wrapper that detaches anvil (spike "what I would NOT do").
- Developer wallets (Rivet dormant and broken in current Chromium, Frame archived, ethui untried): not needed by any step here.
- Rabby automation (none maintained).
- `with/embedded-chain`'s in-tab chain, `attach` and `remote-chain` modes (real chains), the LAN package's node.

<!-- open-questions -->

## Open questions

Each with a recommendation; everything else above is decided.

1. **The tool's name and home.** Candidates: `localdev` (bin and dir `.localdev/`), `devchain`. **Recommended: `localdev`**, because the tool's first job (ports, sessions) is about the whole local stack, not the chain, and the chain is only its opt-in mode; `devchain` would read as a node launcher. Home: its own repo `wighawag/localdev`, published as `localdev` (if free on npm, else a scoped name), with a `work/` convention so Part 2 can move there; not a member of the template tree and not inside rocketh (rocketh stays about deployments, research A5).
2. **The env var names.** As built in the spike: `PORT_RPC`, `PORT_NODE`, `PORT_FAUCET`, `PORT_WEB`, plus the existing `NOTIFIER_*_PORT` and `FUZD_PORT`; `DEV_SESSION`; `DEV_NODE`; `DEV_CHAIN_ID` (the F32 spec's name); `CHAIN_DIR`. **Recommended: keep them.** The port names are the project's own (they are just keys of `dev.ports`), `DEV_CHAIN_ID` must stay the F32 name so rocketh's `localDevChainId()` reads it, and `CHAIN_DIR` is short and says what it is. A `LOCALDEV_` prefix would only make the services look tied to the tool, which the conventions avoid.
3. **The generated file's path.** **Recommended: `<checkout>/.localdev/env`**, self-ignored by a `.gitignore` of `*` inside `.localdev/`, declared as `ENV_EXTRA_FILES=../.localdev/env` in each package's `.env` and `.localdev/env` in the root `.env`. Alternative: `<checkout>/.env.localdev` beside the root files; rejected because it needs a root `.gitignore` entry in every repo and mixes generated state with committed config.
4. **The per-user registry's location.** **Recommended: `${XDG_STATE_HOME:-~/.local/state}/localdev/chain-ids/<id>`** on Linux and macOS (the spike used `~/.local/state/ldev/chain-ids/`), `%LOCALAPPDATA%\localdev\chain-ids\` on Windows. Alternative: no registry, with the last digits of the id taken from a hash of the checkout path; rejected because the human chose the registry, and a hash moves the id off the "31337 + seconds" reading.
5. **The ports declaration format.** **Recommended: the root `package.json` `"dev": {"ports": {"<ENV NAME>": <default>}, "anvil": [<args>]}`** as built, next to the existing `lan` field (one place, no new file, readable by the tool without a parser). Alternatives: a `dev.json` / `localdev.json` file (one more file per repo); an array of names with defaults living only in the `.env` files (the defaults would then be stated twice, in every `${X:-d}` and nowhere central).

<!-- /open-questions -->
