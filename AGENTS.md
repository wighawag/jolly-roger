# setup

`pnpm i`

# frontend

in ./web
for typescript checks: `pnpm check`
for tests: `pnpm test`

## Svelte conventions

- **`.svelte` files must be logic-less or logic-minimal.** They should only render UI and wire props/stores together. Small presentational conveniences are fine (a display formatter, a class toggle, a UI-only animation, local open/closed modal state). Anything else, business/domain logic, async calls, data fetching/derivation, non-trivial computation, filtering/sorting/aggregating domain data, network error handling, belongs in a plain `.ts` module (a helper, a store, or a service) that the component imports.

- **Never create `.svelte.ts` files.** Do not use Svelte runes (`$state`, `$derived`, `$effect`, ...) outside of `.svelte` components. Put reusable logic in plain `.ts` files and expose reactivity with Svelte stores (`writable`/`readable`/`derived` from `svelte/store`). Components consume those stores with the `$store` syntax and own any `$effect`/lifecycle wiring themselves.

- Logic lives in `.ts`, reactivity crosses the boundary as stores. Prefer factory functions that return `{subscribe, ...actions}`.

The second of these (no `.svelte.ts` file, no rune outside a `.svelte` component) is checked by `web/test/svelte-conventions-boundary.test.ts`. The first is deliberately left to review: it is about the KIND of code, not its size, and every mechanical proxy for it fires on the wrong things.

## The framework boundary

- **Only `web/src/lib/kit` may import `$app/*`.** Everything under `web/src/lib/core` takes what it needs from the framework as a parameter (`PathResolver`, `ServiceWorkerEnvironment`), and `web/src/routes/**` and the worker's entry `web/src/service-worker/index.ts` are exempt because they are the framework's own surface (SvelteKit designates the worker's entry and hands it its manifest there). The public environment comes through one module, `web/src/lib/kit/env.ts` (the only importer of `$app/env/public`), which nothing under `core/` imports. `web/test/framework-boundary.test.ts` enforces this, and `web/src/lib/kit/README.md` explains the scope, including what the rule deliberately does not cover.

- **`web/src/lib/index.ts` is where the app is composed**, which is why it may import `./kit/*` (the framework's adapters and the public environment). Anything that composes THIS app belongs there rather than in `core/`.

## Code inherited from the template

`template-svelte` is the root of a tree of templates, and a project made from any of them inherits `web/src/lib/core`, `web/src/lib/kit` and the two boundary tests above, in most cases byte-identical. Do not edit them for one project's convenience: every local edit is a conflict in each later update. A change that any project made from the same template would want belongs in that template (the highest one where it still makes sense), and comes back to the project as an update (`TEMPLATE-TREE.md` says how a project takes one).
