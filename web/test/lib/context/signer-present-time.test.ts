import {describe, it, expect} from 'vitest';
import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

/**
 * THE SIGNER'S CLIENT HAS A TRANSPORT OF ITS OWN (the app's node), so it is asked
 * as of now, on a chain that makes blocks on demand, only if the composition says
 * so: see `core/connection/present-time.ts`, whose own test holds what it does.
 *
 * A check of the arrangement, for the reason `signer-client-guard.test.ts` gives:
 * off-browser nothing makes the executor produce that client.
 */
const CONTEXT_DIR = fileURLToPath(
	new URL('../../../src/lib/context', import.meta.url),
);

describe('the signer’s client on a chain that makes blocks on demand', () => {
	it('has every client the composition builds read as of now', () => {
		const source = readdirSync(CONTEXT_DIR)
			.filter((name) => name.endsWith('.ts'))
			.map((name) => readFileSync(join(CONTEXT_DIR, name), 'utf8'))
			.join('\n');
		const built = source.split('createWalletClient({').slice(1);
		expect(built.length).toBeGreaterThan(0);
		for (const client of built) {
			expect(client.slice(0, client.indexOf('});'))).toMatch(
				/transport: transportAtPresentTime\(/,
			);
		}
	});
});
