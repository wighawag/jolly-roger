// The imported assets of a prerendered page made relative to it
// (vite.relative-imported-assets.ts), as `paths.relative` makes SvelteKit's
// own links: an asset a component imports is otherwise absolute in the
// prerendered HTML (sveltejs/kit#9569), which leaves a path gateway's CID.
import {mkdtempSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {describe, expect, it, vi} from 'vitest';
import {
	absoluteLeft,
	pagePrefix,
	relativeImportedAssets,
	relativiseImportedAssets,
} from '../vite.relative-imported-assets';

const page = (prefix: string, body: string) =>
	`<head><link rel="modulepreload" href="${prefix}_app/immutable/entry/start.abc.js"></head><body>${body}</body>`;

describe('pagePrefix', () => {
	it("reads the page's prefix from SvelteKit's link to its client entry", () => {
		expect(pagePrefix(page('./', ''))).toBe('./');
		expect(pagePrefix(page('../../', ''))).toBe('../../');
	});

	it('is undefined where that link is absolute (the SPA fallback) or absent', () => {
		expect(pagePrefix(page('/', ''))).toBeUndefined();
		expect(pagePrefix('<p>no entry</p>')).toBeUndefined();
	});
});

describe('relativiseImportedAssets', () => {
	it('makes an imported asset in src, href and poster relative to the page', () => {
		const html = page(
			'../',
			'<img src="/_app/immutable/assets/a.png"><a href="/_app/immutable/assets/b.pdf"></a><video poster="/_app/immutable/assets/c.jpg"></video>',
		);
		expect(relativiseImportedAssets(html)).toBe(
			page(
				'../',
				'<img src="../_app/immutable/assets/a.png"><a href="../_app/immutable/assets/b.pdf"></a><video poster="../_app/immutable/assets/c.jpg"></video>',
			),
		);
	});

	it('rewrites every candidate of a srcset, keeping its descriptors', () => {
		const html = page(
			'./',
			'<source srcset="/_app/immutable/assets/a.avif 1343w, /_app/immutable/assets/b.avif 2686w">',
		);
		expect(relativiseImportedAssets(html)).toContain(
			'srcset="./_app/immutable/assets/a.avif 1343w, ./_app/immutable/assets/b.avif 2686w"',
		);
	});

	it('rewrites a url() in a style attribute, an imported image as a background', () => {
		const html = page(
			'../',
			`<div style="background-image: image-set(url('/_app/immutable/assets/a.avif') type('image/avif') 1x, url(/_app/immutable/assets/b.png) 2x); color: red"></div>`,
		);
		expect(relativiseImportedAssets(html)).toContain(
			`style="background-image: image-set(url('../_app/immutable/assets/a.avif') type('image/avif') 1x, url(../_app/immutable/assets/b.png) 2x); color: red"`,
		);
	});

	it('leaves every other URL alone, and a page with no relative prefix untouched', () => {
		const other =
			'<img src="/images/x.png"><a href="https://example.com/_app/immutable/x"></a><img src="./_app/immutable/assets/ok.png">';
		expect(relativiseImportedAssets(page('../', other))).toBe(
			page('../', other),
		);
		const fallback = page('/', '<img src="/_app/immutable/assets/a.png">');
		expect(relativiseImportedAssets(fallback)).toBe(fallback);
	});
});

describe('absoluteLeft', () => {
	it('counts the absolute imported assets a relative page still names', () => {
		expect(
			absoluteLeft(page('../', '<img src="../_app/immutable/assets/ok.png">')),
		).toBe(0);
		// a quoted style url the rewrite does not read
		expect(
			absoluteLeft(
				page(
					'../',
					'<div style="background: url(&quot;/_app/immutable/assets/a.png&quot;)"></div>',
				),
			),
		).toBe(1);
		// no entry link (the inline strategy, or a handle filtering the preloads), but SvelteKit's relative base
		expect(
			absoluteLeft(
				'<script>base: new URL("../..", location)</script><img src="/_app/immutable/assets/a.png">',
			),
		).toBe(1);
	});

	it('expects them in a page SvelteKit wrote absolute (the SPA fallback)', () => {
		expect(
			absoluteLeft(page('/', '<img src="/_app/immutable/assets/a.png">')),
		).toBe(0);
	});
});

describe('relativeImportedAssets', () => {
	it("rewrites the built pages once SvelteKit's adapter has written them", async () => {
		const dir = mkdtempSync(join(tmpdir(), 'relative-imported-assets-'));
		mkdirSync(join(dir, 'blog'));
		writeFileSync(
			join(dir, 'blog', 'index.html'),
			page('../', '<img src="/_app/immutable/assets/a.png">'),
		);
		writeFileSync(join(dir, 'not-html.js'), '"/_app/immutable/assets/a.png"');
		const plugin = relativeImportedAssets({dir});
		expect(plugin.apply).toBe('build');
		const hook = plugin.buildApp as {
			order: string;
			handler: () => Promise<void>;
		};
		expect(hook.order).toBe('post');
		await hook.handler();
		expect(readFileSync(join(dir, 'blog', 'index.html'), 'utf8')).toContain(
			'src="../_app/immutable/assets/a.png"',
		);
		expect(readFileSync(join(dir, 'not-html.js'), 'utf8')).toBe(
			'"/_app/immutable/assets/a.png"',
		);
	});

	it('warns, naming the page, when a relative page keeps an absolute one', async () => {
		const dir = mkdtempSync(join(tmpdir(), 'relative-imported-assets-'));
		writeFileSync(
			join(dir, 'index.html'),
			page(
				'./',
				'<div style="background: url(&quot;/_app/immutable/assets/a.png&quot;)"></div>',
			),
		);
		writeFileSync(
			join(dir, '404.html'),
			page('/', '<img src="/_app/immutable/assets/a.png">'),
		);
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		try {
			const hook = relativeImportedAssets({dir}).buildApp as {
				handler: () => Promise<void>;
			};
			await hook.handler();
			expect(warn).toHaveBeenCalledTimes(1);
			expect(warn.mock.calls[0][0]).toContain(join(dir, 'index.html'));
		} finally {
			warn.mockRestore();
		}
	});
});
