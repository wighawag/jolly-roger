import {afterEach, beforeEach, describe, it, expect, vi} from 'vitest';
import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {establishRemoteConnection} from '#lib/core/connection/remote.js';
import {embeddedConnectionFactory} from '#lib/embedded/world.js';
import {deployments} from '#lib/deployments-store.js';

// WHAT THIS PINS: in a packaged app EVERY connection that can sign in through
// the wallet host opens the user's own browser, for the website's accounts (see
// `packaged-app.ts`), whichever world it is of. One that is not told the
// `website` signs the player in as somebody else.

const created = vi.hoisted(() => [] as Record<string, unknown>[]);
vi.mock('@etherplay/connect', () => ({
	createConnection: (options: Record<string, unknown>) => {
		created.push(options);
		return {provider: {}, subscribe: () => () => {}};
	},
}));

const website = 'https://game.example';
const request = {
	targetStep: 'SignedIn' as const,
	walletHost: 'https://wallet.example',
	walletOnly: false,
	website,
};

describe('every hosted connection knows the website', () => {
	beforeEach(() => {
		vi.stubGlobal(
			'location',
			new URL('http://127.0.0.1:20001/?pagurus=android&pagurus_token=t'),
		);
		vi.stubGlobal('sessionStorage', {
			getItem: () => null,
			setItem: () => {},
			removeItem: () => {},
		});
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		created.length = 0;
	});

	const theWebsites = [
		expect.objectContaining({
			systemBrowser: expect.anything(),
			signingOrigin: website,
		}),
	];

	it("the app's own", () => {
		establishRemoteConnection(request);
		expect(created).toEqual(theWebsites);
	});

	it("a world's, on a chain in the tab", () => {
		embeddedConnectionFactory({
			chainId: 1,
			node: {provider: {} as never},
			deployments,
			wallets: undefined,
		})(request);
		expect(created).toEqual(theWebsites);
	});

	it('and no call in the source leaves it out', () => {
		const builders =
			/(?<!function )\b(establishConnectionOn|establishRemoteConnection|establishConnection|createChainConnection|createConnection)\(/g;
		const calls = sources('src').flatMap((file) => {
			const source = readFileSync(file, 'utf8');
			return [...source.matchAll(builders)].map((match) => ({
				file,
				name: match[1],
				args: argumentsAt(source, match.index + match[0].length),
			}));
		});
		expect(calls.length).toBeGreaterThan(4);
		const silent = calls.filter(({name, args}) =>
			name === 'createConnection'
				? // connect's own: only the hosted one has a host to be told
					/\bwalletHost\b/.test(args) && !/\bpackagedSignIn\(/.test(args)
				: // or the whole request of the app's connection, passed on
					!/\bwebsite\b|\.\.\.request\b/.test(args),
		);
		expect(silent).toEqual([]);
	});
});

function sources(folder: string): string[] {
	return readdirSync(folder, {recursive: true, encoding: 'utf8'})
		.filter((path) => /\.(ts|svelte)$/.test(path))
		.map((path) => join(folder, path));
}

/** The text between a call's parentheses, the first of which is before `start`. */
function argumentsAt(source: string, start: number): string {
	let depth = 1;
	let end = start;
	for (; depth > 0 && end < source.length; end++) {
		if (source[end] === '(') depth++;
		if (source[end] === ')') depth--;
	}
	return source.slice(start, end - 1);
}
