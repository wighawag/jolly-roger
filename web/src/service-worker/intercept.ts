// Which requests the worker answers, and which it leaves to the browser.

/**
 * Whether the worker answers `request` (`event.respondWith`) rather than
 * leaving it to the browser.
 *
 * Only a GET: the Cache API stores and serves nothing else (`Cache.put`
 * refuses any other method), so the worker has nothing to add to a POST, a
 * PUT or a DELETE, and answering one anyway costs the page its real error. A
 * request that fails (a CORS refusal, a dropped connection) reached the page
 * as the worker's own 503 "Could Not fetch", with the browser's reason only
 * in the worker's console (a messaging server's registration on a deployed
 * demo, whose server never saw the request). Left to the browser, the page
 * sees the request exactly as it would without a worker.
 */
export function answeredByWorker(request: Request): boolean {
	return request.method === 'GET';
}
