import {test, expect, type Browser, type Page} from '@playwright/test';
import {PLAIN_URL} from '../ports';
import webConfig from '../../src/web-config.json' with {type: 'json'};

/**
 * The theme chosen in `src/web-config.json`, against a real browser whose
 * colour-scheme preference disagrees with it.
 *
 * The unit test in `test/lib/core/theme/theme.test.ts` pins the RULE (which
 * ModeWatcher options each setting maps to). This pins the WIRING, which is
 * what actually broke: `defaultMode="dark"` alone still TRACKS the system
 * preference in mode-watcher, so a light-preferring browser got no `dark`
 * class, and every shadcn card (toasts, the update banner) painted white on
 * the app's black page.
 *
 * The bug only showed on a client-rendered page (`ssr = false`), where
 * mode-watcher persists `"system"` to localStorage before reading it back, and
 * that stored `"system"` then wins over `defaultMode` on every later visit
 * too. A prerendered page with empty storage never hit it, so each case also
 * runs with `"system"` already in storage, which is the state that broke.
 *
 * Driven by the config rather than a hard-coded "dark", so a descendant that
 * picks another theme keeps a test that checks ITS choice.
 */

const theme = ((webConfig as {theme?: string}).theme ?? 'dark') as
	'dark' | 'light' | 'system';

/**
 * How long the expected class may take to land after `load`. It lands about
 * 70 ms after `load` on Kit 2 and Kit 3 alike, but Kit 3 hydrates later than
 * two animation frames after `load`, which is when this test used to read it
 * (flaky on Kit 3: 3 or 4 loads in 20). A few seconds: enough for a slow CI
 * box, not enough to hide a theme that never lands.
 */
const LANDS_WITHIN_MS = 5_000;

function nextTwoFrames(page: Page): Promise<unknown> {
	return page.evaluate(
		() =>
			new Promise((resolve) =>
				requestAnimationFrame(() => requestAnimationFrame(resolve)),
			),
	);
}

function htmlIsDark(page: Page): Promise<boolean> {
	return page.evaluate(() =>
		document.documentElement.classList.contains('dark'),
	);
}

async function expectHtmlDark(
	browser: Browser,
	colorScheme: 'light' | 'dark',
	storedMode: string | null,
	expected: boolean,
): Promise<void> {
	const context = await browser.newContext({colorScheme});
	if (storedMode !== null) {
		await context.addInitScript((mode) => {
			localStorage.setItem('mode-watcher-mode', mode);
		}, storedMode);
	}
	try {
		const page = await context.newPage();
		await page.goto(`${PLAIN_URL}/`);
		await page.waitForLoadState('load');
		// mode-watcher applies the mode on mount, once the app has hydrated,
		// which is not at a fixed point after `load`: wait for the class.
		await expect
			.poll(() => htmlIsDark(page), {timeout: LANDS_WITHIN_MS})
			.toBe(expected);
		// Then it stays: no later client-side correction (mode-watcher works in
		// an animation frame) takes it back.
		await nextTwoFrames(page);
		expect(await htmlIsDark(page)).toBe(expected);
	} finally {
		await context.close();
	}
}

for (const preference of ['light', 'dark'] as const) {
	for (const storedMode of [null, 'system']) {
		const expected =
			theme === 'system' ? preference === 'dark' : theme === 'dark';
		const storage =
			storedMode === null ? 'empty storage' : `"${storedMode}" stored`;
		test(`theme "${theme}", browser prefers ${preference}, ${storage}: html is ${expected ? 'dark' : 'light'}`, async ({
			browser,
		}) => {
			await expectHtmlDark(browser, preference, storedMode, expected);
		});
	}
}
