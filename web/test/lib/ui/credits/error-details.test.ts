// DF16: Firefox's `error.stack` is only the frames (no "Name: message" line,
// Chrome has one), so the top-up flow's error details showed a stack with no
// error in it.
import {describe, expect, it} from 'vitest';
import {errorDetails} from '#lib/ui/credits/error-details.js';

/** An error whose stack is set as a given browser writes it. */
function thrown(stack: string | undefined): Error {
	const error = new TypeError('Could not fund the paying account');
	Object.defineProperty(error, 'stack', {value: stack, configurable: true});
	return error;
}

describe('errorDetails', () => {
	it("puts the error's name and message before a Firefox stack", () => {
		expect(errorDetails(thrown('fund@app.js:10:5\nclick@app.js:2:1'))).toBe(
			'TypeError: Could not fund the paying account\nfund@app.js:10:5\nclick@app.js:2:1',
		);
	});

	it('does not repeat the line a Chrome stack already starts with', () => {
		const stack =
			'TypeError: Could not fund the paying account\n    at fund (app.js:10:5)';
		expect(errorDetails(thrown(stack))).toBe(stack);
	});

	it('keeps a real V8 stack as it is, an empty message included', () => {
		const plain = new Error();
		expect(errorDetails(plain)).toBe(plain.stack);
		const real = new RangeError('too far');
		expect(errorDetails(real)).toBe(real.stack);
	});

	it('is the name and message alone with no stack', () => {
		expect(errorDetails(thrown(undefined))).toBe(
			'TypeError: Could not fund the paying account',
		);
	});

	it('reads a value that is not an Error without "[object Object]"', () => {
		expect(errorDetails({code: 4001, message: 'User rejected'})).toContain(
			'User rejected',
		);
		expect(errorDetails('boom')).toBe('boom');
	});
});
