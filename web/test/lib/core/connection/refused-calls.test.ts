import {writable} from 'svelte/store';
import {
	encodeFunctionData,
	getContractError,
	parseAbi,
	toFunctionSelector,
	type Abi,
	type BaseError,
} from 'viem';
import {describe, expect, it, vi} from 'vitest';
import {
	calledIn,
	createRefusedCalls,
	refusedCalls,
} from '#lib/core/connection/refused-calls.js';
import {wrapProviderWithFault} from '#lib/core/connection/rpc-fault.js';

// as on the dev server: nothing is kept in another build, this one's included
vi.mock('#lib/debug/solidity/enabled.js', () => ({ENABLED: true}));

const A = `0x${'aB'.repeat(20)}` as const;
const B = `0x${'cd'.repeat(20)}` as const;
const world = {};

async function refuse(
	calls: ReturnType<typeof createRefusedCalls>,
	method: string,
	to: `0x${string}`,
	data: `0x${string}`,
	failure: object = {code: 3},
	provider: object = world,
) {
	const refusal = Object.assign(new Error('refused'), failure);
	await expect(
		calls.watch(
			Promise.reject(refusal),
			{method, params: [{to, data}]},
			provider,
		),
	).rejects.toBe(refusal);
}
const keeping = () => createRefusedCalls({isKept: true});

describe('the calls that were refused', () => {
	it('gives the last one of a function of a contract, a send or a read', async () => {
		const calls = keeping();
		await refuse(calls, 'eth_sendTransaction', A, '0x11111111aa');
		await refuse(calls, 'eth_call', A, '0x11111111bb');
		await refuse(calls, 'eth_call', A, '0x22222222');
		await refuse(calls, 'eth_estimateGas', B, '0x11111111cc');
		const found = calls.find({to: A.toLowerCase(), data: '0x11111111'}, world);
		expect(found?.call.data).toBe('0x11111111bb');
		expect(calls.find({to: A, data: '0x33333333'}, world)).toBeUndefined();
	});

	it('gives none of another world, whose contracts have the same addresses', async () => {
		const calls = keeping();
		await refuse(calls, 'eth_estimateGas', A, '0x11111111', {}, {other: 1});
		expect(calls.find({to: A, data: '0x11111111'}, world)).toBeUndefined();
	});

	it('gives none from before the attempt that failed', async () => {
		const calls = keeping();
		await refuse(calls, 'eth_estimateGas', A, '0x11111111');
		const called = {to: A, data: '0x11111111'};
		expect(calls.find(called, world, Date.now() + 1)).toBeUndefined();
		expect(calls.find(called, world, Date.now() - 1000)).toBeDefined();
	});

	it('keeps none its user refused, none that worked, and nothing else', async () => {
		const calls = keeping();
		await refuse(calls, 'eth_sendTransaction', A, '0x', {code: 4001});
		await refuse(calls, 'eth_sendTransaction', A, '0x', {
			code: -32603,
			data: {originalError: {code: 4001}},
		});
		await refuse(calls, 'eth_getBalance', A, '0x');
		const args = {method: 'eth_call', params: [{to: A}]};
		await calls.watch(Promise.resolve('0x'), args, world);
		// a provider that gives no promise is left as it is
		expect(calls.watch('0x', args, world)).toBe('0x');
		expect(calls.find({to: A, data: '0x'}, world)).toBeUndefined();
	});

	it('keeps a few, and none in a build without the debugger', async () => {
		const calls = keeping();
		await refuse(calls, 'eth_estimateGas', B, '0x');
		for (let i = 0; i < 20; i++)
			await refuse(calls, 'eth_estimateGas', A, '0x');
		expect(calls.find({to: B, data: '0x'}, world)).toBeUndefined();
		const none = createRefusedCalls({isKept: false});
		await refuse(none, 'eth_estimateGas', A, '0x');
		expect(none.find({to: A, data: '0x'}, world)).toBeUndefined();
	});

	it('hears of them from the provider every client goes through', async () => {
		const provider = {
			request: async (_: {method: string; params?: unknown}) => {
				throw new Error('refused');
			},
		};
		const wrapped = wrapProviderWithFault(provider, writable(false));
		const params = [{to: A, data: '0x12345678'}];
		await expect(
			wrapped.request({method: 'eth_estimateGas', params}),
		).rejects.toThrow('refused');
		expect(
			refusedCalls.find({to: A, data: '0x12345678'}, provider)?.call,
		).toEqual(params[0]);
	});
});

