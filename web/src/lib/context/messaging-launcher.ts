import * as app from '#app-specific';

/** Where the launcher sits, the panel opening from that side. */
export type MessagingLauncherCorner = 'bottom-left' | 'bottom-right';

/** What an app may say of the messaging launcher; what it leaves out is the node's. */
export type MessagingLauncher = {
	/** `false`: no launcher on any page. The panel stays (see below). */
	readonly shown?: boolean;
	readonly corner?: MessagingLauncherCorner;
};

/**
 * THE MESSAGING LAUNCHER, as the app declares it.
 *
 * `./AcrossPages.svelte` mounts the messaging panel on every page and is the
 * framework's, so an app says what it wants of the launcher by exporting
 * `MESSAGING_LAUNCHER` from its `#app-specific` module, best written
 * `satisfies MessagingLauncher`: `{shown: false}` for none, `{corner:
 * 'bottom-right'}` for another corner, or both (the corner is then the side
 * the panel opens from). An app that declares nothing keeps what this node
 * passes as `corner`. Asked with `in` first because a module mock (vitest's)
 * throws on reading an export it was not given.
 *
 * ONLY THE LAUNCHER GOES. The panel stays mounted, because the launcher is not
 * its only way in: a clicked direct-message notification opens it on the
 * conversation, "Switch account" does after the switch, and an app may open it
 * from a control of its own (`messaging.panel` of the app context). Unmounted,
 * each of those would change the panel's state and show nothing.
 */
export function messagingLauncher(
	corner: MessagingLauncherCorner = 'bottom-left',
): Required<MessagingLauncher> {
	const declared =
		'MESSAGING_LAUNCHER' in app
			? (app as unknown as {MESSAGING_LAUNCHER?: MessagingLauncher})
					.MESSAGING_LAUNCHER
			: undefined;
	return {
		shown: declared?.shown ?? true,
		corner: declared?.corner ?? corner,
	};
}
