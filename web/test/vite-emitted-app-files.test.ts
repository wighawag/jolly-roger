// The list of files the service worker is given (vite.emitted-app-files.ts):
// everything the build emitted for the app, the web workers included, which
// SvelteKit's own list leaves out.
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {emittedAppFiles, listAppFiles} from '../vite.emitted-app-files';

let dir: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'emitted-app-files-'));
});
afterEach(() => rmSync(dir, {recursive: true, force: true}));

function emit(...files: string[]) {
	for (const file of files) {
		mkdirSync(dirname(join(dir, file)), {recursive: true});
		writeFileSync(join(dir, file), '');
	}
}

describe('listAppFiles', () => {
	it('lists what is under immutable, web workers and what they load included', () => {
		emit(
			'_app/immutable/entry/start.a.js',
			'_app/immutable/workers/chain-b.js',
			'_app/immutable/workers/chain-b.js.map',
			'_app/immutable/workers/assets/evm-c.wasm',
			'_app/version.json',
			'icon.png',
			'.vite/manifest.json',
		);
		expect(listAppFiles(dir, '_app')).toEqual([
			'_app/immutable/entry/start.a.js',
			'_app/immutable/workers/assets/evm-c.wasm',
			'_app/immutable/workers/chain-b.js',
		]);
	});
});

describe('the module the service worker imports', () => {
	const load = (command: 'build' | 'serve') => {
		const plugin = emittedAppFiles();
		const id = (plugin.resolveId as Function)('virtual:emitted-app-files');
		return (plugin.load as Function).call(
			{environment: {config: {command, root: dir, build: {outDir: '.'}}}},
			id,
		);
	};

	it('holds the list in a build', () => {
		emit('_app/immutable/workers/chain-b.js');
		expect(load('build')).toBe(
			'export const emitted = ["_app/immutable/workers/chain-b.js"];',
		);
	});

	it('fails a build that finds nothing, rather than precache nothing', () => {
		expect(() => load('build')).toThrow(/no file under _app\/immutable/);
	});

	it('is empty in dev, where nothing is emitted', () => {
		expect(load('serve')).toBe('export const emitted = [];');
	});
});
