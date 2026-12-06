# What the nodes' AGENTS.md said about maintaining the tree

Moved here by TR3 of `docs/plans/template-tree-review.md` (2026-12-06; decisions 1, 6 and 14 of `docs/analysis/template-tree-review-2026-12-06.md`, and the human's "go" to TR3's seven decisions, h_t8P2R24y). A node's AGENTS.md is now about the template: the code conventions, the checks that enforce them, how to run and test. What it said about maintaining the tree (homes, cascades, divergence etiquette, the `work` branches, one host's environment) left the node branches, with no pointer there, and is kept below as a record.

How to read it:

- The quoted text is VERBATIM, so its hard wraps and spaced hyphens are the originals', and "this repo", "below" and "above" mean the file it came from, at the commit named.
- It is a record, not the policy. The policy is `docs/plans/README.md` and `~/.agents/skills/reconcile-template-tree/SKILL.md`; where they disagree with a passage here, they win.
- Each section says what is stale today.

## From template-svelte (`main` a3db2dd, `AGENTS.md:27-29`, inherited by every node)

Stale: "This repo is the root" and "HERE" were false in every repo but template-svelte. What stands is the home rule, which the reconcile skill states (section 3), and one sentence of it in the node's new "Code inherited from the template".

```markdown
## For descendants of this template

This repo is the root of a template tree; other repos derive from it through a `stem` git remote and inherit `web/src/lib/core` wholesale, in several cases byte-identical. A change that is meaningful for a sibling belongs HERE rather than in the descendant that discovered it, or every sibling silently misses it. The two boundary tests above are stated at this level for the same reason: a rule inherited by every descendant is worth more than the same rule re-derived in each of them.
```

jolly-roger's line had fixed the level for its own line of descent (`main` 82714cd3, `AGENTS.md:39`, inherited down to the games):

```markdown
- The two boundary tests and this section are INHERITED from `template-svelte`, the root of this template tree, where they are also enforced. A change to either that is meaningful for a sibling belongs there rather than here, or every sibling silently misses it.
```

palestine corrected the same sentence for itself (`main` e74aff0, `AGENTS.md:35`):

```markdown
The section "For descendants of this template" above is inherited: in this repo, "HERE" means arts, or the template above it.
```

## From template-commit-reveal (`main` 2b4ab48f, inherited by reveal-or-die, bomber-world and stratagems)

### "The words" (`AGENTS.md:46-141`)

The node keeps the rules (the glossary, `cycle` and `submission`, the hash chain, the two files that keep an old word, ADR numbers). What left is the history of the rename and its lessons. Stale: "the other games still say `epoch`" (measured 2026-12-06: no game does; reveal-or-die, bomber-world, stratagems and infinite-gambit say `cycle`, and what is left are comments recording old names such as `lastEpoch`), and so the "schedule" reading of an `epoch` or of a game not yet on the commit-reveal base (every game's contracts import it; reveal-or-die's turn is a chain one link long). Standing, for whoever sweeps or cascades: a citation of a descendant's symbol follows the descendant, not the glossary; a file identical to the stem's does not get a local comment; "nothing is deployed yet" is a claim to check.

