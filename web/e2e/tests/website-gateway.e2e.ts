import {test, expect} from '@playwright/test';
import {PATH_GATEWAY_URL} from '../ports';

// The website's own pages carry their own assets (the showcase previews, the
// about page's pictures). On a path gateway every one of them must load from
// under the CID: the emulator serves only `/ipfs/<cid>/`, so an asset written
// root-absolute (`/images/...`) escapes it and fails. The page, worker and
// precache case in service-worker-gateway.e2e.ts covers the home page; this
// one covers every page the website adds.
const base = `${PATH_GATEWAY_URL}/ipfs/bafytemplatesveltecid/`;

// Per page, assets it must show: so the case cannot pass on a page that
// stopped rendering its images at all.
const pages: Record<string, string[]> = {
	'': [
		'images/website/featured/bleeps-preview-small.webp',
		'images/website/featured/mandalas-preview-small.webp',
		'images/website/featured/conquest-preview-small.webp',
	],
	'about/': ['icon.svg', 'wighawag.png'],
};

for (const [path, assets] of Object.entries(pages)) {
	test(`on a path gateway, the website page "/${path}" loads every asset from under the CID`, async ({
		page,
	}) => {
		const outside: string[] = [];
		const problems: string[] = [];
		page.on('request', (r) => {
			if (r.url().startsWith(PATH_GATEWAY_URL) && !r.url().startsWith(base)) {
				outside.push(r.url());
			}
		});
		page.on('response', (r) => {
			if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`);
		});
		page.on('requestfailed', (r) => problems.push(`failed ${r.url()}`));

		await page.goto(base + path, {waitUntil: 'networkidle'});

		// Every image on the page actually rendered (a broken one has no width),
		// the page's own assets among them, each from under the CID.
		const images = await page.evaluate(() =>
			[...document.images].map((img) => ({
				src: img.src,
				rendered: img.complete && img.naturalWidth > 0,
			})),
		);
		expect(images.filter((i) => !i.rendered).map((i) => i.src)).toEqual([]);
		const sources = images.map((i) => i.src);
		for (const asset of assets) expect(sources).toContain(base + asset);
		expect(outside).toEqual([]);
		expect(problems).toEqual([]);
	});
}
