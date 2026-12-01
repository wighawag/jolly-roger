# Plan: an optional local dev environment, Phase 1 (the packages)

Written 2026-12-01 by `orchestrator:local-dev` (spawned by `qa/template-tree-baseline`). It realises PHASE 1 of the spec `work/specs/proposed/local-dev-environment.md` on this branch (ec3b52f8): the packages outside the template tree that the template's later steps need. Phase 2 (the spec's steps 0 for jolly-roger, 4, 6, 7 and 8: the template-tree conventions and their cascades) waits until AFTER K5 (`docs/plans/template-tree-features.md`), as the human decided on 2026-12-01 (inbox h_OXiUVEsS: "I would do K5 first, you right, but yes we can do phase 1 in parallele, let's go"), and is not planned here yet.

One step per worker session. Each step below says where it works, what to read, what to do, what "done" means and which human gates it meets. The orchestrator ticks a step's box and appends to the **Progress log** when the step's release is out.

## Where this plan lives

jolly-roger's `work` branch, as `docs/plans/local-dev.md`, beside `docs/plans/template-tree-features.md` and the spec it realises. Phase 1 commits nothing to the template tree's node branches (jolly-roger `main` and below): the only jolly-roger ref it writes is `work`, for this file, through a preview branch (`plan/local-dev`, then `tf-LD0/work` for later updates) and the human's push go, fetching and rebasing onto `origin/work` first, since the K5 lane writes the other plan on the same branch.

## Sources

- The spec: jolly-roger `origin/work` `work/specs/proposed/local-dev-environment.md` (decisions 1 to 17, Parts 1 to 5, "The packages", "Order of steps", "Testing decisions").
- Companions: rocketh `origin/main` `work/specs/proposed/dev-chain-with-a-fresh-chain-id.md` (F32, decided, tasking gate met, merged a476df66); rocketh pull request #310, `work/specs/proposed/dev-chain-named-after-the-project.md` (open, branch `tf-QA26/main`, not merged: merging needs the human); faucet `origin/main` a11410e `docs/specs/follow-the-dev-chain.md`.
- Background: `~/dev/qa/baseline-2026-11-24/research-local-dev-experience.md`, `spike-local-dev.md`, and row F32 of `findings.md` there.

## How a worker runs

- One worker session per step, started by the orchestrator with `session_spawn`, role `worker/local-dev/<step id in lower case>` (e.g. `worker/local-dev/ld1`), folder = the step's repo, owned by `orchestrator:local-dev`. At most three workers at once.
- Each step has its own preview prefix, reserved here and never reused: `tf-LD<n>`. Branches `tf-LD<n>/<branch>`, worktrees under `~/dev/worktrees/<repo>/tf-LD<n>/<branch>`. The QA session's prefixes are `tf-QA*`.
- Each worker follows its repo's own AGENTS.md and work protocol (rocketh's `work/` protocol, its "ask first" items, its changesets and pull request flow; rocketh `main` refuses direct pushes).
- Tests first where the spec lists them; the repo's own test, typecheck, lint and format checks green before any release.
- A read-only reviewer subagent per step before its push or pull request, with its rules in its task: no writes, no git mutation, `timeout 30` on every command, capped output, never grep `node_modules`, `dist`, `.git` or bundles.
- **Every human gate through the WORKER's own `human_ask`** (only an answer of origin `human` satisfies it): repo creation, license, each push or pull request merge, each npm publish (changesets or the repo's release flow).
- Machine limits: ports 8545 and 8546 belong to another project; check `ss -ltn` before binding anything; use the step's port slot below; bound every command with `timeout`, cap output; stop every process the worker starts by its process group; `unbounded` only for an outsized build. Worktrees other than the step's preview ones are removed at the end.
- No em dashes, no hard-wrapped Markdown prose.
- A worker reports to the orchestrator (`session_tell orchestrator:local-dev`) at its milestones: plan of the step, each gate asked, release out, or blocked.

## Steps

