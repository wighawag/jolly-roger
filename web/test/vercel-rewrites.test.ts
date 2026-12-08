// demo.etherplay.io is served by Vercel (README.demo.md). A dynamic route (a
// `[param]` directory, not prerendered: an explorer tx or address) has no file
// in the build, so a reload of it must be rewritten to the SPA fallback
// (`404.html`, adapter-static's `fallback`, whose asset paths are absolute),
// in both forms: the app's links end in a slash (`route()`), a typed URL may not.
// Vercel matches a source strictly, so each form is its own rule.
import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';

const web = new URL('..', import.meta.url).pathname;
const routes = join(web, 'src/routes');

/** `/explorer/tx/:hash` for `src/routes/explorer/tx/[hash]`, every one. */
function dynamicRoutes(dir = routes, prefix = ''): string[] {
	return readdirSync(dir, {withFileTypes: true})
		.filter((entry) => entry.isDirectory())
		.flatMap((entry) => {
			const param = /^\[(\w+)\]$/.exec(entry.name)?.[1];
			if (param) {
				const route = `${prefix}/:${param}`;
				return [route, ...dynamicRoutes(join(dir, entry.name), route)];
			}
			// an optional, rest or matched parameter needs a rule of its own shape
			if (entry.name.includes('[')) {
				throw new Error(`a route shape this test does not map: ${entry.name}`);
			}
			// a (group) adds no segment
			const segment = /^\(.*\)$/.test(entry.name) ? '' : `/${entry.name}`;
			return dynamicRoutes(join(dir, entry.name), `${prefix}${segment}`);
		});
}

describe('vercel.json', () => {
	it('rewrites every dynamic route, with and without its trailing slash, to the SPA fallback', () => {
		const sources = dynamicRoutes();
		expect(sources).toContain('/explorer/tx/:hash');
		const expected = sources
			.flatMap((source) => [source, `${source}/`])
			.map((source) => ({source, destination: '/404.html'}))
			.sort((a, b) => a.source.localeCompare(b.source));
		const config = JSON.parse(
			readFileSync(join(web, '../vercel.json'), 'utf8'),
		) as {rewrites?: {source: string; destination: string}[]};
		const actual = [...(config.rewrites ?? [])].sort((a, b) =>
			a.source.localeCompare(b.source),
		);
		expect(actual).toEqual(expected);
	});
});