```markdown
## The words

**`CONTEXT.md` at the root is the glossary, and it is opinionated on purpose.**
It says what a cycle is, what a submission is, and which words the framework
deliberately does NOT take so that your game can have them: `round` and `turn`
are yours, and the framework never uses either. Read it before naming anything
new, and extend it when your game settles a word of its own.

**The template says `cycle`, and so do reveal-or-die and bomber-world; the
other games still say `epoch`.** That split is deliberate and it is how you
should read a grep.

In the template (`template-commit-reveal`) the rename has landed: `cycle` is the
interval, `cycleNumber` is its index, one player's pass through a cycle is a
`submission`, and apart from the one exception below `epoch` appears nowhere in
`web/src` or `contracts/src`. If you find another one there, it is drift and it
is worth fixing.

In a GAME repo built from this template, `epoch` is expected and means the game
has not been ported yet. A game's contracts are its own (what it keeps from the
template is the commit-reveal base, `contracts/src/commit-reveal/`, and only once
it builds on it), so each game is ported one at a time; a descendant full of `epoch` is a schedule,
not a stale glossary. reveal-or-die was ported on 2026-09-26, taking the
template's names wherever the concept is the same (`getCycleNumber`,
`_cycleNumber`, `InvalidCycle`, `lastCycleNumber`), and bomber-world follows it
by cascade. What a game must not do is use `cycle` for something that
is not the framework's interval.

**AND THE SAME READING APPLIES TO A MECHANISM, NOT ONLY TO A WORD.** `CONTEXT.md`
says a **commitment** is the head of a hash chain, each link holding one **chunk**
and the hash of the next, because a turn may be bigger than a transaction and the
framework owns that, in its contracts too since 2026-10-25: the commit-reveal
base (`contracts/src/commit-reveal/`) is the chain, the bond and both
settlements, and a game keeps it. A descendant's contracts may not be built on it
yet: its `reveal` takes one array and resolves all of it, and there is no
`furtherActions` anywhere, while the base arrives beside them and compiles
unused. That is the same schedule as `epoch`, for the same reason, and it is
visible in the same way - grep the contracts, not the glossary. Nothing breaks
while the two disagree, because the client half is a SEAM: `reveal` on the
adapter is one call that may be several transactions, and an adapter that needs
only one never reports progress. What a game must not do is chain the
commitment in its contracts and leave its client sending the whole turn, which
fails only in the reveal phase and costs the stake.

Two files keep an old word on purpose, and they are different cases. One keeps
`epoch`; the other keeps `round`, which is the other word this rename
moved (the shared interval became `cycle`, one player's pass became a
`submission`, and `round` and `turn` went back to being a game's own words).

**There used to be a third**, and what happened to it is worth a sentence,
because the reasoning was wrong rather than merely spent.
`web/src/lib/placement/storage.ts` kept an `epoch` field under
`__placement_round__` on the grounds that a serialised shape is a compatibility
surface with a stake behind it. The hazard is real (see the storage rule below)
and there was nothing for it to act on: template-commit-reveal had no committed
deployment records when this rename landed, so nothing was deployed and no
record could be in flight, and a game built FROM this template starts at its own
first deploy and cannot hold a record written by a previous build of the
template. The key and the field were renamed outright. **The general lesson is
that "nothing is deployed yet" is a claim you can CHECK, in one command, per
repo** - check it before building compatibility for it.

`web/src/lib/core/transaction/in-flight.ts` says `ms since epoch`, and that is
the UNIX epoch - a wall-clock origin, not this project's interval, so it was
never the word being renamed. It is also jolly-roger's file and byte-identical
to the stem's, which is the second reason to leave it: editing `lib/core` to
satisfy a grep buys a conflict in every future merge. A sweep that rewrites it
to `cycle` has made the comment false; that happened once already.

**There used to be one more, and it is the lesson about citations.**
`contracts/src/game/internal/UsingGameInternal.sol` cited bomber-world's cycle
function as the precedent for its identity seam. That is a DESCENDANT'S symbol,
so the citation is only correct while it spells the name that repo actually
uses. It said `_epoch()` until 2026-09-26, and a sweep once rewrote it to
`_cycleNumber()` early, naming a function that then existed in no repo. It said
`_cycleNumber()` from the day bomber-world was ported: the citation followed the
descendant, not the glossary. It left with the seam on 2026-10-25, when
`_playerOf` moved into the commit-reveal base, which every game keeps and which
therefore names no game.

`web/test/svelte-conventions-boundary.test.ts` cites `game/core/round.ts` and
`RoundState` as a DESCENDANT'S file that failed a rune check. Same shape as the
bomber-world citation above: it is a record of what that repo called it at the
time, so the citation is only correct while it spells that name. It is also
byte-identical to jolly-roger's, and it is INHERITED from `template-svelte`
where the same rule is enforced - so it is catalogued here rather than annotated
at the line, because a comment in the file would diverge something every sibling
shares in order to record something only this repo knows. If it ever needs
saying in the code, it gets said upstream and comes back down.

That is also the general answer for this whole list: **a file identical to the
stem's does not get a local comment explaining why it is identical.** Write it
here, where a sweeper is told to look and where it cascades to the games.

The reasoning, the rejected alternatives and the migration order are in ADR-0001
(template-commit-reveal `work`).
```

### "Where the plan and the handoff live: the `work` branch" (`AGENTS.md:199-215`)

