import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {createPublicClient, custom, type Transport} from 'viem';
import {
	createChainClock,
	keepChainClock,
} from '#lib/core/connection/chain-clock.js';
import {
	atPresentTime,
	transportAtPresentTime,
} from '#lib/core/connection/present-time.js';

const NOW = 1_900_000_000;
const hex = (value: number) => `0x${value.toString(16)}`;
const TO = '0x0000000000000000000000000000000000000001';
const onDemand = {properties: {blocksOnDemand: true}};

type Asked = {method: string; params?: unknown};

/** A node whose last block is `age` seconds old, and what it was asked. */
function node(
	options: {
		age?: number;
		answer?: (args: Asked) => unknown;
	} = {},
) {
	const asked: Asked[] = [];
	return {
		asked,
		request: async (args: Asked): Promise<unknown> => {
			asked.push(args);
			const answer = options.answer?.(args);
			if (answer !== undefined) return answer;
			if (args.method === 'eth_getBlockByNumber') {
				return {number: '0x5', timestamp: hex(NOW - (options.age ?? 290))};
			}
			return '0x1';
		},
	};
}

const look = {method: 'eth_getBlockByNumber', params: ['latest', false]};
const call = {to: TO, data: '0x12345678'};
const refusal = (code: number, message = 'refused') =>
	Object.assign(new Error(message), {code});

