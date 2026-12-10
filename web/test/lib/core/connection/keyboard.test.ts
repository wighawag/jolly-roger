// DF15: Firefox for Android keeps a tab's layout viewport taller than the screen
// when a popup opened with the keyboard up closes its own keyboard (the code of
// the sign-in by email). Measured on a Pixel 8a: blurring on submit and opening
// the popup 70ms later still broke it; waiting for the keyboard to go (180ms)
// did not.
import {describe, expect, it, vi} from 'vitest';
import {
	afterKeyboardCloses,
	type KeyboardWindow,
} from '#lib/core/connection/keyboard.js';

function fakeWindow(options: {visible: number; focused: boolean}) {
	const listeners = new Set<() => void>();
	const field = {tagName: 'INPUT', type: 'email', blur: vi.fn()};
	const win = {
		innerHeight: 761,
		visualViewport: {
			height: options.visible,
			addEventListener: (_: string, fn: () => void) => listeners.add(fn),
			removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
		},
		document: {activeElement: options.focused ? field : null},
		setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
		clearTimeout: (id: unknown) => clearTimeout(id as any),
	};
	return {
		win: win as unknown as KeyboardWindow,
		field,
		resize(height: number) {
			win.visualViewport.height = height;
			for (const fn of [...listeners]) fn();
		},
		listeners,
	};
}

describe('afterKeyboardCloses', () => {
	it('runs at once, in the same call, with no keyboard up', () => {
		const {win, field} = fakeWindow({visible: 761, focused: true});
		const run = vi.fn();
		afterKeyboardCloses(win, run);
		expect(run).toHaveBeenCalledTimes(1);
		expect(field.blur).toHaveBeenCalled();
	});

	it('runs at once with nothing focused', () => {
		const {win} = fakeWindow({visible: 442, focused: false});
		const run = vi.fn();
		afterKeyboardCloses(win, run);
		expect(run).toHaveBeenCalledTimes(1);
	});

	it('with the keyboard up, lets go of the field and runs once it has gone', () => {
		const fake = fakeWindow({visible: 442, focused: true});
		const run = vi.fn();
		afterKeyboardCloses(fake.win, run);
		expect(fake.field.blur).toHaveBeenCalled();
		expect(run).not.toHaveBeenCalled();
		fake.resize(600); // closing
		expect(run).not.toHaveBeenCalled();
		fake.resize(761);
		expect(run).toHaveBeenCalledTimes(1);
		expect(fake.listeners.size).toBe(0);
		fake.resize(442);
		fake.resize(761);
		expect(run).toHaveBeenCalledTimes(1);
	});

	it('runs anyway after 500ms if the keyboard does not go', () => {
		vi.useFakeTimers();
		try {
			const fake = fakeWindow({visible: 442, focused: true});
			const run = vi.fn();
			afterKeyboardCloses(fake.win, run);
			vi.advanceTimersByTime(499);
			expect(run).not.toHaveBeenCalled();
			vi.advanceTimersByTime(1);
			expect(run).toHaveBeenCalledTimes(1);
			expect(fake.listeners.size).toBe(0);
			fake.resize(761);
			expect(run).toHaveBeenCalledTimes(1);
		} finally {
			vi.useRealTimers();
		}
	});

	it('runs at once with no window (prerendering) or no visualViewport', () => {
		const run = vi.fn();
		afterKeyboardCloses(undefined, run);
		const {win} = fakeWindow({visible: 442, focused: true});
		afterKeyboardCloses({...win, visualViewport: undefined}, run);
		expect(run).toHaveBeenCalledTimes(2);
	});
});
