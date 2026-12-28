import {resolveURLForThisPage} from '#lib/core/env/same-host.js';
import {PUBLIC_DEV_NODE_URL, PUBLIC_NODE_URL} from '#lib/kit/env.js';
import type {Context} from '#lib/context/types.js';
import {requestOf, type DebugRequest} from './requests';

/**
 * Who is asked for a trace: the app's own node, by its URL, and for a world beside the
 * app (a chain in the tab) that world's. `undefined` for an app that has no node of its
 * own, whose reads go through the wallet of its user: not the one to ask.
 */
export function nodeOf(
	world: Pick<Context, 'publicClient' | 'ownWorld'>,
): DebugRequest | undefined {
	if (!world.ownWorld) return world.publicClient.request as DebugRequest;
	const url = resolveURLForThisPage(PUBLIC_NODE_URL || PUBLIC_DEV_NODE_URL);
	return url ? requestOf(url) : undefined;
}
