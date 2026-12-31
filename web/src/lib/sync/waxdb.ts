import {createWaxdbAdapterFactory} from '@synqable/waxdb';
import type {SyncOptions} from 'synqable';
import {serializer} from '#lib/core/utils/data/serializer.js';
import type {AccountDataScope, AccountDataSync} from '#lib/account/sync.js';

/**
 * THE ACCOUNT DATA, SYNCED THROUGH waxdb (jolly-roger's `with/sync`,
 * see README.sync.md on that branch).
 *
 * What `with/local-signer`'s seam (`#lib/account/sync`) is handed: a synqable
 * sync adapter per deployment, from `@synqable/waxdb`. The seam gives it the
 * account's data secret (connect's `account.dataSecret`) as the root, and the
 * adapter derives the record's Ed25519 key and the payload's AES key from it,
 * each under a label of its own. The payload is gzipped, then encrypted: the
 * service stores bytes it cannot read.
 */

/**
 * The waxdb namespace of an app's account data on one deployment:
 * `<name>.account-data.<chainId>.<genesisHash>.<scopeAddress>`, lowercase.
 *
 * - `<name>` is the app's (web-config.json's `name`), so two projects that
 *   happen to deploy a contract at the same address (a dev mnemonic, a fresh
 *   chain) do not share records. Lowercased, then every character outside
 *   `[a-z0-9-]` becomes `-` (dots included, since dots separate the parts),
 *   one for one; cut at 64 characters, `app` when empty.
 * - the rest is the scope of the local storage key, so a reset dev chain or
 *   another deployment starts from an empty record rather than pulling
 *   operations and nonces of another chain.
 *
 * PERMANENT once a project syncs: another namespace is another record, which
 * starts empty (each device pushes its data again).
 */
export function accountDataNamespace(
	name: string,
	scope: AccountDataScope,
): string {
	// Character by character, as decided: nothing collapsed or trimmed, so the
	// rule is one line to state. Capped at 64 (waxdb's 255 is for the whole
	// namespace), and `app` only for an empty name.
	const app =
		name
			.toLowerCase()
			.replace(/[^a-z0-9-]/g, '-')
			.slice(0, 64) || 'app';
	const genesis = (scope.genesisHash ?? 'none')
		.toLowerCase()
		.replace(/[^a-z0-9]/g, '');
	return [
		app,
		'account-data',
		String(scope.chainId),
		genesis || 'none',
		scope.scopeAddress.toLowerCase(),
	].join('.');
}

/** The seam's sync service, through the waxdb deployment at `endpoint`. */
export function createWaxdbSync(params: {
	endpoint: string;
	name: string;
	/** Over the account data's own (`DEFAULT_SYNC_OPTIONS`). */
	options?: SyncOptions;
	fetch?: typeof globalThis.fetch;
}): AccountDataSync {
	const {endpoint, name, fetch} = params;
	return {
		adapterFactory: (scope) =>
			createWaxdbAdapterFactory({
				endpoint,
				namespace: accountDataNamespace(name, scope),
				// The account data holds bigints, as in local storage.
				serializer,
				fetch,
			}),
		options: params.options,
	};
}
