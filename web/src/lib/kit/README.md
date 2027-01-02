# The framework adapter layer

**This directory is the only place in `src/lib` that imports `$app/*`.**

ENFORCED by `test/framework-boundary.test.ts`, which fails on any `$app/*`
import under `src/lib` outside this directory. `src/routes/**` is exempt by
definition: routes are the framework's own surface, and another framework would
replace them wholesale. So is the worker's entry, `src/service-worker/index.ts`,
for the same reason (see below).

The test carries a `KNOWN_LEAKS` list, currently empty. If something genuinely
cannot move yet, add it there with the reason rather than deleting the check;
the test also fails when an entry becomes stale, so the list cannot quietly
outlive the debt.

Everything else in the app reaches navigation and routing through framework-free
interfaces (`NavigationService` in `#lib/core/navigation/index.js`, capabilities in
`#lib/core/capabilities/index.js`), so the parts that carry the app's actual behaviour
name no SvelteKit module for any of it. Swapping the framework then means
writing another adapter here, rather than auditing the tree for hidden coupling.

That rule is the enforceable version of "framework-agnostic": portability is
decided by what a module imports, not by where it sits, so the directory layout
elsewhere is free to be whatever reads best. See ADR-0004 (`work` branch,
`docs/adr/`).

## What this rule does NOT cover

Be precise about the scope, because the sentence above used to claim the whole
framework and only ever covered `$app/*`.

- **The public environment** comes through ONE module here, `env.ts`, the
  only importer of `$app/env/public` (the test holds it). App modules outside
  `core/` and routes import `env.ts`; `core/` never does, and takes a value as
  a parameter instead (`createENSService({nodeURL})`). ADR-0006 (`work`
  branch) still proposes the next step, a single constructed configuration
  object every module receives a slice of; `env.ts` is the module it would
  replace.
- **`%sveltekit.env.PUBLIC_*%` in `src/app.html`** is an HTML build-time
  substitution with no module to route through (`PUBLIC_ERUDA_PLUGINS` and
  `PUBLIC_LOAD_RECOVERY` use it). It stays framework-specific whatever else happens, and saying so here is
  cheaper than someone rediscovering it.
- **`import.meta.env`** is Vite's, not SvelteKit's, and survives a move to any
  other Vite-based tool. Ten files use it and none of them is coupling worth
  removing.
- **`src/routes/**`, `kit.config.ts` and `src/env.ts`** are the framework's own
  surface and the deployment decision itself (`src/env.ts` only gathers the
  `*.env.ts` fragments that declare each variable). None is debt.
- **`src/service-worker/index.ts`** is the framework's own surface, as routes
  are: a SvelteKit-designated entry file, and the only place SvelteKit hands
  the worker its version and its manifest (`$app/env`, `$app/manifest`,
  `$app/paths`). The test exempts it by name; the rest of the worker imports
  nothing of the framework.

## What lives here

- `navigation-driver.ts` / `KitNavigation.svelte`: SvelteKit's implementation of
  the navigation seam (shallow routing via `goto(url, {shallow: true, state})`,
  the location stream via `page` plus `popstate`/`hashchange`).
- `paths.ts`: where the app is deployed. `resolve()` from `$app/paths` bound as
  a `PathResolver`, plus the pre-bound `url()` and `createRouteHandler()` the
  app uses. Everything else takes the resolver as a parameter.
- `notification-navigation.ts`: following a URL from a push notification with
  `goto`, so a running app moves to that page without being reloaded (QA F19),
  and as a document when the router rejects it.
- `env.ts`: the public environment variables, `$app/env/public` re-exported.
  Each variable is declared in a `*.env.ts` fragment beside the module that
  reads it, and `src/env.ts` gathers them for SvelteKit, so a descendant adding
  a variable adds a file.
- `environment.ts`: the build's version, from `$app/env`.

## How the rest of the app gets these

Three ways, in order of preference: a **capability** when core components need
it ambiently (`useRoute`, `useDocumentLocation`), a **parameter** when one
caller can supply it (`PathResolver`, `ServiceWorkerEnvironment`), or a **prop**
when a component is rendered by the layout and the answer is the framework's
(`Navbar`'s `currentPath`, `NavigationProgress`'s `isNavigating`).

## What does not

Anything that is really app behaviour. If a module here starts making decisions
rather than translating them, the decision belongs on the other side of the
seam, where it can be tested without a framework.
