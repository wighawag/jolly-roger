import {describe, expect, it} from 'vitest';
import {createPublicClient, custom, type EIP1193RequestFn} from 'viem';

/**
 * A RECEIPT ASKED OF A NODE THAT HAS NOT HEARD OF IT YET. A public address is
 * several nodes, so the transaction and its block may be known while the receipt
 * still comes back empty. viem before 2.57.17 gave up at the third such answer
 * ("could not be found"), and a turn that had gone through was shown as failed.
 */
const HASH = `0x${'ab'.repeat(32)}` as const;
const BLOCK_HASH = `0x${'cd'.repeat(32)}` as const;
const ADDRESS = `0x${'11'.repeat(20)}` as const;

/** A chain that moves on, and a node that has no receipt for the first `late` questions. */
function aNodeThatIsLate(late: number) {
	let asked = 0;
	let head = 100;
	const transaction = {
		hash: HASH,
		blockHash: BLOCK_HASH,
		blockNumber: '0x64',
		transactionIndex: '0x0',
		from: ADDRESS,
		to: ADDRESS,
		nonce: '0x0',
		gas: '0x5208',
		gasPrice: '0x1',
		value: '0x0',
		input: '0x',
		type: '0x0',
		v: '0x1b',
		r: '0x1',
		s: '0x1',
	};
	const request = (async ({method}: {method: string}) => {
		switch (method) {
			case 'eth_blockNumber':
				return `0x${(head++).toString(16)}`;
			case 'eth_getTransactionByHash':
				return transaction;
			case 'eth_getBlockByNumber':
				return {
					number: '0x64',
					hash: BLOCK_HASH,
					timestamp: '0x1',
					transactions: [transaction],
				};
			case 'eth_getTransactionReceipt':
				return ++asked <= late
					? null
					: {
							transactionHash: HASH,
							transactionIndex: '0x0',
							blockHash: BLOCK_HASH,
							blockNumber: '0x64',
							from: ADDRESS,
							to: ADDRESS,
							cumulativeGasUsed: '0x5208',
							gasUsed: '0x5208',
							effectiveGasPrice: '0x1',
							contractAddress: null,
							logs: [],
							logsBloom: '0x',
							status: '0x1',
							type: '0x0',
						};
		}
		throw new Error(`unexpected ${method}`);
	}) as EIP1193RequestFn;
	return createPublicClient({
		transport: custom({request}, {retryCount: 0}),
		pollingInterval: 5,
		cacheTime: 0,
	});
}

describe('the receipt of a transaction that went through', () => {
	it.each([0, 3, 10, 40])(
		'is waited for through %i late answers',
		async (late) => {
			const receipt = await aNodeThatIsLate(late).waitForTransactionReceipt({
				hash: HASH,
				timeout: 4_000,
			});
			expect(receipt.status).toBe('success');
		},
	);
});
