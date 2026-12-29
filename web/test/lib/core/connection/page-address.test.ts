import {globSync, readFileSync} from 'node:fs';
import {describe, it, expect} from 'vitest';
import {pageAddress} from '#lib/core/connection/page-address.js';

const app = 'http://127.0.0.1:20001';
const linked = {origin: 'https://game.example', packaged: true};

describe('the address of this page to hand out', () => {
	it('is the page itself on a website, to the letter', () => {
		const href = 'https://preview.example/play/?b=2&game=0xAb+c&a#x=%20y';
		expect(pageAddress('https://game.example', href)).toEqual({href});
	});

	it('is the same page of the website in a packaged app', () => {
		expect(
			pageAddress(
				'https://game.example',
				`${app}/play/?game=0xAb&continue#melody=x`,
				linked,
			),
		).toEqual({
			href: 'https://game.example/play/?game=0xAb&continue#melody=x',
		});
	});

	it("leaves out what is the shell's, its token first", () => {
		expect(
			pageAddress(
				'https://game.example',
				`${app}/?pagurus=android&pagurus_token=secret&pagurus_app_link=x&pagurus_boot_ms=812&pagurusy=mine&game=0xAb`,
				linked,
			),
		).toEqual({
			href: 'https://game.example/?pagurusy=mine&game=0xAb',
		});
		expect(
			pageAddress(
				'https://game.example',
				`${app}/?pagurus=android&pagurus_token=secret`,
				linked,
			),
		).toEqual({href: 'https://game.example/'});
	});

	it('is none in a packaged app that was given no website', () => {
		expect(
			pageAddress('https://example.com', `${app}/play/?game=0xAb`, {
				origin: app,
				packaged: true,
				missing: 'website',
			}),
		).toEqual({missing: 'website'});
	});

	// The payment rail of a variant is a second flow, and a flow that is not told
	// would say that the app has no website.
	it('is asked with the website by every connection flow of the app', () => {
		const flows = globSync('src/**/*.svelte').flatMap((file) =>
			[...readFileSync(file, 'utf8').matchAll(/<ConnectionFlow\b[^>]*>/g)].map(
				([tag]) => ({file, tag}),
			),
		);
		expect(flows.length).toBeGreaterThan(0);
		expect(flows.filter(({tag}) => !/\bwebsite\b/.test(tag))).toEqual([]);
	});
});
