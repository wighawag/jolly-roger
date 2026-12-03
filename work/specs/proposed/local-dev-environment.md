---
title: An optional local dev environment (per-checkout ports and sessions, a persistent anvil as a choice, services that key their own state) and real-wallet smoke tests
type: prd
status: proposed
created: 2026-12-01
from: the human, as the follow-up of F32 in the template-tree QA baseline (research `research-local-dev-experience.md` rounds 1 to 3 and spike `spike-local-dev.md`, both in `~/dev/qa/baseline-2026-11-24/`, kept outside the repo; the prototype on local jolly-roger branches `tf-QA25/main` bebe16ec and `tf-QA25/push` 2f8eceb1, never pushed)
touches: jolly-roger main (dev stack, env files, root and package scripts, a new Playwright project), with/push-notifications, with/messaging, with/hosted-account, template-commit-reveal with/fuzd, bleeps, cascading to every descendant; packages ldenv, purgatory, faucet-server, rocketh, and two new ones: the generic tool `localup` and its Ethereum preset `localup-ethereum`
builds-on: dev-chain-fresh-chain-id.md (this branch, decided; stays for deliberate resets and the hardhat path); rocketh `work/specs/proposed/dev-chain-with-a-fresh-chain-id.md` (decided, merged a476df66)
companions: rocketh `work/specs/proposed/dev-chain-named-after-the-project.md` (the export's project-named dev chain); faucet `docs/specs/follow-the-dev-chain.md` (the faucet keys by chain identity and follows the node's id); ldenv, purgatory and the tool have no spec convention, so their parts are sections of THIS spec (see "The packages")
decided: 2026-11-30 and 2026-12-01 (the human, after the research and the spike; inbox h_4mz4acGy "Yes, write the spec"; then the human's answers to the five open questions, 2026-12-01, in the QA session; quoted under "Decided", decisions 9 to 13); then the human's direction to make `localup` generic with the Ethereum node as configuration, and the three questions it raised (2026-12-01, decisions 14 to 17)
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
3. **Chain state keyed by the chain id only.** (Restated by decision 14: the state is keyed by a GENERATION, `STATE_DIR` = `.localup/state/<generation>/`, and with the Ethereum preset each generation has exactly one chain id, born and dying with it, so this decision's one-to-one property holds.) The chain id comes from the F32 convention range (313370000000000 to 313379999999999), is generated ONCE per state, is stored with it and dies with it (spike finding 5: an id kept across a lost state gives a new genesis under an old id, which rocketh refuses and wallets cache). A small PER-USER registry of used ids avoids same-second collisions (spike finding 4: two checkouts started together got the same id). Two checkouts sharing an id "is acceptable" (MetaMask merges them into one network), but the registry avoids it anyway.
4. **Conventions, no hooks.** One OPTIONAL shared tool, its own small package, which only provides ENVIRONMENT: per-checkout ports (declared in a committed ports file, decision 13), a per-checkout zellij session name, a lock, and a state directory (`STATE_DIR`, decision 14), written to a generated env file. Services read env vars whose committed defaults are today's values, so "WITHOUT the tool everything is exactly as today". Each service keys its own state (under `STATE_DIR`, and by contract address where it must reset on a redeploy); old directories are garbage for a clean verb. Several projects can run at once through the per-checkout ports. The tool's name is not `ldev` (too close to `ldenv`).
5. **A gateway later.** One port routing `/<chainId>` to each project's chain (prool as inspiration; a 20-line prototype measured in research round 3, MetaMask fine with path URLs) is a LATER, separate step. Once a gateway exists the human prefers `/<chainId>` to `?chainId=`.
6. **Purgatory and the faucet learn to key by chain identity themselves**, as their own step, removing the spike's `sh -c` one-liners (POSIX only) so the scripts stay Windows-friendly. Both are wighawag packages.
7. **ldenv 0.7.0**: (1) dotenv-expand from ^10 to ^12, so a value from a `.env` file beats an inline `${X:-default}`; (2) an `ENV_EXTRA_FILES` declaration read from the package's `.env` / `.env.local` exactly like `ENV_ROOT_FOLDER`, paths relative to the declaring file, comma-separated, a missing file silently ignored, ranked above `.env` and below `.env.local`, the process env still highest; (3) the lookup default UNCHANGED (only the command's folder unless `ENV_ROOT_FOLDER`). Each package's `.env` in the templates declares `ENV_EXTRA_FILES=../dev/ports.env,../.localup/env` (decision 13). **Amended (LD16, 2026-12-03, ldenv 0.8.1):** ldenv 0.8 renames the declaration `LDENV_EXTRA_FILES` (`ENV_EXTRA_FILES` in a file is an error) and no longer passes it to the child; same order and meaning, so each package declares `LDENV_EXTRA_FILES=../dev/ports.env,../.localup/env`. `ENV_ROOT_FOLDER` becomes `LDENV_BASE_FOLDER` (a package that needs the root's `.env`, at stratagems and bleeps, declares `LDENV_BASE_FOLDER=..`) or `LDENV_OVERRIDE_FOLDER`; the root's scripts and zellij panes forward with `ldrun` (the same command line, loading no file); the `@:` forms become `@@{X:-default}`, `@@{X-default}` and `@@{A,B}` (quoted in a shell script, which brace-expands `{A,B}`).
8. **rocketh**: the decided F32 spec stays as it is; one addition, the export names a dev chain after the project (e.g. `<package name> (dev)`), so wallet networks are recognisable. EIP-3085 `iconUrls` was measured ignored by MetaMask 13.50 (never fetched), and MetaMask's avatar is the name's first letter, so the name is what distinguishes entries.

The five questions this spec left open, answered by the human on 2026-12-01 (in the QA session):