- [x] **Step LD1** (done 2026-12-01: ldenv `main` ea2365c, `ldenv` 0.7.0 on npm, published by the human at 10:46:48 UTC) (ldenv, `wighawag/ldenv`): ldenv 0.7.0, the spec's "ldenv 0.7.0" section (dotenv-expand 12 with present-even-empty kept, `ENV_EXTRA_FILES` seeded first in key order, absolute paths to the child, `-w` watching extra files including a missing one), released to npm
- [x] **Step LD2** (done 2026-12-01: rocketh `main` 17a536fb, `rocketh` and `@rocketh/core` 0.27.0, `@rocketh/node` 0.23.0, `@rocketh/export` 0.21.0, `hardhat-deploy` 2.5.0 on npm) (rocketh, `wighawag/rocketh` through pull requests): the decided F32 rocketh spec (dev runs, the bucket, the reset to `.previous` with the optional `DeploymentStore.archive`, the id helpers split across `rocketh`, `@rocketh/node` and `hardhat-deploy`, the export's per-id URL and `--verify`, hardhat-deploy's known-list `localhost` without `chainId`), tasked per rocketh's protocol, built, merged and released
- [x] **Step LD3** (done 2026-12-01: `wighawag/localup` public, AGPL-3.0-only, `main` 8f7a587, `localup` 0.1.0 on npm, tag `v0.1.0`) (localup, a NEW repo `wighawag/localup`): the generic `localup` core of the spec's Part 2 (ports from `dev/ports.env`, `.localup/env`, session, lock, generations and `STATE_DIR`, `--fresh` / `--persistent`, the generation command and mode variables, every verb, the environment rules), nothing Ethereum-specific, tested against a fixture repo, released as npm `localup` (reserved by the human). Needs the human's go for the repo and its license
- [x] **Step LD4** (done 2026-12-01: purgatory `main` a296c6d, `purgatory` 0.0.9 and `purgatory-core` 0.0.8 on npm) (purgatory, `wighawag/purgatory`): purgatory keys its db by chain identity (`eth_chainId` and block 0's hash; wipe on change; recheck after an upstream error), released as `purgatory` and `purgatory-core`
- [x] **Step LD5** (done 2026-12-01: faucet `main` 7230e76, `faucet-server` and `faucet-server-app` 0.3.0 on npm) (faucet, `wighawag/faucet`): faucet-server per `docs/specs/follow-the-dev-chain.md`, released as `faucet-server`
- [x] **Step LD6** (done 2026-12-01: fuzd `main` 9510d98, `fuzd` and `@fuzd/server` 0.14.0 on npm) (fuzd, `wighawag/fuzd`): fuzd reads its chain id from its RPC so the template passes only the RPC URL; its state inspected first and recorded; released
- [ ] **Step LD7** (rocketh, needs LD2 merged and pull request #310 merged or approved by the human): the project-named dev chain of `dev-chain-named-after-the-project.md` in `@rocketh/export`, released

Not in Phase 1: `localup-ethereum` (the spec's step 6) and every template-tree step; they come in Phase 2, after K5, unless the human asks otherwise.

### Order and lanes

The steps are independent of each other except LD7 (after LD2, same code paths, and #310's merge). First wave: LD1, LD2, LD3 (LD3's human gates, repo and license, are asked early so they do not hold the build). As a slot frees: LD4, LD5, LD6, then LD7.

| Step | Repo | Port slot (anything a test or a manual check binds) |
|---|---|---|
| LD1 | ldenv | none expected |
| LD2 | rocketh | 8610 to 8619 |
| LD3 | localup | 8620 to 8629, and the core's allocation range redirected in tests (never the real 20000 to 39999 hash block on a busy port) |
| LD4 | purgatory | 8640 to 8649 |
| LD5 | faucet | 8650 to 8659 |
| LD6 | fuzd | 8660 to 8669 |
| LD7 | rocketh | 8670 to 8679 |

Each worker also uses its own `TMPDIR` (`/tmp/tf-LD<n>`).

### Step LD1: ldenv 0.7.0

- **Start here**: clone `wighawag/ldenv` into `~/dev/github/wighawag/ldenv` with `gh repo clone` if absent (default branch `main`, measured `v0.6.0` 951b649 in the spec). Read the spec's "ldenv 0.7.0" section in full and Part 1's "Where a value comes from" and "Why the root scripts must not load the tool's file through ldenv".
- **Do**: the three items of the spec's section, in `src/index.ts`'s `_loadEnvInternal` and `src/watcher.ts`; the tests it lists (vitest `test/unit`), including the byte-identical regression over every `.env*` of jolly-roger `origin/main` with no extra file; a changelog naming the dotenv-expand 11 and 12 breaking points and the kept present-even-empty rule; README for `ENV_EXTRA_FILES` and the reference-order rule.
- **Done when**: tests green, reviewer pass, pushed (human go), 0.7.0 published (human go, the repo's release flow).

### Step LD2: rocketh, the F32 spec

- **Start here**: rocketh `origin/main`, `AGENTS.md`, `work/protocol`, the spec `work/specs/proposed/dev-chain-with-a-fresh-chain-id.md` in full (decisions 1 to 8, Implementation and Testing Decisions, the truth table). The local checkout `~/dev/github/wighawag/rocketh` is on `spec/environment-accounts` and must stay untouched: work in worktrees.
- **Do**: task the spec per rocketh's protocol (tasks are birthed staged in `work/tasks/backlog/`, so promotion is a human gate), then build each task test-first, through pull requests (rocketh `main` refuses direct pushes), with changesets for `rocketh`, `@rocketh/core` (the optional `DeploymentStore.archive`), `@rocketh/node`, `@rocketh/export` and `hardhat-deploy`.
- **Done when**: every task's tests green, reviewer pass, pull requests merged (human), the packages released (human).

### Step LD3: the `localup` core

- **Start here**: the spec's Part 2 ("The split" to "What the core does not do"; the `localup-ethereum` subsection is NOT this step), decisions 4, 9 to 17, and "Testing decisions" (the core's bullet). `wighawag/localup` does not exist: creating it and choosing its license need the human's explicit go (default AGPL-3.0 per `~/.pi/agent/AGENTS.md` unless the human says otherwise); work locally in `~/dev/github/wighawag/localup` until then. npm `localup` 0.0.0 is the human's reservation.
- **Do**: a small Node CLI (Windows-safe: no shell, no POSIX-only calls), bin `localup`, verbs `start`, `stop`, `run`, `env`, `status`, `reset`, `clean`; the unit tests and the fake-`pnpm` integration test the spec lists, against a fixture repo with `dev/ports.env` and a dummy generation command (nothing Ethereum-specific).
- **Done when**: tests green, reviewer pass, repo created and pushed (human), first release published (human).

### Step LD4: purgatory keyed by chain identity

- **Start here**: the spec's "purgatory" section. The local folder `~/dev/github/wighawag/purgatory` is an empty `git init` (no commit, no remote): attach it to `wighawag/purgatory` (default `main`) with a remote and a fetch, or clone elsewhere and ask before replacing it.
- **Do**: the identity check in `packages/server` (`MempoolState` key `chain_identity`), the CLI in `platforms/nodejs`; the three tests the section lists.
- **Done when**: tests green, reviewer pass, pushed (human), `purgatory` and `purgatory-core` released (human).

### Step LD5: faucet-server follows the dev chain

- **Start here**: faucet `origin/main` a11410e, `docs/specs/follow-the-dev-chain.md` in full, and the spec's Part 1 faucet rows (`CHAIN_FROM_NODE=`, `DB="${STATE_DIR:+$STATE_DIR/faucet.db}"`).
- **Do**: as that spec says, through the faucet repo's own work flow.
- **Done when**: tests green, reviewer pass, pushed (human), `faucet-server` released (human).

### Step LD6: fuzd reads its chain id from its RPC

- **Start here**: fuzd `origin/main`, the spec's Part 4 fuzd row. Inspect fuzd's state first (what it keeps, where) and record it in the step's report, since step 7 of the spec needs it.
- **Do**: a chain given by RPC URL alone, its id read with `eth_chainId` (keeping today's `<id>=<url>` form working); tests.
- **Done when**: tests green, reviewer pass, pushed (human), released (human).

### Step LD7: the project-named dev chain

- **Start here**: rocketh pull request #310's spec `dev-chain-named-after-the-project.md`; needs LD2's export work merged and #310 merged or approved by the human.
- **Do**: task, build, pull request, changeset for `@rocketh/export`.
- **Done when**: merged (human), released (human).

## Notes for Phase 2

Things the Phase 1 workers found that change the spec's Phase 2 steps. A Phase 2 step reads these and either acts on them or carries them forward.

- **`localup-ethereum` is a ROOT devDependency of the template, like `localup` itself (LD3, 2026-12-01; DECIDED by the human, relayed by `worker/local-dev/ld3`: "Feel like making it a depency of the root, si better anyway no ? same like localup itself no ?", then "yes").** The core runs the generation command with only `<checkout>/node_modules/.bin` on PATH, and pnpm links only the root's dependencies' bins there, so the spec's "a devDependency of `contracts`" (Part 2, "What the template adds for the preset") becomes the root `package.json`. Step 6 must MEASURE that `contracts`' `node:local` (`localup-ethereum node ...` through ldenv) still finds the bin through the root `node_modules/.bin` pnpm puts on PATH for workspace scripts (believed, unmeasured), and recompute `lan.pnpmDepsHash`. The spec's line is to be amended when Phase 2 starts.
- **`localup reset` on a running stack (LD3, 2026-12-01).** The spec's Lock rule says `reset` refuses on a live lock, its Verbs table says `reset` stops the stack first. The core follows the Verbs table: confirm, stop, recheck, delete.
- **localup 0.1.0's decisions to reconcile with the spec's Part 2 (LD3 report, 2026-12-01).** `reset` targets the last persistent generation whatever the current mode, and stops the stack only if it uses that generation. A start that meets a provisional lock (another start in progress) refuses instead of attaching; an explicit mode that differs from the running stack's is refused on attach, and stray warnings are printed on attach too. `localup run`: the process env wins over the files (ldenv's precedence). `dev/localup.json` refuses unknown fields; `LOCALUP_MODE` and `ENV_EXTRA_FILES` are reserved names. Values are strict (no quotes, `$`, `#` or edge spaces), so a checkout PATH containing those is refused (it lands in `STATE_DIR`). The root is found upward from the current directory to `dev/ports.env`, stopping at `.git`, and its real path is hashed. A session name part is cut at 24 characters and a scope's `@` is stripped. The bind probe checks 127.0.0.1, ::1 and the wildcard. `LOCALUP_PORT_RANGE=MIN-MAX` overrides the allocation range (documented). On Windows a `.cmd` npm or pnpm shim runs as `node <entry>`; other batch files are refused. The main checkout `~/dev/github/wighawag/localup` has its remote but an unborn `main`; the preview worktree `~/dev/worktrees/localup/tf-LD3/main` is kept.
- **purgatory 0.0.9's behaviour the template relies on (LD4, 2026-12-01).** A db with no stored identity (new, or from purgatory 0.0.8 and earlier) ADOPTS the node's identity without wiping, so the first start after the upgrade keeps whatever is held. Intake now refuses a transaction signed for another chain id than the node's. When the identity cannot be read, accepting and forwarding transactions fail closed (HTTP 502, held ones stay), reads pass through. The automatic wipe does not need `DEV`. The pnpm 11 scripts of the purgatory repo fail (`ERR_PNPM_IGNORED_BUILDS`, pre-existing).
- **fuzd's state, for step 7 (LD6, 2026-12-01, by code reading of fuzd `main` 4d418b2 and template-commit-reveal `origin/with/fuzd`, not yet measured live).** One libsql database (`--db` / `DB`, default `:memory:`); the template's `helper-services/fuzd` passes no `--db`, so today fuzd persists NOTHING and every start is empty. Only `:memory:` gets its schema at start: a `file:` db needs `/admin/setup` once, which the CLI does not run, so step 7's `$STATE_DIR/fuzd/` means `--db file:$STATE_DIR/fuzd/fuzd.db` plus a setup at start (LD6 may make the CLI run the idempotent setup for a file db). Tables `ScheduledExecutions`, `BroadcastedExecutions`, `Broadcasters` (holds `nextNonce`), `ChainConfigurations`, all keyed by the bare chain id, no genesis. A node restart on the SAME id under a running fuzd breaks reveals silently: `nextNonce` stays ahead of the new chain's 0, fuzd keeps signing a future nonce (anvil queues it forever, hardhat rejects) until fuzd is restarted too; the same holds for a persisted file db reused against a reset chain. A new id is not served at all today (31337 hardcoded in the template script).
- **pnpm 11's `minimumReleaseAge` (one day) refuses packages published today (LD5, 2026-12-01).** The human hit it installing `ldenv` 0.7.0 (published 10:46 UTC): any Phase 2 install of `ldenv` 0.7.0, `faucet-server` 0.3.0, `purgatory` 0.0.9 or `localup` 0.1.0 under pnpm 11 before about 2026-12-02 11:00 UTC fails unless run with `--config.minimum-release-age=0`. Phase 2 starts after K5, so it will most likely not meet it.
- **faucet-server 0.3.0 for step 6 (LD5).** The template's line is `CHAIN_FROM_NODE=<amount>:<rpc>` (decided name); a `CHAIN_<id>` line still wins for its id; for the followed entry only, claims and the nonce lock are keyed `<id>:<block 0 hash>` in the existing `chain_id` column (no schema change), block 0 read on every `/claim` and `/execute`. anvil's block 0 differs only by its start second, so two fresh nodes on the same id started within one second are one identity. One `ChainLocks` row per reset is never cleaned. The Cloudflare Workers path is not exercised with `CHAIN_FROM_NODE`.
- **rocketh after F32, for steps 4 and 6 (LD2, 2026-12-01).** `rocketh-dev-chain-id` (in `@rocketh/node` 0.23.0) reads only its process env, never a `.env`. A deployments folder holding only `.chain` and `.pending_transactions.json` skips the identity check (pre-existing, recorded in rocketh's reset task). A provider-less `localhost` run without `rpcUrl` still uses viem's 127.0.0.1:8545. The template's bump is rocketh 0.27.0, `@rocketh/node` 0.23.0, `@rocketh/export` 0.21.0 and hardhat-deploy 2.5.0 (recompute `lan.pnpmDepsHash`).

## Progress log

### 2026-12-01, this plan

- **What was done**: the spec, its companions and the template-tree plan's shape read; repos measured: ldenv not cloned locally; purgatory's local folder an empty `git init`; rocketh's checkout clean on `spec/environment-accounts`, `origin/main` a476df66, pull request #310 open and mergeable; hardhat-deploy lives in rocketh's monorepo (`packages/hardhat-deploy`); `wighawag/localup` and `wighawag/localup-ethereum` do not exist; npm `localup` and `localup-ethereum` are 0.0.0 reservations, `ldenv` 0.6.0, `purgatory` 0.0.8, `purgatory-core` 0.0.7, `faucet-server` 0.2.0, `fuzd` 0.13.0. `worker/template-tree-features/k5` told that this plan runs Phase 1 only.
- **Commits**: this file, on jolly-roger's local branch `plan/local-dev` from `origin/work` ec3b52f8.
- **Pushes needed**: jolly-roger `work`, ec3b52f8..(this branch's head), a fast-forward.
- **Workers started**: `worker/local-dev/ld1`, `worker/local-dev/ld2`, `worker/local-dev/ld3` (2026-12-01 10:12 UTC).
- **Next**: LD4, LD5 and LD6 as slots free; LD7 after LD2 and #310.

### 2026-12-01, the plan pushed; first worker milestones

- The human approved the plan's push (h_DHy4kJ0W, "Yes, push it"); jolly-roger `work` ec3b52f8..10856936. Later plan updates go through `tf-LD0/work` (worktree `~/dev/worktrees/jolly-roger/tf-LD0/work`).
- LD1: ldenv cloned (`main` 951b649); built on `tf-LD1/main` ca4a2d5 (local), 152 tests green including a live regression against published 0.6.0 over jolly-roger `origin/main` 2b9971bc's `.env*` files; ldenv has no AGENTS.md or work protocol, its release is a `v0.7.0` bump commit plus `npm publish`. Next: reviewer, then the human's push and publish gates.
- LD2: rocketh tasking in progress on `tf-LD2/task` from `origin/main` a476df66: five serialized tasks in `work/tasks/backlog/`, the spec moved to `specs/tasked`, a new ADR 0020; changesets will also cover `@rocketh/web` and `@rocketh/test-utils`. Gates: the tasking PR, promotion, each build PR, the Version Packages PR.
- LD3: the core built and reviewed on `tf-LD3/main` c6ee492 (orphan, 2 commits, local), format, typecheck and 129 tests green (unit and a fake-`pnpm` CLI integration on a fixture repo, ports 8620 to 8629); waiting for the human's repo, visibility and license answer (h_Si4wi40X); first release proposed as 0.1.0 by changeset.
- LD1 pushed (human go h_w05vtG70): ldenv `main` 951b649..ea2365c (ca4a2d5 the feature, 29d6e37 the review fixes, ea2365c the `v0.7.0` bump), 155 tests green three times. The human chose to publish 0.7.0 to npm themselves (h_0z47dSMF), from `~/dev/worktrees/ldenv/tf-LD1/main` at ea2365c; npm still showed 0.6.0 at 10:39 UTC. The worker's decisions: the regression compares live against npm `ldenv@0.6.0` (a devDependency alias) rather than a snapshot; extra files are watched with a non-recursive `fs.watch` (so `.localup/state` activity costs nothing; a touch of `.localup` itself also restarts); an EMPTY `ENV_EXTRA_FILES` in the process env disables a `.env` declaration (present-even-empty applied to it too); `ENV_EXTRA_FILES` declared anywhere but the command folder's `.env` / `.env.local` stays an ordinary variable; no git tag (none since v0.3.7). One breaking change beyond the spec's list, in the CHANGELOG: a reference to a key defined only in a LATER file now expands empty (0.6.0 resolved it). macOS and Windows watch behaviour untested (Linux only).
- LD4 started (`worker/local-dev/ld4`, 10:39 UTC) in LD1's slot.
- LD1 done: `ldenv` 0.7.0 on npm (`latest`), published by the human at 2026-12-01T10:46:48Z.
- LD3 done: the human created-go'd `wighawag/localup` (public, AGPL-3.0-only); pushed with the human's go up to c6ee492, then c6ee492..51301af (a `.gitattributes` forcing LF: Windows CI checked out CRLF and failed the format check); after the human enabled Actions and the npm trusted publisher, the worker merged the Version Packages pull request #1 (human go) and the release workflow published `localup` 0.1.0 (npm `latest`, 2026-12-01T10:47:29Z) and tagged `v0.1.0`; `main` 8f7a587. 129 tests green on Linux, macOS and Windows. Not yet run against a real zellij session or a real template repo (Phase 2, steps 4 and 6).
- LD5 started (`worker/local-dev/ld5`, 10:49 UTC) in LD3's slot.
- LD2: rocketh pull request #311 merged (human go): the F32 spec tasked into five tasks, promoted, ADR 0020, the spec moved to tasked. #312 merged (human asked for it): CI's `pnpm audit` was failing on `main` from new cross-spawn and glob advisories, fixed with cross-spawn 7.1.2. Task 1 (the id helpers, `localDevChainId`, the `rocketh-dev-chain-id` bin, hardhat-deploy's known-list `localhost` without `chainId`) is pull request #313, merge approved by the human once green. One pull request per task (the human's choice).
- LD4: purgatory built on `tf-LD4/main` (7f57ecc the feature, 16d3396 the review fixes, from `origin/main` 5a512cf), 126 server tests green three times against anvil on 8640 and 8641, checked by hand on 8642 and 8643; push gate asked.
- LD5: faucet-server building on `tf-LD5/follow-the-dev-chain` from a11410e (no AGENTS.md or work protocol; baseline cf-worker vitest 57 pass, 2 known failures); the spec's open points sent to the human as numbered recommendations; release planned as 0.3.0 of `faucet-server` and `faucet-server-app`.
- LD4 done: purgatory `main` 5a512cf..a296c6d (7f57ecc the feature, 16d3396 the review fixes, a296c6d the release; human gates h_8vEzddaa, h_4LGN0-b6), `purgatory-core` 0.0.8 and `purgatory` 0.0.9 published by the human (h_psHtKSXU, OTP), tags at a296c6d. 126 server tests (107 before) green three times on anvil 8640 and 8641, mutation-checked; the npm package smoke-tested on 8644 and 8645. Identity stored as `<decimal chain id>:<lowercase genesis hash>`, cached 2 s on the RPC path, uncached before forwarding held transactions, invalidated after an upstream error, the wipe claimed by a compare-and-set so several isolates on one db wipe once. Unverified: the cf-worker platform (needs workerd), the server tests on their default ports. Accepted race: the wipe is not atomic, a request already past the check during a wipe may get a 500. Local main checkout attached to origin but still at 5a512cf.
- LD6 started (`worker/local-dev/ld6`, 11:12 UTC) in LD4's slot; it inspects fuzd's state first.
- LD5 done: faucet `main` a11410e..7230e76 (c3a5c6e the feature, a44205c the review fixes, b9e1140 the spec's section 6 "Decisions" and status implemented, 7230e76 the release); the worker pushed to b9e1140 (h_2gd_0vZk), the human pushed 7230e76, published with `npx pnpm@10 changeset publish` and pushed the tags `faucet-server@0.3.0` and `faucet-server-app@0.3.0` (h_dIUyyejM, h_g32Gn-9l). `faucet-server` 0.3.0 depends on `ldenv` ^0.7.0. Node suite 16 of 16 locally and in CI (run 46633700372, CI now installs foundry); the published bin smoke-tested following an anvil on 313370000000007. The human's nine decisions are in the faucet spec's section 6.
- LD6: the human accepted the whole design ("all yes", h_j4ohwuP1): a chain given by RPC URL alone (`--chain <url>` or `CHAIN_FROM_NODE`), wait for the node at start, on an identity change while running pause, forget the old chain's rows and follow the new id, no persisted identity, the setup run at start for a file db too, a minor release. Built on `tf-LD6/main` (62366d4 the feature, 715f5ee the review fixes), server 93 of 93 and CLI 16 of 16 against anvil; push gate asked (h_cUoQ2Yp4), then a Version Packages pull request for `fuzd` and `@fuzd/server` 0.14.0. For step 7: the template passes `--chain "http://127.0.0.1:${PORT_RPC}#finality=1&worstCaseBlockTime=2"` (or `CHAIN_FROM_NODE` in a `.env`) and optionally `--db file:$STATE_DIR/fuzd/fuzd.db`; whether libsql creates the parent directory is unverified, so step 7 creates it or measures it.
- LD6 done: Version Packages pull request #5 merged (human go h_r9A00Ekr, "merge PR #5 now", releasing without the stored identity), merge commit 9510d98, the release workflow published `@fuzd/server` 0.14.0 (11:41 UTC) and `fuzd` 0.14.0 (11:42 UTC) with provenance, tags pushed. fuzd checks the node's (id, block 0 hash) every 2 s and on a change deletes every row of the old id in its five tables before serving the new id; it blocks at start until the node answers; URL-alone chains are http(s) only, one followed chain at most. Unverified: libsql creating a missing parent directory for a `file:` db; a request in flight during a switch may write one old-id row; the new CLI tests run in no CI job and need anvil; Windows and macOS untested. Step 7 also bumps `fuzd` to ^0.14.0 in `helper-services/fuzd`. Pre-existing: fuzd's "Deploy VitePress site to Pages" workflow fails on every push since 2026-11-18 (`ERR_PNPM_IGNORED_BUILDS`).
- LD2 done: rocketh `main` 17a536fb. #311 the tasking (five tasks promoted by the human, ADR 0020, the spec moved to `work/specs/tasked/`; the human confirmed one refinement: the reset also excludes a recorded in-range id that `chains` describes); #312 the audit chore; #313 the id helpers, `localDevChainId()`, the `rocketh-dev-chain-id` bin, hardhat-deploy's helpers re-export and known-list `localhost` without `chainId`; #315 the dev run (adopts the node's id silently, `chains[31337]` for an in-range id) and `createTestEnvironment({describedChainId})`; #316 the optional `DeploymentStore.archive` (node, web, test-utils) and the move to `deployments/<env>/.previous`; #317 `resolveDevRunEndpoint` for the provider-less run, ADR 0021; #318 the export's dev metadata, `?chainId=<id>` on default RPC URLs for in-range ids, `--verify` on the same endpoint. One pull request per task (the human's choice), a reviewer per pull request, CI green, 1905 tests at the last. Released through #314 (human go; the bot's pull request lacked the required check, closed and reopened so CI ran): `rocketh` 0.27.0, `@rocketh/core` 0.27.0, `@rocketh/node` 0.23.0, `@rocketh/export` 0.21.0, `@rocketh/web` 0.20.0, `@rocketh/test-utils` 0.5.0, `hardhat-deploy` 2.5.0, and patch bumps of the other packages. The remote branches `tf-LD2/*` still exist (their deletion is the human's call).
- LD7 started (`worker/local-dev/ld7`, 11:53 UTC); it first asks the human to merge #310.
- LD6 addendum: once npm's cache caught up, `npx fuzd@0.14.0 --version` printed 0.14.0 (the earlier ETARGET was CDN lag), and the PUBLISHED package, run with `--chain "http://127.0.0.1:8662#finality=1&worstCaseBlockTime=2"` against an anvil on id 313370000000007, followed that id and served `remoteAccount` for it; both processes stopped, ports free.
