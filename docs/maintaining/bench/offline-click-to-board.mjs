#!/usr/bin/env node
// The offline world's click to board, measured in a real browser (plan
// `docs/plans/embedded-chain-fast-path.md`, step EC0; rerun by EC6).
//
// Run it from a checkout of template-commit-reveal (TCR) or of a node built on
// it, with THAT checkout's Playwright, after `pnpm i` and a build there:
//
//   cd <tcr>/web && PUBLIC_WALLET_HOST= PUBLIC_IMPERSONATE_ADDRESSES= pnpm build localhost
//   node <jolly-roger work>/docs/maintaining/bench/offline-click-to-board.mjs \
//     --app <tcr> --port 4184 --cycles 150 [--throttle 6] [--placements 1] \
//     [--build <dir>] [--name <label>] [--out f.json]
//
// It serves the static build (`<tcr>/web/build`, or --build <dir>, a copy of
// another build such as one with PUBLIC_INDEXER_ENABLED=true) on --port (a
// README port slot: give each concurrent run its own), opens `/offline/` in a PERSISTENT
// Chromium context (`launchPersistentContext` on a throwaway profile, so
// IndexedDB is on disk as for a player, not an incognito store in memory),
// sits down at the default table and plays --cycles cycles: each cycle it plans
// --placements cells, presses "Commit now", and times, in the page, from that
// press to
//   - board: the confirmed board (`context.onchainState`) holding a higher
//     total stake on every planned cell than at the press, which is when the
//     board's store holds the move (the paint follows);
//   - next: the next cycle open for planning (`planning.canPlan` back to true
//     after the cycle moved on), the whole cycle.
// --throttle N applies DevTools CPU throttling (N times slower) to the page,
// the stand-in for a phone used by conquest spikes 8 and 11 (it reaches the
// page target, not its workers, as in those spikes: TCR's in-tab chain and its
// indexer run in workers, unthrottled, so a phone is slower than this).
//
// It writes every cycle to --out (JSON) and prints the medians of the first
// and last ten cycles and cycles 1 and N. It stops the server and the browser
// and removes the profile on exit, also on failure or Ctrl-C.
//
// Not carried by any node: this is the maintainer's measure, on `work` only.

import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {mkdtempSync, rmSync, writeFileSync, existsSync, statSync, createReadStream} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve, extname, normalize} from 'node:path';
import {connect} from 'node:net';
import {parseArgs} from 'node:util';

const {values: args} = parseArgs({
	options: {
		app: {type: 'string'},
		build: {type: 'string'},
		name: {type: 'string'},
		port: {type: 'string', default: '4184'},
		cycles: {type: 'string', default: '150'},
		throttle: {type: 'string', default: '1'},
		placements: {type: 'string', default: '1'},
		out: {type: 'string'},
		headed: {type: 'boolean', default: false},
		'cycle-timeout': {type: 'string', default: '120000'},
	},
});

if (!args.app) {
	console.error('usage: offline-click-to-board.mjs --app <tcr checkout> [--port 4184] [--cycles 150] [--throttle 6] [--placements 1] [--out file.json]');
	process.exit(2);
}

const app = resolve(args.app);
const web = join(app, 'web');
const port = Number(args.port);
const cycles = Number(args.cycles);
const throttle = Number(args.throttle);
const placements = Number(args.placements);
const cycleTimeout = Number(args['cycle-timeout']);
const build = resolve(args.build ?? join(web, 'build'));
const label = `${args.name ? `${args.name}-` : ''}${throttle > 1 ? `${throttle}x` : 'desktop'}-${placements}p-${cycles}c`;
const out = resolve(args.out ?? `offline-click-to-board-${label}.json`);

if (!existsSync(join(build, 'index.html'))) {
	console.error(`no build at ${build}: build the app first (see the header)`);
	process.exit(2);
}

// The checkout's own Playwright, so the bench uses the browser that
// checkout's e2e suite runs.
const require = createRequire(join(web, 'package.json'));
const {chromium} = require('playwright');

function portInUse(p) {
	return new Promise((done) => {
		const socket = connect({port: p, host: '127.0.0.1'});
		socket.once('connect', () => {
			socket.destroy();
			done(true);
		});
		socket.once('error', () => done(false));
	});
}

