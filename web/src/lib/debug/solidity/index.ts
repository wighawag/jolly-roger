/**
 * The Solidity debugger over the app: a transaction that failed, or a call that was
 * refused before it was sent, in the source of its contracts, at the line that failed.
 *
 * `DebugButton.svelte` goes beside a failure and shows nothing when there is nothing to
 * open. It knows nothing of the app it is in: the contracts are the deployed ones, their
 * sources what `contracts` compiled last (`src/routes/debug/solidity-sources`).
 */
import {
	definePromptOverlay,
	type ViewOverlay,
} from '#lib/core/ui/overlay/index.js';
import {messageOf} from '#lib/core/utils/format/error.js';
import type {Context} from '#lib/context/types.js';
import {loadDebugger} from './enabled';
import {nodeOf} from './node';
import type {Subject} from './subject';

export {subjectOf, type About, type Subject} from './subject';

/**
 * A prompt, for what the registry gives one: the back gesture closes it, and so does a
 * change of page. Not in the URL, since a refused call is in nobody else's page.
 */
const solidityDebuggerOverlay =
	definePromptOverlay<Subject>('solidity-debugger');

type World = Pick<
	Context,
	'overlays' | 'deployments' | 'publicClient' | 'ownWorld' | 'errorDetails'
>;

const known = new WeakMap<World['overlays'], ViewOverlay<Subject>>();
const stops: (() => void)[] = [];
// or the module that takes its place opens a second one
import.meta.hot?.dispose(() => stops.forEach((stop) => stop()));

function overlayOf(world: World): ViewOverlay<Subject> {
	const found = known.get(world.overlays);
	if (found) return found;
	const overlay = world.overlays.use(solidityDebuggerOverlay);
	known.set(world.overlays, overlay);
	// Rendered by a package and not by a component, so it is announced here, for as long
	// as the overlays themselves live.
	stops.push(overlay.registerRenderer());
	let close: (() => void) | undefined;
	stops.push(
		overlay.subscribe((state) => {
			close?.();
			close = undefined;
			const request = nodeOf(world);
			if (!state.open || !loadDebugger || !request) return;
			let isOpen = true;
			close = () => (isOpen = false);
			loadDebugger()
				.then(({open}) => {
					if (!isOpen) return;
					const opened = open(state.payload, {
						request,
						deployments: world.deployments.get(),
						onClose: () => overlay.close(),
					});
					close = () => opened.close();
				})
				.catch((error) => {
					if (!isOpen) return;
					overlay.close();
					world.errorDetails.show(
						`${messageOf(error) ?? error}\n\nReload the page before you try again.`,
						'The debugger could not be loaded',
					);
				});
		}),
	);
	return overlay;
}

export function debug(world: World, subject: Subject): void {
	overlayOf(world).open(subject);
}
