// The files the service worker is given (vite.emitted-files.ts): what the build
// put out, the web workers and the static files a plugin wrote during it
// included, which SvelteKit's own lists leave out.
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {emittedFiles, listEmitted} from '../vite.emitted-files';

let dir: string;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'emitted-files-'));
});
afterEach(() => rmSync(dir, {recursive: true, force: true}));

function emit(...files: string[]) {
	for (const file of files) {
		mkdirSync(dirname(join(dir, file)), {recursive: true});
		writeFileSync(join(dir, file), '');
	}
}

describe('listEmitted', () => {
	it("lists the app's files, web workers and what they load included", () => {
		emit(
			'_app/immutable/entry/start.a.js',
			'_app/immutable/entry/start.a.js.map',
			'_app/immutable/assets/level-1.map',
			'_app/immutable/workers/chain-b.js',
			'_app/immutable/workers/assets/evm-c.wasm',
			// the chunk of a page that imports `$app/manifest`
			'_app/manifest.js',
			'_app/version.json',
		);
		expect(listEmitted(dir, '_app').app).toEqual([
			'_app/immutable/assets/level-1.map',
			'_app/immutable/entry/start.a.js',
			'_app/immutable/workers/assets/evm-c.wasm',
			'_app/immutable/workers/chain-b.js',
			'_app/manifest.js',
		]);
	});

	it('lists the static files beside them, and nothing of the build itself', () => {
		emit(
			'_app/immutable/entry/start.a.js',
			'_app/version.json',
			'.vite/manifest.json',
			'service-worker.js',
			'service-worker.js.map',
			'_redirects',
			'icon.png',
			'assets/sprites-d.png.json',
		);
		expect(listEmitted(dir, '_app').files).toEqual([
			'_redirects',
			'assets/sprites-d.png.json',
			'icon.png',
		]);
	});
});

describe('the module the service worker imports', () => {
	const load = (command: 'build' | 'serve') => {
		const plugin = emittedFiles();
		const id = (plugin.resolveId as Function)('virtual:emitted-files');
		return (plugin.load as Function).call(
			{environment: {config: {command, root: dir, build: {outDir: '.'}}}},
			id,
		);
	};

	it('holds both lists in a build', () => {
		emit('_app/immutable/workers/chain-b.js', 'icon.png');
		expect(load('build')).toBe(
			'export const app = ["_app/immutable/workers/chain-b.js"];\nexport const files = ["icon.png"];',
		);
	});

	it('fails a build that finds no app, rather than precache nothing', () => {
		emit('icon.png');
		expect(() => load('build')).toThrow(/no file under _app\//);
	});

	it('is empty in dev, where nothing is put out', () => {
		expect(load('serve')).toBe(
			'export const app = [];\nexport const files = [];',
		);
	});
});