// The static build as a host serves it (adapter-static: a directory answers
// with its index.html, anything missing with 404.html), in this process, so
// nothing outlives the bench. Two builds (say, indexer on and off) are two
// directories and need no rebuild between runs.
const TYPES = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript',
	'.mjs': 'text/javascript',
	'.css': 'text/css',
	'.json': 'application/json',
	'.webmanifest': 'application/manifest+json',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.ico': 'image/x-icon',
	'.wasm': 'application/wasm',
	'.woff2': 'font/woff2',
	'.map': 'application/json',
	'.txt': 'text/plain',
};
function serveStatic(root) {
	const fileAt = (path) => {
		try {
			const s = statSync(path);
			if (s.isFile()) return path;
			if (s.isDirectory() && existsSync(join(path, 'index.html'))) return join(path, 'index.html');
		} catch {}
		return undefined;
	};
	return createServer((req, res) => {
		const url = new URL(req.url ?? '/', 'http://x');
		const path = normalize(join(root, decodeURIComponent(url.pathname)));
		const file = path.startsWith(root) ? (fileAt(path) ?? fileAt(`${path}.html`)) : undefined;
		const served = file ?? join(root, '404.html');
		res.writeHead(file ? 200 : 404, {'content-type': TYPES[extname(served)] ?? 'application/octet-stream'});
		createReadStream(served).pipe(res);
	});
}

let server;
let context;
let currentPage;
let profile;
let stopped;

// One cleanup, which every caller waits for: a signal closes the browser, the
// pending wait in main() then fails, and its own call must not exit before the
// profile is removed.
function stop() {
	stopped ??= (async () => {
		if (context) await context.close().catch(() => {});
		if (server) {
			server.closeAllConnections();
			await new Promise((r) => server.close(r));
		}
		if (profile) rmSync(profile, {recursive: true, force: true});
	})();
	return stopped;
}

for (const signal of ['SIGINT', 'SIGTERM']) {
	process.on(signal, async () => {
		await stop();
		process.exit(130);
	});
}

