import {definePromptOverlay} from '#lib/core/ui/overlay/index.js';

/**
 * The window that continues on another device: `overlays.use(deviceLinkPrompt)`
 * then `.open()`, from the account menu or from wherever an app wants it.
 */
export const deviceLinkPrompt = definePromptOverlay('device-link');
