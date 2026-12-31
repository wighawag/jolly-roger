import type {SyncOptions} from 'synqable';
import * as app from '#app-specific';

/**
 * HOW THE ACCOUNT DATA SYNCS, as the app declares it: an optional
 * `ACCOUNT_SYNC` of its `#app-specific` module, best written
 * `satisfies SyncOptions`. What it says is laid over the framework's own
 * (`DEFAULT_SYNC_OPTIONS`, #lib/account/sync), one by one, so an app that wants
 * the browser to ask before the page is left with a change not sent yet writes
 *
 * ```ts
 * export const ACCOUNT_SYNC = {askBeforeLeaving: true} satisfies SyncOptions;
 * ```
 *
 * and edits no shared file. Read as `#lib/context/toasts` reads `TOASTS`, and
 * for the reasons it gives.
 */
export function appSyncOptions(): SyncOptions {
	return (
		('ACCOUNT_SYNC' in app
			? (app as unknown as {ACCOUNT_SYNC?: SyncOptions}).ACCOUNT_SYNC
			: undefined) ?? {}
	);
}
