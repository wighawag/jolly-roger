import {describe, it, expect, vi, beforeEach} from 'vitest';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

/**
 * AN APP SAYS WHETHER THE MESSAGING LAUNCHER SHOWS, AND WHERE, with
 * `MESSAGING_LAUNCHER` of its `#app-specific` module. Declaring nothing is the
 * node's own launcher, the case that protects every app not adopting it. What
 * the panel does with it is `test/lib/ui/messaging/panel.svelte.test.ts`.
 */
beforeEach(() => {
	vi.resetModules();
});

async function launcherOf(app: Record<string, unknown>) {
	vi.doMock('#app-specific', () => app);
	const {messagingLauncher} =
		await import('#lib/context/messaging-launcher.js');
	return messagingLauncher;
}

describe('the messaging launcher', () => {
	it("is the node's when the app declares none", async () => {
		const messagingLauncher = await launcherOf({});
		expect(messagingLauncher()).toEqual({shown: true, corner: 'bottom-left'});
		expect(messagingLauncher('bottom-right')).toEqual({
			shown: true,
			corner: 'bottom-right',
		});
	});

	it("is hidden when the app says so, the panel's side still the node's", async () => {
		const messagingLauncher = await launcherOf({
			MESSAGING_LAUNCHER: {shown: false},
		});
		expect(messagingLauncher('bottom-right')).toEqual({
			shown: false,
			corner: 'bottom-right',
		});
	});

	it('is in the corner the app names, shown', async () => {
		const messagingLauncher = await launcherOf({
			MESSAGING_LAUNCHER: {corner: 'bottom-left'},
		});
		expect(messagingLauncher('bottom-right')).toEqual({
			shown: true,
			corner: 'bottom-left',
		});
	});
});

// Read from the source, as app-overlays-wiring.test.ts does and for its reason:
// mounting the real component needs the whole app context.
describe('AcrossPages and the launcher', () => {
	it('hands the panel both halves of what the app declared', () => {
		const source = readFileSync(
			fileURLToPath(
				new URL('../../../src/lib/context/AcrossPages.svelte', import.meta.url),
			),
			'utf-8',
		).replace(/<!--[\s\S]*?-->/g, '');
		expect(source).toMatch(/const launcher = messagingLauncher\(/);
		const panel = source.match(/<MessagingPanel\b[^>]*\/>/)?.[0] ?? '';
		expect(panel).toContain('corner={launcher.corner}');
		expect(panel).toContain('launcher={launcher.shown}');
	});
});
