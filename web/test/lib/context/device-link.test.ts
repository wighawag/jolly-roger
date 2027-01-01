import {describe, it, expect, vi, beforeEach} from 'vitest';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

/**
 * "CONTINUE ON ANOTHER DEVICE" IS THE APP'S TO SHAPE, with `DEVICE_LINK` of its
 * `#app-specific` module, and to leave out. What each part of it does on screen
 * is `test/lib/ui/device-link/device-link.svelte.test.ts`.
 */
beforeEach(() => {
	vi.resetModules();
});

async function declared(app: Record<string, unknown>) {
	vi.doMock('#app-specific', () => app);
	const {deviceLinkDeclaration} = await import('#lib/context/device-link.js');
	return deviceLinkDeclaration();
}

describe('what an app says of continuing on another device', () => {
	it('is the framework’s when it says nothing', async () => {
		expect(await declared({})).toEqual({});
	});

	it('is what it says', async () => {
		const DEVICE_LINK = {words: {title: 'Your player'}, menu: false};
		expect(await declared({DEVICE_LINK})).toBe(DEVICE_LINK);
	});

	it('is nothing at all when it says so', async () => {
		expect(await declared({DEVICE_LINK: false})).toBeUndefined();
	});
});

// Read from the source, as app-overlays-wiring.test.ts does and for its reason.
describe('the app and its private links', () => {
	const source = (path: string) =>
		readFileSync(
			fileURLToPath(new URL(`../../../${path}`, import.meta.url)),
			'utf-8',
		);

	it('are offered only where players are given an account, and by an app that wants it', () => {
		const core = source('src/lib/context/core.ts');
		expect(core).toMatch(
			/deviceLinkDeclared =\s+wantsAutoAccount \|\| wantsGuests\s*\?\s*deviceLinkDeclaration\(\)\s*:\s*undefined/,
		);
		expect(core).toMatch(/autoAccount && deviceLinkDeclared\s*\?/);
		// the wallet reads its key once
		expect(core.indexOf('takeArrival(')).toBeLessThan(
			core.indexOf('initBurnerWallet({'),
		);
	});

	it('are read before the router starts, only where there are any', () => {
		expect(source('src/hooks.client.ts')).toMatch(
			/if \(PUBLIC_AUTO_ACCOUNT\?\.trim\(\)\) privateLinks\.install\(window\)/,
		);
	});

	it('have their window mounted once, only then', () => {
		expect(source('src/lib/context/AcrossPages.svelte')).toMatch(
			/\{#if deviceLink\}\s*<DeviceLinkWindow \{deviceLink\} \/>\s*\{\/if\}/,
		);
	});
});
