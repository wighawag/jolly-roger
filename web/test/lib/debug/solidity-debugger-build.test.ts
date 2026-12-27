import {fileURLToPath} from 'node:url';
import {afterEach, describe, expect, it} from 'vitest';
import {build} from 'vite';

/**
 * The debugger shows the source of the contracts, so what a production build publishes
 * must hold none of it. Read from what Vite builds, since whether an import is dropped
 * is the bundler's doing: a condition that was right for a reader left it in once.
 */
const ENTRY = fileURLToPath(
	new URL('../../../src/lib/debug/solidity/index.ts', import.meta.url),
);

const saved = process.env.NODE_ENV;
afterEach(() => {
	process.env.NODE_ENV = saved;
});

async function filesOf(mode: 'development' | 'production') {
	// Vite takes DEV from it, and vitest sets it to `test`
	process.env.NODE_ENV = mode;
	const built = await build({
		mode,
		configFile: false,
		logLevel: 'silent',
		build: {
			write: false,
			rollupOptions: {
				input: ENTRY,
				// or all of it is dropped, for want of anything that uses it
				preserveEntrySignatures: 'strict',
				external: [/^\$app\//],
			},
		},
	});
	const {output} = [built].flat()[0] as {
		output: {fileName: string; code?: string; source?: unknown}[];
	};
	return {
		names: output.map(({fileName}) => fileName),
		text: output.map(({code, source}) => code ?? String(source)).join('\n'),
	};
}

describe('the Solidity debugger in a build', () => {
	it('is in a development one, which is what the next test looks for', async () => {
		const {names, text} = await filesOf('development');
		expect(names.join()).toMatch(/\.wasm/);
		expect(text).toContain('webevm-debugger');
	});

	it('is in no production one: no page, no style, no WebAssembly', async () => {
		const {names, text} = await filesOf('production');
		expect(names).toHaveLength(1);
		expect(text).not.toMatch(/webevm-debugger|solidity_debug|solidity-sources/);
	});
});
