import {describe, it, expect, vi} from 'vitest';
import {get, writable} from 'svelte/store';
import {
	createSignInChoice,
	withSignInChoice,
	type SignInChoiceConnection,
} from '../../../../src/lib/core/connection/sign-in-choice';

/**
 * Whether a sign-in is kept on this device ("do not ask again"), per kind of
 * sign-in, and the connection that carries that choice into every call that
 * can complete a sign-in. @etherplay/connect decides it per call, from the
 * call's `doNotStoreLocally`; a call that does not say leaves it to whatever
 * the last one said, so the wrapper says it on every call that does not.
 */

function memoryStorage() {
	const items = new Map<string, string>();
	return {
		getItem: (key: string) => items.get(key) ?? null,
		setItem: (key: string, value: string) => {
			items.set(key, value);
		},
	};
}

function fakeConnection(state: unknown = {step: 'Idle'}) {
	const store = writable(state);
	const connection = {
		subscribe: store.subscribe,
		targetStep: 'SignedIn' as const,
		connect: vi.fn(async (..._args: unknown[]) => {}),
		requestSignature: vi.fn(async (..._args: unknown[]) => {}),
		ensureConnected: vi.fn(async (..._args: unknown[]) => ({}) as never),
		cancel: vi.fn(),
	};
	return {store, connection};
}

describe('createSignInChoice', () => {
	it('keeps a hosted sign-in and asks again for a wallet one, by default', () => {
		const choice = createSignInChoice(memoryStorage());
		expect(get(choice.keep).hosted).toBe(true);
		expect(get(choice.keep).wallet).toBe(false);
	});

	it('remembers a change on this device', () => {
		const storage = memoryStorage();
		createSignInChoice(storage).set('wallet', true);
		createSignInChoice(storage).set('hosted', false);
		const again = createSignInChoice(storage);
		expect(get(again.keep)).toEqual({hosted: false, wallet: true});
	});

	it('holds a choice for the visit where there is no storage, or a broken one', () => {
		const choice = createSignInChoice(undefined);
		choice.set('wallet', true);
		expect(get(choice.keep).wallet).toBe(true);

		const broken = memoryStorage();
		broken.setItem('__sign_in_keep__', '{not json');
		expect(get(createSignInChoice(broken).keep)).toEqual({
			hosted: true,
			wallet: false,
		});
	});
});

describe('withSignInChoice', () => {
	function wrapped(state?: unknown) {
		const choice = createSignInChoice(memoryStorage());
		const {store, connection} = fakeConnection(state);
		const wrappedConnection = withSignInChoice(
			connection as unknown as SignInChoiceConnection,
			choice,
		) as unknown as typeof connection;
		return {choice, store, connection, wrapped: wrappedConnection};
	}

	it('says the wallet choice on every signature it asks for', async () => {
		const {choice, connection, wrapped: c} = wrapped();
		await c.requestSignature();
		expect(connection.requestSignature).toHaveBeenLastCalledWith({
			doNotStoreLocally: true,
		});
		choice.set('wallet', true);
		await c.requestSignature();
		expect(connection.requestSignature).toHaveBeenLastCalledWith({
			doNotStoreLocally: false,
		});
	});

	it('says the choice of the kind of sign-in a connect starts', async () => {
		const {connection, wrapped: c} = wrapped();
		await c.connect({type: 'wallet', name: 'W'});
		expect(connection.connect).toHaveBeenLastCalledWith(
			{type: 'wallet', name: 'W'},
			{doNotStoreLocally: true},
		);
		await c.connect({type: 'email', mode: 'otp', email: 'a@b.c'});
		expect(connection.connect).toHaveBeenLastCalledWith(
			{type: 'email', mode: 'otp', email: 'a@b.c'},
			{doNotStoreLocally: false},
		);
		// No mechanism: the picker opens, and the user's pick connects again.
		await c.connect();
		expect(connection.connect).toHaveBeenLastCalledWith(undefined, {
			doNotStoreLocally: true,
		});
	});

	it("never overrides a caller's own doNotStoreLocally", async () => {
		const {connection, wrapped: c} = wrapped();
		await c.requestSignature({doNotStoreLocally: false});
		expect(connection.requestSignature).toHaveBeenLastCalledWith({
			doNotStoreLocally: false,
		});
		await c.connect(
			{type: 'email', mode: 'otp', email: 'a@b.c'},
			{
				doNotStoreLocally: true,
			},
		);
		expect(connection.connect).toHaveBeenLastCalledWith(
			{type: 'email', mode: 'otp', email: 'a@b.c'},
			{doNotStoreLocally: true},
		);
		await c.ensureConnected(
			'WalletConnected',
			{type: 'wallet', address: '0x1'},
			{doNotStoreLocally: false},
		);
		expect(connection.ensureConnected).toHaveBeenLastCalledWith(
			'WalletConnected',
			{type: 'wallet', address: '0x1'},
			{doNotStoreLocally: false},
		);
	});

	it('reads every form of ensureConnected, and passes the rest through', async () => {
		const {connection, wrapped: c} = wrapped();
		await c.ensureConnected();
		expect(connection.ensureConnected).toHaveBeenLastCalledWith(
			'SignedIn',
			undefined,
			{doNotStoreLocally: true},
		);
		await c.ensureConnected({requestSignatureRightAway: true});
		expect(connection.ensureConnected).toHaveBeenLastCalledWith(
			'SignedIn',
			undefined,
			{requestSignatureRightAway: true, doNotStoreLocally: true},
		);
		await c.ensureConnected('SignedIn', undefined, {
			requestSignatureRightAway: true,
		});
		expect(connection.ensureConnected).toHaveBeenLastCalledWith(
			'SignedIn',
			undefined,
			{requestSignatureRightAway: true, doNotStoreLocally: true},
		);
		await c.ensureConnected({type: 'oauth', provider: {id: 'google'}});
		expect(connection.ensureConnected).toHaveBeenLastCalledWith(
			'SignedIn',
			{type: 'oauth', provider: {id: 'google'}},
			{doNotStoreLocally: false},
		);
		c.cancel();
		expect(connection.cancel).toHaveBeenCalled();
	});

	it('takes the kind from the connection when the call names none', async () => {
		const {connection, wrapped: c} = wrapped({
			step: 'PopupLaunched',
			mechanism: {type: 'email'},
		});
		await c.ensureConnected();
		expect(connection.ensureConnected).toHaveBeenLastCalledWith(
			'SignedIn',
			undefined,
			{doNotStoreLocally: false},
		);
	});
});
