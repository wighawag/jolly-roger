import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {expect, it} from 'vitest';

// Read from the source, as device-link.test.ts does and for its reason.
it('what the account data has not synced goes out before a change of player', () => {
	const core = readFileSync(
		fileURLToPath(new URL('../../../src/lib/context/core.ts', import.meta.url)),
		'utf-8',
	);
	expect(core).toMatch(
		/deviceLinkDeclared\.beforeSwitch\s*\?\s*deviceLinkDeclared\.beforeSwitch\(services\)\s*:\s*params\.accountDataSync && accountData\.get\(\)\?\.syncNow\(\)/,
	);
});
