/**
 * The Solidity debugger, when this build has it: development only.
 *
 * It shows the whole source of the contracts, so a production build holds no trace of
 * it: no page, no WebAssembly, no source (`test/lib/debug/solidity-debugger-build.test.ts`
 * builds one and looks). An app that wants it for its users too writes `true` for
 * `import.meta.env.DEV` here.
 *
 * The condition is ON THE IMPORT, and has to stay there: a bundler drops an import only
 * where it reads the condition itself. Behind a constant of another module it kept the
 * page and the WebAssembly in the production build.
 */
export const loadDebugger = import.meta.env.DEV
	? () => import('./open')
	: undefined;

export const ENABLED = loadDebugger !== undefined;