describe('reads as of now', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.setSystemTime(NOW * 1000);
	});
	afterEach(() => vi.useRealTimers());

	it('leaves the provider of any other chain as it is', () => {
		const provider = node();
		expect(atPresentTime(provider, createChainClock({}))).toBe(provider);
		const transport = custom(provider) as Transport;
		expect(transportAtPresentTime(transport, {})).toBe(transport);
	});

	it.each(['eth_call', 'eth_estimateGas'])(
		'%s at latest carries the time, whether or not it names the block',
		async (method) => {
			const provider = node();
			const {request} = atPresentTime(provider, createChainClock(onDemand));
			await request({method, params: [call, 'latest']});
			vi.setSystemTime((NOW + 7.8) * 1000);
			await request({method, params: [call]});
			expect(provider.asked).toEqual([
				look,
				{method, params: [call, 'latest', {}, {time: hex(NOW)}]},
				{method, params: [call, 'latest', {}, {time: hex(NOW + 7)}]},
			]);
		},
	);

	it('keeps the overrides a call brings, and its time if it has one', async () => {
		const provider = node();
		const {request} = atPresentTime(provider, createChainClock(onDemand));
		const state = {[TO]: {balance: '0x1'}};
		const timed = [call, 'latest', state, {time: '0x1'}];
		await request({method: 'eth_call', params: timed});
		await request({
			method: 'eth_call',
			params: [call, 'latest', state, {number: '0x9'}],
		});
		expect(provider.asked).toEqual([
			{method: 'eth_call', params: timed},
			look,
			{
				method: 'eth_call',
				params: [call, 'latest', state, {number: '0x9', time: hex(NOW)}],
			},
		]);
	});

	it('leaves alone a call at a block by its number, and every other request', async () => {
		const provider = node();
		const {request} = atPresentTime(provider, createChainClock(onDemand));
		const others = [
			{method: 'eth_call', params: [call, '0x5']},
			{method: 'eth_call', params: [call, 'pending']},
			{method: 'eth_call', params: [call, {blockHash: '0xab'}]},
			{method: 'eth_getBlockByNumber', params: ['0x5', false]},
			{method: 'eth_getBalance', params: [TO, 'latest']},
			{method: 'eth_sendRawTransaction', params: ['0x02']},
			{method: 'eth_sendTransaction', params: [{to: TO}]},
			{method: 'eth_fillTransaction', params: [{to: TO, gas: '0x5208'}]},
			{method: 'eth_blockNumber'},
		];
		for (const other of others) await request(other);
		expect(provider.asked).toEqual(others);
	});

	it('looks at the chain once, before the first answer of a slow device', async () => {
		vi.setSystemTime((NOW - 3600) * 1000);
		const provider = node({age: 0});
		const {request} = atPresentTime(provider, createChainClock(onDemand));
		await Promise.all([
			request({method: 'eth_call', params: [call, 'latest']}),
			request({method: 'eth_call', params: [call, 'latest']}),
		]);
		const read = {
			method: 'eth_call',
			params: [call, 'latest', {}, {time: hex(NOW)}],
		};
		expect(provider.asked).toEqual([look, read, read]);
	});

	it('reads by the device when that look fails', async () => {
		const provider = node({
			answer: ({method}) => {
				if (method === 'eth_getBlockByNumber') throw refusal(-32000);
				return undefined;
			},
		});
		const {request} = atPresentTime(provider, createChainClock(onDemand));
		await expect(request({method: 'eth_call', params: [call]})).resolves.toBe(
			'0x1',
		);
	});

	it.each([
		['by its code', refusal(-32602, 'too many arguments, want at most 2')],
		['inside another error', {code: -32603, cause: refusal(-32602)}],
		[
			'as a wallet wraps it',
			{code: -32603, data: {originalError: {code: -32602}}},
		],
	])('asks again without the time what refuses it, %s', async (_, error) => {
		const provider = node({
			answer: ({params}) => {
				if ((params as unknown[]).length > 2) throw error;
				return undefined;
			},
		});
		const {request} = atPresentTime(provider, createChainClock(onDemand));
		const plain = {method: 'eth_call', params: [call, 'latest']};
		await expect(request(plain)).resolves.toBe('0x1');
		expect(provider.asked.at(-1)).toEqual(plain);
	});

	it('does not ask again what the contract refuses', async () => {
		const reverted = refusal(3, 'execution reverted');
		const provider = node({
			answer: ({method}) => {
				if (method === 'eth_estimateGas') throw reverted;
				return undefined;
			},
		});
		const {request} = atPresentTime(provider, createChainClock(onDemand));
		await expect(
			request({method: 'eth_estimateGas', params: [call]}),
		).rejects.toBe(reverted);
		expect(provider.asked).toHaveLength(2);
	});

	it('estimates as of now what is to be filled without gas', async () => {
		const provider = node({
			answer: ({method}) =>
				method === 'eth_estimateGas' ? '0xabcd' : undefined,
		});
		const {request} = atPresentTime(provider, createChainClock(onDemand));
		await request({method: 'eth_fillTransaction', params: [call]});
		expect(provider.asked.slice(1)).toEqual([
			{
				method: 'eth_estimateGas',
				params: [call, 'latest', {}, {time: hex(NOW)}],
			},
			{method: 'eth_fillTransaction', params: [{...call, gas: '0xabcd'}]},
		]);
	});

	it('learns the time from the blocks the client reads', async () => {
		vi.setSystemTime((NOW + 600) * 1000);
		let block = {number: '0x5', timestamp: hex(NOW - 50)};
		const provider = node({
			answer: ({method}) =>
				method === 'eth_getBlockByNumber' ? block : undefined,
		});
		const clock = createChainClock(onDemand)!;
		const {request} = atPresentTime(provider, clock);
		await request(look);
		block = {number: '0x6', timestamp: hex(NOW)};
		await request(look);
		expect(clock.now()).toBe(NOW + 1);
	});

	it('is what a client over it asks, and one with a transport of its own', async () => {
		const provider = node();
		const clock = createChainClock(onDemand)!;
		const client = createPublicClient({
			transport: custom(atPresentTime(provider, clock)),
		});
		keepChainClock(client, clock);
		await client.call({to: TO, data: '0x12345678'});

		const itsOwn = node();
		const other = createPublicClient({
			transport: transportAtPresentTime(custom(itsOwn), client),
		});
		await other.estimateGas({to: TO, data: '0x12345678'});
		for (const {asked} of [provider, itsOwn]) {
			const [, block, state, overrides] = asked.at(-1)!.params as unknown[];
			expect([block, state, overrides]).toEqual([
				'latest',
				{},
				{time: hex(NOW)},
			]);
		}
	});

	describe('when the node says the time', () => {
		const read = {method: 'eth_call', params: [call, 'latest']};
		const timeOf = (asked: Asked | undefined) =>
			Number((asked!.params as [0, 0, 0, {time: string}])[3].time);

		it('has it before the first answer, however wrong the device', async () => {
			vi.setSystemTime((NOW + 86_400) * 1000);
			const provider = node();
			const askTime = vi.fn(async () => ({
				seconds: NOW,
				asked: Date.now(),
				answered: Date.now(),
			}));
			const clock = createChainClock(onDemand);
			const {request} = atPresentTime(provider, clock, askTime);
			await Promise.all([request(read), request(read)]);
			expect(askTime).toHaveBeenCalledOnce();
			expect(timeOf(provider.asked.at(-1))).toBe(NOW);
			expect(timeOf(provider.asked.at(-2))).toBe(NOW);

			// asked again after a while, without a read waiting for it
			vi.setSystemTime((NOW + 86_461) * 1000);
			await request(read);
			expect(askTime).toHaveBeenCalledTimes(2);
		});

		it('does not ask again one that does not say it', async () => {
			const provider = node();
			const askTime = vi.fn(async () => undefined);
			const clock = createChainClock(onDemand);
			const {request} = atPresentTime(provider, clock, askTime);
			await request(read);
			vi.setSystemTime((NOW + 600) * 1000);
			await request(read);
			expect(askTime).toHaveBeenCalledOnce();
			expect(timeOf(provider.asked.at(-1))).toBe(NOW + 600);
		});

		it('reads by the device while it is away, and asks again', async () => {
			const provider = node();
			const askTime = vi.fn(async () => {
				throw new Error('away');
			});
			const clock = createChainClock(onDemand);
			const {request} = atPresentTime(provider, clock, askTime);
			await request(read);
			expect(timeOf(provider.asked.at(-1))).toBe(NOW);
			vi.setSystemTime((NOW + 61) * 1000);
			await request(read);
			expect(askTime).toHaveBeenCalledTimes(2);
		});
	});
});