describe('what an error of viem says was called', () => {
	const abi = parseAbi([
		'struct Move {uint64 from; uint64 to;}',
		'function reveal(address player, Move[] moves, bytes32 secret)',
	]);
	const args = [B, [{from: 1n, to: 2n}], `0x${'11'.repeat(32)}`] as const;
	const error = getContractError(new Error('no') as BaseError, {
		abi,
		address: A,
		args,
		functionName: 'reveal',
	});

	it('is the contract and the function, and no address among the arguments', () => {
		const called = calledIn(error.message);
		expect(called?.to).toBe(A.toLowerCase());
		const data = encodeFunctionData({abi, functionName: 'reveal', args});
		expect(called?.data).toBe(data.slice(0, 10));
		expect(called?.data).toBe(toFunctionSelector(abi[0]));
	});

	it('is the call with those arguments, and not a later one with others', async () => {
		const calls = keeping();
		const abi = parseAbi(['function say(string text, uint256 n)']);
		const sayOf = (text: string) => ({
			abi,
			functionName: 'say' as const,
			args: [text, 1n] as const,
		});
		const texts = ['a', 'b', 'a, 1)\nb'];
		for (const text of texts)
			await refuse(calls, 'eth_call', A, encodeFunctionData(sayOf(text)));
		for (const text of texts) {
			const {message} = getContractError(new Error('no') as BaseError, {
				...sayOf(text),
				address: A,
			});
			expect(calls.find(calledIn(message)!, world)?.call.data).toBe(
				encodeFunctionData(sayOf(text)),
			);
		}
		// one that never reached the node was not kept, and an older one is not it
		const {message} = getContractError(new Error('no') as BaseError, {
			...sayOf('c'),
			address: A,
		});
		expect(calls.find(calledIn(message)!, world)).toBeUndefined();
	});

	it.each([
		['function go()', []],
		['function go(string text)', ['']],
	])('is the call viem writes no arguments of: %s', async (signature, args) => {
		const calls = keeping();
		const abi = parseAbi([signature] as readonly string[]) as Abi;
		const data = encodeFunctionData({abi, functionName: 'go', args});
		await refuse(calls, 'eth_call', A, data);
		const {message} = getContractError(new Error('no') as BaseError, {
			abi,
			address: A,
			args,
			functionName: 'go',
		});
		expect(message).not.toContain('args:');
		expect(calls.find(calledIn(message)!, world)?.call.data).toBe(data);
	});

	it('is the call with a struct', async () => {
		const calls = keeping();
		const data = encodeFunctionData({abi, functionName: 'reveal', args});
		await refuse(calls, 'eth_call', A, data);
		expect(calls.find(calledIn(error.message)!, world)?.call.data).toBe(data);
		// written as an app may give it: an address in small letters, a number as one
		const {message} = getContractError(new Error('no') as BaseError, {
			abi,
			address: A,
			args: [B.toLowerCase(), [{from: 1, to: 2}], args[2]],
			functionName: 'reveal',
		});
		expect(calls.find(calledIn(message)!, world)?.call.data).toBe(data);
	});

	it('is the calldata where that is what it has', () => {
		expect(
			calledIn(
				`It failed.\n\nRequest Arguments:\n  to:    ${A}\n  data:  0xabcd\n`,
			),
		).toEqual({to: A.toLowerCase(), data: '0xabcd'});
	});

	it('is nothing in an error about something else', () => {
		expect(calledIn('Address "0x123" is invalid.')).toBeUndefined();
		expect(calledIn(`it failed at ${A}`)).toBeUndefined();
	});
});
