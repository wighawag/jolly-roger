/**
 * WEBEVM, LOADED ONLY WHEN A WORLD RUNS ITS CHAIN IN THE TAB.
 *
 * The in-tab chain is the largest thing the app can load (about 140 KB
 * gzipped per copy, one on the page and one in its Worker; the offline page's
 * chunk was 431 KB gzipped with it, measured on jolly-roger `with/embedded-chain`,
 * embedded-chain plan EC3), and a world on a node outside the tab
 * (`./websocket-node.ts`) needs none of it. So every module that runs webevm
 * imports it through here, dynamically: a page whose world is elsewhere never
 * fetches it (webevm's Worker, `#lib/offline-node.js`, is made only for a world
 * in the tab too).
 *
 * A BUILD THAT NEVER RUNS A WORLD IN THE TAB carries none of it: built with
 * `IN_TAB_CHAIN=false`, `web/vite.in-tab-chain.ts` resolves `webevm` to
 * `./no-webevm.ts`, whose every export refuses with {@link NO_IN_TAB_CHAIN}.
 * A resolve rather than a flag read here, because the bundler decides its
 * chunks from every `import()` it finds before it folds a constant: a flag
 * left webevm's chunks in the output, unreachable (measured).
 */
export const NO_IN_TAB_CHAIN =
	'this build runs no chain in the tab (built with IN_TAB_CHAIN=false): give the world a node outside it';

export function loadWebevm(): Promise<typeof import('webevm')> {
	return import('webevm');
}

export function loadWebevmWorkerClient(): Promise<
	typeof import('webevm/worker-client')
> {
	return import('webevm/worker-client');
}
