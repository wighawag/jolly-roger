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
 * waiting until the visual viewport had grown back (180ms) did. So with a
 * keyboard up, `run` (what opens the popup) waits for it to go, about
 * `KEYBOARD_WAIT_MS` at most, in every browser that shows one (Chrome for
 * Android and iOS Safari too, where the problem was not seen: on an iPhone the
 * wait ran to its end, 500ms, and the popup still opened).
 *
 * WHY A TIMER AND NOT THE VIEWPORT'S `resize` EVENT. A popup is only allowed
 * while the tap that asked for it still counts: Chrome and Firefox give it
 * about 5s, whatever runs; WebKit carries it into timers set from the tap
 * (within about 1s) but not into an unrelated event such as `resize`. So the
 * wait polls on a chain of timers started in the tap's handler, and `run`
 * always runs from one of them.
 *
 * With no keyboard up (a desktop, a phone with nothing focused), `run` runs at
 * once, in the same call, so the popup opens as it always did.
 */
export const KEYBOARD_WAIT_MS = 500;

/** How often the wait looks at the visible height. */
const POLL_MS = 25;

/**
 * The visible height below which the keyboard counts as up, as a margin under
 * the layout viewport's: a browser's toolbars move it by tens of pixels, a
 * phone keyboard by hundreds.
 */
const KEYBOARD_MARGIN = 100;

/** The part of `window` this reads, so a test can stand in for it. */
export type KeyboardWindow = {
	innerHeight: number;
	visualViewport?: {height: number} | null;
	document: {activeElement: unknown};
	setTimeout(handler: () => void, ms: number): unknown;
};

/**
 * `whenKeyboardGone(run)` blurs the focused field and runs `run` once the
 * keyboard has gone (see above). A call while an earlier one still waits is
 * ignored, so a second tap or Enter does not sign in twice.
 */
export function createKeyboardGate(
	win: KeyboardWindow | undefined,
): (run: () => void) => void {
	let waiting = false;
	return (run) => {
		if (waiting) return;
		const vv = win?.visualViewport;
		if (!win || !vv) {
			run();
			return;
		}
		const keyboardGone = () => vv.height >= win.innerHeight - KEYBOARD_MARGIN;
		const focused = win.document.activeElement as {blur?: unknown} | null;
		if (focused && typeof focused.blur === 'function') {
			(focused as {blur(): void}).blur();
		}
		if (keyboardGone()) {
			run();
			return;
		}
		waiting = true;
		let waited = 0;
		const poll = () => {
			waited += POLL_MS;
			if (keyboardGone() || waited >= KEYBOARD_WAIT_MS) {
				waiting = false;
				run();
			} else {
				win.setTimeout(poll, POLL_MS);
			}
		};
		win.setTimeout(poll, POLL_MS);
	};
}
