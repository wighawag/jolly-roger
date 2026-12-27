/**
 * The Solidity debugger over the app: a transaction that failed, or a call that was
 * refused before it was sent, in the source of its contracts, at the line that failed.
 *
 * `DebugButton.svelte` goes beside a failure and shows nothing when there is nothing to
 * open. It knows nothing of the app it is in: the contracts are the deployed ones, their
 * sources what `contracts` compiled last (`src/routes/debug/solidity-sources`).
 */
import {resolveURLForThisPage} from '#lib/core/env/same-host.js';
import {
	definePromptOverlay,
	type ViewOverlay,
} from '#lib/core/ui/overlay/index.js';
import {PUBLIC_DEV_NODE_URL, PUBLIC_NODE_URL} from '#lib/kit/env.js';
import type {Context} from '#lib/context/types.js';
import {loadDebugger} from './enabled';
import {requestOf, type DebugRequest} from './requests';
import type {Subject} from './subject';

export {subjectOf, type Subject} from './subject';

/**
 * A prompt, for what the registry gives one: the back gesture closes it, and so does a
 * change of page. Not in the URL, since a refused call is in nobody else's page.
 */
const solidityDebuggerOverlay =
	definePromptOverlay<Subject>('solidity-debugger');

type World = Pick<
	Context,
	'overlays' | 'deployments' | 'publicClient' | 'ownWorld'
>;

/** Asks the app's node by its URL, or the world's own when it has none (a chain in the tab). */
function nodeOf(world: World, subject: Subject): DebugRequest {
	const url = resolveURLForThisPage(PUBLIC_NODE_URL || PUBLIC_DEV_NODE_URL);
	if (world.ownWorld && url) return requestOf(url);
	return 'refused' in subject
		? subject.refused.request
		: (world.publicClient.request as DebugRequest);
}

const overlays = new WeakMap<World['overlays'], ViewOverlay<Subject>>();

function overlayOf(world: World): ViewOverlay<Subject> {
	const known = overlays.get(world.overlays);
	if (known) return known;
	const overlay = world.overlays.use(solidityDebuggerOverlay);
	overlays.set(world.overlays, overlay);
	// Rendered by a package and not by a component, so it is announced here, for as long
	// as the overlays themselves live.
	overlay.registerRenderer();
	let close: (() => void) | undefined;
	overlay.subscribe((state) => {
		close?.();
		close = undefined;
		if (!state.open || !loadDebugger) return;
		let isOpen = true;
		close = () => (isOpen = false);
		void loadDebugger().then(({open}) => {
			if (!isOpen) return;
			const opened = open(state.payload, {
				request: nodeOf(world, state.payload),
				deployments: world.deployments.get(),
				onClose: () => overlay.close(),
			});
			close = () => opened.close();
		});
	});
	return overlay;
}

export function debug(world: World, subject: Subject): void {
	overlayOf(world).open(subject);
}
