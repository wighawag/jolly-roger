import {describe, it, expect, vi, beforeEach} from 'vitest';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

/**
 * AN APP SAYS WHERE THE TOASTS GO AND WHICH OPERATIONS RAISE ONE, with `TOASTS`
 * of its `#app-specific` module. Declaring nothing is the framework's own corner
 * and every operation, the case that protects every app not adopting it.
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
	it('are at the bottom right, for every operation, when the app declares nothing', async () => {
		const byDefault = {position: 'bottom-right', operations: 'all'};
		expect(await toastsOf({})).toEqual(byDefault);
		expect(await toastsOf({TOASTS: {}})).toEqual(byDefault);
	});

	it('are where the app says', async () => {
		expect(await toastsOf({TOASTS: {position: 'top-center'}})).toEqual({
			position: 'top-center',
			operations: 'all',
		});
	});

	it('are for the operations the app says', async () => {
		expect(await toastsOf({TOASTS: {operations: 'failures'}})).toEqual({
			position: 'bottom-right',
			operations: 'failures',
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

describe('the context and the toasts', () => {
	it('hands the connector the operations the app declared', () => {
		const source = readFileSync(
			fileURLToPath(
				new URL('../../../src/lib/context/core.ts', import.meta.url),
			),
			'utf-8',
		);
		const connector =
			source.match(/createToastConnector\(\{[\s\S]*?\}\)/)?.[0] ?? '';
		expect(connector).toContain('operations: toasts().operations');
	});
});
