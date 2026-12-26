import {describe, it, expect} from 'vitest';
import {
	InvalidInputRpcError,
	RpcRequestError,
	UserRejectedRequestError,
} from 'viem';
import {getTransactionError} from 'viem/utils';
import {
	deriveMinGasPrice,
	deriveCancelGasPrice,
	toReplacementErrorMessage,
} from '../../../../src/lib/ui/pending-operation/operation-actions';
import {InsufficientFundsError} from '../../../../src/lib/core/transaction';
import type {OnchainOperation} from '../../../../src/lib/account/AccountData';

function operationWithGasParameters(
	...gasParameters: unknown[]
): OnchainOperation {
	return {
		attempts: gasParameters.map((params) => ({gasParameters: params})),
	} as unknown as OnchainOperation;
}

describe('deriveMinGasPrice', () => {
	it('returns undefined for a null operation', () => {
		expect(deriveMinGasPrice(null)).toBeUndefined();
	});

	it('reads EIP-1559 fields', () => {
		const op = operationWithGasParameters({
			maxFeePerGas: 100n,
			maxPriorityFeePerGas: 10n,
		});
		expect(deriveMinGasPrice(op)).toEqual({
			maxFeePerGas: 100n,
			maxPriorityFeePerGas: 10n,
		});
	});

	it('falls back to legacy gasPrice for both fields', () => {
		const op = operationWithGasParameters({gasPrice: 50n});
		expect(deriveMinGasPrice(op)).toEqual({
			maxFeePerGas: 50n,
			maxPriorityFeePerGas: 50n,
		});
	});

	it('returns undefined when no fee info is present', () => {
		expect(deriveMinGasPrice(operationWithGasParameters({}))).toBeUndefined();
		expect(deriveMinGasPrice(operationWithGasParameters())).toBeUndefined();
	});

	/**
	 * THE FLOOR IS THE MAXIMUM ACROSS ATTEMPTS, NOT THE LAST ONE.
	 *
	 * A replacement only replaces if it outbids every transaction already at that
	 * nonce, so the constraint is the largest fee any attempt paid. "The last
	 * one" would agree here most of the time and only most: nothing in the type
	 * guarantees the array is in dispatch order, and a floor taken from a cheaper
	 * attempt is accepted by the form and then rejected by the node as an
	 * underpriced replacement. Hence the deliberately UNSORTED fixtures below.
	 */
	it('takes the highest fee across attempts, whatever their order', () => {
		expect(
			deriveMinGasPrice(
				operationWithGasParameters(
					{maxFeePerGas: 100n, maxPriorityFeePerGas: 10n},
					{maxFeePerGas: 300n, maxPriorityFeePerGas: 30n},
					{maxFeePerGas: 200n, maxPriorityFeePerGas: 20n},
				),
			),
		).toEqual({maxFeePerGas: 300n, maxPriorityFeePerGas: 30n});

		// The largest is FIRST, so "the last one" would under-report it.
		expect(
			deriveMinGasPrice(
				operationWithGasParameters(
					{maxFeePerGas: 500n, maxPriorityFeePerGas: 50n},
					{maxFeePerGas: 200n, maxPriorityFeePerGas: 20n},
				),
			),
		).toEqual({maxFeePerGas: 500n, maxPriorityFeePerGas: 50n});
	});

	it('maximises the two fields independently, across mixed attempt types', () => {
		// A legacy attempt states one price that serves as both, so the highest
		// cap and the highest tip can come from different attempts.
		expect(
			deriveMinGasPrice(
				operationWithGasParameters(
					{maxFeePerGas: 400n, maxPriorityFeePerGas: 5n},
					{gasPrice: 90n},
				),
			),
		).toEqual({maxFeePerGas: 400n, maxPriorityFeePerGas: 90n});
	});

	it('ignores an attempt that states no fee at all', () => {
		// A resubmit migrated from a v1 record carries no gas parameters. It must
		// not drag the floor down to undefined for the attempts that do have one.
		expect(
			deriveMinGasPrice(
				operationWithGasParameters(
					{},
					{maxFeePerGas: 100n, maxPriorityFeePerGas: 10n},
				),
			),
		).toEqual({maxFeePerGas: 100n, maxPriorityFeePerGas: 10n});
	});
});

