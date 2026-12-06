# template-svelte-shadcn

A SvelteKit template that adds the [shadcn-svelte](https://shadcn-svelte.com/) UI kit on top of `template-svelte-tailwind`.

## Where this sits

It grows from [template-svelte-tailwind](https://github.com/wighawag/template-svelte-tailwind), which grows from [template-svelte](https://github.com/wighawag/template-svelte), and templates of its own grow from it (jolly-roger, template-svelte-docs). [`TEMPLATE-TREE.md`](TEMPLATE-TREE.md) has the whole tree, what a project inherits from it, and how it takes the templates' later improvements.

Each tier owns one concern. The shared core services (`route()` and its `globalQueryParams`, the notifications service, the service worker) live upstream and are identical all the way down. What changes per tier is only how they are *presented*:

- `template-svelte` renders notifications with a scoped `<style>` block of plain CSS.
- `template-svelte-tailwind` renders the same thing with tailwind utility classes.
- `template-svelte-shadcn` renders it with shadcn `Card` and `Button`, via `NotificationCard`.

## What this tier adds

- `src/lib/shadcn/` the vendored shadcn-svelte kit (`ui/` components plus `utils.ts` exporting `cn`).
- `components.json` so the `shadcn-svelte` CLI can add further components into `#lib/shadcn`.
- The `#ui/*` subpath import in `web/package.json`, through which `core/` reaches the kit (see `src/lib/core/ui/README.md`).
- `src/lib/shadcn/ui/sheet/`, shadcn's sheet, portalled to the drawer layer like the drawer.
- `src/lib/core/utils/tailwind/index.ts` a second `cn` entry point, kept so downstream code that imports it kept working.
- The shadcn theme layer in `src/app.css`: the `dark` custom variant, the `:root` / `.dark` token sets, `@theme inline`, and the base layer.
- The shadcn presentation of the notification components, and of `VersionAndInstallNotfications`.

## Web configuration

This tier reads one more key from `web/src/web-config.json` (the file a project already owns for its name, icons and `themeColor`). The template's own file leaves it out, which means `"dark"`, so adding it is a project's own edit and never a line merged in from upstream:

| key     | values                          | default  | effect |
| ------- | ------------------------------- | -------- | ------ |
| `theme` | `"dark"`, `"light"`, `"system"` | `"dark"` | `dark`/`light` force that mode whatever the browser prefers; `system` follows `prefers-color-scheme` live. |

`routes/+layout.svelte` reads it (through `src/lib/theme.ts`, logic in `src/lib/core/theme`) to configure `<ModeWatcher>`, so choose your theme here and never in the layout. Any other value fails the build. `"dark"` matches `app.html`, which paints the page black before the app loads: a project choosing `"light"` or `"system"` should change those `app.html` classes too.

## Adding components

```bash
cd web
npx shadcn-svelte@latest add <component>
```

They land in `src/lib/shadcn/ui/` per the aliases in `components.json`, importing through `#lib` (shadcn-svelte 1.8 and later reads it from `web/package.json`'s `imports`; an older CLI does not). The CLI writes those specifiers in the `.js` form (`#lib/shadcn/utils.js`), as the rest of the tree does. It also raises the ranges of the dependencies it needs in `web/package.json` (`bits-ui`, `@lucide/svelte`): keep or revert them on purpose. A component that portals (its `*-content.svelte`) must send its portal to a declared overlay layer, as the dialog, drawer, popover, select and sheet do: `test/lib/core/ui/layers.test.ts` fails otherwise.

## Start a project from it

```bash
npm create offshoot@latest wighawag/template-svelte-shadcn <your-app>
```

`npx offshoot update` merges the template's later changes into the project (see [`TEMPLATE-TREE.md`](TEMPLATE-TREE.md)).

## Developing

Node.js 24 or later and pnpm 11 (the exact version is `packageManager` in `package.json`; `corepack enable` provides it). [Zellij](https://zellij.dev/) is optional.

```bash
pnpm i
pnpm start          # with Zellij: the dev server and the type checker, each in a pane
pnpm start:pnpm     # without Zellij: the dev server only
pnpm verify         # type check, unit tests, production build: what CI runs, with `pnpm format:check`
```

The app is at <http://localhost:5173> (vite prints the address, and takes the next free port when that one is busy).

In a fresh clone, run `pnpm exec offshoot tree fetch-stems` once before `pnpm verify`: one of its tests compares this repository with template-svelte-tailwind, and fails until it has been fetched (see [`TEMPLATE-TREE-NODE.md`](https://github.com/wighawag/template-svelte/blob/main/TEMPLATE-TREE-NODE.md), which also says how this repository takes an update from it). A project made with `npm create offshoot` has no such comparison.
