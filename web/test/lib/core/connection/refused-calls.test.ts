import {describe, expect, it} from 'vitest';
import {createRefusedCalls} from '#lib/core/connection/refused-calls.js';

const A = `0x${'aB'.repeat(20)}` as const;
const B = `0x${'cd'.repeat(20)}` as const;
const request = async () => undefined;

async function refuse(
	calls: ReturnType<typeof createRefusedCalls>,
	method: string,
	to: `0x${string}`,
	data: `0x${string}` = '0x',
	code = 3,
) {
	const failure = Object.assign(new Error('refused'), {code});
	const answer = Promise.reject(failure);
	await expect(
		calls.watch(answer, {method, params: [{to, data}]}, request),
	).rejects.toBe(failure);
}

describe('the calls that were refused', () => {
	it('gives the one a text names the contract of, however it is written', async () => {
		const calls = createRefusedCalls();
		await refuse(calls, 'eth_estimateGas', A, '0x01');
		await refuse(calls, 'eth_estimateGas', B, '0x02');
		const found = calls.in(`it reverted\n address: ${A.toLowerCase()}`);
		expect(found?.call.data).toBe('0x01');
		expect(found?.request).toBe(request);
		expect(calls.in('it reverted')).toBeUndefined();
	});

	it('gives the last send, before a read that failed since', async () => {
		const calls = createRefusedCalls();
		await refuse(calls, 'eth_estimateGas', A, '0x01');
		await refuse(calls, 'eth_sendTransaction', A, '0x02');
		await refuse(calls, 'eth_call', A, '0x03');
		expect(calls.in(A)?.call.data).toBe('0x02');
	});

	it('keeps no call its user refused, none that worked, and nothing else', async () => {
		const calls = createRefusedCalls();
		await refuse(calls, 'eth_sendTransaction', A, '0x', 4001);
		await refuse(calls, 'eth_getBalance', A);
		await calls.watch(
			Promise.resolve('0x'),
			{method: 'eth_call', params: [{to: A}]},
			request,
		);
		expect(calls.in(A)).toBeUndefined();
	});

	it('keeps a few', async () => {
		const calls = createRefusedCalls();
		await refuse(calls, 'eth_estimateGas', B);
		for (let i = 0; i < 20; i++) await refuse(calls, 'eth_estimateGas', A);
		expect(calls.in(B)).toBeUndefined();
	});
});
