import {afterEach, describe, expect, it, vi} from 'vitest';
import {readNodeTime} from '#lib/core/connection/node-time.js';

const answer = (headers: Record<string, string>) =>
	vi.stubGlobal('fetch', async () => new Response('{}', {headers}));

describe('the time at the node', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('is the date of its answer', async () => {
		answer({date: 'Thu, 31 Dec 2026 06:29:04 GMT'});
		const time = await readNodeTime('http://node.invalid');
		expect(time!.seconds).toBe(Date.UTC(2026, 11, 31, 6, 29, 4) / 1000);
		expect(time!.answered).toBeGreaterThanOrEqual(time!.asked);
	});

	it('is unknown where the page may not read it, or it is no date', async () => {
		answer({});
		expect(await readNodeTime('http://node.invalid')).toBeUndefined();
		answer({date: 'today'});
		expect(await readNodeTime('http://node.invalid')).toBeUndefined();
	});
});
