/**
 * The Solidity debugger, when this build has it: the dev server always, and a build made
 * with `SOLIDITY_DEBUGGER=true` (`vite.solidity-debugger.ts`).
 *
 * It shows the whole source of the contracts, so what any other build publishes holds no
 * trace of it: no page, no WebAssembly, no source
 * (`test/lib/debug/solidity-debugger-build.test.ts` builds and looks).
 *
 * `import.meta.hot` beside `DEV`, since DEV is true in a BUILD made with
 * `NODE_ENV=development`, which a shell or a CI image can set without anybody meaning to.
 *
 * And the condition is ON THE IMPORT, and has to stay there: a bundler drops an import
 * only where it reads the condition itself. Behind a constant of another module it kept
 * the page and the WebAssembly in the production build.
 */
export const loadDebugger =
	import.meta.env.SOLIDITY_DEBUGGER || (import.meta.env.DEV && import.meta.hot)
		? () => import('./open')
		: undefined;

export const ENABLED = loadDebugger !== undefined;

/** The dev server, whose contracts may be ahead of the ones that are deployed. */
export const IS_DEV_SERVER = import.meta.env.DEV && !!import.meta.hot;
