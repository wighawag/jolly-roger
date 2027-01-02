// The public variables `src/app.html` names through `%sveltekit.env.NAME%`.
import {readdirSync, readFileSync} from 'node:fs';
import {join, relative} from 'node:path';
import {describe, expect, it} from 'vitest';

const root = new URL('..', import.meta.url).pathname;

/** Every `*.env.ts` fragment under `src/lib`, as `src/env.ts` gathers them. */
function fragments(dir = join(root, 'src/lib')): string[] {
	return readdirSync(dir, {withFileTypes: true}).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return fragments(path);
		return entry.name.endsWith('.env.ts') ? [path] : [];
	});
}

async function declared(): Promise<Record<string, {schema?: unknown}>> {
	const all: Record<string, {schema?: unknown}> = {};
	for (const file of fragments()) {
		Object.assign(all, (await import(file)).variables);
	}
	return all;
}

type Schema = {
	'~standard': {
		validate(value: unknown): {value?: unknown} | Promise<{value?: unknown}>;
	};
};

describe("app.html's %sveltekit.env% placeholders", () => {
	/**
	 * SVELTEKIT 3 FILLS ONLY A DECLARED VARIABLE: `%sveltekit.env.NAME%` in
	 * `app.html` is replaced from the variables `src/env.ts` declares, and an
	 * undeclared one silently becomes empty. `PUBLIC_ERUDA_PLUGINS` was
	 * undeclared from the move to Kit 3 until template-tree-features K5e, so its
	 * documented opt-in did nothing.
	 */
	it('names only variables a fragment declares', async () => {
		const html = readFileSync(join(root, 'src/app.html'), 'utf8');
		const named = [...html.matchAll(/%sveltekit\.env\.([A-Z0-9_]+)%/g)].map(
			(m) => m[1],
		);
		const variables = await declared();
		expect(
			named.filter((name) => !(name in variables)),
			`undeclared in any src/lib/**/*.env.ts (${fragments()
				.map((f) => relative(root, f))
				.join(', ')})`,
		).toEqual([]);
	});

	it('takes PUBLIC_ERUDA_PLUGINS as set, and empty when unset', async () => {
		const {schema} = (await declared()).PUBLIC_ERUDA_PLUGINS;
		const validate = (value: string | undefined) =>
			(schema as Schema)['~standard'].validate(value);
		expect(await validate(undefined)).toEqual({value: ''});
		expect(await validate('')).toEqual({value: ''});
		expect(await validate('true')).toEqual({value: 'true'});
	});

	it('takes PUBLIC_LOAD_RECOVERY as on unless it is false', async () => {
		const {schema} = (await declared()).PUBLIC_LOAD_RECOVERY;
		const validate = (value: string | undefined) =>
			(schema as Schema)['~standard'].validate(value);
		for (const value of [undefined, '', 'true']) {
			expect(await validate(value)).toEqual({value: 'true'});
		}
		expect(await validate('false')).toEqual({value: 'false'});
	});
});
