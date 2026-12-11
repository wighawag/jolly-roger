import {txErrorDetails} from '#lib/core/transaction/tx-error-summary.js';

/**
 * WHAT A "DETAILS" PANEL SHOWS FOR A FAILURE: the error, then where it came from
 * (demo-fixes DF16).
 *
 * `error.stack` alone is not that in every browser. Chrome's stack starts with
 * the error's own line (`TypeError: Could not fund the paying account`), but
 * Firefox's is only the frames (`fund@app.js:10:5`), so on Firefox the panel
 * showed a stack with no error in it (Safari's is the same). This puts the
 * error's own line first, as `Error.prototype.toString` writes it (`<name>:
 * <message>`, or the one that is not empty), and leaves it out when the stack
 * already starts with it. A value that is not an
 * `Error` is read by `txErrorDetails`, which never says `[object Object]`.
 */
export function errorDetails(error: unknown): string {
	if (!(error instanceof Error)) return txErrorDetails(error);
	const heading = Error.prototype.toString.call(error);
	const stack = error.stack?.trim();
	if (!stack) return heading;
	if (stack.startsWith(heading)) return stack;
	return `${heading}\n${stack}`;
}
