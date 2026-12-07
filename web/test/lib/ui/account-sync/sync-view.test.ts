import {describe, it, expect} from 'vitest';
import {deriveSyncRow} from '../../../../src/lib/ui/account-sync/sync-view';

/**
 * The account panel's row for syncing the account data across devices: only
 * where the app has a sync service and the user is signed in, on unless they
 * turned it off on this device, and saying what the sync is doing.
 */

const ALICE = '0x00000000000000000000000000000000000a11ce' as const;
const idle = {
	displayState: 'idle' as const,
	lastSyncedAt: null,
	syncError: null,
};

describe('deriveSyncRow', () => {
	it('is hidden without a sync service, and before sign-in', () => {
		expect(
			deriveSyncRow({available: false, account: ALICE, on: true, status: idle})
				.visible,
		).toBe(false);
		expect(
			deriveSyncRow({
				available: true,
				account: undefined,
				on: true,
				status: idle,
			}).visible,
		).toBe(false);
	});

	it('says when this device keeps the data to itself', () => {
		const row = deriveSyncRow({
			available: true,
			account: ALICE,
			on: false,
			status: idle,
		});
		expect(row).toMatchObject({visible: true, on: false, account: ALICE});
		expect(row.status).toMatch(/only on this device/i);
	});

	it('says what the sync is doing when on', () => {
		const say = (status: Parameters<typeof deriveSyncRow>[0]['status']) =>
			deriveSyncRow({available: true, account: ALICE, on: true, status}).status;
		expect(say({...idle, displayState: 'syncing'})).toMatch(/syncing/i);
		expect(say({...idle, displayState: 'offline'})).toMatch(/offline/i);
		expect(
			say({...idle, displayState: 'error', syncError: new Error('boom')}),
		).toMatch(/could not sync.*boom/i);
		expect(say({...idle, lastSyncedAt: 5})).toMatch(/^synced/i);
		expect(say(idle)).toMatch(/not synced yet/i);
	});
});
