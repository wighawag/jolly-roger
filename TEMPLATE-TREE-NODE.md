# A node of the template tree

For a repository that shares git history with the template it grows from: the templates of [`TEMPLATE-TREE.md`](TEMPLATE-TREE.md) themselves, and the sites and games made by cloning one. A project made with `npm create offshoot` shares no history with its template and updates with `npx offshoot update` instead; nothing here applies to it.

## The words

- **Node**: a branch of a repository that takes part in the tree. Most repositories are one node, their `main`; a template with variants is one node per variant.
- **Stem**: the node a node grows from, and merges from. It is either a branch of another repository, which git reaches through a remote named `stem`, or another branch of the same repository (a variant over `main`). A branch that combines several variants has several stems.
- **`stemBranch`**: the branch of the parent repository a node grows from, when that is not its `main` (a game built on a variant of its template).
- **The `offshoot` branch**: a branch of the repository that holds one file, `fanout.config.json`, and shares no history with the others. The file names the repository's stem, its nodes with the stem of each, and `verify`, the command that says a node is sound. It is read in place and never merged or checked out: `git show origin/offshoot:fanout.config.json`.
- **Cascade**: a change made in a template reaching the nodes below it, one merge per node, from the top down.
- **Omission**: a file of the stem this node deliberately does not carry. `.offshoot-omissions` lists each with its reason.
- **Divergence**: a file of the stem this node carries modified, on purpose. `.offshoot-divergences` lists each with its reason. Every other file is either the stem's, byte for byte, or the node's own.
- **`core` and `kit`**: `web/src/lib/core` and `web/src/lib/kit`, the inherited code a node should diverge from least (see `TEMPLATE-TREE.md`, "What a project inherits").

## In a fresh clone

```bash
pnpm i
node scripts/fetch-stems.mjs
pnpm verify
```

`pnpm verify` runs `web/test/offshoot-divergences.test.ts`, which compares this node with its stem and fails when it cannot see it, rather than pass without looking. A clone has the repository's own branches only, so `scripts/fetch-stems.mjs` fetches what the comparison needs: every branch of `origin`, and the stem's branch as `stem/<branch>`, from the `stem` remote when the clone has one, else from the address in `fanout.config.json`. Once is enough, until the next update. At template-svelte, which has no stem, there is nothing to fetch and nothing to compare.

## Taking an update from the stem

Start from a clean working tree.

```bash
git show origin/offshoot:fanout.config.json   # the stem, and which branch of it this node grows from
node scripts/fetch-stems.mjs                  # fetches that branch as stem/<branch>
git merge stem/<branch>                       # stem/main, unless the node has a stemBranch
```

A node whose stem is a branch of the same repository merges that branch instead (`git merge origin/main`). To merge from somewhere other than the address in the config (a fork, a local clone of the template), add it as the remote first: `git remote add stem <url>`.

When the merge stops on conflicts:

- **A file this node omits** ("deleted by us", and the path is in `.offshoot-omissions`): it stays deleted. `bash scripts/apply-omissions.sh` drops every listed path again.
- **A file this node diverges on** (it is in `.offshoot-divergences`): both sides changed it on purpose. Merge them by hand, keeping what the entry's reason says this node needs.
- **The two lists themselves** (`.offshoot-omissions`, `.offshoot-divergences`): they are this node's own, and never taken from the stem. When the stem is another repository, keep this node's side, always: the stem's entries describe the stem. When it is a branch of the same repository, this node inherits the stem's entries by merge, above its own: take the stem's changes to them, and keep this node's own entries as they were.
- **`pnpm-lock.yaml`**: never by hand. Keep this node's (`git checkout --ours pnpm-lock.yaml`); `pnpm install` rewrites it below.
- **Any other file**: take the stem's side. The node had no recorded reason to differ.

Then, before committing the merge:

```bash
git add <each file you resolved>   # the checks skip a file still marked as in conflict
bash scripts/apply-omissions.sh    # drops the omitted paths, and checks both lists against the stem being merged
pnpm install
git add pnpm-lock.yaml
pnpm verify
git commit
```

A merge with no conflict is committed by git at once: run `pnpm install` and `pnpm verify` on the result all the same, since a clean merge proves nothing about the code, and commit `pnpm-lock.yaml` if the install changed it.

## What the checks say

- **A modified file with no entry** (`check-divergences.mjs`, and the test that runs it): this node changed a file of its stem without saying why. Either take the stem's version back, or add the file to `.offshoot-divergences` with its reason, in the same commit as the change. When any project of the template would want the change, it belongs in the template instead.
- **An entry whose file does not differ**: the reason outlived the difference. Remove the line.
- **A listed omission that exists** (`web/test/offshoot-omissions.test.ts`), or **an absent file nobody listed** (`check-omissions.mjs`, during a merge): the list and the tree disagree. Delete the file again, or list it, or keep it and drop the line.
- **A file left at the stem's old version** (`check-stem-drift.mjs`, during a merge): a conflict was resolved by keeping this node's side of a file it never changed. Take the stem's.

The header of each list file and of each script under `scripts/` says more, at the place it applies.
