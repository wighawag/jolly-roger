import {derived, type Readable} from 'svelte/store';
import type {Connection, UnderlyingEthereumProvider} from '@etherplay/connect';
import type {SyncStatus} from 'synqable';
import type {Context} from '#lib/context/types.js';

/**
 * What the account panel says about syncing the account data across devices,
 * and the switch for it. Pure, so its states are argued with in tests.
 *
 * Shown only where the app was built with a sync service (`with/sync`) and the
 * user is signed in: the data secret the sync derives its keys from exists only
 * then (see account/sync).
 */
export type SyncRowView = {
	visible: boolean;
	/** The account the switch is for. */
	account: `0x${string}` | undefined;
	/** Whether this device syncs the account. */
	on: boolean;
	/** One line on what the sync is doing, in the user's terms. */
	status: string;
};

export function deriveSyncRow(input: {
	available: boolean;
	account: `0x${string}` | undefined;
	on: boolean;
	status: Pick<SyncStatus, 'displayState' | 'lastSyncedAt' | 'syncError'>;
}): SyncRowView {
	const {available, account, on, status} = input;
	if (!available || !account) {
		return {visible: false, account: undefined, on: false, status: ''};
	}
	return {visible: true, account, on, status: describe(on, status)};
}

function describe(
	on: boolean,
	status: Pick<SyncStatus, 'displayState' | 'lastSyncedAt' | 'syncError'>,
): string {
	if (!on) return 'Your data stays only on this device.';
	switch (status.displayState) {
		case 'syncing':
			return 'Syncing your data, encrypted.';
		case 'offline':
			return 'Offline: your data syncs when you are back online.';
		case 'error':
			return `Could not sync: ${status.syncError?.message ?? 'unknown error'}. It will try again.`;
		default:
			return status.lastSyncedAt
				? 'Synced across your devices, encrypted.'
				: 'Not synced yet.';
	}
}

export type SyncRowStore = Readable<SyncRowView>;

export function createSyncRowStore(
	params: Pick<Context, 'connection' | 'accountData' | 'accountDataSync'>,
): SyncRowStore {
	const {connection, accountData, accountDataSync} = params;
	return derived(
		[connection, accountDataSync.enabled, accountData.syncStatus$],
		([$connection, $enabled, $status]) => {
			const signedIn = $connection as Connection<UnderlyingEthereumProvider>;
			const account =
				signedIn.step === 'SignedIn' ? signedIn.account.address : undefined;
			return deriveSyncRow({
				available: accountDataSync.available,
				account,
				on: account ? $enabled(account) : false,
				status: $status,
			});
		},
	);
}
