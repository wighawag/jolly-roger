# Other templates' maintainer material

Since TR2 of `docs/plans/template-tree-review.md` (2026-12-06), jolly-roger `work` is the only `work` branch among the templates (decision 7 of `docs/analysis/template-tree-review-2026-12-06.md`). The templates that had one brought it here, history kept: each was merged in with a subtree-style merge, so `git log <tip>` (the table's) shows its commits, with paths relative to its folder (a path filter `-- repos/<repo>/` finds only the merge commit).

| Path | Was | Tip merged |
|---|---|---|
| `repos/template-commit-reveal/` | template-commit-reveal `origin/work` (122 files, 158 commits) | 904d4b43 |
| `repos/template-zk-game/` | template-zk-game `origin/work` (10 files, 9 commits) | 94f54a80 |
| `repos/reveal-or-die/` | reveal-or-die `origin/work` (17 files, 21 commits) | 2128b588 |

duel-in-the-dark is a leaf, so its four files went to its own `main` under `work/` instead (decision 7 lets a leaf keep `work/` on `main`).

## Reading a pointer into these folders

The text under each folder is a record and was not rewritten. Read its pointers this way:

- A path in it (`work/tasks/done/x.md`, `docs/adr/0004-...md`) is relative to its own folder: `repos/<repo>/work/tasks/done/x.md`.
- `<repo>@work:<path>`, `work:<path>` or "`<repo>` `origin/work`", wherever it appears (here, in a node's code or docs, in the analyses), means `repos/<repo>/<path>` on this branch.
- Each repo's ADR numbers are its own: template-commit-reveal's ADR-0004 is `repos/template-commit-reveal/docs/adr/0004-...`, not jolly-roger's `docs/adr/0004-...`.
- In a node's code and docs, since TR3: a bare "ADR-0004" or "ADR-0004 (`work` branch)" is jolly-roger's (`docs/adr/` here), and a descendant's own is cited with its name, "ADR-0001 (template-commit-reveal `work`)" or "template-zk-game's ADR-0003": `repos/<repo>/docs/adr/`. A bare "the `work` branch" beside a plan, a finding or a decision in a file that is a descendant's own (not inherited from jolly-roger) means that descendant's folder here when the path exists there, and otherwise this branch's root (template-commit-reveal's `commit-reveal/send.ts` cites `work/notes/findings/a-rejected-transaction-burns-a-nonce-on-edr.md`, which is jolly-roger's).
- A worktree recipe in these files (`git worktree add ../<repo>-work work`) is obsolete: the branch is gone, and worktrees go under `~/dev/worktrees/<repo>/<branch>`.

These folders are not a dorfl queue: the work contract (`work/protocol/`) governs `work/` at the root of this branch, not `repos/*/work/`.
