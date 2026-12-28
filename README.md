# template-svelte-tailwind

[template-svelte](https://github.com/wighawag/template-svelte) styled with [Tailwind CSS](https://tailwindcss.com/): the same static SvelteKit site that installs as an app (prerendered, its own service worker, relative paths so one build runs at a root, under any path or behind an IPFS gateway), with the plain scoped CSS replaced by Tailwind.

It is one of a tree of templates. [`TEMPLATE-TREE.md`](TEMPLATE-TREE.md) lists them, says what a project inherits from them, and how it takes their later improvements.

## What it adds to template-svelte

- Tailwind 4 through its Vite plugin (`web/vite.plugins.ts`), imported in `web/src/app.css` with the forms and typography plugins.
- `prettier-plugin-tailwindcss` (`web/.prettierrc`), which sorts the classes.
- The notification card (`web/src/lib/core/notifications/NotificationCard.svelte`) painted with utility classes.

Everything else is template-svelte's, byte for byte; `.offshoot-divergences` lists the files that differ, each with its reason.

## Start a project from it

```bash
npm create offshoot@latest wighawag/template-svelte-tailwind <your-app>
```

`npx offshoot update` merges the template's later changes into the project (see [`TEMPLATE-TREE.md`](TEMPLATE-TREE.md)).

## Run it

Node.js 24 or later and pnpm 11 (the exact version is `packageManager` in `package.json`; `corepack enable` provides it). [Zellij](https://zellij.dev/) is optional.

```bash
pnpm i
pnpm start          # with Zellij: the dev server and the type checker, each in a pane
pnpm start:pnpm     # without Zellij: the dev server only
```

The app is at <http://localhost:5173> (vite prints the address, and takes the next free port when that one is busy). `pnpm stop` closes the Zellij session.

## Check, build, serve

```bash
pnpm verify         # type check, unit tests, production build: what CI runs, with `pnpm format:check`
pnpm build          # the static site, in web/build
pnpm serve          # serves web/build on port 8080 as an IPFS gateway would
pnpm app build android   # after a build: the site as an Android app (or `linux`), see "The build as a native app" in TEMPLATE-TREE.md
```

In a fresh clone, run `pnpm exec offshoot tree fetch-stems` once before `pnpm verify`: one of its tests compares this repository with template-svelte, and fails until it has been fetched (see [`TEMPLATE-TREE-NODE.md`](https://github.com/wighawag/template-svelte/blob/main/TEMPLATE-TREE-NODE.md), which also says how this repository takes an update from template-svelte). A project made with `npm create offshoot` has no such comparison.

`AGENTS.md` states the code conventions and the tests that hold them.
