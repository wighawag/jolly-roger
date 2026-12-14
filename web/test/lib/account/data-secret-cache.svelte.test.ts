import {describe, it, expect} from 'vitest';
import {writable} from 'svelte/store';
import {
	createDataSecretCache,
	dataSecretOf,
	withForgetOnDisconnect,
} from '../../../src/lib/account/data-secret-cache';

/**
 * The data secrets of the accounts signed in during this tab's life: what
 * opens the data of an account that is not the connected one, to file a
 * transaction it sent. Kept in memory across a Cancel and a switch, forgotten
 * on an explicit disconnect, and never written anywhere. Browser project, for
 * a real localStorage and sessionStorage to look into.
 */

const A = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266' as const;
const B = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8' as const;
const SECRET_A = `0x${'aa'.repeat(32)}` as const;
const SECRET_B = `0x${'bb'.repeat(32)}` as const;

const signedIn = (address: `0x${string}`, dataSecret: `0x${string}`) => ({
	step: 'SignedIn',
	account: {address, dataSecret},
});

function setup() {
	const state = writable<unknown>({step: 'Idle'});
	const disconnected: string[] = [];
	const connection = {
		subscribe: state.subscribe,
		disconnect: () => {
			disconnected.push('disconnect');
			state.set({step: 'Idle'});
		},
	};
	const cache = createDataSecretCache(connection);
	const wrapped = withForgetOnDisconnect(connection, cache);
	return {state, cache, wrapped, disconnected};
}

describe('the data secret cache', () => {
	it('is filled when the connection is signed in as an account', () => {
		const {state, cache} = setup();
		expect(cache.get(A)).toBeUndefined();
		state.set(signedIn(A, SECRET_A));
		expect(cache.get(A)).toBe(SECRET_A);
		// Whatever spelling asks.
		expect(cache.get(A.toLowerCase() as `0x${string}`)).toBe(SECRET_A);
		cache.stop();
	});

	it('keeps it across a Cancel and an account switch', () => {
		const {state, cache} = setup();
		state.set(signedIn(A, SECRET_A));
		state.set({step: 'Idle'}); // a Cancel
		expect(cache.get(A)).toBe(SECRET_A);
		state.set(signedIn(B, SECRET_B)); // a switch, signed in as another
		expect(cache.get(A)).toBe(SECRET_A);
		expect(cache.get(B)).toBe(SECRET_B);
		cache.stop();
	});

	it('takes nothing from a connection that is not signed in', () => {
		const {state, cache} = setup();
		state.set({step: 'WalletConnected', account: {address: A}});
		expect(cache.get(A)).toBeUndefined();
		cache.stop();
	});

	it('forgets the account an explicit disconnect lets go of, and only it', () => {
		const {state, cache, wrapped, disconnected} = setup();
		state.set(signedIn(A, SECRET_A));
		state.set(signedIn(B, SECRET_B));
		wrapped.disconnect();
		expect(disconnected).toEqual(['disconnect']);
		expect(cache.get(B)).toBeUndefined();
		expect(cache.get(A)).toBe(SECRET_A);
		cache.stop();
	});

	it('forgets nothing on a disconnect from no account', () => {
		const {state, cache, wrapped} = setup();
		state.set(signedIn(A, SECRET_A));
		state.set({step: 'Idle'});
		wrapped.disconnect();
		expect(cache.get(A)).toBe(SECRET_A);
		cache.stop();
	});

	it('forgets the account a wallet connection names, before sign-in', () => {
		const {state, cache, wrapped} = setup();
		state.set(signedIn(A, SECRET_A));
		state.set({step: 'WalletConnected', mechanism: {address: A}});
		wrapped.disconnect();
		expect(cache.get(A)).toBeUndefined();
		cache.stop();
	});

	it("gives the connection's secret, else the kept one, to the account data", () => {
		const {state, cache} = setup();
		// Signed in, before the cache has seen it: the connection answers.
		const live = writable<unknown>(signedIn(B, SECRET_B));
		expect(dataSecretOf(live, cache, B)).toBe(SECRET_B);
		// After a Cancel, the kept secret answers.
		state.set(signedIn(A, SECRET_A));
		state.set({step: 'Idle'});
		expect(dataSecretOf(state, cache, A)).toBe(SECRET_A);
		// An account never signed in this tab: nothing.
		expect(
			dataSecretOf(state, cache, '0x0000000000000000000000000000000000000001'),
		).toBeUndefined();
		cache.stop();
	});

	it('is never written to storage', () => {
		localStorage.clear();
		sessionStorage.clear();
		const {state, cache} = setup();
		state.set(signedIn(A, SECRET_A));
		state.set({step: 'Idle'});
		state.set(signedIn(B, SECRET_B));
		const stored = [
			...Object.values({...localStorage}),
			...Object.values({...sessionStorage}),
		].join('\n');
		expect(stored).not.toContain(SECRET_A.slice(2));
		expect(stored).not.toContain(SECRET_B.slice(2));
		expect(localStorage.length + sessionStorage.length).toBe(0);
		cache.stop();
	});
});
