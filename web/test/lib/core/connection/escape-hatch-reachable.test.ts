import {describe, it, expect} from 'vitest';
import {readdirSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

/**
 * AN EXIT THAT EXISTS SOMEWHERE ELSE IS NOT AN EXIT.
 *
 * `wallet-activity.ts` decides whether this moment traps the user (`escapable`)
 * and, as its exact complement, whether a stray click may tear the flow down
 * (`dismissable`). The flow renders the second faithfully: its modals pass
 * `onCancel={$flow.dismissable ? ... : undefined}`, which removes their close X,
 * swallows escape and refuses click-outside while a dispatch is outstanding.
 *
 * The first was rendered by ACCIDENT. Only the waiting modals carried the
 * trigger, and the reason nobody noticed is that "Wallet Action Required" was
 * raised for every dispatch, so whenever a modal refused dismissal that one was
 * on screen too, holding the only honest way out. Narrowing that modal to
 * dispatches a human was actually asked about (a local signer's sends raise no
 * modal, correctly) took the borrowed exit away, and what was left in those four
 * modals was their own Cancel button: `connection.cancel()`, which clears the
 * account that `transaction:broadcasted` writes into. That is the
 * disconnect-and-lose-the-transaction bug, offered as the only remaining choice.
 *
 * So the rule, checked rather than intended: A MODAL THAT REFUSES DISMISSAL
 * BECAUSE SOMETHING IS IN FLIGHT MUST OFFER THE ESCAPE HATCH. The trigger
 * renders itself only `{#if escapable}`, so this costs nothing in every other
 * state.
 *
 * Structural, like `connection-flow-ledger.test.ts` next door: mounting five
 * modals to prove a button exists is a slower, more brittle way to read the same
 * file. What it cannot see is CSS or stacking, which is the residual risk.
 */
/**
 * Core's modals, one file each under `core/connection/flow/` since their state
 * moved into `connection-flow-state.ts` (conquest-seams CB2a). Read as one
 * source, file by file, so a modal is never split across two chunks.
 */
const flowDir = fileURLToPath(
	new URL('../../../../src/lib/core/connection/flow/', import.meta.url),
);
const files = Object.fromEntries(
	readdirSync(flowDir)
		.filter((file) => file.endsWith('.svelte'))
		.map((file) => [file, readFileSync(flowDir + file, 'utf-8')]),
);
const source = Object.values(files).join('\n');

/**
 * The files split into top-level modal blocks.
 *
 * Split on the CLOSING tags, so each chunk ends with exactly one modal and
 * carries the props of the one it closes. Good enough because the flow's modals
 * are siblings; a nested one would fold into its parent's chunk, which can only
 * make this rule stricter, never blinder.
 */
const blocksOf = (text: string) =>
	text
		.split(/<\/(?:Modal\.Root|BasicModal)>/)
		.filter((block) => /<(?:Modal\.Root|BasicModal)\b/.test(block));
const modalBlocks = Object.values(files).flatMap(blocksOf);

const RENDERS_HATCH = '<EscapeHatch {flow} />';

describe('the escape hatch is reachable wherever the user can be trapped', () => {
	it('is looking at the real modals', () => {
		// Guards the guard: a rename, a reformat or a bad split would make every
		// rule below vacuously true, which is the failure mode of a test that
		// reads a file.
		expect(modalBlocks.length).toBeGreaterThanOrEqual(5);
		expect(Object.keys(files)).toContain('EscapeHatch.svelte');
		expect(source).toContain('flow.askStopWaiting()');
		expect(
			modalBlocks.filter((block) => block.includes(RENDERS_HATCH)).length,
		).toBeGreaterThan(0);
	});

	it('offers it in every modal that refuses dismissal while dispatching', () => {
		const gated = modalBlocks.filter((block) =>
			block.includes('onCancel={$flow.dismissable'),
		);
		// Guards the guard: if the gating disappears the rule must fail loudly
		// rather than pass by having nothing to check.
		expect(gated.length).toBeGreaterThanOrEqual(4);

		const missing = gated.filter((block) => !block.includes(RENDERS_HATCH));
		expect(
			missing.map((block) => block.slice(0, 200)),
			'these modals refuse a stray click because a request is outstanding, ' +
				'and then offer no way out of it but their Cancel, which gives up the ' +
				'whole connection when the user only wanted to stop waiting. Render ' +
				'<EscapeHatch {flow} />.',
		).toEqual([]);
	});

	it('offers it in the modals that exist only to be waited on', () => {
		// The original three, kept explicit so a refactor that drops one is caught
		// by name rather than by a count.
		for (const file of [
			'WaitingForConnection.svelte',
			'WaitingForSignature.svelte',
			'Popup.svelte',
		]) {
			expect(files[file], file).toBeDefined();
			const blocks = blocksOf(files[file]);
			expect(blocks.length, file).toBe(1);
			expect(blocks[0].includes(RENDERS_HATCH), file).toBe(true);
		}
	});
});

/**
 * THE SAME EXIT, SAID TO AN APP'S DIALOG FRAME.
 *
 * A designed frame (conquest's `#ui/dialog`) draws every way out as an X, and
 * draws the X only on a dialog that says it can be closed (`data-dismissable`,
 * from `onCancel` or `onClose` in core/ui/modal/modal.svelte). The modals
 * offering the hatch refuse dismissal while it shows, so without `onClose` such a frame would show them
 * with no X, and hide nothing: the hatch would be one more button in a panel
 * designed to have none. So each modal offering the hatch is closable for the
 * frame while it does, and closing it asks the hatch's question. Core draws no X for it; its own exit stays the "Stop waiting"
 * button.
 *
 * And the frame has to know which button that X replaces: the way-out buttons
 * carry `data-dismiss`.
 */
const CLOSES_THROUGH_HATCH =
	/onClose=\{\$flow\.escapable[^}]*\?\s*\(\)\s*=>\s*flow\.askStopWaiting\(\)/;

describe('the modals offering the hatch are closable for an app frame while escapable', () => {
	it('sets onClose, gated on escapable, in every modal that offers the hatch', () => {
		// Named, so a refactor that drops one is caught by name rather than by a
		// count, and then every block, so a new modal offering the hatch is held
		// to it too.
		for (const file of [
			'WaitingForConnection.svelte',
			'WaitingForSignature.svelte',
			'Popup.svelte',
			'WalletPrompt.svelte',
			'Chooser.svelte',
			'ChooseAccount.svelte',
			'ConfirmSignIn.svelte',
			'NetworkSwitch.svelte',
		]) {
			expect(files[file], file).toBeDefined();
			const blocks = blocksOf(files[file]);
			expect(blocks.length, file).toBe(1);
			expect(blocks[0], file).toMatch(CLOSES_THROUGH_HATCH);
		}
		const missing = modalBlocks.filter(
			(block) =>
				block.includes(RENDERS_HATCH) && !CLOSES_THROUGH_HATCH.test(block),
		);
		expect(missing.map((block) => block.slice(0, 200))).toEqual([]);
	});

	it('never sets onClose to anything but the hatch, and only where the hatch is', () => {
		const withOnClose = modalBlocks.filter((block) =>
			block.includes('onClose='),
		);
		expect(withOnClose.length).toBeGreaterThanOrEqual(4);
		for (const block of withOnClose) {
			expect(block).toMatch(CLOSES_THROUGH_HATCH);
			expect(block.includes(RENDERS_HATCH), block.slice(0, 200)).toBe(true);
		}
	});

	it('marks the hatch trigger as the way out', () => {
		const hatch = files['EscapeHatch.svelte'];
		const trigger = hatch.slice(hatch.indexOf('<Button'));
		expect(trigger.slice(0, trigger.indexOf('>'))).toContain('data-dismiss');
	});

	it('marks every button that cancels the flow as the way out', () => {
		// Each `<Button` whose click is `flow.cancel()` or closes the wallet
		// picker or goes back to the sign-in choice: the Cancels, the picker's Back,
		// the closed window's. Read from the click back to the tag that owns it,
		// since an arrow's `>` ends no tag.
		const clicks = [
			...source.matchAll(
				/onclick=\{\(\) => flow\.(?:cancel|closeWalletPicker|backToSignInChoice)\(\)\}/g,
			),
		];
		const tags = clicks.map((click) => {
			const start = source.lastIndexOf('<', click.index);
			return source.slice(start, click.index);
		});
		expect(tags.length).toBeGreaterThanOrEqual(8);
		expect(tags.every((tag) => tag.startsWith('<Button'))).toBe(true);
		expect(tags.filter((tag) => !tag.includes('data-dismiss'))).toEqual([]);
	});
});
