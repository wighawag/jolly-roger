import {PUBLIC_WAXDB_URL} from '#lib/kit/env.js';
import {resolveURLForThisPage} from '#lib/core/env/same-host.js';
import type {AccountDataSync} from '#lib/account/sync.js';
import {name} from '../../web-config.json';
import {createWaxdbSync} from './waxdb';

/**
 * The account data's sync service, as this app composes it (jolly-roger's
 * `with/sync`, see README.sync.md on that branch): waxdb at `PUBLIC_WAXDB_URL`, under the app's name.
 * `undefined` when the URL is empty, and on the server, where a same-host URL
 * (`//:34008`) has no page to follow and nothing syncs anyway.
 */
export function accountDataSync(): AccountDataSync | undefined {
	const endpoint = resolveURLForThisPage(PUBLIC_WAXDB_URL);
	return endpoint ? createWaxdbSync({endpoint, name}) : undefined;
}
