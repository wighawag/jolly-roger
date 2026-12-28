import {afterEach, describe, it, expect, vi} from 'vitest';
import {packagedSignIn} from '#lib/core/connection/packaged-app.js';
import {createChainConnection} from '#lib/core/connection/remote.js';

const created = vi.hoisted(() => [] as Record<string, unknown>[]);
vi.mock('@etherplay/connect', () => ({
	createConnection: (options: Record<string, unknown>) => {
		created.push(options);
		return {};
	},
}));

const browser = {open: async () => {}, onReturn: () => () => {}};

/** The page at this address, as far as the pagurus client can tell. */
function at(address: string) {
	vi.stubGlobal('location', new URL(address));
	vi.stubGlobal('sessionStorage', {
		getItem: () => null,
		setItem: () => {},
		removeItem: () => {},
	});
}

const SHELL = '?pagurus=android&pagurus_token=t';

describe('signing in from a packaged app', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		created.length = 0;
	});

	it('is the app only at the address of the app, whatever a link says', () => {
		at(`http://127.0.0.1:20001/${SHELL}`);
		expect(packagedSignIn(undefined).systemBrowser).toBeDefined();
		for (const site of ['https://game.example', 'http://localhost:5173']) {
			at(`${site}/${SHELL}&pagurus_app_link=nonsense`);
			expect(packagedSignIn('https://game.example')).toEqual({});
		}
		at('http://127.0.0.1:20001/');
		expect(packagedSignIn('https://game.example')).toEqual({});
	});

	it('reaches the hosted sign-in, and no other connection', () => {
		at(`http://127.0.0.1:20001/${SHELL}`);
		const website = 'https://game.example';
		const chain = {id: 1} as never;
		const walletHost = 'https://wallet.example';
		createChainConnection(chain, {
			targetStep: 'SignedIn',
			walletHost,
			walletOnly: false,
			website,
		});
		createChainConnection(chain, {
			targetStep: 'SignedIn',
			walletOnly: true,
			website,
		});
		createChainConnection(chain, {
			targetStep: 'WalletConnected',
			walletHost,
			walletOnly: false,
			website,
		});
		expect(created.map((o) => [!!o.systemBrowser, o.signingOrigin])).toEqual([
			[true, website],
			[false, undefined],
			[false, undefined],
		]);
	});

	it('changes nothing on a website', () => {
		expect(packagedSignIn('https://game.example')).toEqual({});
	});

	it('asks for the accounts of the website', () => {
		expect(packagedSignIn('https://game.example/', browser)).toEqual({
			systemBrowser: browser,
			signingOrigin: 'https://game.example',
		});
	});

	it('has its own accounts when there is no public website, and says so', () => {
		const said = vi.spyOn(console, 'error').mockImplementation(() => {});
		for (const website of [
			undefined,
			'',
			'not a url',
			'http://localhost:8080',
			'https://localhost',
			// a placeholder, and somebody else's domain
			'https://example.com',
			'https://www.example.com/game',
		]) {
			expect(packagedSignIn(website, browser)).toEqual({
				systemBrowser: browser,
			});
		}
		expect(said).toHaveBeenCalledTimes(7);
		expect(said).toHaveBeenLastCalledWith(
			expect.stringContaining('canonicalURL'),
		);
		said.mockRestore();
	});
});