9. **The tool is `localup`.** "I reserved nom package localup": the human reserved the npm package `localup`. Bin `localup`, generated directory `.localup/`, home repo `wighawag/localup` (its own repo, not a member of the template tree, not inside rocketh: rocketh stays about deployments, research A5). (`localdev` was the working name; npm would likely refuse it as too similar to the existing `local.dev`.)
10. **The env var names stay as they are, with NO prefix**: `PORT_RPC`, `PORT_NODE`, `PORT_FAUCET`, `PORT_WEB`, the existing `NOTIFIER_*_PORT` and `FUZD_PORT`, `DEV_SESSION`, `DEV_NODE`, `DEV_CHAIN_ID` (the F32 name, read by rocketh's `localDevChainId()`), and the state directory's variable (`STATE_DIR` since decision 14, `CHAIN_DIR` before). The human: "do you think the prefix is necessary, case 1 seems unlikely no?", agreed by the QA session. The risk that remains with generic names, a value left in a shell by one project being picked up by another, is closed by two rules instead: (a) **the tool NEVER exports the allocated values into a shell's or `pnpm start`'s process environment**: they reach processes only through the file (ldenv's `LDENV_EXTRA_FILES`, and the root session script for `DEV_SESSION`), so starting one project from another project's terminal never inherits its ports (`localup run -- <cmd>` is the one scoped exception, Part 2); (b) **`localup start` and `localup status` WARN when a declared variable is already set in the process environment with a different value** (set but empty included), naming the variable and both values, because a set process variable outranks every file and would silently win.
11. **The generated file is `<checkout>/.localup/env`**, as recommended: self-ignored by a `.gitignore` of `*` inside `.localup/`, listed in each package's `LDENV_EXTRA_FILES`, read for `DEV_SESSION` only by the root session script. (Rejected: `<checkout>/.env.localup` beside the root files, which needs a root `.gitignore` entry in every repo and mixes generated state with committed config.)
12. **The per-user registry is `${XDG_STATE_HOME:-~/.local/state}/localup/chain-ids/<id>`** on Linux and macOS, `%LOCALAPPDATA%\localup\chain-ids\<id>` on Windows, as recommended. (Rejected: no registry, with the id's last digits from a hash of the checkout path, which moves the id off the "31337 + seconds" reading.)
13. **The ports are declared in ONE committed `.env`-format file, `dev/ports.env`**, the single source of the port names and their defaults (the human, on this form of option 2: "Sounds actually great"). One `NAME=<port>` per line (`PORT_RPC=8545`, `PORT_FAUCET=34010`), so a variant that adds a service adds one line and a cascade merges cleanly. Each package's `.env` declares `LDENV_EXTRA_FILES=../dev/ports.env,../.localup/env`; the ORDER matters: the generated file comes second and overrides the committed defaults, `.env.local` still ranks above both, and the process env above everything. Services launched through ldenv use plain `$PORT_RPC` (in `.env` values) and `@@PORT_RPC` (in script arguments) with NO inline default; the tool reads `dev/ports.env` to know what to allocate. Without the tool `.localup/env` is missing and ignored, so `dev/ports.env`'s values, today's, apply. The duplication that remains is only for what is not launched through ldenv (docker compose, and code that reads `process.env.X ?? <default>`), and a consistency test in the template keeps it in line (Testing decisions). The path `dev/ports.env` sits beside `dev/zellij.kdl` and the session script; no reason against it was found (ldenv, vite and SvelteKit only pick up files named `.env*`, so nothing loads it by accident). The other options weighed (root `package.json` `dev.ports`, discovery from the packages' `.env` files, a base port with offsets, runtime discovery) are not taken.

Then a direction from the human (2026-12-01), relayed with their words:

14. **`localup` is GENERIC; the Ethereum node is configuration.** "re localup its name make it generic, not necessarely about ethereum dev and wonder if we cna make the tool generic and that ethereum node is just a configuration, no ?" The tool is split into a CORE with nothing Ethereum-specific (per-checkout ports from `dev/ports.env`, `.localup/env`, the session name, the lock, the never-export rule and the stray-value warning, the modes `--fresh` and `--persistent`, and a generic STATE GENERATION: `.localup/state/<generation>/` exposed as one variable, `STATE_DIR`, where `--fresh` starts a new generation and `--persistent` reuses the last; services key their state under it; `clean` removes old generations) and an ETHEREUM PRESET (maps a generation to a chain id in the F32 range, generated with the generation and dying with it, with the per-user registry; provides `DEV_CHAIN_ID`; knows the anvil command line for the persistent node, still run in its own pane, and the anvil >= 1.10 requirement). Part 2 presents the split.

The three questions decision 14 raised, answered by the human on 2026-12-01 after an explanation of the split ("yes accept all 3 recs and I already reserved localup-ethereum package"):

15. **The preset is a PACKAGE referenced by plain configuration; the core has no plugin system.** `localup-ethereum` (npm name reserved by the human) ships two bins, `chain-id` (the generation command) and `node` (the node launcher), and a repo names them in an optional `dev/localup.json` beside `dev/ports.env`. Rejected: configuration only with existing commands (rocketh's `rocketh-dev-chain-id` has no registry, so same-second checkouts collide again, and the launcher would stay template code), a plugin API in the core (an API to design and keep stable for one user, and hooks inside the tool, against decision 4), the preset built into `localup` (no longer generic), a `localup` field in the root `package.json` (a file every cascade touches). The registry prunes its own stale entries, which removes the one job a hook would have had. A later `"extends": "localup-ethereum"` can spare repos the config lines if several repeat them.
16. **Every generation gets a chain id, `--fresh` ones included.** Each fresh start is a new in-range chain: a wallet never signs a stale nonce and two checkouts never share a network, at the cost F32 measured (one add-network and one connect prompt per start, a growing list of look-alike networks, softened by the project-named export and the time suffix). Persistent mode is one flag away for whoever wants no prompts. (Rejected: ids for persistent generations only, which keeps 31337 and the F32 stale nonce in fresh mode.) This is consistent with the F32 spec's J3 (fresh ids opt-in on the no-tool path): running `localup` is itself the opt-in.
17. **`STATE_DIR` is the one state variable; there is no `CHAIN_DIR` alias.** With the preset a generation IS one chain, so services lose nothing, and a second name for the same path would be one more value to keep equal, warn about and unset in the e2e. The mode reaches the generation command as `LOCALUP_MODE`, given to that child only (never in `.localup/env`; the prefix avoids clashing with a project's own `MODE`, which ldenv reads). The faucet companion spec's example follows (`DB="${STATE_DIR:+$STATE_DIR/faucet.db}"`).

## Solution, from the developer's side

- `pnpm start` with nothing else installed behaves exactly as today: hardhat node, ports 8545/8546/34010/5173, session named after the package, services wiping per start as they do now.
- `localup start` (the tool, by default `--fresh`) in a checkout gives that checkout its own block of ports, its own zellij session and a new state generation (`STATE_DIR`), writes them to `.localup/env`, and runs `pnpm start`. Every package reads that file through ldenv (and the root session script reads the session name from it), so `pnpm stop`, `pnpm contracts:deploy` or `pnpm web:dev` typed in ANY terminal of that checkout use the same ports, session and state. Two projects, or two checkouts of one project, run side by side. Services start on an empty `STATE_DIR` instead of wiping. With the Ethereum preset (the template's configuration) each fresh generation also gets its own chain id in the F32 range, so the hardhat node of every start and every checkout is a distinct network and a wallet never signs a stale nonce, at the F32-measured cost of an add-network and a connect prompt per start (decision 16).
- `localup start --persistent` reuses the last persistent generation, and the preset runs anvil (>= 1.10, from the host) in the node pane with that generation's chain id and its state in `STATE_DIR`. Restarts keep the chain, the deployments (`reusing ...`), the wallet's nonces, the faucet's limits and every service's state. `localup reset` throws that generation away: the next start gets a new id and an empty directory, so a wallet sees a new network and never a stale nonce.
- Each project's chain shows in the wallet under the project's name (rocketh companion spec), with an RPC URL unique to the port and the id.
- `pnpm test:e2e:wallets` runs a handful of MetaMask smoke tests, on demand and before a release, not in every cascade.

## How it fits together

```
dev/ports.env  PORT_RPC=8545 ... (committed: the port names and today's values)
        |                                   \
localup start [--fresh|--persistent]  ->  .localup/env   (core: allocated PORT_*, DEV_SESSION, STATE_DIR; Ethereum preset via dev/localup.json: DEV_CHAIN_ID, and DEV_NODE=anvil when persistent)
        |                                   \  |
        |                                    v v
        |          LDENV_EXTRA_FILES=../dev/ports.env,../.localup/env in each package's .env (ldenv 0.8; the second overrides the first)
        v                                    |
pnpm start -> zellij session $DEV_SESSION -> panes: every script reads its values through ldenv ($PORT_RPC, @@PORT_RPC, no inline default)
```

Without `.localup/env` the second entry of each `LDENV_EXTRA_FILES` points at a missing file (ignored), so every `$X` and `@@X` resolves to `dev/ports.env`'s value, today's, and nothing else differs.

## Part 1: the conventions in the repos (work without the tool)

### Where a value comes from

| Kind of place | Form | Example |
| --- | --- | --- |
| A port's name and default | one line of the committed `dev/ports.env` (decision 13), loaded by every package's ldenv as the first `LDENV_EXTRA_FILES` entry | `PORT_RPC=8545` |
| A `.env` / `.env.<mode>` value | `${X}`, expanded by ldenv (dotenv-expand 12), with NO inline default for a declared port | `ETH_NODE_URI_localhost="http://127.0.0.1:${PORT_RPC}"` |
| A command argument in a `package.json` script | ldenv's `@@X` (cross-platform, no shell), with NO inline default for a declared port: ldenv refuses an `@@X` whose value is unset or empty, so a missing `dev/ports.env` fails loudly instead of running on a wrong port | `purgatory --port @@PORT_RPC` |
| A root script that starts or stops the session | a small template script (Node, Windows-safe) that reads ONLY `DEV_SESSION` from `.localup/env` (fallback: the package name) and exports nothing | `node dev/session.mjs stop` |
| A service's own code, when the service runs through its package's ldenv | `process.env.X`, set by ldenv from `dev/ports.env` or `.localup/env`; a `?? <default>` kept for a run outside ldenv must equal `dev/ports.env`'s value (consistency test) | the notifier's `serve.ts` |
| docker compose (bleeps `externals`) | compose interpolates `${X:-default}` from its PROCESS env first, then its `--env-file`: run it through the package's ldenv (which sets the allocated values) with `--env-file` pointing at `dev/ports.env` for a run outside ldenv; the inline `:-default` in the compose file must equal `dev/ports.env`'s value (consistency test). Never pass `.localup/env` as an `--env-file`: compose is expected to refuse a missing env file (not verified here: no docker on the QA machine; the step 7 task checks it) | `docker compose --env-file ../dev/ports.env up` under `ldenv` |
| A zellij pane | nothing: pane `args` are literal (spike finding 8), so the ports move from `dev/zellij.kdl` into the scripts | |

No `sh -c` and no `expand-vars` with POSIX defaults in the scripts that change here: the spike's `sh -c` one-liners for purgatory and the faucet are replaced by the packages' own keying (Part 4, decision 6). `expand-vars` stays where it is used today for `$npm_package_name` only.

**Why the root scripts must not load the tool's file through ldenv** (found in review): ldenv exports every value it loads to its child, so `ldenv zellij ...` at the root would hand the tool's values, and `ENV_EXTRA_FILES` itself, to zellij and so to every pane as PROCESS env. In a pane they would then outrank the package's `.env.local` (process env is highest), while in a terminal opened later they rank below it: panes and terminals would disagree, and a relative `ENV_EXTRA_FILES` inherited from the root would resolve against the wrong folder. So the root reads the one value it needs without exporting, and each pane loads the file itself through its own package's ldenv, ranked as decided (above `.env`, below `.env.local`). The ldenv section adds the matching guard: an `ENV_EXTRA_FILES` ldenv passes on to a child is made absolute. (Since ldenv 0.8 the root forwards with `ldrun`, which loads no file, and ldenv no longer passes `LDENV_EXTRA_FILES` to its child at all; LD16.)

### The per-repo edits on `main` (the spike's 6 files, in their final form)

| File | Change |
| --- | --- |
| `dev/ports.env` (new, committed) | `PORT_RPC=8545`, `PORT_NODE=8546`, `PORT_FAUCET=34010`, `PORT_WEB=5173`, one per line. Format rules, so the tool's reader and ldenv agree: only `NAME=<integer>` lines, blank lines and `#` comments; no quotes, no `export`, no references; a name appears once |
| root `package.json` | `zellij` and `stop` call the session script below; `ldenv` bumped to `^0.7.0` (`^0.8.1` since LD16) in the same step (then recompute the `lan.pnpmDepsHash`, AGENTS.md "Contracts"); no `dev` field |
| root session script (new, e.g. `dev/session.mjs`) | `start` runs `zellij-launcher a <session>` or `zellij -n dev/zellij.kdl -s <session>` as the `zellij` script does today; `stop` runs `zellij kill-session <session>`; `<session>` = `DEV_SESSION` from `.localup/env`, else the root package name. The `attach` and `remote-chain` sessions get the same prefix (`<session>-attach-<mode>`, `<session>-remote-chain-<mode>`) |
| `contracts/.env`, `web/.env` | `LDENV_EXTRA_FILES=../dev/ports.env,../.localup/env` (in this order: the generated file overrides the committed defaults) |
| `contracts/.env` | `ETH_NODE_URI_localhost` uses `${PORT_RPC}`; step 6: `ANVIL_ARGS="--block-time 3"` (read by the preset's node launcher in persistent mode, overridable in `.env.local`); as built (LD12) each node's `ANVIL_ARGS` mirrors its own hardhat dev network (`--block-time 1` where it mines every second, automine with no `--block-time` where hardhat automines, `--host 0.0.0.0` where `node:local` passes `--hostname 0.0.0.0`) |
| `web/.env.localhost` | `PUBLIC_NODE_URL`, `PUBLIC_CHAIN_INFO_NODE_URL` = `//:${PORT_RPC}`, `PUBLIC_FAUCET_LINK` = `//:${PORT_FAUCET}` |
| `web/package.json` `dev` | `vite dev --host --port @@PORT_WEB @@` (5173 is vite's own default port, still non-strict, so it still moves on when 5173 is taken: measured) |
| `dev/zellij.kdl` | the node and purgatory panes lose their literal `--port 8546` / `--rpc-url http://localhost:8546` |
| `contracts/package.json` `node:local` | step 4 and step 6 forms below ("The node") |
| `dev/localup.json` (new, committed) | step 6: the Ethereum preset's configuration (Part 2) |
| `contracts/package.json` `node:purgatory` | step 4: `ldenv purgatory --port @@PORT_RPC --rpc-url http://localhost:@@PORT_NODE --reset-db --db purgatory.db`; step 6 (purgatory release): `... --db @@{STATE_DIR:-.}/purgatory.db` without `--reset-db`, since purgatory then wipes its own db when the chain identity changes; as built (LD12) on purgatory ^0.1.1 (the native rewrite), with `purgatory.db-wal` and `purgatory.db-shm` beside `purgatory.db` in `contracts/.gitignore` |
| `contracts/package.json` `faucet` | step 4: `ldenv -w faucet --no-captcha --port @@PORT_FAUCET`; unchanged in step 6 |
| `contracts/.env`, faucet lines | step 4: `CHAIN_31337=10000000000000000:http://localhost:${PORT_RPC}`; step 6 (faucet release): the follow-the-node entry `CHAIN_FROM_NODE=10000000000000000:http://localhost:${PORT_RPC}` instead, and `DB="${STATE_DIR:+$STATE_DIR/faucet.db}"`, which is EMPTY without `STATE_DIR` (the faucet then stays in memory, as today) and the chain's own file with it (measured on dotenv-expand 12.0.3; version 10 has no `:+`) |

Which rows land when: step 4 (ports through `dev/ports.env`, sessions, `node:local` with `@@PORT_NODE`, and the ldenv 0.7.0 bump they need) keeps today's purgatory and faucet behaviour; step 6 adds the Ethereum preset (`dev/localup.json`, the launcher, `ANVIL_ARGS`) and switches purgatory and the faucet to their new releases. The ports rows need ldenv 0.7.0 in the SAME step: under ldenv 0.6 `ENV_EXTRA_FILES` is inert, so `dev/ports.env` would not be loaded and every `@@PORT_*` would fail (no inline default any more). (LD16 moved the tree to ldenv 0.8.1, with the 0.8 names above.)

### The node (`node:local`)

- Step 4 (no new package): `ldenv -d localhost hardhat --network local node --port @@PORT_NODE`, so the port moves out of `dev/zellij.kdl`. `scripts/run-e2e-tests.sh` passes its port as `PORT_NODE="$RPC_PORT" pnpm run node:local` instead of appending `--port "$RPC_PORT"` (a process value outranks `dev/ports.env`, and hardhat would otherwise get two `--port`).
- Step 6 (the Ethereum preset): `ldenv -d localhost localup-ethereum node --port @@PORT_NODE -- hardhat --network local node`, the launcher of Part 2, which runs that same hardhat command unless `DEV_NODE=anvil`.

### Without the tool: exactly as today

With no `.localup/env`, ldenv loads `dev/ports.env` alone as the extra file, so every port resolves to today's value. Every pane's resolved command and every value ldenv resolves (`ETH_NODE_URI_localhost`, the faucet's chain line, the six `PUBLIC_*` URLs) must equal today's, apart from the argument order of purgatory and vite's explicit `--port 5173` (measured in the spike). After step 6 two lines differ in FORM with the same behaviour: purgatory loses `--reset-db` because it wipes its own db on every new chain identity (every hardhat restart is one), and the faucet's chain line follows the node, which reports 31337 there. The faucet stays in memory without `STATE_DIR`.

## Part 2: the tool, `localup`: a generic core and an Ethereum preset

`localup` knows nothing about Ethereum (decision 14). Its core gives a checkout ports, a session, a lock and a STATE GENERATION; a repo's configuration adds variables to it. The Ethereum dev chain is one such configuration, the Ethereum preset. A repo with only `dev/ports.env` gets everything in the "Core" column; the template adds the preset.

### The split

| Concern | Core (`localup`, generic) | Ethereum preset (configuration) |
| --- | --- | --- |
| Ports | allocates one port per name of `dev/ports.env`, per checkout | nothing |
| Session | `DEV_SESSION`, the per-checkout zellij session name | nothing |
| Lock | `lock.json`, one running stack per checkout | nothing |
| Env file | writes `.localup/env`; never exports it; warns about stray process values | its variables reach the file through the two core mechanisms below |
| Modes | `--fresh` (the default: a new generation on every start) and `--persistent` (reuse the last persistent generation) | persistent mode sets `DEV_NODE=anvil` (a mode variable) |
| State | generations `.localup/state/<generation>/`, exposed as `STATE_DIR`; `reset`, `clean` | anvil's `anvil-state.json` is what makes a persistent generation reusable |
| Identity per generation | runs the configured generation command ONCE when a generation is created and stores its output with the generation | the command mints `DEV_CHAIN_ID` in the F32 range and claims it in the per-user registry |
| The node | nothing: zellij supervises the panes | `localup-ethereum node`, the node launcher the template's `node:local` runs: hardhat by default, anvil >= 1.10 in persistent mode |

### Does the core need a plugin system? No (decision 15)

What the preset needs from the core, and the configuration that gives it:

1. Variables born with a generation and dying with it (the chain id): a **generation command**, declared in the config, run once per new generation, whose `KEY=VALUE` output the core stores in the generation and writes to `.localup/env`.
2. Variables that depend on the mode (`DEV_NODE=anvil`): **mode variables**, a static map per mode in the config.
3. When a persistent generation is still usable (anvil dumped its state at least once; otherwise its id has no genesis to go with it, spike finding 5): a **reuse condition**, a file that must exist in the generation (`anvil-state.json`).
4. The node's command line and its version floor: these live in the PANE (zellij runs the node, the tool does not), so they belong to a program the repo's script calls, not to the tool. The preset ships it as a bin.

Nothing the preset does needs to run at stop, reset or clean time: the registry prunes its own stale entries (below), so no release hook exists. With these three configuration fields the preset is pure configuration plus two bins, and the core has no plugin API, no hooks and no Ethereum code. This smallest form is the one decided (decision 15).

### Configuration: `dev/localup.json` (optional, decision 15)

The template's file:

```json
{
  "generation": {
    "command": ["localup-ethereum", "chain-id"],
    "reuseIfExists": "anvil-state.json"
  },
  "modes": {
    "persistent": {"env": {"DEV_NODE": "anvil"}}
  }
}
```

Every field is optional. Without the file, or without `generation`, a generation is just a directory; without `reuseIfExists`, a persistent generation is reused as long as its directory exists. The names a generation command or a mode may set must not collide with a port name of `dev/ports.env` or a core name (`DEV_SESSION`, `STATE_DIR`): the core refuses such a config.

### Verbs

| Verb | What it does |
| --- | --- |
| `localup start [--fresh \| --persistent]` | Reads `dev/ports.env` (required: without it the repo has not adopted the convention, and `start` refuses) and `dev/localup.json` (optional); warns about stray process values (Environment rules below); allocates or rechecks the ports; chooses the generation (Generations below); writes `.localup/env` atomically (tmp + rename); takes the lock; runs `pnpm start`. The mode is remembered in `.localup/mode`; the default is `--fresh`. While this checkout's stack is running, `start` only attaches to its session. |
| `localup stop` | `pnpm stop` (whose session script reads `DEV_SESSION` from the file like any terminal would); the panes get SIGHUP, so anvil dumps; releases the lock. A plain `pnpm stop` does the same, minus the lock (taken over as stale on the next start). |
| `localup run -- <cmd>` | Runs ONE command with `dev/ports.env` then `.localup/env` in its environment, for commands that do not go through ldenv (`cast`, a one-off script). The values reach that command's process tree only, never the calling shell. |
| `localup env` | Prints the resolved values (dotenv format, for reading or for a tool's config). No `export` lines, and the docs give no `eval` recipe. |
| `localup status` | Mode, ports, session, the current generation with its variables, `STATE_DIR` and its size (a warning above a threshold), whether the session is alive, and the stray-value warnings. |
| `localup reset` | Persistent mode only: after a confirmation, stops the stack if running and deletes the current persistent generation; the next start creates a new one (with the preset: a new chain id, so a wallet sees a new network and never a stale nonce). |
| `localup clean [--all]` | Deletes every generation except the current one and the last persistent one; `--all` removes `.localup/` entirely (ports, session, every generation) after a confirmation. Address-keyed leftovers inside a kept generation (e.g. `notifier/<old address>/`) are left alone: they are small and a project may want them; a later `clean --stale` can be added if they turn out to matter. |

`--fresh` and the F32 spec's `DEV_CHAIN_ID=fresh` mean the same thing from two sides ("a new one on every start"); with the preset, a fresh generation brings a fresh chain id (decision 16), so they agree.

### Generations

- A generation is a directory `.localup/state/<generation>/`, named after its creation time in UTC (`20261201T083557Z`; a same-second clash cannot happen under the lock, and gets a `-2` suffix if it ever does). It holds `generation.env` (the generation command's output), `mode` (`fresh` or `persistent`), and whatever services key there (Part 4). `STATE_DIR` is its absolute path.
- `start --fresh` always creates a new generation. `start --persistent` reuses the LAST PERSISTENT generation when it exists and, if `reuseIfExists` is set, that file exists in it; otherwise it creates a new persistent generation (first start, after `reset`, after a crash before anvil's first dump, after the state file was deleted by hand). Because persistent mode looks for the last PERSISTENT generation, switching a checkout to `--fresh` for a while and back to `--persistent` returns to the same chain.
- The generation command (when configured) runs once, when the generation is created, never again: argv from the config, in the checkout root, with the process env plus `STATE_DIR` and `LOCALUP_MODE` given to that child only. Its stdout must be `KEY=VALUE` lines under the format rules of `dev/ports.env` (values may be any text without quotes or references); the core stores them in `generation.env`. A non-zero exit or a malformed line aborts `start` and deletes the new directory, so a generation never exists without its variables. The variables die with the generation.
- Old generations are garbage for `clean`; `status` shows how many there are and their total size.

### What it writes

`.localup/` at the checkout root, containing a `.gitignore` of `*` so no repo needs an ignore entry, and kept in the checkout (not in `~/.local/state`) so a removed worktree takes its state with it and the developer can see it:

| File | Content |
| --- | --- |
| `env` | dotenv syntax, no references: one line per name of `dev/ports.env` with its allocated port; `DEV_SESSION`; `STATE_DIR` (absolute); the current mode's variables from the config; the current generation's `generation.env` lines. |
| `ports.json` | the allocation, reused while free |
| `mode` | `fresh` or `persistent` |
| `state/<generation>/` | one directory per generation (above) |
| `lock.json` | `{session, mode, ports, generation, pid, startedAt}` while a stack runs |

### Allocation rules

- **Ports**: one block of consecutive ports per checkout, its start derived from a hash of the checkout's absolute path inside 20000 to 39999, stored in `ports.json`. On every `start` that is not an attach, every port is rechecked (bind test); if any is taken, the next free block is chosen and stored, and the change is printed. The spike's version only rechecked when the stack was down; this is the stored-and-rechecked rule its "what I would NOT do" asked for.
- **Session**: `<package name>-<checkout folder name>-<4 hex of the path hash>`, e.g. `jolly-roger-main-7068` (the package name read from the root `package.json`).
- **Lock**: `lock.json`. A live lock (its zellij session exists, or its pid is alive) means `start` attaches and `reset` / `clean --all` refuse; a dead one is taken over. The node launcher's own refusal (its port already answers) covers a node started outside the tool.

### Environment rules (decision 10)

- **Never exported.** No verb sets the values in a shell or in `pnpm start`'s environment; `localup env` prints without `export`; `localup run -- <cmd>` is the one scoped exception (that command's process tree only), and the generation command gets `STATE_DIR` and `LOCALUP_MODE` the same scoped way. So starting project B from a terminal where project A was started never inherits A's ports, and the generic names (`PORT_RPC`, `DEV_SESSION`, `STATE_DIR`) need no prefix.
- **Stray values warned about.** `localup start` and `localup status` compare every name the tool writes to `.localup/env` in the current mode (the names of `dev/ports.env`, `DEV_SESSION`, `STATE_DIR`, the mode variables and the generation variables) with the process environment, and print a warning for each one that is SET (empty included) with a value different from the file's, naming the variable, both values and the consequence: a set process variable outranks every file (ldenv keeps present-wins-even-empty, ldenv section), so the stack would use the stray value. A warning, not a refusal: a developer may set one on purpose. `start` does not unset it either (it would only hide the problem from the terminals opened later).

### What the core does not do

No Ethereum knowledge, no plugin API, no hooks into services, no service supervision (zellij stays the supervisor), no node process of its own (anvil runs in its pane, spike finding 9), no gateway (later, decision 5). It injects nothing into the process environment of `pnpm start` or of any shell: every value reaches every process through the file, so a terminal opened later sees exactly what the panes saw.

### The Ethereum preset: `localup-ethereum` (decision 15)

A small package (`localup-ethereum`, npm name reserved by the human) with two bins, no dependency on `localup` itself:

- **`localup-ethereum chain-id`**, the generation command. Mints `31337` followed by 10 digits of seconds since 2026-01-01 UTC (the rule of rocketh's `freshLocalDevChainId(nowMs)`: the package either depends on `rocketh` for that one pure function or copies the few-line rule with a test that pins it to rocketh's range), claims it in the per-user registry `${XDG_STATE_HOME:-~/.local/state}/localup/chain-ids/<id>` (`%LOCALAPPDATA%\localup\chain-ids\<id>` on Windows, decision 12) with an exclusive create (`O_EXCL`), taking the next second on a clash, writes the generation's `STATE_DIR` into the entry, and prints `DEV_CHAIN_ID=<id>`. On each run it first drops entries whose recorded directory no longer exists (a deleted generation or worktree), which is why the core needs no release hook. An id is never reused: the clock only moves forward, and the registry covers the same second.
- **`localup-ethereum node --port <port> -- <fallback command>`**, the node launcher the template's `node:local` script runs (it was the template's own node script in the previous version of this spec). No dependency, Windows-safe (it spawns the fallback without a shell, resolving a `.cmd` shim to its JS entry run with `process.execPath`, as the spike did for hardhat). When `--port` is given twice, the last wins.
  - `DEV_NODE` unset or `hardhat`: runs `<fallback command> --port <port>` (the template: `hardhat --network local node`, today's command; the F32 spec's `DEV_CHAIN_ID` keeps working through `hardhat.config.ts`). It warns when `DEV_CHAIN_ID=fresh` while `STATE_DIR` is set (localup manages the id; a `fresh` left in a `.env.local`, which ranks above `.localup/env`, would override it).
  - `DEV_NODE=anvil` (localup's persistent mode, or set by hand): checks `anvil --version` >= 1.10 and refuses otherwise with the install line (`foundryup`, or `pkgs.foundry` from nix); requires `STATE_DIR`; refuses when the port already answers JSON-RPC (another node is there); refuses `DEV_CHAIN_ID=fresh` (same reason as above, here fatal); then runs `anvil --port <port> [--chain-id <DEV_CHAIN_ID>, when set] --state <STATE_DIR>/anvil-state.json --state-interval 1 <ANVIL_ARGS, split on whitespace>` in the SAME process group (not detached). It forwards SIGTERM only; on SIGINT and SIGHUP it does nothing but wait, because the terminal delivers those to the whole foreground process group, anvil included (forwarding them again could interrupt anvil's dump). anvil >= 1.10 dumps its state on SIGHUP and the launcher exits after it. That exact chain (`pnpm` to `pnpm --filter` to `ldenv` to the launcher to anvil, under `zellij kill-session` and under Ctrl-C) was not measured (research measured plain anvil in a pane): it is an acceptance test of step 6. Measured in LD12 (2026-12-03, jolly-roger `main`, anvil 1.10.1): on Linux ldenv and the launcher both exec-replace themselves, so the pane runs pnpm, pnpm, anvil; `zellij kill-session` (`pnpm stop`) dumped the state and the restart kept the chain id, block 0 hash, height and nonce; a SIGINT to the pane's process group dumped it too (the restart resumed at that height).
  - `--state-interval 1` bounds what a crash (SIGKILL, power loss) loses to one second (research A3: a crash 1 s after a send with interval 5 lost that transaction). anvil rewrites the WHOLE file at each interval, which is nothing at the measured 0.4 to 1 MB but heavy once a state has grown to hundreds of MB (Part 3, Growth), so a `--state-interval` in `ANVIL_ARGS` replaces the launcher's own (it does not pass the flag twice). `ANVIL_ARGS` is a plain env value (the template: `--block-time 3` in `contracts/.env`, mirroring the `local` network's 3 s interval mining); flags with spaces inside a value are not supported (none is needed).

**As built (LD11, 2026-12-03, `localup-ethereum` 0.1.0, decided by the human):** ONE bin `localup-ethereum` with the commands `chain-id` and `node` (a bin named `node` would shadow Node.js); the id rule copied and pinned to rocketh's by a test; the registry prunes only entries of past seconds, so an id is never handed out twice; `node` requires `--port`; `ANVIL_ARGS` refuses `--port`, `--chain-id`, `--state`, `--load-state` and `--dump-state`; `DEV_CHAIN_ID` must be 31337, 1337 or in the range. On Linux and macOS the launcher REPLACES itself with the node (`process.execve`), so the signal rules above apply only where it stays a child (Windows, Node older than 22.15), and the "run `localup reset`" hint is printed before anvil starts. The install line is foundryup: nixpkgs' `foundry` is 1.7.1, too old. localup 0.1.1 likewise replaces itself with `pnpm start` and `run`'s command. See jolly-roger `docs/plans/local-dev.md`, step LD11.

What the template adds for the preset: `dev/localup.json` (above), `localup-ethereum` as a devDependency of the ROOT `package.json`, like `localup` itself (decided by the human on 2026-12-01, relayed by `worker/local-dev/ld3`: "Feel like making it a depency of the root, si better anyway no ? same like localup itself no ?"; localup 0.1.0 runs the generation command with only `<checkout>/node_modules/.bin` on PATH, where pnpm links only the root's dependencies' bins; step 6 measures that `contracts`' `node:local` still finds the bin) (recompute `lan.pnpmDepsHash`), `node:local` running the launcher (Part 1), and `ANVIL_ARGS`. Without `localup`, the launcher runs today's hardhat command, so nothing changes.

## Part 3: persistent mode (the Ethereum preset)

- **Install**: anvil from the host (foundryup; as built, nixpkgs' `pkgs.foundry` is 1.7.1, below the floor, so the README names foundryup only, LD11 and LD12). Not from npm: `@foundry-rs/anvil` is frozen at 1.7.1 since Foundry stopped publishing to npm on 2026-05-18 ([foundry#14811](https://github.com/foundry-rs/foundry/pull/14811)), and 1.7.1 has the genesis flip. The README section states the version floor and the install line (foundryup); the preset's node launcher enforces the floor.
- **Default unchanged**: hardhat stays the default for the reasons research A1 lists (zero install for a newcomer, artifact-aware node logs: contract and function names, decoded custom errors). Persistent mode is one flag away and remembered per checkout.
- **What a developer gives up in persistent mode**: hardhat's artifact-aware log lines (anvil prints `console.log` and revert strings, custom errors as selectors; `--print-traces` or `cast run <tx>` give call trees, research section 3). Contract tests keep Hardhat's in-process runner either way. `cast` works against anvil (it does not against the hardhat node).
- **Growth**: about 2 MB per hour of `-b 3` uptime (measured), so a state file reaches hundreds of MB after weeks of daily use, and with `--state-interval 1` anvil rewrites all of it every second. `localup status` prints the size and warns above a threshold; `reset` is the remedy; a longer interval in `ANVIL_ARGS` trades crash safety for writes. Automine (dropping `--block-time 3`) is a per-repo choice in `ANVIL_ARGS`.
- **anvil upgrades**: the state format has broken across versions before (foundry#7502, #10363, #10501, #16187). The state is disposable: a load failure in the node pane prints "run `localup reset`".
- **rocketh records are per checkout, not per chain** (spike finding 7): every chain id change on one checkout (each `--fresh` start with the preset, a switch between a fresh and the persistent generation) makes rocketh move the records aside to `.previous` under the decided F32 rule and redeploy, which deterministic deploys turn into adoption of the same addresses. Accepted; the README says it in one sentence.
- **The e2e is unaffected**: `scripts/run-e2e-tests.sh` runs in its own worktree (no `.localup/` there) on its own ports (`E2E_*_PORT`) with its own node, passing its port as `PORT_NODE` (Part 1, "The node"). The tool never exports its values (decision 10), but a developer's shell may still carry one set by hand, so the script UNSETS `DEV_NODE`, `STATE_DIR`, `DEV_SESSION` and the names of `dev/ports.env` at its start (the worktree has no `.localup/`, so once they are unset `dev/ports.env` and the script's own `E2E_*` values apply, as today). The F32 spec's `DEV_CHAIN_ID` pin stays.

## Part 4: services key their own state

### The rule

A service's state belongs to a state generation and lives under `STATE_DIR` when it is set (with localup, in both modes; with the Ethereum preset a generation is one chain identity); where it describes a CONTRACT (an indexer's progress, triggers on a contract's events, a booking service generated from the sale's address), it lives one level further under that contract's address. Then a persistent restart keeps everything, a redeploy (new address) gives the service a fresh directory with no hook, and a fresh start or a reset (a new generation: new `STATE_DIR`, and with the preset a new id) gives everything an empty directory, which replaces today's wipes. Old directories are garbage for `localup clean`. When `STATE_DIR` is not set (no localup), each service does exactly what it does today, including its wipe.

Measured in the spike on `with/push-notifications`: an upgrade (same proxy) kept the notifier's indexer directory; a redeploy to a new proxy gave a new `notifier/<address>/` with its own `greetings.db` and `triggers.db`, the indexer followed the new contract, and `push.db`, `purgatory.db` and `faucet.db` were untouched.

### Migration of today's wipe-on-start services

| Service (branch) | Today | With `STATE_DIR` | Without `STATE_DIR` |
| --- | --- | --- | --- |
| purgatory (all) | `--reset-db --db purgatory.db` | db at `$STATE_DIR/purgatory.db`; purgatory itself wipes its db when the node's chain identity changes (purgatory section below), so no `--reset-db` | `./purgatory.db`; the identity check wipes it on every hardhat restart (new genesis), which is what `--reset-db` did |
| faucet (all) | in memory, `CHAIN_31337=` | `$STATE_DIR/faucet.db`; follows the node's id; rows keyed by chain identity (faucet companion spec) | in memory, as today (`DB` expands to empty) |
| notifier: push, indexer, triggers (with/push-notifications, F20) | `reset-data.mjs` wipes `web/notifier/.data` on every start unless `NOTIFIER_KEEP_DATA=1` | `push.db` (devices) in `$STATE_DIR/notifier/`; `greetings.db` and `triggers.db` in `$STATE_DIR/notifier/<GreetingsRegistry address>/` (the address from the `source.json` the notifier already builds); `reset-data.mjs` has nothing to wipe and skips | unchanged (wipe, `NOTIFIER_KEEP_DATA`) |
| missiv (with/messaging) | `missiv.db` in the same `.data`, wiped with it | `$STATE_DIR/missiv/` (rooms and messages are not on chain, so chain-level, not address-level) | unchanged |
| fuzd (template-commit-reveal with/fuzd) | `--chain "31337=${FUZD_CHAIN_RPC:-http://127.0.0.1:8545}"` hardcodes 31337 | the id must be the NODE's: `DEV_CHAIN_ID` is numeric under localup but may be `fresh` or unset on the hardhat path without it (F32), so the recommended fix is the faucet's: fuzd (also a wighawag package) learns to read the id from its RPC, and the script passes only the RPC built from `PORT_RPC` (ldenv `@@` arguments or `.env` values, not `sh`); its port already reads `FUZD_PORT`; its state, if it keeps any, under `$STATE_DIR/fuzd/`. fuzd's state was not inspected by the research: the step 7 task inspects it first and records what it found | unchanged |
| booking service (bleeps) | `wrangler dev --port 8787`, config generated from the sale's address at start, Durable Object state in `.wrangler/state` | port from a name in `dev/ports.env`; `--persist-to $STATE_DIR/booking/<sale address>/` | unchanged |
| graph-node + ipfs + postgres (bleeps `externals`) | volumes wiped on every `externals up`; polls the node on 8546; fixed ports 8000 to 8040, 5001, 5432; compose project named after the package, so two checkouts share one project | the compose project named from `DEV_SESSION` (two checkouts no longer share containers or volumes), state kept per generation (bind mounts under `$STATE_DIR/graph/` instead of named volumes), the node URL from `PORT_NODE`, the ports named in `dev/ports.env` (compose run through the package's ldenv with `--env-file` pointing at `dev/ports.env`, Part 1; its inline `${X:-default}` checked by the consistency test) | unchanged (wipe, package-named project) |
| dev wallet host (with/hosted-account) | port 50000 | a port named in `dev/ports.env`; its state was not inspected by the research: the step 7 task inspects it and applies the rule | unchanged |
| the web app's browser stores | IndexedDB / localStorage keyed by chain id AND genesis hash | nothing to do: a new id or genesis is a new key | unchanged |

## Part 5: real-wallet smoke tests (E)

A Playwright project of its own in `web/` (e.g. `real-wallets`), run by its own script (e.g. `pnpm test:e2e:wallets`), NOT part of `test:e2e` and NOT run in a template cascade: run on demand, before a release, and by a task that touches the connection or the dev stack. It uses dappwright (`@tenkeylabs/dappwright`, 2.13.17 measured) with MetaMask (13.50.0 measured), headless through full Chromium's `--headless=new` (no xvfb), bootstrapped with the test mnemonic.

**Harness.** The project has its own runner, modelled on `scripts/run-e2e-tests.sh` (or a mode of it, the task's choice): its own detached worktree, its own free ports, a production-like build, and it starts the node and purgatory ITSELF, without zellij and without the tool, because tests 4 and 5 must replace the node under a running purgatory. It never reads a `.localup/` (the worktree has none) and unsets the tool's variables like the e2e script.

Tests (each measured feasible in the research or the spike, about 20 s each once the helper waits are tuned):

1. Connect: open `/demo/`, pick MetaMask in the app's wallet picker, approve; the app shows the account.
2. Add network: the runner starts the node with a fixed in-range id (`DEV_CHAIN_ID=313370000000001`); the app's connect triggers `wallet_addEthereumChain` with a per-id URL; the network appears under the exported name (the project's name once the rocketh companion is released).
3. Send: a greeting through MetaMask's confirmation, read back from the page and from the chain.
4. Stale nonce (F32) is detected: send, replace ONLY the node with a fresh one on the same id behind the running purgatory (the shape that reproduces it; a whole-stack restart lets MetaMask 13.50 resynchronise, spike control), send again: the app's `NonceCacheBanner` appears.
5. A persistent node keeps the nonce: the runner starts the node through the preset's launcher with `DEV_NODE=anvil` and a temporary `STATE_DIR`; send, stop the node (SIGHUP) and start it again on the same state, send again: mined. Needs anvil >= 1.10 on the machine; skipped with a clear message otherwise.

Known costs: MetaMask is downloaded on the first run (network, cacheable), one full Chromium per worker, selectors track MetaMask's UI (dappwright pins a `recommendedVersion` per release), and dappwright 2.13.17's `createAccount` fails on MetaMask 13.50 (use `importPK`). Rabby has no maintained automation and stays a manual check. Adding the dependency changes the lockfile: recompute `lan.pnpmDepsHash`.

## The packages

### ldenv 0.7.0 (no spec convention in wighawag/ldenv, so specified here)

Released as 0.7.0 (LD1); superseded in the template by ldenv 0.8.1 (LD16: `LDENV_EXTRA_FILES`, `LDENV_BASE_FOLDER`, `ldrun`, the `@@{...}` forms; see decision 7's amendment). This section records 0.7.0 as specified.

Repo `wighawag/ldenv` (main 951b649, `v0.6.0`); the change is in `src/index.ts`'s `_loadEnvInternal`.

1. **dotenv-expand ^10 to ^12.** **Guard first (found in review, P0):** 10 lets a key that is PRESENT in the process env win even when its value is empty (`hasOwnProperty`); 12 only lets a NON-empty process value win (`processEnv[key] && ...`), so a file value would replace a deliberately empty one, and 12 then writes it back to the process env. The template relies on empty winning: `scripts/run-e2e-tests.sh` exports `PUBLIC_IMPERSONATE_ADDRESSES=` and builds with `PUBLIC_WALLET_HOST= PUBLIC_EXECUTION_MODE= pnpm build`, and the F32 spec pins `DEV_CHAIN_ID=` empty in the e2e. Requirement: ldenv keeps "a key present in the process env wins, even when empty", e.g. by taking such keys out of the parsed map before `expand` and putting the process values back after it; a unit test pins it and the changelog says so. In 10, `${X:-d}` resolves as `process.env[X] || d || parsed[X]`, so an inline default beats a value another file defines (spike finding 2). 12 (12.0.3 read) expands PROGRESSIVELY: each value sees the process env and the values expanded BEFORE it, in the merged object's key order. Ordering caveat, measured on 12.0.3: with `URL=http://localhost:${PORT_RPC:-8545}` iterated before `PORT_RPC=29280`, `URL` gets 8545; with `PORT_RPC` first it gets 29280; a process env `PORT_RPC` wins either way. Because ldenv merges files with `Object.fromEntries`, a key keeps the position of its FIRST occurrence, so a key defined first in `.env` would be expanded before the extra file's keys. Requirement: ldenv puts the keys of the `ENV_EXTRA_FILES` files FIRST in the merged key order (seed the map with them, in list order), while their VALUES keep their rank (above `.env`, below `.env.local`); the README states the remaining rule: a reference sees the process env, the extra files, and keys defined earlier. This seeding is what the template's ports rely on (decision 13): `.env` values write `${PORT_RPC}` with NO inline default, and resolve to the extra files' value only because those keys come first; without it a `.env` that happened to define a port itself, earlier, would capture the reference. The two extra files of the template (`dev/ports.env`, `.localup/env`) contain no references (Part 1 format rules), so their own order of expansion does not matter. Also breaking in 11 and 12, to note in the changelog: 12 no longer expands values that come from the process env, and 11 added `${X-default}` (dash without colon), so a variable NAME containing `-` cannot be referenced.
2. **`ENV_EXTRA_FILES`**: read like `ENV_ROOT_FOLDER` (process env first, else the command folder's `.env`, then `.env.local`, the later winning); a comma-separated list, a later file overriding an earlier one (the template lists `../dev/ports.env,../.localup/env`, so the allocated ports override the committed defaults); each path relative to the file that declares it (relative to the current directory when it comes from the process env); a missing file silently ignored; loaded after `.env` and before `.env.local`; the process env still highest (present, even empty, per item 1). When ldenv passes `ENV_EXTRA_FILES` on to its child (it exports every loaded key), it passes the ABSOLUTE paths it resolved, so a nested ldenv in another folder reads the same files. Watch mode: `src/watcher.ts` today reacts only to the basenames `.env`, `.env.local`, `.env.<mode>`, `.env.<mode>.local` in the watched directories, so listing a file in `loadedFiles` is not enough: `ldenv -w` must also watch each declared extra file by its own path, INCLUDING one that does not exist yet (the tool may write it after the command started), so the command restarts when the tool rewrites `.localup/env` or a developer edits `dev/ports.env` (the faucet and vite run under `-w`).

Nothing else changes in ldenv for decision 13: ldenv already refuses an `@@X` without inline default whose value is unset or EMPTY (0.6.0 `cli.js`: `value || defaultValue`, then an error), which is the loud failure the template wants when `dev/ports.env` is not loaded. A `${X}` in a `.env` value has no such guard: a present-but-empty process `PORT_RPC` (which wins, item 1) gives an empty port, which is why `localup start` and `status` warn about set process values (decision 10).
3. **Lookup default unchanged**: only the command's folder unless `ENV_ROOT_FOLDER`; `ENV_EXTRA_FILES` is the only new way a file outside the folder is read.

Tests (vitest, `test/unit`): the precedence ladder (`.env` < extra < `.env.local` < `.env.<mode>` < `.env.<mode>.local` < process env) for a plain key; a `${X:-d}` in `.env` and in `.env.<mode>` resolving to the extra file's value; a `${X}` with no default in `.env` resolving to the second extra file's value over the first's, and to the first's when the second is missing (the template's `dev/ports.env` plus `.localup/env`), also when `.env` defines other keys before it; a missing extra file; two extra files (the later wins); relative paths from `.env` and from the process env; the absolute path passed to the child; a present-but-empty process value beating a file value; `-w` restarting on a change to an extra file, and on its creation when it was missing at start; `loadedFiles` includes the extra file; and today's behaviour for every `.env*` of jolly-roger `main` byte-identical with no extra file (the regression guard for the dotenv-expand bump).

### purgatory: key by chain identity (no spec convention in wighawag/purgatory, so specified here)

Repo `wighawag/purgatory` (nodejs CLI in `platforms/nodejs/src/cli.ts`, core in `packages/server`, published as `purgatory` / `purgatory-core`). Its mempool rows already carry `chain_id`; nothing records the genesis.

- On start and whenever it (re)connects to the upstream, and before forwarding held transactions, purgatory reads `eth_chainId` and block 0's hash from the upstream (cached; rechecked at most every few seconds and after an upstream error), and stores the pair in `MempoolState` (e.g. key `chain_identity`). When the stored pair differs from the node's, it wipes the db exactly as `--reset-db` does (held transactions AND history: rows of another chain describe nothing that exists), logs "chain identity changed (<old> to <new>): db reset", and stores the new pair. No CLI flag: the check is always on, because a held transaction for another chain can never be valid. This is what makes dropping `--reset-db` from the template a no-op for the default mode (every hardhat restart is a new genesis).
- `--reset-db` stays as it is (explicit wipe), but the template stops passing it.
- The node can be replaced while purgatory runs (the node pane restarted alone): the research measured purgatory surviving anvil restarts behind it, so the check must not need a purgatory restart.
- Out of scope here: path routing (`/<chainId>`); the gateway, when it comes, strips the prefix.

Tests: a held transaction and the history survive a node restart with the same identity (persistent mode); both are gone after a restart with a new genesis on the same id (hardhat, 31337) and after a new id, as after `--reset-db`; nothing is forwarded to the wrong chain.

### faucet-server: its own spec

`wighawag/faucet`, `docs/specs/follow-the-dev-chain.md` (the repo keeps specs in `docs/specs/`): a chain entry that takes its id from the node, rate limits and the nonce lock (`ChainLocks.last_nonce`, which would be stale after a reset on the same id) keyed by chain identity for that followed entry only (`CHAIN_<id>` entries and public deployments unchanged), with block 0's hash read on every claim. The db path needs no faucet change: the template sets the existing `DB` variable (Part 1).

### rocketh: its own spec

`wighawag/rocketh`, `work/specs/proposed/dev-chain-named-after-the-project.md`: on a dev run with an in-range id, the export names the chain after the project. As built (decided by the human on 2026-12-01 at rocketh LD7's gates h_a8H6lSCA and h_K06q52-z, reported by `worker/local-dev/ld7`): `rocketh-export` gets ONLY a `--dev-chain-name <name>` option (`devChainName`), the whole name used as written, applied only to a dev folder with an in-range id, refused when empty; rocketh reads no `package.json` and invents no default (ADR 0020 amended by one sentence, no new ADR). The jolly-roger export step (the F32 spec's decision 4) reads the root `package.json` name and passes `--dev-chain-name "<name> (dev)"`. It builds on the decided F32 spec, which this spec needs in full for persistent mode (today rocketh 0.26.4 warns on an in-range id, exports the name `unknown` with an EMPTY RPC list, and throws when records meet another id; research R3.4).

### The tool and its Ethereum preset: section "Part 2" above

`localup` (decision 9), home `wighawag/localup`, npm package `localup` (reserved by the human), generic (decision 14); its Ethereum preset `localup-ethereum` (decision 15). Part 2 is their spec until that repo exists; if it gets a `work/` convention, Part 2 moves there and this section points to it.

## Relation to the F32 fresh-id spec

`dev-chain-fresh-chain-id.md` stays as decided, for the hardhat path and for deliberate resets:

- It is the no-tool path's remedy: `DEV_CHAIN_ID=fresh` (opt-in) gives the per-run hardhat node a new id on every start. Under localup the preset does the same through generations (a fresh generation, a fresh id, open question 2) and the persistent generation keeps its id until a reset, so the launcher refuses `fresh` with anvil and warns about it with hardhat (Part 2).
- Its rocketh dependency is this spec's too: a stored per-checkout id is an in-range id, so rocketh's dev-run rule, the `chains[31337]` bucket, the move-aside to `.previous` and the export's per-id URL all apply unchanged.
- Its "one RPC URL per chain id" requirement (`?chainId=<id>` for an in-range id) still applies in persistent mode: after `localup reset` the SAME ports serve a NEW id, and MetaMask refuses a second network on an identical URL. Per-checkout ports make URLs distinct between checkouts; the query makes them distinct between a checkout's successive chains. When the gateway arrives (decision 5), `/<chainId>` replaces the query for gateway URLs.
- Its decision 7(c) ("a persistent dev chain ... not (c) now") is superseded by this spec as an OPT-IN; its 7(a) (the genesis-change warning, first, default-on) is unchanged and still comes first.
- Its decision 4 (the exported name carries the start time, a jolly-roger export step) composes with the rocketh companion: the jolly-roger step passes `<project> (dev)` to rocketh's `--dev-chain-name` (rocketh reads no `package.json`, see "rocketh: its own spec") and appends the id's time, e.g. `jolly-roger (dev) 11-30 22:34`, which also tells two checkouts of one project apart in the wallet.

## Order of steps

| Step | Where | Depends on | Release needed by the next steps |
| --- | --- | --- | --- |
| 0 | already decided, not new here: F32 7(a) genesis-change warning (jolly-roger main, first); the rocketh F32 spec; then the jolly-roger F32 spec's per-id URL rule on the `PUBLIC_CHAIN_INFO_NODE_URL` override (`remote.ts`) and its export-name step, both needed by persistent mode (a `reset` serves a new id on the same port) | F32 order | rocketh, `@rocketh/node`, `@rocketh/export`, hardhat-deploy |
| 1 | ldenv 0.7.0 | nothing | ldenv 0.7.0 |
| 2 | purgatory chain identity; the faucet companion spec; fuzd reading its chain id from its RPC (Part 4) | nothing (independent of each other) | purgatory (+ purgatory-core), faucet-server, fuzd |
| 3 | rocketh companion (project-named dev chain) | step 0's rocketh work (same code paths) | `@rocketh/export` |
| 4 | jolly-roger main conventions (Part 1, the rows marked step 4): `dev/ports.env`, ports as `${X}` / `@@X` with no inline default, the `ENV_EXTRA_FILES` lines (`LDENV_EXTRA_FILES` since LD16, on ldenv 0.8.1), the session script, `node:local` with `@@PORT_NODE` and the e2e script passing `PORT_NODE`, the consistency test; ldenv bumped to ^0.7.0 in the same change | step 1 (without ldenv 0.7.0 `dev/ports.env` is not loaded and the `@@PORT_*` arguments fail); nothing else: without the tool every port resolves to today's value | none |
| 5 | the `localup` core: ports, sessions, lock, generations and `STATE_DIR`, `--fresh` / `--persistent`, the generation command and mode variables, every verb, the environment rules. Nothing Ethereum-specific, so it can be built and released before any Ethereum work | step 4 (a repo that has `dev/ports.env`) | `localup` |
| 6 | the Ethereum preset `localup-ethereum` (`chain-id` with the registry, the node launcher with the anvil branch); jolly-roger main: `dev/localup.json`, `node:local` through the launcher, the devDependency, `ANVIL_ARGS`, and the purgatory and faucet rows of Part 1 marked step 6 | steps 0 and 3 (rocketh and the F32 jolly-roger work: every generation's id is in range), 2 (purgatory, faucet), 5 | `localup-ethereum` |
| 7 | the branches' services (Part 4 table): with/push-notifications, with/messaging, with/hosted-account, template-commit-reveal with/fuzd, bleeps | step 6 cascaded to them | none |
| 8 | E, the real-wallet project (Part 5) | nothing for tests 1, 3 and 4; step 0 for test 2 (an in-range id exported properly, a per-id URL) and step 3 for its name assertion; the launcher's anvil branch (step 6) for test 5 | none |
| later | the gateway routing `/<chainId>` (decision 5) | step 6 | its own spec |

Every jolly-roger step lands on `main` and cascades (AGENTS.md: a change meaningful for a sibling belongs at its template home); each dependency bump recomputes `lan.pnpmDepsHash` and is checked with `nix build git+file://$PWD#lan`.

## Testing decisions

- **No-tool equivalence (Part 1)**: a check that resolves every pane's command and each package's ldenv env with no `.localup/`, against today's values (the spike's method: pnpm's `script-shell` pointed at a wrapper with printing shims for `hardhat`, `purgatory`, `faucet`, `vite`). It belongs with the step 4 task, and is re-run in step 6.
- **Consistency test (template, step 4, then each branch that adds a port)**: every name in `dev/ports.env` follows the format rules; every port-like name the repo uses (`PORT_*`, `*_PORT` in `.env*` files, `package.json` scripts, compose files, and `process.env.<NAME>` in service code) is in `dev/ports.env`; and every remaining default that does NOT go through ldenv (a compose `${X:-d}`, a code `process.env.X ?? d`) equals `dev/ports.env`'s value. A `@@PORT_*@:d@:` or `${PORT_*:-d}` with an inline default in a ldenv-launched place is flagged too, since it would hide a missing `dev/ports.env`. Since LD17 (2026-12-03) it also refuses a FIXED port, one localup cannot move: `--port <n>` or a loopback or page-relative URL's port (`localhost`, `127.0.0.1`, `0.0.0.0`, `[::1]`, `//:`, `tcp:`), whatever the number, in a zellij pane's `args` or `command` (every `.kdl` file), a `package.json` script, a compose file and the dev stack's `.env` / `.env.localhost`, plus a bare declared number in pane lines and scripts; another host (the LAN box's `ethereum.local`) and other modes' `.env.<mode>` files are not dev ports, and a deliberate one carries a `dev-ports: fixed <reason>` comment. A service-code default holding a port (`env.X ?? 'http://127.0.0.1:8545'`) for a name that is not a port name passes only when the `.env` or `.env.localhost` ldenv loads for that code (its package's, or its `LDENV_BASE_FOLDER`'s) sets X.
- **The core (`localup`)**: unit tests for reading `dev/ports.env` and `dev/localup.json` (the format rules, refusals, a config name colliding with a port or core name), allocation (a stored block reused while free, a taken port moving the block), session naming, generations (`--fresh` creates one per start; `--persistent` reuses the last persistent one, creates a new one when `reuseIfExists` is missing in it, and returns to it after a `--fresh` interlude; the generation command runs once per generation, its output stored and written to `.localup/env`, a failing or malformed command aborting `start` and leaving no directory; `reset` deletes the persistent generation; `clean` keeps the current and the last persistent one), the env file's content per mode, and the stray-value warnings (a declared name set in the process env with another value, set but empty, set to the same value: no warning). An integration test on a scratch project with a fake `pnpm` that records its environment: it must contain NONE of the allocated values, `DEV_SESSION`, `STATE_DIR` or `ENV_EXTRA_FILES` (decision 10, never exported), while `localup run -- <cmd>` hands them to its command. All with a dummy generation command (e.g. one that prints `ID=<counter>`), so the core's tests contain nothing Ethereum-specific.
- **The preset (`localup-ethereum`)**: `chain-id`: the range, a registry clash taking the next second, the entry recording `STATE_DIR`, stale entries pruned, never reusing an id; the launcher: the fallback command with `--port` (the last `--port` wins), the anvil branch's refusals (version, no `STATE_DIR`, port in use, `DEV_CHAIN_ID=fresh`), the anvil command line with and without a `--state-interval` in `ANVIL_ARGS`, Windows `.cmd` resolution.
- **Persistent mode, end to end** (step 6 acceptance, from the spike): two checkouts at once on their own ports and ids; a restart keeps the deployments (`reusing`), a wallet nonce (test 5 of Part 5), the faucet's limit and every service directory; `pnpm stop` (SIGHUP) keeps the state; a second start attaches; `reset` gives a new id and a fresh `STATE_DIR`. Fresh mode with the preset: two starts give two generations with two in-range ids, the services start on empty directories without wiping, and the old generation stays until `clean`.
- **Services (step 7)**: per branch, a redeploy to a new address gives the address-keyed service a new directory and leaves the chain-level ones; without `STATE_DIR` the wipe behaves as today.
- **E**: the Playwright project itself (Part 5).

## Out of scope

- The gateway (decision 5): a separate later spec.
- One node shared by all projects (research section 2): measured collisions (identical deterministic deployments adopt each other's contracts, global `evm_revert`/`evm_increaseTime`, deployer nonce races) for a small memory saving once on anvil.
- Making persistent mode the default (decision 2), anvil from npm, a node wrapper that detaches anvil (spike "what I would NOT do").
- Developer wallets (Rivet dormant and broken in current Chromium, Frame archived, ethui untried): not needed by any step here.
- Rabby automation (none maintained).
- `with/embedded-chain`'s in-tab chain, `attach` and `remote-chain` modes (real chains), the LAN package's node.
