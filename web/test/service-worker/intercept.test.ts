// Which requests the worker answers (src/service-worker/intercept.ts).
import {describe, expect, it} from 'vitest';
import {answeredByWorker} from '../../src/service-worker/intercept';

describe('answeredByWorker', () => {
	/**
	 * A GET is what the caches serve: the app's own files, and other origins'
	 * GETs cached on first use (a CDN, images).
	 */
	it('answers a GET, of the app’s origin or another', () => {
		expect(answeredByWorker(new Request('https://app.example/x.js'))).toBe(
			true,
		);
		expect(answeredByWorker(new Request('https://cdn.example/lib.js'))).toBe(
			true,
		);
	});

	/**
	 * ANYTHING ELSE GOES TO THE BROWSER: the Cache API holds no POST, so the
	 * worker could only pass it on, and when the request failed the page got
	 * the worker's 503 "Could Not fetch" instead of the browser's own error (a
	 * messaging server's registration on a deployed demo, refused before it
	 * reached the server).
	 */
	it('leaves a POST, a PUT, a DELETE and a HEAD to the browser', () => {
		for (const method of ['POST', 'PUT', 'DELETE', 'HEAD']) {
			const request = new Request('https://api.example/user/register', {
				method,
			});
			expect(answeredByWorker(request), method).toBe(false);
		}
	});
});
