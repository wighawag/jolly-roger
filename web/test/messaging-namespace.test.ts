import {describe, it, expect} from 'vitest';
import {MESSAGING_NAMESPACE} from '#app-specific';
import {MESSAGING_NAMESPACE as E2E_MESSAGING_NAMESPACE} from '#app-specific/e2e';

/**
 * THE E2E SUITES' MESSAGING NAMESPACE IS THE APP'S.
 *
 * The suites that simulate a push's hand-off (`messaging.e2e.ts`, and below
 * `hosted-other-account-dm.e2e.ts` and `offline-demo-messaging.e2e.ts`) name
 * the namespace the app's messaging runs in. They cannot import the app's
 * module (`#app-specific`: Playwright reads a subpath import as written, and
 * that module names Svelte components), so they read it from the app's e2e
 * names, `#app-specific/e2e`, which a game points at a module of its own. Two
 * names for one thing: this holds them equal, so a game that renames its
 * namespace in one place is told about the other.
 */
describe('the messaging namespace', () => {
	it('is the same for the app and its e2e suites', () => {
		expect(E2E_MESSAGING_NAMESPACE).toBe(MESSAGING_NAMESPACE);
	});
});
