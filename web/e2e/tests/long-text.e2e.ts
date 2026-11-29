import {test, expect, type Page} from '@playwright/test';
import {PLAIN_URL} from '../ports';

/**
 * Long unbroken text never makes the page wider than a phone (QA F30).
 *
 * On a phone, bleeps' /editor showed a failed read's raw error, hex calldata
 * hundreds of characters long with no space in it, and the line widened the
 * page, so the browser laid the WHOLE page out at about a quarter of the
 * screen. Errors, hashes, addresses and URLs reach the page in every app of
 * this tree, so this holds it where every app inherits it: at the root, at a
 * phone's width, on each app's own shell: a long word put into the content
 * region (`main`, else `body`) of the home page. A flex or grid item of the
 * layout that may not shrink below its longest word (no `min-width: 0`) widens
 * the page for any page's text, whatever the text's own rule.
 *
 * The error page is not driven here: a static host answers an unknown path
 * with its own 404, and the router hands an unknown route to the host, so the
 * app's `+error.svelte` is not reachable the same way on every node.
 *
 * The global rule (`overflow-wrap: break-word`, app.html) and why it is not
 * more are explained where it is set.
 */

test.use({viewport: {width: 360, height: 740}, isMobile: true, hasTouch: true});

const LONG = `0x${'5f15'.repeat(120)}`;

/** How far the page is wider than the screen, in CSS pixels (0 when it fits). */
const overflow = (page: Page) =>
	page.evaluate(
		() =>
			document.documentElement.scrollWidth -
			document.documentElement.clientWidth,
	);

/** The app has hydrated: NavigationProgress removes app.html's loader on mount. */
async function hydrated(page: Page) {
	await page.waitForFunction(
		() => !document.getElementById('app-loader'),
		null,
		{
			timeout: 20_000,
		},
	);
}

test.skip(
	({browserName}) => browserName === 'firefox',
	'Firefox has no mobile viewport',
);

test('a long word in the content region fits a phone', async ({page}) => {
	await page.goto(`${PLAIN_URL}/`);
	await hydrated(page);
	expect(await overflow(page), 'the home page alone').toBe(0);

	await page.evaluate((text) => {
		const p = document.createElement('p');
		p.dataset.testid = 'long-text';
		p.textContent = `Failed. Raw Call Arguments: data: ${text}`;
		(document.querySelector('main') ?? document.body).append(p);
	}, LONG);
	await expect(page.getByTestId('long-text')).toBeVisible();

	expect(await overflow(page)).toBe(0);
});
