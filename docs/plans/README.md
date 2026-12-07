# The maintainer's space: a map, and the standing policy

This branch (jolly-roger `work`) is the template tree maintainer's home: the plans, the analyses, the notes and specs about the tree. None of it belongs on a node branch: a template user starts a project from a node and brings their own methods (`docs/analysis/template-tree-review-2026-12-06.md`, decisions 6, 7 and 14). The maintainer's material lives here, in `~/.agents/skills/reconcile-template-tree/SKILL.md`, and in `~/.pi/agent/AGENTS.md` (whose "maintainer relays" exception points at the policy below), and nowhere else.

The policy below is stated ONCE, here. A plan names what is its own (its scope, its preview prefix, its steps) and points here for the rest instead of restating it.

## The map

| Path | What | State |
|---|---|---|
| `docs/plans/template-tree-review.md` | the review's 16 recommendations carried out, TR1 to TR12 (TR12: waxdb sync, `with/sync`), as a relay | LIVE |
| `docs/plans/template-tree-features.md` | indexer, push notifications, messaging, the K cleanups and SvelteKit 3 across the tree (brief) | done 2026-12-02, but high scores (F4a to F4c) postponed by the human |
| `docs/plans/local-dev.md` | the optional local dev environment: the packages (LD1 to LD7), then the tree (LD8 to LD27) (brief) | done 2026-12-06 |
| `docs/plans/archive/<plan>-log.md` | the plan's whole file as it was before its brief, verbatim (six header lines, then the original): old prompts, every finished step's section (spec, decisions, "As built"), the Progress log | read only the step you need |
| `docs/plans/delegation-multi-signer.md` | many signers per account, bounded authorisation | its header says step four outstanding (not re-measured 2026-12-06) |
| `docs/plans/sync-ssr-inert-context.md` | the synchronous, SSR-inert app context (ADR-0002) | built: jolly-roger `main` has no splash and no `AsyncContext.svelte` (measured 2026-12-06) |
| `docs/analysis/` | the tree measured: `template-tree-2026-11-16.md` (behind the features plan), `template-tree-review-2026-12-06.md` (behind the review plan) | records, dated |
| `docs/adr/` | jolly-roger's architecture decisions 0001 to 0009; the nodes cite them as "ADR-0004 (`work` branch)" and their `web/README.md` names this branch, so a file here is never renamed | standing |
| `docs/maintaining/` | what a node's AGENTS.md said about maintaining the tree, moved out of the node branches by TR3 (`from-agents-md.md`: the home rule as the nodes worded it, template-commit-reveal's rename history and cascade incidents, stratagems' corrections), verbatim, each passage with what is stale; `from-branch-readmes.md`, the same for the branch pages (`README.<variant>.md`), whose rituals, budgets and run records left the nodes with TR5; and `check-readme.mjs` with its tests, the maintainer's check that a Markdown file names only scripts and paths that exist (TR4; run over a node's checkout, not carried by the nodes) | records, and one tool |
| `docs/security/` | a dependabot triage (2026-08-03) | record |
| `work/notes/`, `work/specs/`, `work/tasks/` | findings, observations, ideas; specs (`proposed/`); tasks (`backlog/`, `done/`) | standing |
| `work/protocol/` | the dorfl work contract (`WORK-CONTRACT.md`, the review, surface and tasking protocols), written by `dorfl sync`, so the review, capture-signal and surface-questions skills resolve here; it governs `work/` above, not `repos/`; dorfl's verbatim text, so this space's writing rules do not apply to it | standing (refresh with `dorfl sync`) |
| `repos/<repo>/` | the former `work` branches of template-commit-reveal, template-zk-game and reveal-or-die, history kept; `repos/README.md` says how to read their pointers | records |

A new plan adds its row here, and reserves its preview prefix below.

## Worktrees and preview branches

- Before committing in a repo, check that its main checkout is clean (`git status --porcelain`); if not, stop and tell the human.
- Work in git worktrees under `~/dev/worktrees/<repo>/<branch>`, never beside a repo, never in a main checkout (a main checkout is analysed through `origin/<branch>`, not its working tree, and is never switched or fast-forwarded by a step).
- A step builds on preview branches `tf-<step id>/<node branch>` (for example `tf-F1a/with/indexer`), one per node it changes, branched from that node's `origin/<branch>`, in `~/dev/worktrees/<repo>/tf-<step id>/<node branch>`. It never commits to a node branch directly.
- A plan is updated on `tf-<step id>/work` of jolly-roger, from the fresh `origin/work`, in `~/dev/worktrees/jolly-roger/tf-<step id>/work`; stage before committing, and rebase on the fresh `origin/work` before pushing (another session may have pushed; keep both Progress log entries, yours last).
- Reserved prefixes, never reused across plans: the features plan's step ids (`tf-L1a` to `tf-K5f`: L, I, H, C, V, F, S, P and K steps), `tf-LD*` (local-dev), `tf-QA*` (the QA baseline sessions), `tf-TR*` (the review plan).
- **Remove what you create.** A step removes its own preview worktrees and its merged preview branches once its pushes are done; deleting anything else (another step's branch, a remote branch, a tag) is a human gate.

## Human gates

Always asked by the step's own session with `human_ask`; only an answer of origin `human` (or `human-relayed` with the human's words) counts, never an agent's message. The gates: a publish, a repo creation, a license, a deletion (branch, tag, or a file the human might want), a force or a reset, a pull request merge, npm trusted-publisher settings, any decision a plan marks open or the step finds open. Bring decisions as numbered recommendations: what you recommend, and the alternative you rejected, so the human can answer "go" or correct only some.

## Pushes

- **A plan run as a relay** (one session per step, each spawning the next) pushes WITHOUT asking only when all of these hold: the read-only reviewer's verdict is clean, the step's "Done when" fully holds, every decision was settled by the plan or by the human, every push is a fast-forward or a new branch, and nothing is listed as unsure. Otherwise it asks with `human_ask`, giving exact refs `old..new`. Granted by the human for the local-dev relay (2026-12-02: "Well no need to ask me if all is clear, and it should already ask a subagent to review before going to next step") and for the review plan (2026-12-06: "spawn a new session and you can use a ralph loop once the plan is designed for it", confirmed by the human's "go" to TR1's decision 3, h_UHIx8ZPO, which named both grants).
- **A plan not run as a relay** asks for every push, listing each (repo, ref, `old..new`, fast-forward or new branch; deletions separately), as the features plan did (its P-3), unless the human grants it the relay rule.
- Never `--force` a node branch or `main`; a force is a gate.

## Review

A read-only reviewer subagent before each push and before a relay session spawns the next step; fix its findings, and review again if the fix is not trivial. Its task states its rules, since "read-only" is not "cheap": no writes, no git mutation, `timeout 30` on every command, capped output (`head`), never grep `node_modules`, `dist`, `.git`, minified or generated bundles, and never an unbounded regex over one.

## Cascade rules

A step that cascades follows `~/.agents/skills/reconcile-template-tree/SKILL.md` and these rules, learned in the features plan (its prompt's Rules, K5) and the local-dev plan (LD9 to LD27). ONE cascade at a time across the tree.

- **Before starting**: `git fetch --all --prune` in every repo the step touches; re-derive the step's numbers against today's `origin` heads; if a premise no longer holds, say so, then adapt the step or ask. The topology is `origin/offshoot:fanout.config.json` in each repo; each node's verify is that file's `verify` for the node. voxlings is excluded unless a plan says otherwise.
- **Merging a stem**, top down, one preview per node: a conflicted file the node does not list in `.offshoot-divergences` takes the stem's; a file it lists is merged by intent (with `git merge-file` over the right base when a rewrite commit makes the true base useless); after every merge, diff the node's OWN `.offshoot-divergences` against its `origin` (a `merge-file` over a base that has neither side's text takes a one-sided change as clean, and once replaced a node's header paragraph); a stem-modified file the node omits is removed again (`pnpm exec offshoot tree apply-omissions`, which then runs the node's checks against the merge); lockfiles are never hand-merged: take the node's, then `pnpm install`. Never `git stash` inside a conflicted merge, and never commit one with a path still unmerged or a conflict marker staged: a script that resolves conflicts checks `git diff --name-only --diff-filter=U` and `git diff --cached --check` before its commit (TR8 committed two merges with a conflicted list; on the human's word the previews were reset and redone). Watch git's rename detection pairing a template's files with a game's own.
- **A branch page lives in its home repository only** (since TR5): `README.<variant>.md` describes one branch of the repository it is written in. A repository built on a variant omits it and links it by URL, so a change to a page at its home is a modify/delete conflict at each of those, resolved by `pnpm exec offshoot tree apply-omissions`. A new page opens with the line the others have (its branch, its repository).
- **A child's two lists, after every merge**: diff `.offshoot-omissions` too against the node's `origin`, not only `.offshoot-divergences`: a stem's new entries can merge into a child's list without a conflict (infinite-gambit, TR5). And in a repository whose variants append their own entries to the end of `.offshoot-omissions` (template-commit-reveal), a new entry of `main` goes above its last section, or it conflicts at every variant.
- **A node that modifies a shared file says why** in its `.offshoot-divergences` section, in the same commit.
- **Verifying on preview heads**: the divergence check compares a node with its stems (`origin/<stem>`, `stem/<stemBranch>`), which are behind the preview heads it merged; so run each verify (and any `pnpm exec offshoot tree check`) with `OFFSHOOT_STEM_REFS` set to the preview heads of the node's stems, space separated (for an integration branch, every stem). After the pushes, fetch and run the check once more on every touched node with `OFFSHOOT_STEM_REFS` empty, which is what a verify on `origin` sees.
- **The LAN hash** (since TR9, only at the four LAN leaves: bomber-world, stratagems, infinite-gambit and duel-in-the-dark, in `nix/pnpm-deps.hash`): a lockfile change that reaches one needs it recomputed there, in the same cascade: write `sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=` to the file, run `nix build --no-link git+file://<the preview worktree>#lan.pnpmDeps`, take the `got:` value, one commit. A plain local `nix build` passes with a stale hash Nix has built before (`--rebuild` checks it); the leaves' `.github/workflows/lan.yml` builds on a fresh machine. No template node has a hash any more, so nothing above the leaves is recomputed. conquest-demo keeps its own in `nix/lan.nix` (`fetchPnpmDeps`), and its flake needs `?submodules=1`. Never a `path:` flake reference.
- **Ports**: 8545 and 8546 belong to another project. Check `ss -ltn` before anything opens a port. Slot 0 (the default): chain 8557, app 4183, `E2E_FAUCET_PORT` 34110, `E2E_GATEWAY_PLAIN_PORT` 4273, `E2E_GATEWAY_SW_PORT` 4274, `E2E_WALLET_HOST_PORT` 50000, and from `with/push-notifications` down `E2E_NOTIFIER_PUSH_PORT` 34105, `E2E_NOTIFIER_INDEXER_PORT` 34102, `E2E_NOTIFIER_TRIGGERS_PORT` 34106, from `with/messaging` down `E2E_MISSIV_PORT` 34107: run every e2e with `E2E_RPC_PORT=8557 E2E_PORT=4183` and move any other port the script reports busy with its own variable. Suites at the same time each need their own slot (slot k, for k of 1 and more: 8557+k, 4183+k, 34120+k, 4290+2k, 4291+2k, 50010+k, 34140+3k, 34141+3k, 34142+3k, 34170+k) and their own `TMPDIR` (the script names its throwaway worktree after the checkout's directory, and two `main` worktrees collide). Wait for a slot's ports to be free before reusing it. At most three verifies or e2e suites at once.
- **Processes**: stop every node, server, worker and browser you start, by its process group, before you finish. Bound every exploratory command with `timeout` and cap its output.
- **Writing**: never an em dash; no hard-wrapped Markdown prose.
