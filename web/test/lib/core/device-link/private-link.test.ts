import {describe, it, expect} from 'vitest';
import {english, generateMnemonic} from 'viem/accounts';
import {
	privateLink,
	readPrivateLink,
} from '#lib/core/device-link/private-link.js';
import {createArrivals} from '#lib/core/device-link/arrivals.js';
import {
	currentPhrase,
	otherPhrases,
	switchPlayer,
} from '#lib/core/device-link/players.js';
import {memory} from './memory.js';

const PAGE = {origin: 'https://game.example', pathname: '/play/'};
const KEY = 'burner-wallet:mnemonic';
const OTHERS = 'others';

describe('a private link', () => {
	it('carries the player, in the fragment only', () => {
		for (let i = 0; i < 50; i++) {
			const phrase = generateMnemonic(english);
			const url = new URL(privateLink(PAGE, phrase, '?match=7'));
			expect(url.search).toBe('?match=7');
			expect(url.pathname).toBe('/play/');
			expect(url.hash).toMatch(/^#private=[\w-]{22}$/);
			expect(readPrivateLink(url.hash)).toEqual({phrase});
		}
	});

	// Links are kept for a long time: one made by any version has to open.
	it('is written as it always was', () => {
		const phrase =
			'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
		expect(privateLink(PAGE, phrase)).toBe(
			'https://game.example/play/#private=AAAAAAAAAAAAAAAAAAAAAD',
		);
	});

	it('is refused when a part of it is lost or changed', () => {
		const hash = '#private=AAAAAAAAAAAAAAAAAAAAAD';
		expect(readPrivateLink(hash)?.phrase).toMatch(/^abandon .* about$/);
		expect(readPrivateLink(hash.slice(0, -1))).toEqual({phrase: undefined});
		expect(readPrivateLink(`${hash.slice(0, -1)}A`)).toEqual({
			phrase: undefined,
		});
		expect(readPrivateLink('')).toBeUndefined();
		expect(readPrivateLink('#rules')).toBeUndefined();
	});
});

describe('the links a page is opened with', () => {
	/** A window at `hash`, whose address bar can be given another. */
	function tab(hash: string) {
		const listeners: Record<string, () => void> = {};
		const at = {hash, pathname: '/play/', search: '?match=7'};
		const history = {
			state: {router: 1},
			replaceState: (state: unknown, _: string, url: string) => {
				expect(state).toBe(history.state);
				at.hash = new URL(url, 'https://game.example').hash;
				bar.push(url);
			},
		};
		const bar: string[] = [];
		const listened: string[] = [];
		return {
			bar,
			listened,
			paste(next: string) {
				at.hash = next;
				listeners.hashchange?.();
			},
			target: {
				location: at,
				history: history as unknown as History,
				addEventListener: (
					type: string,
					listener: () => void,
					{capture}: {capture: boolean},
				) => {
					expect(capture).toBe(true);
					listened.push(type);
					listeners[type] = listener;
				},
			},
		};
	}

	it('leave the address bar at once, and are given once', () => {
		const t = tab('#private=whatever');
		const arrivals = createArrivals();
		arrivals.install(t.target);
		expect(t.bar).toEqual(['/play/?match=7']);
		expect(arrivals.take()).toBe('#private=whatever');
		expect(arrivals.take()).toBeUndefined();
	});

	it('are read again in a tab that already shows the app', () => {
		const t = tab('#rules');
		const arrivals = createArrivals();
		arrivals.install(t.target);
		expect(t.bar).toEqual([]);
		expect(arrivals.take()).toBeUndefined();
		const opened: unknown[] = [];
		const stop = arrivals.onArrival(() => opened.push(arrivals.take()));
		t.paste('#private=one');
		expect(opened).toEqual(['#private=one']);
		expect(t.bar).toEqual(['/play/?match=7']);
		t.paste('#other');
		stop();
		t.paste('#private=two');
		expect(opened).toHaveLength(1);
	});
});

describe('the players of a browser', () => {
	it('are all kept, whichever plays', () => {
		const [one, two] = [generateMnemonic(english), generateMnemonic(english)];
		const storage = memory({[KEY]: one, 'burner-wallet:selected': '0x01'});
		switchPlayer(storage, OTHERS, two);
		expect(currentPhrase(storage)).toBe(two);
		expect(storage.getItem('burner-wallet:selected')).toBeNull();
		expect(otherPhrases(storage, OTHERS)).toEqual([one]);
		switchPlayer(storage, OTHERS, two);
		switchPlayer(storage, OTHERS, one);
		expect(currentPhrase(storage)).toBe(one);
		expect(otherPhrases(storage, OTHERS)).toEqual([two]);
		expect(otherPhrases(memory(), OTHERS)).toEqual([]);
		expect(otherPhrases(memory({[OTHERS]: 'not a list'}), OTHERS)).toEqual([]);
	});

	it('are all kept when the browser refuses a write half way', () => {
		for (const refusedAt of [1, 2, 3]) {
			const storage = memory({[KEY]: 'one', [OTHERS]: '["two"]'});
			let writes = 0;
			const failing = {
				...storage,
				setItem: (k: string, v: string) => {
					if (++writes === refusedAt) throw new Error('full');
					storage.setItem(k, v);
				},
			};
			expect(() => switchPlayer(failing, OTHERS, 'two')).toThrow('full');
			expect(
				new Set([currentPhrase(storage), ...otherPhrases(storage, OTHERS)]),
			).toEqual(new Set(['one', 'two']));
		}
	});
});
