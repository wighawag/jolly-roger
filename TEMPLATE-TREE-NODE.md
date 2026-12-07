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
pnpm exec offshoot tree fetch-stems
pnpm verify
```

`pnpm verify` runs `web/test/offshoot-tree.test.ts`, which runs each check of `offshoot tree` (below): they compare this node with its stem, and fail when they cannot see it rather than pass without looking. A clone has the repository's own branches only, so `offshoot tree fetch-stems` fetches what the comparison needs: every branch of `origin`, and the stem's branch as `stem/<branch>`, from the `stem` remote when the clone has one, else from the address in `fanout.config.json`. Once is enough, until the next update. At template-svelte, which has no stem, there is nothing to fetch and nothing to compare.

## Taking an update from the stem

Start from a clean working tree.

```bash
git show origin/offshoot:fanout.config.json   # the stem, and which branch of it this node grows from
pnpm exec offshoot tree fetch-stems           # fetches that branch as stem/<branch>
git merge stem/<branch>                       # stem/main, unless the node has a stemBranch
```

A node whose stem is a branch of the same repository merges that branch instead (`git merge origin/main`). To merge from somewhere other than the address in the config (a fork, a local clone of the template), add it as the remote first: `git remote add stem <url>`.

When the merge stops on conflicts:

- **A file this node omits** ("deleted by us", and the path is in `.offshoot-omissions`): it stays deleted. `pnpm exec offshoot tree apply-omissions` drops every listed path again.
- **A file this node diverges on** (it is in `.offshoot-divergences`): both sides changed it on purpose. Merge them by hand, keeping what the entry's reason says this node needs.
- **The two lists themselves** (`.offshoot-omissions`, `.offshoot-divergences`): they are this node's own, and never taken from the stem. When the stem is another repository, keep this node's side, always: the stem's entries describe the stem. When it is a branch of the same repository, this node inherits the stem's entries by merge, above its own: take the stem's changes to them, and keep this node's own entries as they were.
- **`pnpm-lock.yaml`**: never by hand. Keep this node's (`git checkout --ours pnpm-lock.yaml`); `pnpm install` rewrites it below.
- **Any other file**: take the stem's side. The node had no recorded reason to differ.

Then, before committing the merge:

```bash
git add <each file you resolved>             # the checks skip a file still marked as in conflict
pnpm exec offshoot tree apply-omissions      # drops the omitted paths, then runs the checks against the stem being merged
pnpm install
git add pnpm-lock.yaml
pnpm verify
git commit
```

`apply-omissions` runs the checks on the files as they stand, so it also catches what merged cleanly but is wrong: an import of a file this node deleted, or a file left at the stem's old version.

A merge with no conflict is committed by git at once: run `pnpm install` and `pnpm verify` on the result all the same, since a clean merge proves nothing about the code, and commit `pnpm-lock.yaml` if the install changed it.

## What the checks say

`offshoot tree check` runs them all, `offshoot tree check <name>` one; the `tree` section of `offshoot.config.json` names them, the same at every node. Each says what it compared. omissions, divergences and drift exit 2, a skip, when there is nothing to compare (at the root, which has no stem; divergences also at a node whose list is still its stem's); imports reads only this node, and always runs.

- **omissions**, a listed path that exists: a merge brought back a file this node omits. Delete it again (`offshoot tree apply-omissions`), or keep it and drop the line. **An absent file nobody listed**: this node deleted a file of its stem without saying why. List it with its reason, or restore it.
- **divergences**, a modified file with no entry: this node changed a file of its stem without saying why. Either take the stem's version back, or add the file to `.offshoot-divergences` with its reason, in the same commit as the change. When any project of the template would want the change, it belongs in the template instead. **An entry whose file does not differ**: the reason outlived the difference. Remove the line.
- **drift**, a file left at the stem's old version: a conflict was resolved by keeping this node's side of a file it never changed. Take the stem's.
- **imports**, an import of a path that does not exist: after a merge, either the merge deleted a file this node still imports, or a file arrived importing something this node deleted. Neither shows as a conflict.

A node's CI, where it has one (`.github/workflows/test.yml` from this template), and the `verify` of its `fanout.config.json` also run [templint](https://github.com/wighawag/templint), which checks the dev stack's conventions; it is the maintainer's tool, never a dependency of a node, and `npx -y templint@0.1` runs it in a checkout:

- **panes**, a pane, or a script a pane reaches, that leaves a pnpm running, or a `grun <script>` that names no script: run it through `grun` as the other panes do (a root script that delegates to a package writes `grun --filter ./<package> <script>`).
- **ports**, where `dev/ports.env` exists: a port the repository uses that `dev/ports.env` does not declare, an inline default, or a fixed port: declare it there and write `${PORT_X}` in a `.env`, `@@PORT_X` in a script, or mark a deliberate one with a `dev-ports: fixed <reason>` comment.

templint's README states each rule and why.

offshoot's README, "Template trees" (<https://github.com/wighawag/offshoot#template-trees-offshoot-tree>), says what each compares and against which commit; the header of each list file says what belongs in it.