describe('deriveCancelGasPrice', () => {
	const price = (maxFeePerGas: bigint, maxPriorityFeePerGas: bigint) => ({
		maxFeePerGas,
		maxPriorityFeePerGas,
	});

	it('uses the fast price when it is far enough above the original', () => {
		expect(
			deriveCancelGasPrice(price(1000n, 100n), price(3000n, 300n)),
		).toEqual(price(3000n, 300n));
	});

	it('raises the original by the replacement minimum when it is at least the fast price', () => {
		// 1 wei more was the bug: hardhat and geth both want 10%.
		expect(
			deriveCancelGasPrice(price(1000n, 100n), price(1000n, 100n)),
		).toEqual(price(1125n, 113n));
		expect(
			deriveCancelGasPrice(price(2000n, 200n), price(1000n, 100n)),
		).toEqual(price(2250n, 225n));
	});

	it('holds a fast price just above the original to the same minimum', () => {
		expect(
			deriveCancelGasPrice(price(1000n, 100n), price(1050n, 101n)),
		).toEqual(price(1125n, 113n));
	});

	it('raises each field on its own', () => {
		// A node checks the priority fee too, however high the cap is.
		expect(
			deriveCancelGasPrice(price(1000n, 100n), price(3000n, 100n)),
		).toEqual(price(3000n, 113n));
		expect(
			deriveCancelGasPrice(price(1000n, 100n), price(1000n, 300n)),
		).toEqual(price(1125n, 300n));
	});

	it('follows the replacement policy it is given', () => {
		expect(
			deriveCancelGasPrice(price(1000n, 100n), price(1000n, 100n), {
				percent: 100,
			}),
		).toEqual(price(2000n, 200n));
	});

	it('copes without an original fee, and without a network price', () => {
		expect(deriveCancelGasPrice(undefined, price(1000n, 100n))).toEqual(
			price(1000n, 100n),
		);
		expect(deriveCancelGasPrice(price(1000n, 100n), undefined)).toEqual(
			price(1125n, 113n),
		);
		expect(deriveCancelGasPrice(undefined, undefined)).toEqual(price(1n, 1n));
	});
});

describe('toReplacementErrorMessage', () => {
	it('returns null for an insufficient-funds dismissal', () => {
		expect(
			toReplacementErrorMessage(new InsufficientFundsError(0n, 1n), 'fallback'),
		).toBeNull();
	});

	it('maps user-rejection code 4001', () => {
		expect(toReplacementErrorMessage({code: 4001}, 'fallback')).toBe(
			'Transaction rejected by user',
		);
	});

	it('maps nonce conflicts from the message', () => {
		expect(
			toReplacementErrorMessage({message: 'nonce too low'}, 'fallback'),
		).toBe('Nonce conflict - transaction may have already been processed');
	});

	/**
	 * What a send really rejects with: the node's answer, wrapped by viem in an
	 * error whose `message` also lists the request, `nonce` included.
	 */
	const sendFailure = (code: number, message: string) => {
		const request = new RpcRequestError({
			body: {method: 'eth_sendTransaction'},
			error: {code, message},
			url: 'http://localhost',
		});
		const err = getTransactionError(
			code === 4001
				? new UserRejectedRequestError(request)
				: new InvalidInputRpcError(request),
			{account: null, nonce: 7, to: `0x${'11'.repeat(20)}`} as never,
		);
		expect(err.message).toContain('nonce');
		return err;
	};

	it.each([
		// hardhat, whose wording names the nonce
		'Replacement transaction underpriced. A gasPrice/maxFeePerGas of at least 15011282425 is necessary to replace the existing transaction with nonce 0.',
		// geth
		'replacement transaction underpriced',
	])('says a refused replacement was refused for its fee: %s', (message) => {
		for (const err of [{message}, sendFailure(-32000, message)]) {
			const shown = toReplacementErrorMessage(err, 'fallback');
			expect(shown).toMatch(/fee is not far enough above/);
			expect(shown).not.toMatch(/nonce/i);
		}
	});

	it('still recognises a nonce already used, through viem', () => {
		expect(
			toReplacementErrorMessage(
				sendFailure(-32000, 'nonce too low: next nonce 8, tx nonce 7'),
				'fallback',
			),
		).toBe('Nonce conflict - transaction may have already been processed');
	});

	it('does not take the nonce of the request for a nonce conflict', () => {
		expect(
			toReplacementErrorMessage(
				sendFailure(4001, 'User rejected the request.'),
				'fallback',
			),
		).toBe('Transaction rejected by user');
		const other = toReplacementErrorMessage(
			sendFailure(-32000, 'the pool is full'),
			'fallback',
		);
		expect(other).not.toMatch(/nonce/i);
		// One sentence, not the request dump.
		expect(other).not.toContain('Request Arguments');
	});

	it('uses the error message, then the fallback', () => {
		expect(toReplacementErrorMessage({message: 'boom'}, 'fallback')).toBe(
			'boom',
		);
		expect(toReplacementErrorMessage({}, 'fallback')).toBe('fallback');
	});
});
