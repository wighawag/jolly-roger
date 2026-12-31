import {describe, it, expect} from 'vitest';
import {get} from 'svelte/store';
import {createNavigationService} from '#lib/core/navigation/index.js';
import {
	createOverlayRegistry,
	definePromptOverlay,
	openInstead,
} from '#lib/core/ui/overlay/index.js';
import {createFakeBrowser} from '../../navigation/fake-browser';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('one overlay in the place of another', () => {
	it('leaves one entry, the new one’s, in a browser that traverses later', async () => {
		const browser = createFakeBrowser();
		const now = browser.driver.go;
		const navigation = createNavigationService();
		const registry = createOverlayRegistry(navigation);
		navigation.attach({
			...browser.driver,
			go: (delta) => void setTimeout(() => now(delta), 5),
		});
		const menu = registry.use(definePromptOverlay('menu'));
		const window = registry.use(definePromptOverlay('window'));
		menu.registerRenderer();
		window.registerRenderer();

		menu.open();
		expect(browser.index()).toBe(1);
		openInstead(navigation, menu, window);
		expect(get(menu).open).toBe(false);
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(registry.openLabels()).toEqual(['window']);
		expect(browser.index()).toBe(1);

		browser.back();
		expect(registry.openLabels()).toEqual([]);
		expect(browser.index()).toBe(0);
		expect(browser.leftTheApp()).toBe(false);
	});

	it('opens at once where there is no history', async () => {
		const navigation = createNavigationService();
		const registry = createOverlayRegistry(navigation);
		const menu = registry.use(definePromptOverlay('menu'));
		const window = registry.use(definePromptOverlay('window'));
		menu.registerRenderer();
		window.registerRenderer();
		menu.open();
		openInstead(navigation, menu, window);
		await settle();
		expect(registry.openLabels()).toEqual(['window']);
	});
});
