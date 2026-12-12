// DF19a, with/messaging: the offline world (a context with its own
// `establishConnection`) builds no messaging for the account the tab generated:
// no missiv lookup, no listener for clicked direct messages (the
// app's own context takes those). missiv is configured here, so only the world
// can be the reason.
import {describe, expect, it, vi} from 'vitest';
import {get} from 'svelte/store';

vi.mock('#lib/kit/env.js', async (original) => ({
	...(await original<Record<string, unknown>>()),
	PUBLIC_MISSIV: 'https://missiv.test',
}));

const {createContext} = await import('#lib/context/index.js');
const {establishRemoteConnection} =
	await import('#lib/core/connection/index.js');

describe('messaging, kept per account outside the chain', () => {
	it('is built for the app\u2019s own world', () => {
		const {context} = createContext();
		expect(get(context.messaging).status).not.toBe('not-configured');
	});

	it('is not built for a world beside it', () => {
		const {context} = createContext({
			establishConnection: (request) => establishRemoteConnection(request),
		});
		expect(get(context.messaging).status).toBe('not-configured');
		expect(context.messaging.services).toBeUndefined();
	});

	// the messages pane's switch is missiv's sender on the services' one
	// subscription (DF19c): none for a world beside the app's
	it('has no switch of its own in a world beside it', () => {
		const {context} = createContext({
			establishConnection: (request) => establishRemoteConnection(request),
		});
		expect(get(context.pushRegistration).status).toBe('not-configured');
		expect(get(context.messageNotifications).status).toBe('not-configured');
	});
});