Stale throughout: since TR2 only jolly-roger has a `work` branch (the other templates' are under `repos/<repo>/` here, see `repos/README.md`), `games-on-this-foundation.md` is `repos/template-commit-reveal/work/specs/proposed/games-on-this-foundation.md`, and worktrees go under `~/dev/worktrees/<repo>/<branch>`, never beside a repo. The paragraph on ADR numbers stands and is kept in the node, shortened.

````markdown
## Where the plan and the handoff live: the `work` branch

**They are not in this working tree, so `ls` and `find` will not show them.** Every repo in this tree keeps its maintainer material on an orphan branch called `work`, which has no merge base with anything and therefore never cascades into a descendant. Nothing checks it out. Start by asking what this repo's branch holds, rather than assuming a path:

```bash
git ls-tree -r --name-only work        # what THIS repo keeps there
git show work:<path>                   # read one
git worktree add ../<repo>-work work   # or check it out beside the repo
```

**The plan for the whole template tree lives on `template-commit-reveal`'s `work` branch**, at `work/specs/proposed/games-on-this-foundation.md`. It is the source of truth for intent: the phase order, the decisions with their reasoning, the measured baselines for the template and its descendants, and what each phase deliberately does NOT do. A game built from this template does not carry a copy, by design, so read it there. Alongside it are `HANDOFF.md` (repo state and environment gotchas) and `work/tasks/` (staged work items).

If reality contradicts the plan, change the document in the same commit as the code that proved it wrong, and say which claim was wrong.

The README's ADR section points at `work:docs/adr/`. That is **jolly-roger's** branch layout, and a repo further down this tree may hold nothing at that path; the listing command above is the reliable route. template-commit-reveal's README is byte-identical to jolly-roger's and is deliberately left that way; a game's README is its own, and says nothing about this.

**AN ADR NUMBER IS ONLY MEANINGFUL WITH A REPO ATTACHED, now that template-commit-reveal has ADRs of its own.** Every bare citation in the code (`ADR-0002`, `ADR-0004`) means **jolly-roger's**, which holds 0001 to 0008 and will keep adding to them; template-commit-reveal's own sequence starts again at 0001 and is unrelated. Read a bare number as jolly-roger's, and write new citations as "ADR-0001 (template-commit-reveal `work`)". The existing bare ones are left alone deliberately: most are in files byte-identical to the stem's, where editing them would be the divergence-by-copy this tree keeps paying for.
````

### "Before you commit a cascade, in this repo or in a descendant" (`AGENTS.md:217-225`)

The node keeps the instruction (run `node scripts/check-dangling-imports.mjs` after taking an update). What left is why it was written, twice measured, and the note on naming both repos in inherited text. The last paragraph's first fact is one host's (where `pnpm` lives); its second (the generated `web/src/lib/deployments.ts`) is now in jolly-roger's AGENTS.md, where the script that writes it lives. "The handoff" is `repos/template-commit-reveal/HANDOFF.md`. TR7 moves the check into `offshoot`.

```markdown
## Before you commit a cascade, in this repo or in a descendant

**Run `node scripts/check-dangling-imports.mjs`.** It takes about a second, needs no install and no `svelte-kit sync`, and it is the one check that fires at the moment the mistake is made rather than one step after it. `scripts/apply-omissions.sh` already runs it for you, so this only needs remembering when the merge had no modify/delete conflict to resolve.

**The reason is measured, twice, and both times in a descendant.** Two cascades out of `template-commit-reveal` have broken `reveal-or-die`, and both were broken by a hunk that merged CLEANLY and reported no conflict at all: in 2026-09-09 the template deleted `game/render/pixi/PixiCanvas.svelte` and reveal-or-die's own `world/render/index.ts` went on importing it; in 2026-09-23 five files arrived there as clean ADDS carrying nine imports of `#lib/placement`, which is the TEMPLATE's game and a directory reveal-or-die had deleted long ago (its own game is `#lib/world`). Four routine-looking conflicts invite resolve-and-move-on, and `--verify` catches both one step late. **The check lives at the template rather than only in the repo that got burnt, because the defect is the tree's**: every game deletes the template's game and writes its own, so every one of them is one clean hunk away from the same failure, and a check only the burnt repo carries is a check the next repo has to get burnt to acquire. `scripts/dangling-imports.mjs` holds the reasoning and why it is repo-local rather than in `offshoot-fanout`, where it belongs.

NAMING BOTH REPOS IS DELIBERATE, because this paragraph is inherited: written as "this repo" it is true at whichever level it was written and false one level down, which is the same defect as a game directory arriving in the wrong repo. The third cascade proved the point twice over - it carried this section into reveal-or-die reading as though `#lib/placement` were that repo's game, and the check it carried alongside caught an import the same merge had stranded.

Two environment facts worth having before the first command, because both have cost real time: **check how `pnpm` is reached before assuming** (`pnpm --version`; on some hosts here it is not on PATH and lives at `~/.volta/bin/pnpm`, on others it is on PATH and volta is not installed at all - an absolute path written down as a project fact has already cost a session its first command), and **`web/src/lib/deployments.ts` is generated and gitignored**, so a `check` failure inside `#lib/core` that the stem does not have means regenerate it before touching anything shared. The rest are in the handoff.
```

infinite-gambit carried the host fact in its own words (`main` 46a450e1, `AGENTS.md:11`):

```markdown
**Check how `pnpm` is reached before assuming** (`pnpm --version`; on some hosts it is not on PATH and lives at `~/.volta/bin/pnpm`, on others it is on PATH and volta is not installed at all).
```

## From stratagems (`main` 0b331d88, `AGENTS.md:11-25`, its own section)

stratagems kept the template's text byte-identical and corrected it in a section of its own. The section stays as "In stratagems", with stratagems' own facts. What left: its framing as corrections, the `work` branch bullet (stale since TR2; stratagems' plans are in its `work/plans/`), the `cycle` bullet (the text it corrected is gone) and the divergence etiquette (the policy's "Cascade rules" say it for every node). The last bullet below is CUT where the node keeps the rest as a bullet of its own ("stratagems is on the e2e script's interface ..."). One clause more left without a quote: the checks bullet opened "**The node's verify** (...the contracts type-check since step K4c) is the tree's", and now opens "**Checks.** The quick one is ...".

```markdown
## In stratagems, read the rest of this file with these corrections

Everything below this section arrived from `template-commit-reveal` when stratagems joined the template tree (2026-10-24, the merge 32635ebf), and it is kept byte-identical to the stem's on purpose, so every future cascade merges it cleanly. Where it is false for stratagems, the correction is HERE rather than at the paragraph, because each in-place edit is a conflict on every cascade. stratagems is a node of the tree under `template-commit-reveal@with/fuzd-pixi-indexer` since step X1 (2026-10-31; `with/fuzd` from step 8, `main` before; its `offshoot` branch holds the config). Its pre-template app was ported onto the framework, and the port has been on `main` since 2026-11-05 (the integration branch `join-template-commit-reveal` is history; the app as it was before the port is the tag `alpha1-final`); what is left of it (the LAN package, the live deployment) goes step by step by `work/plans/join-template-commit-reveal.md`, each step branching from `main` and landing on it. So where the sections below say `main` for the stem, read `with/fuzd-pixi-indexer`: `main` plus the `fuzd` layer (`#lib/fuzd`, `helper-services/fuzd`, the fuzd e2e stages), the pixi host and the indexer host.

- **The plan is in the working tree, not on a `work` branch.** "Where the plan and the handoff live" below says every repo in this tree keeps its maintainer material on an orphan `work` branch. stratagems has no such branch: its plans are under `work/` in this tree (`work/plans/join-template-commit-reveal.md` is the port). The tree-wide plan it points at, on template-commit-reveal's `work` branch, is still the authority on the framework's seams.
- **stratagems says `cycle` everywhere.** The contracts were rebuilt on the commit-reveal base in step 10b (2026-10-25) and renamed with it, `common/` and the indexer followed in the same step (`grep -rni epoch contracts/src contracts/test common/src indexer/src` finds one comment, which names alpha1), and the web is the composition on the template's clock since step 6b, its legacy `epoch` files gone with step 6c. "The words" below reads an `epoch` as a game not yet ported: here one would be drift.
- **A shared file stratagems modifies is listed in `.offshoot-divergences`, with its reason** (since step C2, 2026-11-15), and `web/test/offshoot-divergences.test.ts` fails on one that differs from the stem unlisted, or one listed that no longer differs. So when a cascade conflicts on a file, the list says whether stratagems means to differ there; a file not on it takes the stem's. After a cascade merge, `node scripts/check-stem-drift.mjs stem/with/fuzd-pixi-indexer` (run by `scripts/apply-omissions.sh` during a merge) refuses a file left at an older version of the stem's.
```
