import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';

/**
 * The PWA icons (`static/pwa`, gitignored) are made by `generate-pwa-icons`.
 * `prepare` makes them after an install, but a host that reuses a cached
 * install (Vercel does) never runs `prepare`, and the prerender then fails on
 * a missing icon. So `build` makes them itself, before `vite build`. And a
 * host's own files at the checkout's root (pnpm's store, Vercel's folder) are
 * gitignored, or the build's version, read from `git status`, says `-dirty`.
 */
function read(path: string): string {
	return readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
}

const scripts: Record<string, string> = JSON.parse(
	read('../package.json'),
).scripts;

describe('the PWA icons', () => {
	it('are made by `generate-pwa-icons`, a pwag call', () => {
		expect(scripts['generate-pwa-icons']).toMatch(/^pwag /);
	});

	it('are made by `build` before `vite build`', () => {
		const build = scripts.build;
		const icons = build.indexOf('pnpm generate-pwa-icons &&');
		const vite = build.indexOf('vite build');
		expect(icons).toBeGreaterThanOrEqual(0);
		expect(vite).toBeGreaterThan(icons);
	});
});

describe('the root .gitignore', () => {
	const lines = read('../../.gitignore')
		.split('\n')
		.map((line) => line.trim());

	it.each(['.pnpm-store/', '.vercel/'])('lists %s', (entry) => {
		expect(lines).toContain(entry);
	});
});
