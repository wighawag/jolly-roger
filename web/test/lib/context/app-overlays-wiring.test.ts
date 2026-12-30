import {describe, it, expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

/**
 * WHAT AN APP PLUGS INTO `AcrossPages` WITHOUT EDITING IT (conquest-seams
 * CB2b): its app-wide components (`APP_OVERLAYS`) and its own views for the
 * connection flow (`CONNECTION_FLOW_VIEWS`, the flow's `views` prop), both
 * named in its `#app-specific` module beside `MAIN_PAGE`.
 *
 * Read from the source, like the wiring rules in connection-flow-ledger.test.ts,
 * because mounting the real component needs the whole app context, and every
 * node that adds a modal reading it (with/local-signer, with/messaging) would
 * then need a fake context of its own. What each name must be is checked by
 * `pnpm check`: the app's module types them (`Component[]`,
 * `ConnectionFlowViews`), and this component renders them.
 */
const acrossPages = readFileSync(
	fileURLToPath(
		new URL('../../../src/lib/context/AcrossPages.svelte', import.meta.url),
	),
	'utf-8',
);
const [script = '', markup = ''] = acrossPages.split('</script>');
// Markup without its comments, so a comment naming the seams proves nothing.
const rendered = markup.replace(/<!--[\s\S]*?-->/g, '').trim();
const flows = [...rendered.matchAll(/<ConnectionFlow\b[^/]*\/>/g)].map(
	(match) => match[0],
);

describe('AcrossPages and #app-specific', () => {
	it('takes both names from #app-specific', () => {
		const imported = script.match(
			/import\s*\{([^}]*)\}\s*from\s*'#app-specific'/,
		)?.[1];
		expect(imported, 'an import from #app-specific').toBeDefined();
		expect(imported).toMatch(/\bAPP_OVERLAYS\b/);
		expect(imported).toMatch(/\bCONNECTION_FLOW_VIEWS\b/);
	});

	it("renders every one of the app's overlays, before anything else", () => {
		expect(
			rendered,
			'the overlays come first: declaration order is stacking order, and an ' +
				"overlay's own surfaces sit below core's modals and the connection flow",
		).toMatch(
			/^\{#each APP_OVERLAYS as (\w+)(?: \(\w+\))?\}\s*<\1\s*\/>\s*\{\/each\}/,
		);
	});

	it("hands the app's views to the flow named connection, and to no other", () => {
		// Guards the guard: no flow found would make the rules below vacuous.
		expect(flows.length).toBeGreaterThan(0);
		const withViews = flows.filter((flow) =>
			/\bviews=\{quietViews\(CONNECTION_FLOW_VIEWS, autoAccount\)\}/.test(flow),
		);
		expect(withViews).toHaveLength(1);
		expect(withViews[0]).toMatch(/\bname="connection"/);
		expect(
			flows.filter((flow) => /\bviews\b/.test(flow)),
			"a second flow (a payment rail) stays core's",
		).toHaveLength(1);
	});
});
