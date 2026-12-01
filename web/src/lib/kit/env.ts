export * from '$app/env/public';

/**
 * The app's public environment variables (`PUBLIC_*`), re-exported so the
 * rest of the app reads them without naming the framework.
 *
 * THE ONE MODULE THAT IMPORTS `$app/env/public` (`test/framework-boundary.test.ts`
 * holds it). App modules outside `core/` and routes import this one; `core/`
 * never does: a building block takes the value it needs as a parameter, from
 * whoever composes it.
 *
 * The variables are declared in `*.env.ts` fragments, gathered by `src/env.ts`.
 * A re-export rather than a wrapper, as `./environment.ts` is.
 */
