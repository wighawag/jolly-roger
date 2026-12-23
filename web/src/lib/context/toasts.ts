import type {ToasterProps} from 'svelte-sonner';
import type {OperationToasts} from '#lib/account/toastConnector.js';
import * as app from '#app-specific';

/** Where the toasts are stacked: a corner, or the middle of an edge. */
export type ToastPosition = NonNullable<ToasterProps['position']>;

/** What an app may say of the toasts; what it leaves out is the framework's. */
export type Toasts = {
	readonly position?: ToastPosition;
	/** Which operations raise one: every one, or only those that fail. */
	readonly operations?: OperationToasts;
};

/**
 * THE TOASTS, as the app declares them.
 *
 * `routes/+layout.svelte` mounts the one toaster and is the framework's, so an
 * app says what it wants of them by exporting `TOASTS` from its `#app-specific`
 * module, best written `satisfies Toasts`. An app that declares nothing keeps
 * the bottom right, and a toast for every operation. Asked with `in` first
 * because a module mock (vitest's) throws on reading an export it was not given.
 *
 * `position`: `'top-center'`, say. A toast takes the clicks over whatever it
 * covers, and an error toast stays until it is closed, so an app whose main
 * button is at the bottom right wants them elsewhere.
 *
 * `operations`: `'failures'` for an app that shows on its own page what its
 * transactions are doing (a game's turn being committed, then revealed). An
 * operation pending or done then makes no toast at all, which also spares the
 * page the layout each one costs; one that fails still does. For the whole app,
 * whatever sent the operation, and the list of transactions is unchanged.
 */
export function toasts(): Required<Toasts> {
	const declared =
		'TOASTS' in app ? (app as unknown as {TOASTS?: Toasts}).TOASTS : undefined;
	return {
		position: declared?.position ?? 'bottom-right',
		operations: declared?.operations ?? 'all',
	};
}
