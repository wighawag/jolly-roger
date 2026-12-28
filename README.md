# template-svelte

A [SvelteKit](https://svelte.dev/docs/kit) template for a static site that installs as an app: prerendered with `adapter-static`, a service worker of its own (offline cache, an update notice, push notifications), and relative paths throughout, so the same build runs at a domain's root, under any path, or behind an IPFS gateway. Plain scoped CSS, no UI kit.

It is the root of a tree of templates: the others add Tailwind, a blog, a UI kit, docs and an onchain layer on top of it. [`TEMPLATE-TREE.md`](TEMPLATE-TREE.md) lists them, says what a project inherits from them, and how it takes their later improvements.

## Start a project from it

```bash
npm create offshoot@latest wighawag/template-svelte <your-app>
```

That gives you a repository of your own, with the template's name replaced by yours. `npx offshoot update` merges the template's later changes into it (see [`TEMPLATE-TREE.md`](TEMPLATE-TREE.md)).

## Prerequisites

- [Node.js](https://nodejs.org/) 24 or later.
- [pnpm](https://pnpm.io/) 11. The exact version is `packageManager` in `package.json`; `corepack enable` (corepack ships with Node 24) makes `pnpm` that version in this folder.
- Optional: [Zellij](https://zellij.dev/), for `pnpm start`.

## Run it

```bash
pnpm i
pnpm start          # with Zellij: the dev server and the type checker, each in a pane
pnpm start:pnpm     # without Zellij: the dev server only
```

The app is at <http://localhost:5173> (vite prints the address, and takes the next free port when that one is busy). `pnpm stop` closes the Zellij session; `pnpm web:dev` and `pnpm web:check:watch` are the two panes, to run by hand. A pane runs its script with `grun` ([ghostrun](https://github.com/wighawag/ghostrun), a devDependency) rather than `pnpm`, so no pnpm process stays alive behind it; run a pane you add to `zellij.kdl` through `grun` too.

## Check it

```bash
pnpm verify         # type check, unit tests, production build: what a green tree means
pnpm format:check   # prettier; `pnpm format` rewrites
```

`.github/workflows/test.yml` runs both on every push and pull request. The end-to-end tests build the site, then drive it in a browser on three kinds of host (a plain static host, a service worker gateway, an IPFS path gateway): `pnpm --filter ./web test:e2e`, after `pnpm --filter ./web exec playwright install chromium` once.

In a clone of a repository that descends from this template, `pnpm verify` also compares the repository with the template it grows from, and fails until that template has been fetched once: `pnpm exec offshoot tree fetch-stems` (see [`TEMPLATE-TREE-NODE.md`](https://github.com/wighawag/template-svelte/blob/main/TEMPLATE-TREE-NODE.md)). A project made with `npm create offshoot` has no such comparison.

## Build and serve

```bash
pnpm build          # the static site, in web/build
pnpm serve          # serves web/build on port 8080 as an IPFS gateway would
```

## Package it as an app

```bash
pnpm build && pnpm app build android    # dist/<name>-<version>.apk, to install by hand
pnpm build && pnpm app build linux      # dist/<name>-linux-x64/
```

[pagurus](https://github.com/wighawag/pagurus) wraps the last build of the site in a native window, with the name, icon and colour of `web/src/web-config.json`. It needs [Flutter](https://docs.flutter.dev/get-started/install) (and the Android SDK for Android), or gets them by itself where there is `nix-shell`; `pnpm app doctor` says what is missing. The app has no service worker, install prompt or update notice, and the site's code has nothing to do for that.

Before you release one, choose its id for good: `"appId": "com.example.game"`, with a domain of yours, in `web/src/web-config.json`. Android knows an app by it, so under another one your users would get a second app, without their data.

## Where things are

| Path | What it is |
| --- | --- |
| `web/src/routes/` | the pages, which are SvelteKit's own surface |
| `web/src/lib/core/` | building blocks that do not know which app they are in: notifications, the service worker's registration, formatters |
| `web/src/lib/kit/` | the only place that imports `$app/*` (its [README](web/src/lib/kit/README.md) says why) |
| `web/src/lib/index.ts` | where this app is composed |
| `web/src/service-worker/` | the worker: the cache, updates, push |
| `web/src/web-config.json` | the site's name, description, URL, colours and icon, from which `pwag` generates the PWA icons and tags at install |
| `web/.env` | the public build variables, with their defaults; yours go in `web/.env.local` |
| `web/vite.plugins.ts`, `web/kit.config.ts` | where a project adds a Vite plugin or changes a SvelteKit option, instead of editing `web/vite.config.ts` |
| `zellij.kdl` | the layout `pnpm start` opens |

`AGENTS.md` states the code conventions (logic in `.ts` modules, components that only render, the framework boundary) and the tests that hold them.
