/** How a private link's fragment starts (`./private-link.ts`). */
export const PRIVATE_LINK_MARK = '#private=';

/** The window `install` reads and listens on. */
export type ArrivalWindow = {
	location: Pick<Location, 'hash' | 'pathname' | 'search'>;
	history: Pick<History, 'state' | 'replaceState'>;
	addEventListener(
		type: 'popstate' | 'hashchange',
		listener: () => void,
		options: {capture: boolean},
	): void;
};

export type Arrivals = {
	/** The fragment of the last private link opened here, given once. */
	take(): string | undefined;
	/** Told when one is opened in a page that is already there. */
	onArrival(listener: () => void): () => void;
};

/**
 * THE PRIVATE LINKS THIS PAGE IS OPENED WITH.
 *
 * Read and taken out of the address bar in one go, before the router starts, so
 * that nothing else of the app ever holds the URL with the key in it, and again
 * when one is pasted in a tab that already shows the app, which loads nothing.
 * Kept here until it is asked for, in a closure and not in a store: the app's
 * context is on `globalThis` for the console, and a key has no place there.
 *
 * IMPORTS NOTHING, being in the first script of every build
 * (`src/hooks.client.ts`): what a link means is `./private-link.ts`'s.
 */
export function createArrivals(): Arrivals & {
	install(target: ArrivalWindow): void;
} {
	let brought: string | undefined;
	const listeners = new Set<() => void>();

	function read({location, history}: ArrivalWindow) {
		const {hash, pathname, search} = location;
		if (!hash.startsWith(PRIVATE_LINK_MARK)) return;
		history.replaceState(history.state, '', pathname + search);
		brought = hash;
		for (const listener of listeners) listener();
	}

	return {
		install(target) {
			const again = () => read(target);
			read(target);
			// before the router's own listeners
			target.addEventListener('popstate', again, {capture: true});
			target.addEventListener('hashchange', again, {capture: true});
		},
		take() {
			const hash = brought;
			brought = undefined;
			return hash;
		},
		onArrival(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
}
