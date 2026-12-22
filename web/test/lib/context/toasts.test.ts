import {describe, it, expect, vi, beforeEach} from 'vitest';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

/**
 * AN APP SAYS WHERE THE TOASTS GO, with `TOASTS` of its `#app-specific` module.
 * Declaring nothing is the framework's own corner, the case that protects every
 * app not adopting it.
 */
beforeEach(() => {
	vi.resetModules();
});

async function toastsOf(app: Record<string, unknown>) {
	vi.doMock('#app-specific', () => app);
	const {toasts} = await import('#lib/context/toasts.js');
	return toasts();
}

describe('the toasts', () => {
	it('are at the bottom right when the app declares nothing', async () => {
		expect(await toastsOf({})).toEqual({position: 'bottom-right'});
		expect(await toastsOf({TOASTS: {}})).toEqual({position: 'bottom-right'});
	});

	it('are where the app says', async () => {
		expect(await toastsOf({TOASTS: {position: 'top-center'}})).toEqual({
			position: 'top-center',
		});
	});
});

// Read from the source, as app-overlays-wiring.test.ts does and for its reason:
// mounting the real layout needs the whole app.
describe('the layout and the toasts', () => {
	it('puts the toaster where the app declared', () => {
		const source = readFileSync(
			fileURLToPath(
				new URL('../../../src/routes/+layout.svelte', import.meta.url),
			),
			'utf-8',
		).replace(/<!--[\s\S]*?-->/g, '');
		const toaster = source.match(/<Toaster\b[^>]*\/>/)?.[0] ?? '';
		expect(toaster).toContain('position={toasts().position}');
	});
});
