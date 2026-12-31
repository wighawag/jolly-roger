import {globSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {afterEach, describe, expect, it} from 'vitest';
import {build} from 'vite';
import {solidityDebuggerDefine} from '../../../vite.solidity-debugger.js';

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

/** `hot` is what the dev server has and no build does. */
async function filesOf(
	mode: 'development' | 'production',
	define: Record<string, string> = {},
) {
	// Vite takes DEV from it, and vitest sets it to `test`
	process.env.NODE_ENV = mode;
	const built = await build({
		mode,
		define,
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

// (each builds with Vite, which takes more than the usual 5 s on a busy machine)
describe('the Solidity debugger in a build', {timeout: 30_000}, () => {
	it('would be found by the next test, where it is', async () => {
		const {names, text} = await filesOf('development', {
			'import.meta.hot': '({dispose() {}})',
		});
		expect(names.join()).toMatch(/\.wasm/);
		expect(text).toContain('webevm-debugger');
	});

	it('is in one that asks for it', async () => {
		const {names, text} = await filesOf(
			'production',
			solidityDebuggerDefine({SOLIDITY_DEBUGGER: 'true'}),
		);
		expect(names.join()).toMatch(/\.wasm/);
		expect(text).toContain('webevm-debugger');
	});

	it.each([undefined, '', 'false', '1'])('is not asked for by %j', (value) => {
		expect(
			Object.values(solidityDebuggerDefine({SOLIDITY_DEBUGGER: value})),
		).toEqual(['false']);
	});

	it.each(['production', 'development'] as const)(
		'is in no other build, with NODE_ENV=%s: no page, no style, no WebAssembly',
		async (mode) => {
			const {names, text} = await filesOf(mode, solidityDebuggerDefine({}));
			expect(names.join()).not.toMatch(/\.wasm|\.css/);
			expect(text).not.toMatch(
				/webevm-debugger|solidity_debug|solidity-sources/,
			);
		},
	);

	it('has its sources written by a build only where the page is', async () => {
		const route = readFileSync(
			new URL(
				'../../../src/routes/debug/solidity-sources/+server.ts',
				import.meta.url,
			),
			'utf8',
		);
		expect(route).toMatch(/^export const prerender = ENABLED;$/m);
		expect(route).toMatch(/if \(!ENABLED\) error\(404/);
	});

	// The builds above start from one file. These are the only other ways in.
	it('is imported by nothing but what these tests look at', () => {
		const src = fileURLToPath(new URL('../../../src/', import.meta.url));
		const importing = (what: RegExp) =>
			globSync('**/*.{ts,js,svelte}', {cwd: src})
				.filter((file) => what.test(readFileSync(`${src}${file}`, 'utf8')))
				.sort();
		expect(
			importing(/['"](@webevm\/debugger|solidity-debug-wasm)[/'"]/),
		).toEqual([
			'lib/debug/solidity/open.ts',
			'routes/debug/solidity-sources/sources.ts',
		]);
		expect(
			importing(/['"](\.|.*debug\/solidity)\/open(\.js|\.ts)?['"]/),
		).toEqual(['lib/debug/solidity/enabled.ts']);
		expect(importing(/['"]\.\/sources(\.js|\.ts)?['"]/)).toEqual([
			'routes/debug/solidity-sources/+server.ts',
		]);
	});
});
