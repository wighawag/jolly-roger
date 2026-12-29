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
	// app, where nobody looks. So a use of the page's origin says it means the
	// page: "the page's own" in a comment on its line, with why.
	it("is the only one a service can be given: nothing else reads the page's", () => {
		const unmarked = ['src/lib', 'src/routes'].flatMap((folder) =>
			readdirSync(folder, {recursive: true, encoding: 'utf8'})
				.filter((file) => /\.(ts|svelte)$/.test(file))
				.map((file) => join(folder, file).replaceAll('\\', '/'))
				.filter((file) => !(file in THE_PAGES_OWN))
				.flatMap((file) =>
					readFileSync(file, 'utf8')
						.split('\n')
						.filter(readsThePagesOrigin)
						.map((line) => `${file}: ${line.trim()}`),
				),
		);
		expect(
			unmarked,
			"give a service appOrigin(...).origin, or say on the line that the page's own is meant",
		).toEqual([]);
	});

	it.each([
		['const domain = location.origin;', true],
		['const {origin} = location;', true],
		['fetch(url, {body: new URL(location.href).origin})', true],
		['if (a.origin === location.origin) send(location.host);', true],
		['return new URL(href, location.href).origin !== location.origin;', false],
		["share(location.origin); // the page's own: a link back here", false],
		[' * never `location.origin`', false],
	])('reads %j: %j', (line, reads) => {
		expect(readsThePagesOrigin(line)).toBe(reads);
	});
});

function readsThePagesOrigin(line: string): boolean {
	if (/^\s*(\*|\/\/|<!--)|the page's own/.test(line)) return false;
	return /\blocation\.(origin|host)\b|\{[^}]*\b(origin|host)\b[^}]*\} = (\w+\.)?location\b|new URL\((\w+\.)?location\.href\)\.(origin|host)\b|\bwindow\.origin\b/.test(
		// only compared with, it goes nowhere
		line.replace(/[!=]== (\w+\.)?location\.(origin|host)\b/g, ''),
	);
}

/** Where the page's own address is meant, and why. */
const THE_PAGES_OWN: Record<string, string> = {
	'src/lib/core/connection/app-origin.ts': 'here',
	'src/lib/offline-node-host.ts': "the debugger's engine, a file of the build",
};
