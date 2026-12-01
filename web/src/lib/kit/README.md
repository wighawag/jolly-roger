# `#lib/kit`: the only place that names SvelteKit

Every import of `$app/*` in this template lives in this directory. Nothing under `src/lib/core` may import it, and `test/framework-boundary.test.ts` fails the build if that stops being true.

This is not portability theatre. The rule pays for itself immediately, in two ways that have nothing to do with ever leaving SvelteKit. A module that takes "where am I deployed" as a parameter can be unit-tested without a framework runtime, and a reader who wants to know what this app assumes about its host has one directory to read instead of a tree to audit.

## What lives here

- `paths.ts`: where the app is deployed. `resolve()` from `$app/paths` bound as a `PathResolver`, plus the pre-bound `url()` and `createRouteHandler()` the app uses. Everything else takes the resolver as a parameter.
- `notification-navigation.ts`: following a URL from a push notification with `goto`, so a running app moves to that page without being reloaded (QA F19), and as a document when the router rejects it.
- `env.ts`: the public environment variables, `$app/env/public` re-exported. It is the ONE module that imports `$app/env/public` (the boundary test holds it): app modules outside `core/` and routes import it, and `core/` never does, taking a value as a parameter instead. Each variable is declared in a `*.env.ts` fragment beside the module that reads it, and `src/env.ts` gathers them for SvelteKit, so a descendant adding a variable adds a file.
- `environment.ts`: the build's version, from `$app/env`.

## How the seam works

`core/` declares what it needs as a type and receives it as a value:

```ts
// core/utils/web/path.ts
export type PathResolver = (path: string) => string;

// core/service-worker/index.ts
export type ServiceWorkerEnvironment = {
	resolvePath: PathResolver;
	navigateTo: (url: string) => void;
};
```

`src/lib/index.ts`, which is where this app is composed, is the one place that hands the two together. Adding a new framework dependency means adding a binding here and a parameter there, which is deliberately slightly annoying: the friction is the point, because it makes the coupling a decision rather than an import.

## What this rule does NOT cover

Be precise about the scope, because a rule that is believed to cover more than it does is worse than one that covers nothing.

- **`src/env.ts`** is where SvelteKit 3 reads the declared environment variables from. It is configuration, as `kit.config.ts` is, and holds no logic: it gathers the `*.env.ts` fragments.
- **`src/routes/**`** is the framework's own surface. Route files are how SvelteKit is addressed at all, and abstracting them would mean reinventing the router.
- **`kit.config.ts`** (SvelteKit's options, handed to its Vite plugin) is not coupling but the deployment decision itself (static output, SPA fallback, relative paths for IPFS). There is nothing to abstract, only something to document, which its comments already do.
- **`import.meta.env`** is Vite's, not SvelteKit's, and survives a move to any other Vite-based tool. `core/service-worker/index.ts` uses it for `DEV`, which is why that file reads dev mode from the bundler rather than taking it as another injected parameter.
- **`src/service-worker/index.ts`** is the framework's own surface, as routes are: a SvelteKit-designated entry file, named by the framework and compiled specially, and the only place SvelteKit hands the worker its version and its manifest (`$app/env`, `$app/manifest`, `$app/paths`). It is the worker, not the app, and `test/framework-boundary.test.ts` exempts it by name. The rest of the worker (`push.ts`, `precache.ts`, `fetch-and-update-cache.ts`) imports nothing of the framework.
