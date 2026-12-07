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

## Ethereum

- **Onchain logic is logic.** Blockchain calls, transaction building and balance checks are among what "Svelte conventions" above keeps out of `.svelte` files: they live in plain `.ts` modules and reach components as stores (see the existing stores under `web/src/lib/**` and `web/src/routes/**/lib/stores/`).
- **`web/src/lib/deployments.ts` is generated and gitignored.** The root `prepare` script writes it on `pnpm i` when it is missing (`scripts/ensure-deployments.mjs` says from what). A `check` or test failure that names it means it is missing: run `pnpm i` again before suspecting shared code.

## Contracts

- **Deploy every contract with `deterministic: true`, and give every other transaction of a deploy script a `guard`** (`execute(..., {guard: {kind: 'call', functionName, args, equals}})`). Addresses then depend only on the init code, and a redeploy repeats no setup call; a LAN package (ethereum-lan-node's `lib.mkRockethGame`, for a game that adds its flake, see "Deterministic deployments" in README.md) relies on both to replay the deploy on a box, and refuses the build otherwise. Under CREATE2 a constructor's `msg.sender` is the factory, so never use it as the deployer. Keep the two hooks that build needs, inert without it: `path: process.env.SOLC_PATH` in `contracts/hardhat.config.ts`, and `withGuardRecording` in `contracts/rocketh/deploy.ts`.
