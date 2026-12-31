import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
	CHAIN_REFUSES_AFTER_MS,
	createRefusalWatch,
	indexerSettings,
	tellingOfRefusals,
} from '#lib/indexer/indexed.js';

/**
 * A PUBLIC NODE THAT REFUSES THE CHAIN'S FIRST BLOCK (publicnode's Sepolia, as
 * an archive request): the indexer does not ask for it there, and what a node
 * refuses is seen by the tab.
 */
const settingsOf = (chainId: string) =>
	indexerSettings({
		source: {chainId, genesisHash: '0x25', contracts: []},
		finality: 12,
		worker: {kind: 'live', name: 'test'},
	});

describe('what the indexer worker is told', () => {
	it('checks the first block on a dev chain only', () => {
		for (const dev of ['31337', '1337', '313370031536000']) {
			expect(settingsOf(dev).config).toEqual({stream: {finality: 12}});
		}
		for (const other of ['11155111', '1', '9007199254740000']) {
			expect(settingsOf(other).config).toEqual({
				stream: {finality: 12},
				skipGenesisCheck: true,
			});
		}
	});

	it('leaves the source as it is, which names the stored index', () => {
		expect(settingsOf('11155111').source).toEqual({
			chainId: '11155111',
			genesisHash: '0x25',
			contracts: [],
		});
	});

	it('hands a publication to a live chain, never to a world', () => {
		const options = {
			source: {chainId: '1'},
			finality: 12,
			publication: () => ({locations: ['x']}),
		};
		const of = (kind: 'live' | 'world') =>
			indexerSettings({...options, worker: {kind, name: 'test'}});
		expect(of('live')).toHaveProperty('publication');
		expect(of('world')).not.toHaveProperty('publication');
	});
});

describe('the provider the indexer reads through', () => {
	it('answers as the one it is given, and tells of what is refused', async () => {
		const refusal = new Error('Archive requests require a personal token.');
		const watch = {refused: vi.fn(), answered: vi.fn()};
		const provider = tellingOfRefusals(
			{
				request: async ({method}: {method: string}) => {
					if (method === 'eth_getLogs') throw refusal;
					return '0x1';
				},
			} as never,
			watch,
		);
		expect(await provider.request({method: 'eth_chainId'})).toBe('0x1');
		expect(watch.answered).toHaveBeenCalledExactlyOnceWith('eth_chainId');
		expect(watch.refused).not.toHaveBeenCalled();
		await expect(
			provider.request({method: 'eth_getLogs', params: [{}]}),
		).rejects.toBe(refusal);
		expect(watch.refused).toHaveBeenCalledExactlyOnceWith(
			refusal,
			'eth_getLogs',
		);
		expect(watch.answered).toHaveBeenCalledOnce();
	});
});

describe('what the node refuses', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	it('is said once the indexer has got no further for a while, one refusal being enough', () => {
		const say = vi.fn();
		const watch = createRefusalWatch(say);
		watch.refused('no block 0', 'eth_getLogs');
		vi.advanceTimersByTime(CHAIN_REFUSES_AFTER_MS - 1);
		expect(say).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(say).toHaveBeenCalledExactlyOnceWith('no block 0');
	});

	it('is not said while the indexer moves', () => {
		const say = vi.fn();
		const watch = createRefusalWatch(say);
		for (let i = 0; i < 5; i++) {
			watch.refused('one block too far', 'eth_getLogs');
			vi.advanceTimersByTime(CHAIN_REFUSES_AFTER_MS - 1);
			watch.moved();
		}
		vi.advanceTimersByTime(CHAIN_REFUSES_AFTER_MS);
		expect(say).not.toHaveBeenCalled();
		watch.refused('pruned', 'eth_getLogs');
		expect(say).toHaveBeenCalledExactlyOnceWith('pruned');
	});

	it('is not said once stopped', () => {
		const say = vi.fn();
		const watch = createRefusalWatch(say);
		watch.refused('no block 0', 'eth_getLogs');
		watch.stop();
		vi.advanceTimersByTime(2 * CHAIN_REFUSES_AFTER_MS);
		expect(say).not.toHaveBeenCalled();
	});

	it('is not said of a request the node answered since', () => {
		const say = vi.fn();
		const watch = createRefusalWatch(say);
		watch.refused('too many requests', 'eth_getLogs');
		watch.answered('eth_chainId');
		watch.answered('eth_getLogs');
		vi.advanceTimersByTime(CHAIN_REFUSES_AFTER_MS);
		expect(say).not.toHaveBeenCalled();
	});
});
