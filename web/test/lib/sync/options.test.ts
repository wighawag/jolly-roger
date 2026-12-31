import {describe, it, expect, vi, beforeEach} from 'vitest';

/**
 * AN APP SAYS HOW ITS ACCOUNT DATA SYNCS with `ACCOUNT_SYNC` of its
 * `#app-specific` module, and the service it composes is handed it. What the
 * options then do is `test/lib/account/leaving-the-page.svelte.test.ts`.
 */
beforeEach(() => {
	vi.resetModules();
});

async function composedWith(app: Record<string, unknown>) {
	vi.doMock('#app-specific', () => app);
	vi.doMock('#lib/kit/env.js', () => ({
		PUBLIC_WAXDB_URL: 'https://waxdb.example',
	}));
	const {accountDataSync} = await import('#lib/sync/index.js');
	return accountDataSync()?.options;
}

describe("the app's sync options", () => {
	it('are none when it declares nothing, so the defaults hold', async () => {
		expect(await composedWith({})).toEqual({});
	});

	it('reach the service', async () => {
		expect(
			await composedWith({ACCOUNT_SYNC: {askBeforeLeaving: true}}),
		).toEqual({askBeforeLeaving: true});
	});
});