const median = (xs) => {
	const s = xs.filter((x) => typeof x === 'number').sort((a, b) => a - b);
	if (s.length === 0) return undefined;
	const m = Math.floor(s.length / 2);
	return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const ms = (x) => (x === undefined ? '-' : `${Math.round(x)}`);

// Read a store once, in the page.
const PAGE_HELPERS = `
	globalThis.__benchRead = (store) => {
		let value;
		const stop = store.subscribe((v) => (value = v));
		if (typeof stop === 'function') stop();
		else if (stop && typeof stop.unsubscribe === 'function') stop.unsubscribe();
		return value;
	};
	globalThis.__benchCells = (state) => {
		if (!state || state.step !== 'Loaded') return undefined;
		return state.cells ?? (state.state && state.state.cells) ?? (state.data && state.data.cells);
	};
`;

async function main() {
	if (await portInUse(port)) throw new Error(`port ${port} is in use: choose another README slot`);

	server = serveStatic(build);
	await new Promise((r, reject) => server.once('error', reject).listen(port, '127.0.0.1', r));
	const base = `http://127.0.0.1:${port}`;

	profile = mkdtempSync(join(tmpdir(), 'offline-bench-'));
	context = await chromium.launchPersistentContext(profile, {
		headless: !args.headed,
		// The bench's own handlers close the browser AND remove the profile.
		handleSIGINT: false,
		handleSIGTERM: false,
		viewport: {width: 1280, height: 800},
	});
	const page = context.pages()[0] ?? (await context.newPage());
	currentPage = page;
	const errors = [];
	page.on('pageerror', (e) => errors.push(String(e)));

	if (throttle > 1) {
		const cdp = await context.newCDPSession(page);
		await cdp.send('Emulation.setCPUThrottlingRate', {rate: throttle});
	}

	const started = Date.now();
	await page.goto(`${base}/offline/`);
	await page.getByTestId('sit-down').waitFor({timeout: 120_000});
	const world = page.getByTestId('mode-world');
	if ((await world.count()) > 0) await world.click();
	await page.getByTestId('sit-down').click();
	await page.getByText('Everything below runs against a chain inside this tab').waitFor({timeout: 300_000});
	await page.evaluate(PAGE_HELPERS);
	const bootMs = Date.now() - started;

	// GAS FOR THE WHOLE RUN, once, with the in-tab node's cheat call: a world
	// gives every key play money for a short game, and over 150 cycles the
	// player's signer and the world's seats run dry (at cycle 110 normal, 60
	// heavy), which would put the HUD's "Top up" inside a timed window. The
	// seats send from the well-known keys from index 2 (`#lib/game/lobby/seats.js`);
	// the player from its account and its signer.
	const {mnemonicToAccount} = await import(require.resolve('viem/accounts'));
	const seats = [2, 3, 4, 5, 6, 7, 8, 9].map(
		(addressIndex) => mnemonicToAccount('test test test test test test test test test test test junk', {addressIndex}).address,
	);
	await page.waitForFunction(
		`(() => {
			const c = globalThis.context;
			const ready = (s) => { const v = globalThis.__benchRead(s); return v && v.status === 'ready'; };
			return !!globalThis.offlineWorld && ready(c.signerExecutor) && ready(c.accountExecutor);
		})()`,
		undefined,
		{timeout: cycleTimeout, polling: 100},
	);
	await page.evaluate(`(async () => {
		const c = globalThis.context;
		const addresses = [
			globalThis.__benchRead(c.signerExecutor).address,
			globalThis.__benchRead(c.accountExecutor).address,
			...${JSON.stringify(seats)},
		];
		const provider = globalThis.offlineWorld.world.provider;
		for (const address of addresses) {
			await provider.request({method: 'evm_setBalance', params: [address, '0x' + (10n ** 24n).toString(16)]});
		}
	})()`);
	console.log(`[bench] world up in ${bootMs} ms (${label})`);

	const results = [];
	for (let cycle = 1; cycle <= cycles; cycle++) {
		// Wait until a plan can be taken and the board is loaded.
		await page.waitForFunction(
			`(() => {
				const c = globalThis.context;
				if (!c || !c.game || !c.game.planning) return false;
				if (!globalThis.__benchRead(c.game.planning.canPlan)) return false;
				return globalThis.__benchCells(globalThis.__benchRead(c.onchainState)) !== undefined;
			})()`,
			undefined,
			{timeout: cycleTimeout, polling: 50},
		);

		// Top the reserve up first, OUTSIDE the timed window: a placement bonds
		// one token for good, and a world starts with ten, so a long run buys
		// more through the HUD's "Add stake" (one transaction in the world).
		const reserveOf = () =>
			page.evaluate(`(() => {
				const r = globalThis.__benchRead(globalThis.context.game.reserve);
				return r && r.step === 'Loaded' ? Number(r.amount / 10n ** 18n) : -1;
			})()`);
		for (let attempt = 0; (await reserveOf()) <= placements; attempt++) {
			if (attempt > 20) throw new Error(`cycle ${cycle}: the reserve could not be topped up`);
			const before = await reserveOf();
			// Kept above the plan (an empty reserve swaps the HUD for the setup
			// gate, whose button does the same purchase).
			await page
				.getByTestId('acquire-more-stake')
				.or(page.getByRole('button', {name: /^stake for/i}))
				.first()
				.click({timeout: cycleTimeout});
			// The acquisition asks who pays: the account the world signed in with.
			const payer = page.getByRole('button', {name: /pay from your account/i});
			await payer.waitFor({timeout: 10_000}).then(
				() => payer.click(),
				() => {},
			);
			await page.waitForFunction(
				`(() => {
					const r = globalThis.__benchRead(globalThis.context.game.reserve);
					return r && r.step === 'Loaded' && Number(r.amount / 10n ** 18n) > ${before};
				})()`,
				undefined,
				{timeout: cycleTimeout, polling: 100},
			);
			await page.waitForFunction(`globalThis.__benchRead(globalThis.context.game.planning.canPlan)`, undefined, {
				timeout: cycleTimeout,
				polling: 50,
			});
		}

		// Plan cells on screen but OUTSIDE the world seats' block (x and y in
		// -6..6, `PLAYED_TURN_SPREAD` in `#lib/offline-players.js`): a cell's
		// stake is shared, so a seat revealing on a planned cell would raise its
		// stake before the player's reveal and stop the clock early. A walk over
		// x 7..11, y -6..6, so a long run spreads over the visible board.
		const chosen = [];
		for (let k = 0; k < placements; k++) {
			const n = (cycle - 1) * placements + k;
			const x = 7 + (n % 5);
			const y = (Math.floor(n / 5) % 13) - 6;
			chosen.push([x, y]);
		}
		const planned = await page.evaluate(
			`(() => {
				const c = globalThis.context;
				const id = ([x, y]) => (BigInt.asUintN(32, BigInt(y)) << 32n) + BigInt.asUintN(32, BigInt(x));
				const ids = ${JSON.stringify(chosen)}.map(id);
				for (const cellID of ids) c.game.planning.toggle(cellID);
				const plan = globalThis.__benchRead(c.game.planning.plan).planned.map(String);
				const cells = globalThis.__benchCells(globalThis.__benchRead(c.onchainState));
				const before = {};
				for (const cellID of plan) {
					const cell = cells.get(BigInt(cellID));
					before[cellID] = cell ? cell.totalStake.toString() : '0';
				}
				const cycleNumber = globalThis.__benchRead(c.onchainState).cycleNumber;
				const b = {click: undefined, board: undefined, next: undefined, plan, before, cycleNumber};
				globalThis.__bench = b;
				const cleanups = [];
				const done = () => { if (b.board !== undefined && b.next !== undefined) cleanups.forEach((f) => f()); };
				const onClick = (e) => {
					const button = e.target instanceof Element ? e.target.closest('button') : null;
					if (b.click === undefined && button && /commit now/i.test(button.textContent)) b.click = performance.now();
				};
				document.addEventListener('click', onClick, {capture: true});
				cleanups.push(() => document.removeEventListener('click', onClick, {capture: true}));
				const watch = (store, fn) => { const s = store.subscribe(fn); cleanups.push(typeof s === 'function' ? s : () => s.unsubscribe()); };
				// The next cycle is open when the board has moved on AND a plan can be
				// taken, whichever of the two changes last.
				const checkNext = () => {
					if (b.click === undefined || b.next !== undefined) return;
					const state = globalThis.__benchRead(c.onchainState);
					if (!globalThis.__benchRead(c.game.planning.canPlan)) return;
					if (state && state.step === 'Loaded' && state.cycleNumber !== b.cycleNumber) { b.next = performance.now(); done(); }
				};
				watch(c.onchainState, (state) => {
					checkNext();
					if (b.click === undefined || b.board !== undefined) return;
					const cells = globalThis.__benchCells(state);
					if (!cells) return;
					const all = b.plan.every((cellID) => {
						const cell = cells.get(BigInt(cellID));
						return cell && cell.totalStake > BigInt(b.before[cellID]);
					});
					if (all) { b.board = performance.now(); done(); }
				});
				watch(c.game.planning.canPlan, checkNext);
				return plan.length;
			})()`,
		);
		if (planned !== placements) throw new Error(`cycle ${cycle}: planned ${planned} of ${placements} cells (reserve or limit?)`);

		await page.getByRole('button', {name: /commit now/i}).click({timeout: cycleTimeout});
		await page.waitForFunction('globalThis.__bench.board !== undefined && globalThis.__bench.next !== undefined', undefined, {
			timeout: cycleTimeout,
			polling: 100,
		});
		const b = await page.evaluate('({click: __bench.click, board: __bench.board, next: __bench.next, cycleNumber: __bench.cycleNumber})');
		const r = {cycle, chainCycle: b.cycleNumber, board: b.board - b.click, next: b.next - b.click};
		results.push(r);
		if (cycle === 1 || cycle % 10 === 0 || cycle === cycles) console.log(`[bench] cycle ${cycle}: board ${ms(r.board)} ms, next ${ms(r.next)} ms`);
	}

	const first = results.slice(0, 10);
	const last = results.slice(-10);
	const summary = {
		label,
		app,
		head: (() => {
			try {
				return execFileSync('git', ['-C', app, 'rev-parse', 'HEAD'], {encoding: 'utf8'}).trim();
			} catch {
				return undefined;
			}
		})(),
		build,
		throttle,
		placements,
		cycles,
		bootMs,
		date: new Date().toISOString(),
		cycle1: results[0],
		cycleN: results[results.length - 1],
		boardFirst10: median(first.map((r) => r.board)),
		boardLast10: median(last.map((r) => r.board)),
		nextFirst10: median(first.map((r) => r.next)),
		nextLast10: median(last.map((r) => r.next)),
		pageErrors: errors.slice(0, 20),
	};
	writeFileSync(out, JSON.stringify({summary, results}, null, '\t'));
	console.log(
		`[bench] ${label}: click to board cycle 1 ${ms(summary.cycle1.board)} / cycle ${cycles} ${ms(summary.cycleN.board)} ms; median first ten ${ms(summary.boardFirst10)} / last ten ${ms(summary.boardLast10)}; whole cycle ${ms(summary.nextFirst10)} / ${ms(summary.nextLast10)}; written to ${out}`,
	);
}

main()
	.then(stop)
	.catch(async (e) => {
		console.error(e);
		if (currentPage) {
			// What the page held when it failed, to tell a slow world from a stuck one.
			const state = await currentPage
				.evaluate(
					`(() => {
						const c = globalThis.context;
						const read = globalThis.__benchRead;
						if (!c || !read) return 'no context';
						const s = read(c.onchainState);
						return JSON.stringify({
							canPlan: c.game && c.game.planning ? read(c.game.planning.canPlan) : 'no planning',
							board: s && {step: s.step, cycleNumber: s.cycleNumber, keys: Object.keys(s)},
							bench: globalThis.__bench && {click: __bench.click, board: __bench.board, next: __bench.next},
						});
					})()`,
				)
				.catch((err) => String(err));
			console.error(`[bench] page state: ${state}`);
			await currentPage.screenshot({path: `${out}.failure.png`}).catch(() => {});
		}
		await stop();
		process.exit(1);
	});
