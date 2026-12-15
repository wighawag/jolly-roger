import {fileURLToPath} from 'node:url';
import type {Plugin} from 'vite';

/**
 * A BUILD WITH NO CHAIN IN THE TAB: `IN_TAB_CHAIN=false` (in the environment, or
 * a mode's `.env` file) resolves `webevm` and its subpaths to
 * `src/lib/embedded/no-webevm.ts`, so the build carries none of webevm, nor
 * its Worker's copy, and an offline world must be given a node outside the
 * tab (`openOfflineWorld`'s `node`, `src/lib/offline-world.ts`). For an app
 * whose worlds always run on a native node (a pagurus shell's). Unset or
 * anything else: nothing changes, and webevm is fetched only when a world runs
 * in the tab (`src/lib/embedded/webevm.ts`).
 *
 * A `with/embedded-chain` file, spread in by `vite.plugins.ts`.
 */
export function inTabChain(): Plugin | false {
	if (process.env.IN_TAB_CHAIN !== 'false') return false;
	const stub = fileURLToPath(
		new URL('./src/lib/embedded/no-webevm.ts', import.meta.url),
	);
	const resolving = (): Plugin => ({
		name: 'no-in-tab-chain',
		enforce: 'pre',
		resolveId(id) {
			if (id === 'webevm' || id.startsWith('webevm/')) return stub;
			return null;
		},
	});
	return {
		...resolving(),
		// A Worker is bundled with its own plugins, not these: without this, the
		// offline node's Worker kept its own copy of webevm (measured).
		config: () => ({worker: {plugins: () => [resolving()]}}),
	};
}
