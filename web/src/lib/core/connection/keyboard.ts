/**
 * LET GO OF THE FIELD, AND LET THE KEYBOARD GO, BEFORE A SIGN-IN OPENS ITS POPUP
 * (demo-fixes DF15).
 *
 * Firefox for Android: when the sign-in by email opens the wallet host's popup
 * with the keyboard still up in this tab, and the popup then opens and closes a
 * keyboard of its own (the code), this tab comes back with a layout viewport
 * taller than the screen (measured on a Pixel 8a: `innerHeight` 1080 with 761
 * visible), and keeps it until the tab is closed, a reload or another page in
 * it included. Everything fixed to the bottom (the chat launcher, a drawer's
 * input, the toasts) is then off screen.
 *
 * Measured on that phone: blurring the field on submit and opening the popup in
 * the same moment did NOT help (the tab left with the keyboard still up), while
 * waiting until the visual viewport had grown back (180ms) did. So `run` (what
 * opens the popup) waits for the keyboard, at most `KEYBOARD_WAIT_MS`: a popup
 * is still allowed then, the tap's activation lasting seconds in Chrome and
 * Firefox. With no keyboard up (a desktop, or nothing focused) it runs at once,
 * in the same call, so nothing changes for the browsers that never had the
 * problem.
 */
export const KEYBOARD_WAIT_MS = 500;

/**
 * The visible height below which the keyboard counts as up, as a margin under
 * the layout viewport's: a browser's toolbars move it by tens of pixels, a
 * phone keyboard by hundreds.
 */
const KEYBOARD_MARGIN = 100;

type Listening = {
	addEventListener(type: string, listener: () => void): void;
	removeEventListener(type: string, listener: () => void): void;
};

/** The part of `window` this reads, so a test can stand in for it. */
export type KeyboardWindow = {
	innerHeight: number;
	visualViewport?: (Listening & {height: number}) | null;
	document: {activeElement: unknown};
	setTimeout(handler: () => void, ms: number): unknown;
	clearTimeout(id: unknown): void;
};

export function afterKeyboardCloses(
	win: KeyboardWindow | undefined,
	run: () => void,
): void {
	const vv = win?.visualViewport;
	if (!win || !vv) {
		run();
		return;
	}
	const keyboardGone = () => vv.height >= win.innerHeight - KEYBOARD_MARGIN;
	const focused = win.document.activeElement as {blur?: unknown} | null;
	if (!focused || typeof focused.blur !== 'function') {
		run();
		return;
	}
	const wasUp = !keyboardGone();
	(focused as {blur(): void}).blur();
	if (!wasUp) {
		run();
		return;
	}
	let done = false;
	const finish = () => {
		if (done) return;
		done = true;
		vv.removeEventListener('resize', check);
		win.clearTimeout(timer);
		run();
	};
	const check = () => {
		if (keyboardGone()) finish();
	};
	vv.addEventListener('resize', check);
	const timer = win.setTimeout(finish, KEYBOARD_WAIT_MS);
}
