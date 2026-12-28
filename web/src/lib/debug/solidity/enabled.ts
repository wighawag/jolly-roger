/**
 * The Solidity debugger, when this build has it: the dev server alone.
 *
 * It shows the whole source of the contracts, so what a build publishes holds no trace of
 * it: no page, no WebAssembly, no source (`test/lib/debug/solidity-debugger-build.test.ts`
 * builds and looks). An app that wants it for its users too writes `true` for the
 * condition below.
 *
 * `import.meta.hot` beside `DEV`, since DEV is true in a BUILD made with
 * `NODE_ENV=development`, which a shell or a CI image can set without anybody meaning to.
 *
 * And the condition is ON THE IMPORT, and has to stay there: a bundler drops an import
 * only where it reads the condition itself. Behind a constant of another module it kept
 * the page and the WebAssembly in the production build.
 */
export const loadDebugger =
	import.meta.env.DEV && import.meta.hot ? () => import('./open') : undefined;

export const ENABLED = loadDebugger !== undefined;
