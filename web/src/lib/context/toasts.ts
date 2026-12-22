import type {ToasterProps} from 'svelte-sonner';
import * as app from '#app-specific';

/** Where the toasts are stacked: a corner, or the middle of an edge. */
export type ToastPosition = NonNullable<ToasterProps['position']>;

/** What an app may say of the toasts; what it leaves out is the framework's. */
export type Toasts = {
	readonly position?: ToastPosition;
};

/**
 * THE TOASTS, as the app declares them.
 *
 * `routes/+layout.svelte` mounts the one toaster and is the framework's, so an
 * app says where it goes by exporting `TOASTS` from its `#app-specific` module,
 * best written `satisfies Toasts`: `{position: 'top-center'}`. A toast takes
 * the clicks over whatever it covers, and an error toast stays until it is
 * closed, so an app whose main button is at the bottom right wants them
 * elsewhere. An app that declares nothing keeps the bottom right. Asked with
 * `in` first because a module mock (vitest's) throws on reading an export it
 * was not given.
 */
export function toasts(): Required<Toasts> {
	const declared =
		'TOASTS' in app ? (app as unknown as {TOASTS?: Toasts}).TOASTS : undefined;
	return {position: declared?.position ?? 'bottom-right'};
}
