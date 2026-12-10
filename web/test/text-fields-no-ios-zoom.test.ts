import {describe, it, expect} from 'vitest';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {join, relative} from 'node:path';

/**
 * Every text field is at least 16px on a phone (demo-fixes DF21).
 *
 * iOS Safari zooms the page in when a field whose text is under 16px gets the
 * focus, and does not zoom back out. The sign-in's email field was `text-sm`
 * (14px): focusing it zoomed the app, and the page was still zoomed after the
 * sign-in's popup closed (the human's report, on an iPhone). The kit's own
 * `Input` avoids it with `text-base md:text-sm`, 16px below the `md` width and
 * 14px from there up, and every raw `<input>`, `<textarea>` and `<select>`
 * outside the kit does the same: its opening tag names `text-base` (or a larger
 * size) and no unprefixed `text-xs` or `text-sm`. `maximum-scale=1` in the
 * viewport would stop the zoom too, but also pinch-zoom on Android.
 *
 * Fields that take no typing (a checkbox, a radio, a range, a button...) bring
 * up no keyboard and are not checked. The kit's `Input` (and a `Textarea`, if
 * the kit ever has one) already says `text-base md:text-sm`, but a class passed
 * to it comes last and wins (`cn` is tailwind-merge), so a kit field must not
 * be given an unprefixed `text-xs` or `text-sm` either (the contracts page's
 * did, a reviewer's find).
 *
 * Accepted: below the `md` width means a phone held upright; an iPhone held
 * sideways is wider (812px and up) and gets the 14px, as with the kit's own
 * `Input`.
 *
 * A small scanner, as in no-nested-interactive.test.ts: markup only, attribute
 * braces and quotes tracked. If it misreads a file, fix the scanner.
 */

const SRC = new URL('../src/', import.meta.url).pathname;

function svelteFiles(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) return svelteFiles(path);
		return name.endsWith('.svelte') ? [path] : [];
	});
}

/** Blank out script, style and comments, keeping offsets (for line numbers). */
function markupOnly(source: string): string {
	const blank = (match: string) => match.replace(/[^\n]/g, ' ');
	return source
		.replace(/<script[\s\S]*?<\/script>/g, blank)
		.replace(/<style[\s\S]*?<\/style>/g, blank)
		.replace(/<!--[\s\S]*?-->/g, blank);
}

/** Index of the `>` closing the tag that starts at `start`, skipping `{...}` and quotes. */
function tagEnd(markup: string, start: number): number {
	let depth = 0;
	let quote: string | null = null;
	for (let i = start; i < markup.length; i++) {
		const c = markup[i];
		if (quote) {
			if (c === quote) quote = null;
		} else if (c === '"' || c === "'" || c === '`') {
			quote = c;
		} else if (c === '{') {
			depth++;
		} else if (c === '}') {
			depth--;
		} else if (c === '>' && depth === 0) {
			return i;
		}
	}
	return markup.length;
}

/** `<input>` types that bring up no keyboard. */
const NO_KEYBOARD =
	/\btype=["'](checkbox|radio|range|color|file|hidden|image|button|submit|reset)["']/;

/** A class token, unprefixed: preceded by a start, a space, a quote or a brace. */
const token = (pattern: string) =>
	new RegExp(`(^|[\\s'"\`{])${pattern}(?=$|[\\s'"\`}/!])`);
const LARGE_ENOUGH = token('text-(base|lg|xl|[2-9]xl)');
const TOO_SMALL = token('text-(xs|sm)');

function fieldsTooSmall(source: string): {line: number; tag: string}[] {
	const markup = markupOnly(source);
	const found: {line: number; tag: string}[] = [];
	for (const match of markup.matchAll(
		/<(input|textarea|select|Input|Textarea)\b/g,
	)) {
		const start = match.index!;
		const tag = markup.slice(start, tagEnd(markup, start) + 1);
		const kit = match[1] === 'Input' || match[1] === 'Textarea';
		if (/^input$/i.test(match[1]) && NO_KEYBOARD.test(tag)) continue;
		if (
			kit
				? !TOO_SMALL.test(tag)
				: LARGE_ENOUGH.test(tag) && !TOO_SMALL.test(tag)
		)
			continue;
		found.push({
			line: markup.slice(0, start).split('\n').length,
			tag: tag.replace(/\s+/g, ' ').slice(0, 120),
		});
	}
	return found;
}

describe('text fields stay at 16px or more on a phone', () => {
	it('reads a field the way it is meant to', () => {
		expect(fieldsTooSmall('<input class="px-3 text-sm" />')).toHaveLength(1);
		expect(fieldsTooSmall('<input class="text-base md:text-sm" />')).toEqual(
			[],
		);
		expect(
			fieldsTooSmall('<select class={cn("text-base", "md:text-sm")}></select>'),
		).toEqual([]);
		expect(fieldsTooSmall('<textarea class="p-2"></textarea>')).toHaveLength(1);
		expect(fieldsTooSmall('<input type="checkbox" class="size-4" />')).toEqual(
			[],
		);
		expect(
			fieldsTooSmall('<input class="text-base text-sm md:text-sm" />'),
		).toHaveLength(1);
		expect(
			fieldsTooSmall('<input class="text-base text-sm/6" />'),
		).toHaveLength(1);
		expect(fieldsTooSmall('<Input class="font-mono text-sm" />')).toHaveLength(
			1,
		);
		expect(fieldsTooSmall('<Input class="font-mono" />')).toEqual([]);
		expect(fieldsTooSmall('<Input type="checkbox" class="text-sm" />')).toEqual(
			[],
		);
	});

	it('holds in every component outside the kit', () => {
		const offenders = svelteFiles(SRC)
			.filter((path) => !relative(SRC, path).startsWith('lib/shadcn/ui/'))
			.flatMap((path) =>
				fieldsTooSmall(readFileSync(path, 'utf8')).map(
					({line, tag}) => `${relative(SRC, path)}:${line} ${tag}`,
				),
			);
		expect(offenders).toEqual([]);
	});
});
