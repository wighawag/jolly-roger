/**
 * Whether a BUILD has the Solidity debugger, from `SOLIDITY_DEBUGGER` in the environment
 * (see `.env`). Written into the code by Vite, and not read as the public variables are:
 * a bundler drops the import of the debugger only where it reads the condition itself
 * (`src/lib/debug/solidity/enabled.ts`).
 */
export const solidityDebuggerDefine = (
	env: Record<string, string | undefined>,
) => ({
	'import.meta.env.SOLIDITY_DEBUGGER': JSON.stringify(
		env.SOLIDITY_DEBUGGER === 'true',
	),
});
