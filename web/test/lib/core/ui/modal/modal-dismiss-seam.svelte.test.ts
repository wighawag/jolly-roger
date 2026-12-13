import {describe, it, expect, vi} from 'vitest';
import {render} from 'vitest-browser-svelte';
import {userEvent} from 'vitest/browser';
import Harness from './DismissSeamHarness.svelte';

/**
 * THE SEAM AN APP'S DIALOG FRAME READS, and what core does not change for it.
 *
 * A designed frame (conquest's `#ui/dialog`) draws its own way out: an X when
 * the dialog can be closed, the dialog's buttons otherwise. It learns which
 * from `data-dismissable` on the content, set when the modal has `onCancel` or
 * `onClose`. `onClose` is the closable-for-the-frame-only case (the wallet
 * waits, whose way out is "Stop waiting"): core draws no X for it, Escape and a
 * click outside stay ignored, and only a close control inside the content (the
 * frame's X) reaches it, without closing a dialog `openWhen` still holds open.
 */
const content = () =>
	document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
const coreX = () =>
	[...(content()?.querySelectorAll('button') ?? [])].filter(
		(button) => button.textContent?.trim() === 'Close',
	);

describe('data-dismissable', () => {
	it('is absent on a dialog that cannot be closed', async () => {
		await render(Harness, {});
		expect(content()).toBeTruthy();
		expect(content()!.hasAttribute('data-dismissable')).toBe(false);
	});

	it('is set by onCancel, with core drawing its X', async () => {
		await render(Harness, {onCancel: () => {}});
		expect(content()!.hasAttribute('data-dismissable')).toBe(true);
		expect(coreX().length).toBe(1);
	});

	it('is set by onClose, with core drawing no X', async () => {
		await render(Harness, {onClose: () => {}});
		expect(content()!.hasAttribute('data-dismissable')).toBe(true);
		expect(coreX()).toEqual([]);
	});
});

describe('onCancel, unchanged by the seam', () => {
	it('is called by Escape', async () => {
		// Also the control for the Escape case below: it proves the key reaches
		// the dialog, so that one passing means something.
		const onCancel = vi.fn();
		await render(Harness, {onCancel});
		content()!.focus();
		await userEvent.keyboard('{Escape}');
		await expect.poll(() => onCancel.mock.calls.length).toBe(1);
	});

	it('closes on a close control under an unchanged openWhen, and reopens when it changes', async () => {
		const onCancel = vi.fn();
		const screen = await render(Harness, {onCancel});
		await screen.getByTestId('frame-x').click();
		expect(onCancel).toHaveBeenCalledTimes(1);
		await expect.poll(() => content()).toBeNull();

		await screen.rerender({onCancel, openWhen: false});
		await screen.rerender({onCancel, openWhen: true});
		await expect.poll(() => content()?.getAttribute('data-state')).toBe('open');
	});
});

describe('onClose', () => {
	it('is not called by Escape, and the dialog stays open', async () => {
		const onClose = vi.fn();
		await render(Harness, {onClose});
		content()!.focus();
		await userEvent.keyboard('{Escape}');
		await new Promise((resolve) => setTimeout(resolve, 300));
		expect(onClose).not.toHaveBeenCalled();
		expect(content()?.getAttribute('data-state')).toBe('open');
	});

	it('is called by a close control inside the content, which does not close the dialog', async () => {
		// The stop-waiting question opens OVER the waiting modal; answering
		// "keep waiting" must find the waiting modal still there.
		const onClose = vi.fn();
		const screen = await render(Harness, {onClose});
		await screen.getByTestId('frame-x').click();
		expect(onClose).toHaveBeenCalledTimes(1);
		await new Promise((resolve) => setTimeout(resolve, 300));
		expect(content()).toBeTruthy();
		expect(content()!.getAttribute('data-state')).toBe('open');
	});

	it('gives way to onCancel when both are set', async () => {
		const onClose = vi.fn();
		const onCancel = vi.fn();
		const screen = await render(Harness, {onClose, onCancel});
		await screen.getByTestId('frame-x').click();
		expect(onCancel).toHaveBeenCalledTimes(1);
		expect(onClose).not.toHaveBeenCalled();
	});
});
