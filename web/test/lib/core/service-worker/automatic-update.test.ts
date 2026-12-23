import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {handleAutomaticUpdate} from '../../../../src/lib/core/service-worker/utils';

/**
 * EVERY UPDATE CHECK MAY BE REFUSED: a worker whose install failed has its
 * registration dropped by the browser, and `update()` on it then rejects
 * ("the registration has been uninstalled"), as it does with no network. Nobody
 * awaits these checks, so each one has to take its own rejection.
 */
describe('handleAutomaticUpdate', () => {
	const unhandled = vi.fn();
	let timer: ReturnType<typeof handleAutomaticUpdate> | undefined;

	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal('window', new EventTarget());
		vi.stubGlobal(
			'document',
			Object.assign(new EventTarget(), {visibilityState: 'visible'}),
		);
		unhandled.mockClear();
		process.on('unhandledRejection', unhandled);
	});
	afterEach(() => {
		process.off('unhandledRejection', unhandled);
		clearInterval(timer);
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it.each([
		['rejects', () => Promise.reject(new TypeError('uninstalled'))],
		[
			'throws',
			() => {
				throw new TypeError('no longer usable');
			},
		],
	])('takes an update() that %s, whatever asked for it', async (_, answer) => {
		// not a spy: vitest's takes the promise it hands back, which is the fault
		let asked = 0;
		const update = () => {
			asked++;
			return answer();
		};
		timer = handleAutomaticUpdate(
			{update} as unknown as ServiceWorkerRegistration,
			{idle: 1000, checks: 60_000},
		);
		expect(asked).toBe(1);

		document.dispatchEvent(new Event('visibilitychange'));
		expect(asked).toBe(2);

		vi.advanceTimersByTime(2000);
		window.dispatchEvent(new Event('focus'));
		expect(asked).toBe(3);

		vi.advanceTimersByTime(60_000);
		expect(asked).toBe(4);

		// a macrotask, after which Node reports what nobody took
		vi.useRealTimers();
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(unhandled).not.toHaveBeenCalled();
	});
});
