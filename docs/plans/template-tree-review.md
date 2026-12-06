# Plan: the template tree review, carried out

Written 2026-12-06 from `docs/analysis/template-tree-review-2026-12-06.md` on this branch (the review, its 16 recommendations, and the human's decisions of the same day, which override the recommendations where they differ). This plan turns the decided recommendations into steps, one step per relay session, as `docs/plans/local-dev.md`'s relay did. Keep this file SHORT: it is read in full by every session. A step's "As built" is at most ten lines, a Progress log entry at most five; anything longer goes to `docs/plans/archive/template-tree-review-log.md`.

## The two audiences (read this first)

The review's decisions rest on one distinction, and every step must keep it:

- The **template user** starts a project from a node (`npm create offshoot`, or a clone of a leaf). A node branch carries only what that user needs: code, the code conventions and the checks that enforce them, how to run, test and update. Never the maintainer's methods: no push or commit policy, no relay, no `work` branch rule, no worktree convention, no cascade procedure (decisions 6 and 14).
- The **maintainer** runs the tree. Maintainer material lives on **jolly-roger `work`** (this branch) and in `~/.agents/skills/reconcile-template-tree`, and nowhere else (decision 7). jolly-roger is not the root, but it is the repo the tree is built toward.

A step that is about to write maintainer material into a node branch is doing it wrong: put it here, under `docs/`, and point at it.

## Standing rules

- **Scope**: the 24 repos and 40 nodes of the review (`origin/offshoot:fanout.config.json` in each repo is the topology). voxlings is excluded; web-ai-exploration stays out (decision 13).
- **The maintainer's policy is `docs/plans/README.md`** (stated there once, since TR1): worktrees and preview branches, reserved prefixes, human gates, pushes, the reviewer and its command-cost rules, remove what you create, and the cascade rules (ONE cascade at a time, with `~/.agents/skills/reconcile-template-tree/SKILL.md`). This plan runs as a relay, so its pushes follow README's relay rule (the human, 2026-12-06: "spawn a new session and you can use a ralph loop once the plan is designed for it", confirmed by the "go" to TR1's decision 3, h_UHIx8ZPO). What follows is this plan's own.
- **Preview prefixes** `tf-TR<n>` are reserved for this plan.
- **Remove what you create**, as README says (the review's housekeeping found 218 previews left over from earlier plans).
- **Human gates** are README's list, npm trusted-publisher settings (TR6) included.
- **`pnpmDepsHash`** is recomputed per node with a `flake.nix` (README's cascade rules) until TR9 removes it from the templates.
- **Re-derive**: every number here was measured on 2026-12-06. Re-measure against today's `origin` heads; if a premise no longer holds, say so and adapt the step, or ask.
- No em dashes; no hard-wrapped Markdown prose (`~/.pi/agent/AGENTS.md`).

## The prompt for a step

Each session spawns its successor with `session_spawn(folder: /home/wighawag/dev/github/wighawag/jolly-roger, role: relay/template-tree-review/<next step id in lower case>, model: etherplay/fable-5-2, prompt: <this block, verbatim>)`. The model is the human's choice (2026-12-06, during TR2: "I switched to etherplay/fable-5-2 and you should use that when spawning new session"); change it only on their word.

```
You are a session of the template-tree-review relay. Fetch (`git -C ~/dev/github/wighawag/jolly-roger fetch origin --prune`) and read jolly-roger origin/work docs/plans/template-tree-review.md in full (it is short). Take the next step: the first whose box is unticked and not marked waiting for the human. Call session_register with role relay/template-tree-review/<that step id, lower case>. Then read origin/work docs/plans/README.md (the maintainer's policy), what the step's "Start here" names, the review's sections it cites (origin/work docs/analysis/template-tree-review-2026-12-06.md: the recommendation and its Decision), ~/.pi/agent/AGENTS.md, and the AGENTS.md of each repo you will touch; for a cascade, also /home/wighawag/.agents/skills/reconcile-template-tree/SKILL.md and README's "Cascade rules". Do not read the other plans in full.

Do that ONE step, following this plan's "Standing rules":
1. Re-derive against today's origin heads (fetch every repo you touch). Write the step's missing details into its section if needed. Bring every open or non-obvious decision to the human yourself with human_ask as numbered recommendations; build after the answer.
2. Build test-first where there is behaviour; cascade as the Standing rules say.
3. A read-only reviewer subagent before each push and before spawning the next step; fix its findings.
4. Push under the Standing rules' push rule; ask for every human gate.
5. Record the step on a branch tf-<step id>/work of jolly-roger from the fresh origin/work: tick its box, write its "As built" (ten lines at most), a Progress log entry (five lines at most), fix any later step this one changed; stage, commit, rebase on origin/work, push under the same rule.
6. If a next step remains, spawn its session with the prompt in "The prompt for a step" of origin/work docs/plans/template-tree-review.md (verbatim, the plan's copy), then end your turn. If none remains, notify the human with assistant_notify that the plan is done.
If you cannot go on, ask the human with human_ask; never skip a gate. No em dashes; no hard-wrapped Markdown prose.
```

## Steps

Order: TR1, TR2, TR3, TR4, TR5, TR6, TR7, TR8, TR9, TR10, TR11, TR12. Each section names the review's recommendation numbers (R) and decisions (D).

- [x] **TR1**: the maintainer's space made readable (R5, R6, D5, D6); done 2026-12-06
- [x] **TR2**: one `work` branch for the templates (R7, D7); done 2026-12-06
- [x] **TR3**: AGENTS.md is about the template (R1, R14, D1, D14), and the template packages private (R12); done 2026-12-06
- [ ] **TR4**: the human's entry points at the top: `TEMPLATE-TREE.md`, the root README, `dev/README.md` (R2, R3, D2, D3)
- [ ] **TR5**: the leaves' READMEs and the branch READMEs (R4, D4)
- [ ] **TR6**: faucet, push-notification-server and as-soon released from CI with OIDC (R12, D12)
- [ ] **TR7**: the offshoot checks become `offshoot` bins, configured in `offshoot.config.json` (R8, R9, D8, D9)
- [ ] **TR8**: the tree takes TR7, and a scaffolded project inherits none of the tree's machinery (R8, R9, R14, D8, D9)
- [ ] **TR9**: the LAN build only where a node is built for a LAN box (R10, D10)
- [ ] **TR10**: the dev-stack checks move into localup, localup-ethereum and ghostrun (R11, D11)
- [ ] **TR11**: rocketh-playground joins the tree (R13, D13)
- [ ] **TR12**: waxdb sync as a package-shaped feature: a new `with/sync`, and `integration` takes it (R16, D16)

Not a step: web-ai-exploration stays out. The package-shaped feature pilot (R16, D16) became TR12 when the human decided the waxdb feature (2026-12-06).

### TR1: the maintainer's space made readable

- **Start here**: jolly-roger `origin/work`: `docs/plans/` (`template-tree-features.md` 914 KB, `local-dev.md` 306 KB, `delegation-multi-signer.md`, `sync-ssr-inert-context.md`), `docs/analysis/`. The review's "Lens 2" (how much a session must read) and R5, R6.
- **Do**: (1) `docs/plans/README.md`: the map of the maintainer's space (which plan is live, which is done, where the analyses are) and the maintainer's standing policy stated ONCE (pushes, gates, worktrees, preview prefixes, the relay), which the plans then reference instead of restating. (2) Each of `template-tree-features.md` and `local-dev.md` split into a brief (where things stand, standing rules and their reusable prompt Rules, open decisions, what is next; a few hundred lines at most) and `docs/plans/archive/<plan>-log.md` holding the progress logs and "As built" sections verbatim. (3) Superseded notes edited where they stand, not answered further down (at least `local-dev.md`'s ldenv 0.8 quoting note and its "the template pins pnpm 10.28.1"). (4) Every pointer into the moved text updated, including this plan's "Standing rules" pointer to the cascade Rules. (5) Ask the human whether `~/.pi/agent/AGENTS.md`'s runner exception should name this relay's `tf-*` preview branches (D6: the policy is the maintainer's; it must not live in a repo, and it must be said once).
- **Done when**: no live plan's mandated reading exceeds about 100 KB; nothing was lost (the archive holds every removed line, checked by a script or a diff count); the reviewer finds no dangling pointer.

**As built (TR1, 2026-12-06; decisions 1 to 5 as recommended, the human's "go", h_UHIx8ZPO)**:

- `docs/plans/README.md`: the map of this branch and the maintainer's policy stated once (worktrees, prefixes, gates, pushes, review, cascade rules from the features prompt's Rules and the K5/LD lessons). This plan's Standing rules and prompt now point there.
- `template-tree-features.md` (6.6 KB) and `local-dev.md` (29 KB) are briefs keeping their names; `docs/plans/archive/<plan>-log.md` holds each whole original verbatim after a six-line header. `/tmp/tr1/check-nothing-lost.py` (the script is in the record commit's message): 0 of 1773 and 0 of 846 original lines missing.
- Superseded notes edited in place in local-dev's "Notes for Phase 2" with "(since LDxx ...)", the loot flake marked fixed; the 7 `work/` pointers to finished steps name the archives; the review analysis notes its line references are to 54e22dc5.
- `~/.pi/agent/AGENTS.md` gained the "maintainer relays" exception: written in its source, my-boxes `hosts/telemaque/home/.pi/agent/AGENTS.md` (the deployed file is a read-only store link); committed as my-boxes `main` 8a32f06, not pushed (the human, h_mlDm-soQ: they push and rebuild telemaque with their own e376999).
- Left for TR3/TR7: node comments naming the features plan (`scripts/check-divergences.mjs:62` at every node, `web/src/lib/game/offline/index.ts:3` at template-commit-reveal and the games) resolve through the brief's header, but are maintainer pointers inside nodes.

### TR2: one `work` branch for the templates

- **Start here**: `origin/work` of template-commit-reveal (122 files, 158 commits), template-zk-game (10, 9), reveal-or-die (17, 21), duel-in-the-dark (4, 9); jolly-roger `origin/work`; the dorfl `work/protocol/` as installed in push-notification-server `origin/main` and rocketh `origin/main`; arts and palestine `origin/main` (`work/`, `.changeset/`, tree fb9f7a2a identical).
- **Do**: (1) Bring each template's `work` content to jolly-roger `work` under `repos/<repo>/` (keep history with a subtree-style merge, or copy with a pointer commit: ask), and fix every pointer to it in the moved text and on jolly-roger `work` (at least `docs/plans/local-dev.md`'s loot flake heading, which names reveal-or-die `origin/work`). (2) Add `work/protocol/` to jolly-roger `work` so the review, capture-signal and surface-questions skills resolve there; reconcile it with the layout already on this branch (`work/notes`, `work/specs`, `work/tasks`). (3) Retire the four templates' `origin/work` branches (deletion: the human's go, per branch) once their content and pointers are in. reveal-or-die and duel-in-the-dark move too: D7 allows a `work` BRANCH only at jolly-roger; what a leaf may keep is a `work/` folder on its `main`. (4) DROPPED by the human (h_FzeT5VZz): arts and palestine are leaves and keep their `work/`, palestine sharing arts'. (5) Leaves keep their `work/` on `main` (D7).
- **Done when**: no template keeps a `work` branch; every moved file is reachable from jolly-roger `work`; the protocol skills find `work/protocol/WORK-CONTRACT.md` on jolly-roger `work`.

**As built (TR2, 2026-12-06; decisions 1 to 5 as recommended and both deletion gates, the human's "go", h_vZUa72dU; item 6 dropped, h_FzeT5VZz: arts and palestine are leaves and keep their `work/`, palestine sharing arts' is fine)**:

- jolly-roger `work`: `repos/template-commit-reveal/`, `repos/template-zk-game/`, `repos/reveal-or-die/` by subtree-style merges (tips 904d4b43, 94f54a80, 2128b588; trees byte-identical, tips reachable); `repos/README.md` maps the old pointers (in-folder paths, `<repo>@work:`, ADR numbers per repo) instead of rewriting the records.
- `work/protocol/` by `dorfl sync` (dorfl 0.16.2, protocol 2026-12-06), no `dorfl.json`; the map in `docs/plans/README.md` gains both rows.
- Fixed in place: ADR-0009's two references, local-dev.md's loot flake heading, the gas-margin task's source; a TR2 note heads both dated analyses.
- duel-in-the-dark (a leaf): its `work` merged into its `main` under `work/` (history kept); README.duel.md, `circuits/duel/src/lib.nr` and the duel deploy (which said `specs/proposed/`) point there; verify green.
- `origin/work` deleted at template-commit-reveal, template-zk-game, reveal-or-die, duel-in-the-dark, each after re-checking its tip was reachable from the pushed head.
- Node-branch pointers to those branches (ADR citations, AGENTS.md:199-215, READMEs) left for TR3, item (6) there, and TR5.

### TR3: AGENTS.md is about the template

- **Start here**: template-svelte `origin/main:AGENTS.md` (29 lines; `:19`, `:29`), jolly-roger `origin/main:AGENTS.md` (44 lines; its "INHERITED" section, `:43-44` LAN), template-commit-reveal `origin/main:AGENTS.md` (225 lines; `:199-215`, `:225`), stratagems `origin/main:AGENTS.md` (its correcting header), conquest-demo `origin/main:AGENTS.md`; the review's Lens 2.
- **Do**: (1) template-svelte: `:29` level-neutral (template-svelte is the root; a change belongs at the highest repo where a sibling would want it), `:19` fixed; nothing about the maintainer's procedure. No CLAUDE.md (D1). (2) jolly-roger: name `web/test/svelte-conventions-boundary.test.ts`; keep the inherited section actually inherited; leave the LAN paragraph for TR9. (3) template-commit-reveal: `:199-215` (the `work` branch, `../<repo>-work`) and `:225` (where pnpm lives on this host) out; the prose unwrapped and the spaced hyphens rephrased; stratagems' correcting header then goes. (4) Every maintainer-only passage found in a node's AGENTS.md moves to jolly-roger `work` (`docs/maintaining/`), with no pointer left in the node (D14). (5) `"private": true` on `contracts/package.json` at jolly-roger and template-commit-reveal and on stratagems' `common` and `indexer` (R12). (6) Every node-branch pointer to a retired `work` branch (added by TR2, its decision 3): measured 2026-12-06 at 59 to 90 lines per node in template-commit-reveal, template-zk-game, reveal-or-die and duel-in-the-dark `main` (51 at jolly-roger `main`), mostly the inherited ADR citations "ADR-0004 (`work` branch)" and `git show work:docs/adr/` in README.md and web/README.md, plus `.offshoot-omissions` comments, and duel's own moved spec (`work/specs/accepted/milestone-c-noir-parity.md:12` says to read it with `git show work:<path>`; its `decides-with` lines name template-zk-game's work branch); ask the human whether ADR citations in node code stay, name jolly-roger `work` (`repos/README.md` maps the old ones), or go (D14). The branch READMEs' `work:work/...` pointers are TR5's. (7) Cascade from template-svelte, then jolly-roger, then template-commit-reveal, each node's `.offshoot-divergences` updated where its AGENTS.md was a recorded divergence.
- **Done when**: no node's AGENTS.md states a false fact about its level (grep "root of a template tree" and "every repo in this tree"), none carries maintainer procedure, every touched node's verify green, pushed.

**As built (TR3, 2026-12-06; decisions 1 to 7 as recommended, the human's "go", h_t8P2R24y)**:

- template-svelte: the last section is "Code inherited from the template", level-neutral and to the template user (template-svelte is the root; do not edit `core`, `kit` or the boundary tests for one project; a change every project of a template would want belongs in that template); `:19` names the two halves the test checks, and `index.ts` "may import `./kit/*`" (true at every level). No CLAUDE.md.
- jolly-roger: the root's text byte for byte, then its own "Ethereum" (onchain logic is logic; `web/src/lib/deployments.ts` is generated and comes back with `pnpm i`) and "Contracts" (unchanged, LAN left to TR9).
- template-commit-reveal: 225 lines to 70. Kept as rules: "The words", "Commit-reveal rules", "After taking an update from the template" (run check-dangling-imports). Moved verbatim to `docs/maintaining/from-agents-md.md` here, no pointer in the nodes: the rename's history, `:199-215`, the cascade incidents, `:225`, with what the root, jolly-roger, palestine, infinite-gambit and stratagems said of the same kind.
- stratagems: its section is "In stratagems", its own facts without the corrections. conquest-demo: no em dash, unwrapped. template-svelte-docs: "belongs in `template-svelte-docs`". rocketh-website, arts and infinite-gambit's own sections are otherwise untouched (a leaf's own).
- Item (6), decision 6: jolly-roger's citations stay byte-identical in the code ("ADR-0004 (`work` branch)"). jolly-roger `main`'s README "Design Decisions", `web/README.md` and `core/capabilities/README.md` say the branch is jolly-roger's (URL), in whichever repository it is read; the first two add that a descendant's own are under `repos/<repo>/` (`web/README.md` in full, because the games write their own root README; infinite-gambit's `README.template.md` took the section). The exception, from the review: nine citations of a descendant's OWN ADRs that were bare in its own files now carry its name, since a bare number means jolly-roger's (template-commit-reveal's ADR-0003 and ADR-0004 at `main`, its ADR-0002 at `with/nft-identity`, its ADR-0003 in reveal-or-die's `.offshoot-omissions`, template-zk-game's ADR-0003 in `README.zk-game.md`); `repos/README.md` here lists those forms. duel's three specs name `repos/template-zk-game/`.
- `"private": true`: jolly-roger `main` `contracts/package.json`, by cascade at all 25 descendants (bleeps and stratagems had it), and stratagems' `common` and `indexer`.
- One cascade, 38 nodes, previews `tf-TR3/*` (three rounds of merges from jolly-roger down: the two reviews' fixes): every verify green with `OFFSHOOT_STEM_REFS` (rocketh-website against a rocketh `origin/main` worktree), `format:check` green on the nodes resolved or edited by hand; no lockfile changed, so no `pnpmDepsHash`. Conflicts: each child repo's own `.offshoot-divergences`, `.offshoot-omissions` and root README kept, `contracts/package.json` by intent.
- Left: plan-step citations in node comments (`template-tree-features K5e`, `scripts/check-divergences.mjs:62`) are records like the ADR ones (TR7 takes the script); the LAN paragraph in AGENTS.md at jolly-roger and below is TR9's; two comments that cited removed AGENTS.md text were fixed at their homes (template-commit-reveal `game/identity.ts`, reveal-or-die `offline-players.ts`, whose "there is no `furtherActions` anywhere" was stale before TR3 and still is).

### TR4: the human's entry points at the top

- **Start here**: template-svelte `origin/main` (no root README; `web/README.md` is the stock `sv` one, blob b5b29507, in five repos); jolly-roger `origin/main:README.md` ("Ports, and several checkouts at once" `:255`, the localup and stale-nonce sections), `dev/ports.env:7`, `contracts/.env:19-25`, `contracts/README.md`; offshoot `origin/main:README.md` (how a scaffolded project updates).
- **Do**: (1) template-svelte: `TEMPLATE-TREE.md` for the template user (what the project inherits; updating with `npx offshoot update`; for a repo that is itself a node, the stem recipe: `git remote add stem`, `node scripts/fetch-stems.mjs`, the stem branch from `origin/offshoot:fanout.config.json`, `git merge`, `scripts/apply-omissions.sh`, `pnpm verify`) and a glossary (node, stem, `stemBranch`, cascade, omission, divergence, `core` and `kit`). Maintainer procedure stays out (D2, D14). (2) template-svelte: a real root README replacing the `sv` one (pnpm 11 through corepack, `pnpm start`, `start:pnpm`, `pnpm verify`, the URL). (3) jolly-roger: `dev/README.md` with the ports, localup, persistent anvil (1.10 or later) and stale-nonce text, `dev/ports.env` and `contracts/.env` pointing at it; `contracts/README.md` rewritten against the real scripts or removed. (4) Cascade; a node that rewrote its README keeps it (a divergence), but gains the pointers. (5) Since TR3 the root AGENTS.md's "Code inherited from the template" says a change comes back "as an update" without saying how: point it at `TEMPLATE-TREE.md`. jolly-roger's README "Design Decisions" was rewritten by TR3 (it names jolly-roger `work`); keep it.
- **Done when**: from any node, a human finds how to run and how to update without leaving the repo; every script a README names exists (checked by a script over the touched READMEs); verify green; pushed.

### TR5: the leaves' READMEs and the branch READMEs

- **Start here**: reveal-or-die `origin/main:README.md` (`onchain:*` at `:99,110,179,183,184`, `/onchain/evm` at `:28,156,240`, "Use as GitHub Template" `:68-78`), bomber-world `origin/main:README.md:48,59`; the branch READMEs `README.all.md`, `README.pixi-js.md`, `README.nft-identity.md` (template-commit-reveal) and `README.embedded-chain.md`, `README.integration.md` (jolly-roger) as they appear in the games.
- **Do**: (1) reveal-or-die and bomber-world READMEs fixed (real scripts, real paths, how to start from it with `npm create offshoot` instead of GitHub's template button, the URL, pointers to `TEMPLATE-TREE.md` and `dev/README.md`). (2) The branch READMEs: each says which repo and branch it describes, at its home; ask the human whether the games also omit them (`.offshoot-omissions`). (3) Cascade from the homes. Since TR3, `web/README.md` (the same file from jolly-roger down) is where a node explains the ADR citations; the games' own root READMEs have no "Design Decisions" section and need none.
- **Done when**: every script and path the touched READMEs name exists; verify green; pushed.

### TR6: faucet, push-notification-server and as-soon released from CI with OIDC

- **Start here**: localup `origin/main:.github/workflows/release.yml` (the model: changesets action, npm trusted publishing, "NO NPM_TOKEN secret"); faucet `origin/main` (root `release` script, `prepublishOnly` guard fc74ba4), push-notification-server `origin/main` (its own `work/protocol`), as-soon `origin/main` (no workflow, no `.changeset`, no tag). Each repo's own AGENTS.md and protocol where it has one.
- **Do**: in each repo, a `release.yml` on the model (build in CI before publish), `.changeset/` where missing, the hand `release` script retired, as-soon's published versions tagged where the npm `gitHead` names a commit. The trusted publisher on npmjs per package is the human's (ask, with the exact package names and workflow file).
- **Done when**: each repo's next release goes through the workflow (a changeset merged, the release PR opened by the action; publishing itself is the human's go); nothing published by hand.

### TR7: the offshoot checks become `offshoot` bins

- **Start here**: template-svelte `origin/main:scripts/` (`check-divergences.mjs` 452 lines, `check-omissions.mjs`, `check-stem-drift.mjs`, `fetch-stems.mjs`, `apply-omissions.sh`) and their tests in `web/test/`; template-commit-reveal `origin/main:scripts/dangling-imports.mjs` and `check-dangling-imports.mjs`; offshoot `origin/main` (packages `offshoot`, `offshoot-fanout`; its config loader and `exclude`, `eject`; changesets CI); the review's Lens 3 "Divergence tracking" and D8, D9.
- **Do**: (0) From TR1 and TR3: `scripts/check-divergences.mjs:62` names jolly-roger's features plan, a maintainer pointer that must not survive the port. (1) A short spec in offshoot (`work/` there, or its own convention), with the decisions brought to the human: the bin names (`offshoot check divergences|omissions|drift|imports`, `offshoot fetch-stems`, `offshoot apply-omissions`), the tree section of `offshoot.config.json` (which checks a node runs, their inputs; identical at every node), the exit codes (fail when a tree node cannot read its stem; nothing to run where there is no tree section, which is what a scaffolded project has). (2) Build it test-first, porting the scripts' behaviour and their tests. (3) Pull request (merge: the human), release through the changesets workflow (publish: the human).
- **Done when**: the released `offshoot` runs each check with the same verdicts as the scripts on three real nodes (template-svelte-tailwind, jolly-roger `with/messaging`, stratagems), measured; released.

### TR8: the tree takes TR7

- **Start here**: TR7's release; template-svelte `origin/main` (`package.json`, `pnpm-workspace.yaml` `minimumReleaseAgeExclude`, `.github/workflows/test.yml`); offshoot's `exclude` and `eject` docs.
- **Do**: (1) template-svelte: `offshoot` as a root devDependency, the six tests reduced to thin calls, the scripts removed, an `offshoot.config.json` with the tree section and an `exclude` of the tree's maintenance files (the two list files, the tree CI, maintainer-only docs), the `offshoot` devDependency and its scripts in `eject`. Decide with the human what CI a scaffolded project gets (none, or a plain verify-only workflow). (2) template-commit-reveal drops its `dangling-imports` copy and `apply-omissions.sh`'s fork, and its AGENTS.md "After taking an update from the template" (written by TR3 with `node scripts/check-dangling-imports.mjs` and `scripts/apply-omissions.sh`) names the bins instead; so do infinite-gambit's "Taking an update from upstream" and rocketh-website's `node scripts/check-omissions.mjs stem/main`. (3) Cascade to every node. (4) Measure the template user's path: `npm create offshoot` from jolly-roger and from template-svelte into `/tmp`, then `pnpm install` and `pnpm verify` there: green, with no tree file present.
- **Done when**: no node carries the scripts; each verify green with the same divergence verdicts as before; the scaffolded projects' verify green; pushed.

### TR9: the LAN build only where a node is built for a LAN box

- **Start here**: ethereum-lan-node `origin/main:nix/rocketh-game/default.nix:129-133,199` (reads `lan.pnpmDepsHash` from `package.json`); the flake and `"lan"` field at jolly-roger and below; D10: the LAN nodes are bomber-world, stratagems, infinite-gambit, duel-in-the-dark and conquest-demo (conquest-demo's flake is independent of `mkRockethGame` and stays as it is).
- **Do**: (1) ethereum-lan-node: `mkRockethGame` reads the hash from a one-line file (name decided with the human, for example `nix/pnpm-deps.hash`), keeping the other `"lan"` fields; its README takes the LAN text the templates carried. (2) jolly-roger (9 branches), template-commit-reveal (9), template-zk-game, reveal-or-die, bleeps and mandalas drop `flake.nix`, `flake.lock`, the `"lan"` field and the LAN text in README and AGENTS.md, keeping the two code hooks (`SOLC_PATH`, `withGuardRecording`) with a comment naming ethereum-lan-node; jolly-roger `main`'s `.offshoot-divergences` reason for AGENTS.md (reworded by TR3, it ends "and the LAN package's") loses that end. (3) bomber-world, stratagems, infinite-gambit and duel-in-the-dark carry the flake as their own (listed in `.offshoot-divergences` or as additions), with the hash file computed. (4) A check where nix is available (ask where it runs: a CI job on the four leaves, or their verify).
- **Done when**: `nix build git+file://...#lan` builds on each of the four leaves; no template node has a flake or a hash; a lockfile change at a template no longer needs a hash commit there (measured on one cascade); pushed.

### TR10: the dev-stack checks move into the packages they check

- **Start here**: jolly-roger `origin/main`: `scripts/check-dev-ports.mjs` (617 lines), `dev/session.mjs`, `scripts/ensure-deployments.mjs`, `scripts/e2e-link-built.mjs` and the ten tests (2,795 lines, byte-identical at 26 nodes); template-svelte `scripts/check-dev-panes.mjs` and `web/test/dev-panes.test.ts` (630 lines, 38 nodes; its `contracts` fixture at `:31-57`); localup, localup-ethereum, ghostrun `origin/main`.
- **Do**: decide with the human what goes where (recommendation: the port and session checks into localup or localup-ethereum as a `check` verb, the pane check into ghostrun), each package's release through its own CI, then the tree's scripts replaced by calls, the Ethereum fixtures leaving template-svelte. If `scripts/ensure-deployments.mjs` moves or is renamed, jolly-roger's AGENTS.md "Ethereum" section (TR3) names it, as do stratagems' and infinite-gambit's AGENTS.md and `scripts/stratagems-generated.mjs`. Split into TR10a, TR10b if the packages ship separately.
- **Done when**: the tree carries the data (`dev/ports.env`, `dev/localup.json`, the layouts) and thin tests only; same verdicts on every node; pushed and released.

### TR11: rocketh-playground joins the tree

- **Start here**: rocketh-playground `origin/main` (no `offshoot` branch; 132 commits behind template-svelte-shadcn `main` on 2026-12-06; its own `work/` on `main`, which it keeps as a leaf).
- **Do**: an `offshoot` branch with its `fanout.config.json` (stem template-svelte-shadcn, `branches: {main: {}}`, a verify; ask the human for its verify), then the levelling merge as its own cascade node, conflicts resolved by intent.
- **Done when**: rocketh-playground is a node in `offshoot-fanout status`, level with its stem, its verify green; pushed.

### TR12: waxdb sync as a package-shaped feature

- **Decided (the human, 2026-12-06, in the waxdb session)**: sync is its own branch, `with/sync`, from `with/local-signer`, and `integration` takes it as a stem ("yes own branch and yes integration should get it in too"). Not on `main`: the waxdb key derives from the sign-in signature, and `main` never asks for one (`web/src/lib/core/connection/mode.ts`: `TARGET_STEP` is `'WalletConnected'` on `main`, `'SignedIn'` from `with/local-signer`). Not inside `with/local-signer` either: that branch is backend-free and sync is a service.
- **Start here**: waxdb `origin/main` (`SPEC.md` "Keys", `DECISIONS.md` #2, #13, #21: the owner is an Ed25519 key derived for waxdb alone; deployed at `waxdb.rim.workers.dev`; `npx waxdb --port <port> --db <directory>` serves the same protocol locally). synqable `origin/main`: `plans/waxdb-sync-adapter.md` and `packages/waxdb/README.md` (`@synqable/waxdb`, 0.1.0 on 2026-12-06). etherplay-connect `origin/main`: `plans/origin-data-secret.md` and the README's "`account.dataSecret`" (released 2026-12-06 as `@etherplay/connect` 0.23.0, `@etherplay/connect-core` 0.10.0, `@etherplay/dev-wallet-host` 0.4.0; the wallet host redeployed from `35bbf07`, not yet signed in through to see it return a `dataSecret`). jolly-roger `origin/with/local-signer`: `web/src/lib/account/AccountData.ts` (`createAccountData`, its `storageAdapter` parameter, the `createSyncableStore` call), `web/src/lib/context/core.ts` (where `createAccountData` is called); `origin/offshoot:fanout.config.json`; how `with/push-notifications` adds a service over `with/indexer` (`dev/ports.env`, `dev/zellij.kdl`, `web/.env`, `README.push-notifications.md`). `work/specs/proposed/service-layers.md` "Wave 2: sync", with its note of 2026-12-06.
- **Do**: (1) `with/local-signer`, the seam only, no service and no new dependency: the upgrade to connect 0.23 and dev-wallet-host 0.4, and the account data receives connect's `account.dataSecret` as its root, as the synqable store's `privateKey` (never `signer.privateKey`, never a key of `keySet`), and `createAccountData` accepts a sync adapter factory; with none, behaviour is unchanged (local storage only). (2) A new branch `with/sync` from `with/local-signer` (an entry in `offshoot`'s `fanout.config.json`): the `@synqable/waxdb` dependency, the composition-root line that hands it to (1), a setting for the waxdb URL (empty means no sync), a local `waxdb` in the dev stack (its port in `dev/ports.env` and in the port slots of `docs/plans/README.md`, a pane), a `README.sync.md`, and a test in which two stores of one account converge through a local waxdb. (3) `integration` takes `with/sync` as a third stem; ONE cascade to template-commit-reveal and the games. (4) Measure the pilot, as a note and not a refactor: the entries of `with/sync`'s `.offshoot-divergences` and the files it changes outside the composition root, against `with/messaging`'s 115 entries, and whether the shape would hold for the existing service branches (D16).
- **Decide with the human**: the namespace (waxdb's charset is lowercase with no `:`; per app and chain); whether a deployed app points at `waxdb.rim.workers.dev` by default or at nothing; what an account stored before the data secret meets (connect treats it as outdated: it signs in again); whether the games' account data (the commit-reveal submission is in it) syncs as soon as `integration` has the branch, or stays off until a game sets the URL.
- **Done when**: with no URL set, every verify is as before; with a local waxdb, two stores of one account converge; `integration` and its descendants green; the pilot's measurement written here; pushed.

## Progress log

### 2026-12-06, the plan

Written by the review's session from `docs/analysis/template-tree-review-2026-12-06.md` (pushed 663717f7) after the human's answers; the relay starts at TR1.

### 2026-12-06, TR1

- Decisions 1 to 5 as recommended (h_UHIx8ZPO, "go"). Briefs and archives, `docs/plans/README.md`, pointers, in-place edits; one reviewer round fixed (two dropped Rules, the push grant cited, more superseded notes, whole originals in the archives).
- jolly-roger `work` pushed on the relay rule after a clean second review. my-boxes 8a32f06 committed, not pushed (h_mlDm-soQ). Next: TR2.

### 2026-12-06, TR2

- Decisions 1 to 5 as recommended, both deletion gates granted (h_vZUa72dU); palestine untouched (the human: arts and palestine are leaves, h_FzeT5VZz).
- Pushed jolly-roger `work` and duel-in-the-dark `main` (fast-forwards) on the relay rule after a clean review; the four `origin/work` deleted on the human's go. TR3 gained item (6), the node-branch pointers.
- Leftovers (h_OSWuM_R4, "go"): the four local `work` branches and three `work` worktrees removed; an edit left uncommitted in duel's (milestone E accepted and merged) committed to duel `main` ee470f55. Successors are spawned with model etherplay/fable-5-2 (the human). Next: TR3.

### 2026-12-06, TR3

- Decisions 1 to 7 as recommended (h_t8P2R24y, "go"): the root's section level-neutral, jolly-roger's the root's bytes plus its own, template-commit-reveal's 225 lines to 70, the maintainer passages to `docs/maintaining/from-agents-md.md`, ADR citations kept with `web/README.md` naming this branch, `private` by cascade.
- One cascade over the 38 nodes, every verify green. Two reviews, no blocker; their should-fix findings fixed and cascaded again (a false remedy in jolly-roger's new bullet, nine bare citations of descendants' own ADRs, infinite-gambit's `README.template.md`, two comments citing removed text), then a third review.
- Pushed on the relay rule (fast-forwards). Next: TR4.

### 2026-12-06, TR12 added (not a relay step's record)

- Added by the waxdb session at the human's request ("can you add to jolly-roger plan in the work branch ?") after their decision: `with/sync` its own branch from `with/local-signer`, `integration` takes it. waxdb moved to Ed25519 owners (its decision 21, deployed) and `@synqable/waxdb` 0.1.0 is on npm the same day.
- Marked waiting: nothing to derive the key from until `@etherplay/connect` releases the origin data secret.
- Mark removed the same day on the human's word ("1. yes" to removing it, after connect 0.23.0 was published): TR12 is a step like the others, last in the order.
