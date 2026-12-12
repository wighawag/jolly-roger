// DF19a: the offline world (a context with its own `establishConnection`) runs
// the app again for an account the tab generated. Push notifications are kept
// per account outside the chain, so that world builds none: its "notify me"
// would register this browser for a throwaway account. The services are
// configured here, so only the world can be the reason.
import {describe, expect, it, vi} from 'vitest';
import {get} from 'svelte/store';

vi.mock('#lib/kit/env.js', async (original) => ({
	...(await original<Record<string, unknown>>()),
	PUBLIC_PUSH_SERVER: 'https://push.test/api',
	PUBLIC_VAPID_PUBLIC_KEY: 'BTestKey',
	PUBLIC_NOTIFIER: 'https://notifier.test/greetings',
}));

const {createContext} = await import('#lib/context/index.js');
const {establishRemoteConnection} =
	await import('#lib/core/connection/index.js');

describe('services kept per account outside the chain', () => {
	it('are built for the app\u2019s own world', () => {
		const {context} = createContext();
		expect(get(context.notifications).status).not.toBe('not-configured');
	});

	it('are not built for a world beside it', () => {
		const {context} = createContext({
			establishConnection: (request) => establishRemoteConnection(request),
		});
		expect(get(context.notifications).status).toBe('not-configured');
	});

	// the subscription itself is composed beside the app's half
	// (`#lib/context/services.js`), so an app replacing that half keeps it
	it('register this subscription for the app\u2019s own world', () => {
		const {context} = createContext();
		expect(get(context.pushRegistration).status).not.toBe('not-configured');
	});

	it('register none for a world beside it', () => {
		const {context} = createContext({
			establishConnection: (request) => establishRemoteConnection(request),
		});
		expect(get(context.pushRegistration).status).toBe('not-configured');
	});
});
