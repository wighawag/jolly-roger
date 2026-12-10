// DF15: Firefox for Android keeps a tab's layout viewport taller than the screen
// when a popup opened with the keyboard up closes its own keyboard (the code of
// the sign-in by email). Measured on a Pixel 8a: blurring on submit and opening
// the popup 70ms later still broke it; waiting for the keyboard to go (180ms)
// did not.
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
	createKeyboardGate,
	KEYBOARD_WAIT_MS,
	type KeyboardWindow,
} from '#lib/core/connection/keyboard.js';

function fakeWindow(visible: number) {
	const field = {blur: vi.fn()};
	const win = {
		innerHeight: 761,
		visualViewport: {height: visible},
		document: {activeElement: field},
		setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
	};
	return {win: win as KeyboardWindow, field, viewport: win.visualViewport};
}

describe('createKeyboardGate', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('with no keyboard up, lets go of the field and runs in the same call', () => {
		const {win, field} = fakeWindow(761);
		const run = vi.fn();
		createKeyboardGate(win)(run);
		expect(field.blur).toHaveBeenCalled();
		expect(run).toHaveBeenCalledTimes(1);
	});

	it('takes a toolbar for what it is, not a keyboard', () => {
		const {win} = fakeWindow(700);
		const run = vi.fn();
		createKeyboardGate(win)(run);
		expect(run).toHaveBeenCalledTimes(1);
	});

	it('with the keyboard up, runs from a timer once it has gone', () => {
		const {win, field, viewport} = fakeWindow(442);
		const run = vi.fn();
		createKeyboardGate(win)(run);
		expect(field.blur).toHaveBeenCalled();
		expect(run).not.toHaveBeenCalled();
		vi.advanceTimersByTime(75);
		expect(run).not.toHaveBeenCalled();
		viewport.height = 761;
		vi.advanceTimersByTime(25);
		expect(run).toHaveBeenCalledTimes(1);
		vi.advanceTimersByTime(KEYBOARD_WAIT_MS);
		expect(run).toHaveBeenCalledTimes(1);
	});

	it(`runs anyway after ${KEYBOARD_WAIT_MS}ms if the keyboard does not go`, () => {
		const {win} = fakeWindow(442);
		const run = vi.fn();
		createKeyboardGate(win)(run);
		vi.advanceTimersByTime(KEYBOARD_WAIT_MS - 1);
		expect(run).not.toHaveBeenCalled();
		vi.advanceTimersByTime(25);
		expect(run).toHaveBeenCalledTimes(1);
	});

	it('ignores a second call while the first waits, then takes the next', () => {
		const {win, viewport} = fakeWindow(442);
		const gate = createKeyboardGate(win);
		const first = vi.fn();
		const second = vi.fn();
		gate(first);
		gate(second);
		viewport.height = 761;
		vi.advanceTimersByTime(25);
		expect(first).toHaveBeenCalledTimes(1);
		expect(second).not.toHaveBeenCalled();
		const third = vi.fn();
		gate(third);
		expect(third).toHaveBeenCalledTimes(1);
	});

	it('runs at once with no window (prerendering) or no visualViewport', () => {
		const run = vi.fn();
		createKeyboardGate(undefined)(run);
		const {win} = fakeWindow(442);
		createKeyboardGate({...win, visualViewport: undefined})(run);
		expect(run).toHaveBeenCalledTimes(2);
	});
});
