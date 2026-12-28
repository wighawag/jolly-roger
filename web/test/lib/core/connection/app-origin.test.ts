import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {describe, it, expect} from 'vitest';
import {appOrigin} from '#lib/core/connection/app-origin.js';

const systemBrowser = {open: async () => {}, onReturn: () => () => {}};
const page = 'http://127.0.0.1:20001';

describe('who the app is to its services', () => {
	it('is the page on a website, whatever its canonical URL', () => {
		expect(
			appOrigin('https://game.example', 'https://other.example', {}),
		).toEqual({origin: 'https://other.example', packaged: false});
	});

	it('is the website in a packaged app, as its accounts are', () => {
		expect(
			appOrigin('https://game.example/play', page, {
				systemBrowser,
				signingOrigin: 'https://game.example',
			}),
		).toEqual({origin: 'https://game.example', packaged: true});
	});

	it('is the page in a packaged app with no website, and says what is missing', () => {
		expect(appOrigin('https://example.com', page, {systemBrowser})).toEqual({
			origin: page,
			packaged: true,
			missing: 'website',
		});
	});

	it('is nothing yet where there is no page', () => {
		expect(appOrigin('https://game.example').origin).toBeUndefined();
	});

	// A service given the page's origin works on the website and fails in the
	// app, where nobody looks: so the page's origin is read nowhere else.
	it("is the only one a service can be given: nothing else reads the page's", () => {
		const readers = readdirSync('src/lib', {recursive: true, encoding: 'utf8'})
			.filter((file) => /\.(ts|svelte)$/.test(file))
			.filter((file) =>
				readFileSync(join('src/lib', file), 'utf8')
					.split('\n')
					.some(
						(line) =>
							/\blocation\.(origin|host)\b/.test(line) &&
							// a comment, or a comparison with an address of the page's own
							!/^\s*(\*|\/\/|<!--)|[!=]== location\.origin/.test(line),
					),
			)
			.map((file) => file.replaceAll('\\', '/'))
			.sort();
		expect(readers.filter((file) => !(file in THE_PAGES_OWN))).toEqual([]);
	});
});

/** Where the page's own address is meant, and why. */
const THE_PAGES_OWN: Record<string, string> = {
	'core/connection/app-origin.ts': 'here',
	'offline-node-host.ts': "the debugger's engine, a file of the build",
};
