import {describe, it, expect} from 'vitest';
import {createContext} from '#lib/context/index.js';
import type {ConnectionFactory, ConnectionRequest} from '#lib/context/index.js';
import {establishRemoteConnection} from '#lib/core/connection/index.js';
import type {EstablishedConnection} from '#lib/core/connection/types.js';
import {
	resolveConnectionConfig,
	TARGET_STEP,
} from '#lib/core/connection/mode.js';
import {PUBLIC_WALLET_HOST} from '#lib/kit/env.js';

// No `.svelte.` infix, so this runs in the `server` project: Node, no DOM. That
// is deliberate and not merely inherited from the SSR test next door - the
// context is constructible off-browser (ADR-0002), so the cheapest place to
// assert how it is WIRED is the environment that needs no browser at all.
//
// WHAT THIS PINS, and why it is worth a file: `establishRemoteConnection` used
// to be called from inside `buildConnection`, so which world the context
// described was a fact about core.ts rather than something a caller could say.
// Making it a parameter is only half the change; the other half is that nothing
// inside core reaches for the remote one behind the parameter's back, and that
// half is invisible to every other test, because with one world the two produce
// the same context.
describe('the context describes the world it is given', () => {
	it('is handed this app\u2019s authentication, not a world\u2019s idea of it', () => {
		const requests: ConnectionRequest[] = [];
		const establishConnection: ConnectionFactory = (request) => {
			requests.push(request);
			return establishRemoteConnection(request);
		};

		createContext({establishConnection});

		// Exactly one. A second call would mean two worlds' worth of connection
		// for one context, which is the shape this seam exists to make impossible
		// by accident: a world gets a CONTEXT, so a context gets one world.
		expect(requests.length).toBe(1);

		// The request is the app's own configuration, resolved the one way it is
		// ever resolved. A world chooses the chain; it does not get to decide
		// whether this app has a local signer, because that is what TARGET_STEP is
		// for and it must not fork per world.
		const expected = resolveConnectionConfig(TARGET_STEP, PUBLIC_WALLET_HOST);
		expect(requests[0].targetStep).toBe(expected.targetStep);
		expect(requests[0].walletHost).toBe(expected.walletHost);
		expect(requests[0].walletOnly).toBe(expected.walletOnly);
	});

	it('uses what the factory returned, member for member', () => {
		let established: EstablishedConnection | undefined;
		const establishConnection: ConnectionFactory = (request) => {
			established = establishRemoteConnection(request);
			return established;
		};

		const {context} = createContext({establishConnection});

		// Identity, not equivalence. Everything below is world-scoped, and a core
		// that quietly built its own would produce a context that behaves
		// identically today and points at the wrong chain the moment there are
		// two. `deployments` is the sharpest of the four: a second world has its
		// own contracts at its own addresses.
		expect(established).toBeDefined();
		// The connection is the world's, wrapped where the app signs in so every
		// call says the user's "do not ask again" (core/connection/sign-in-choice):
		// the same store, the same members but those three.
		expect(context.connection.subscribe).toBe(
			established!.connection.subscribe,
		);
		expect(context.connection.cancel).toBe(established!.connection.cancel);
		expect(context.publicClient).toBe(established!.publicClient);
		expect(context.deployments).toBe(established!.deployments);
		expect(context.forceRpcFailure).toBe(established!.forceRpcFailure);
	});

	it('defaults to the remote world when nobody names one', () => {
		// The parameter is optional on purpose: an app with one world says
		// nothing, and every route in this repo takes this path. If the default
		// ever stopped being wired, `createContext()` would throw here rather than
		// failing in a browser.
		const {context} = createContext();
		expect(context.connection).toBeDefined();
		expect(context.deployments).toBeDefined();
	});
});

// DF19a: a world beside the app's own chain (the offline world) runs the app
// again for an account the tab generated. Services kept per account OUTSIDE the
// chain (push notifications, messaging) have nothing to offer that account, so
// the app's half is told which kind of world it is building for.
describe('the context says whether it is the app\u2019s own world', () => {
	it('is the own world when no world is given', () => {
		expect(createContext().context.ownWorld).toBe(true);
	});

	it('is a world beside it when one is given', () => {
		const {context} = createContext({
			establishConnection: (request) => establishRemoteConnection(request),
		});
		expect(context.ownWorld).toBe(false);
	});

	it('is the app\u2019s own world when the app says so (a place on its own chain)', async () => {
		const {createCoreContext} = await import('#lib/context/core.js');
		const app: Record<string, unknown> = await import('#app-specific');
		// the app's factory with its services (with/push-notifications), as
		// context/index.ts composes it
		const {withServices} = await import('#lib/context/services.js');
		// a branch whose core takes more (`signerGrant`, from with/local-signer)
		// gets it from the app's module, where its own context/index.ts does
		const {context} = createCoreContext({
			createApp: withServices(
				app.createAppContext as Parameters<typeof withServices>[0],
			),
			signerGrant: app.SIGNER_GRANT,
			establishConnection: (request: ConnectionRequest) =>
				establishRemoteConnection(request),
			ownWorld: true,
		} as unknown as Parameters<typeof createCoreContext>[0]);
		expect(context.ownWorld).toBe(true);
	});
});
