import {spawn, spawnSync} from 'node:child_process';
import {
	appendFileSync,
	closeSync,
	openSync,
	readFileSync,
	writeFileSync,
} from 'node:fs';
import {resolve} from 'node:path';
import {rpc, RPC_URL} from './metamask';

/**
 * THE RUN'S NODE, which some real-wallet tests replace behind the running
 * purgatory (the shape that shows a wallet's stale nonce, F32) or swap for a
 * persistent anvil.
 *
 * scripts/run-e2e-tests.sh (its real-wallet mode) starts the first node and
 * purgatory and hands over: the node's port (E2E_NODE_PORT), its process group
 * (E2E_NODE_PGID) and a file (E2E_NODE_PGID_FILE) listing the group of the node
 * running now: a node started here adds its group, a node stopped here takes
 * its group off, so the script's cleanup stops whichever node is running at the
 * end, even when a test failed half way, and never a group id since reused.
 */

const env = (globalThis as any).process.env;

export const NODE_PORT = Number(env.E2E_NODE_PORT);
export const NODE_URL = `http://127.0.0.1:${NODE_PORT}`;
const PGID_FILE: string = env.E2E_NODE_PGID_FILE;
const NODE_LOG: string = env.E2E_NODE_LOG;
export const RUN_STATE_DIR: string = env.E2E_RUN_STATE_DIR;

/** The worktree's contracts package, where `node:local` is. */
const CONTRACTS_DIR = resolve(process.cwd(), '..', 'contracts');

function recordedGroups(): number[] {
	return readFileSync(PGID_FILE, 'utf-8')
		.split('\n')
		.map((l) => Number(l.trim()))
		.filter((n) => Number.isSafeInteger(n) && n > 0);
}

function currentNodeGroup(): number | undefined {
	const recorded = recordedGroups();
	return recorded.length > 0 ? recorded[recorded.length - 1] : undefined;
}

/** A group this module stopped is no longer cleanup's to stop. */
function forgetGroup(pgid: number) {
	const rest = recordedGroups().filter((g) => g !== pgid);
	writeFileSync(PGID_FILE, rest.map((g) => `${g}\n`).join(''));
}

function groupAlive(pgid: number): boolean {
	try {
		process.kill(-pgid, 0);
		return true;
	} catch {
		return false;
	}
}

async function nodeAnswers(url: string): Promise<boolean> {
	return rpc(url, 'eth_chainId').then(
		() => true,
		() => false,
	);
}

async function waitFor(
	what: string,
	check: () => boolean | Promise<boolean>,
	ms: number,
) {
	const deadline = Date.now() + ms;
	while (Date.now() < deadline) {
		if (await check()) return;
		await new Promise((r) => setTimeout(r, 250));
	}
	throw new Error(`timed out waiting for ${what}`);
}

/**
 * Stop the running node's whole process group with `signal` (SIGTERM by
 * default; SIGHUP is what `pnpm stop` sends a zellij pane, on which anvil
 * dumps its state), and wait until it is gone and its port is closed.
 */
export async function stopNode(signal: NodeJS.Signals = 'SIGTERM') {
	const pgid = currentNodeGroup();
	if (pgid === undefined) throw new Error('no node process group recorded');
	try {
		process.kill(-pgid, signal);
	} catch {
		// Already gone.
	}
	await waitFor('the node to exit', () => !groupAlive(pgid), 20_000).catch(
		() => {
			try {
				process.kill(-pgid, 'SIGKILL');
			} catch {
				// Gone in the meantime.
			}
		},
	);
	forgetGroup(pgid);
	await waitFor(
		'the node port to close',
		async () => !(await nodeAnswers(NODE_URL)),
		10_000,
	);
}

/**
 * Start a node with the dev stack's own command (`pnpm run node:local`, the
 * preset's launcher) on the run's node port, with `extraEnv` on top of the
 * run's (process values outrank every `.env` in ldenv), and wait until both
 * the node and purgatory in front of it answer.
 */
export async function startNode(extraEnv: Record<string, string> = {}) {
	const log = openSync(NODE_LOG, 'a');
	const child = spawn('pnpm', ['run', 'node:local'], {
		cwd: CONTRACTS_DIR,
		env: {...env, PORT_NODE: String(NODE_PORT), ...extraEnv},
		// Its own process group (setsid), so the whole tree can be stopped.
		detached: true,
		stdio: ['ignore', log, log],
	});
	closeSync(log);
	if (child.pid === undefined) throw new Error('the node did not start');
	appendFileSync(PGID_FILE, `${child.pid}\n`);
	child.unref();
	await waitFor('the node to answer', () => nodeAnswers(NODE_URL), 60_000);
	await waitFor(
		'purgatory to reach the node',
		() => nodeAnswers(RPC_URL),
		30_000,
	);
}

/**
 * Replace the running node at once with a FRESH anvil (no state) on the same
 * id and port: the quickest restart there is, a few milliseconds of outage,
 * the shape of F32. MetaMask strands a nonce it chooses after a slow restart
 * too (a hardhat node restarted by hand, measured 2026-11-30); the app's sends
 * do not meet it because they pass their own nonce.
 */
export async function swapForFreshAnvil(chainId: number) {
	const pgid = currentNodeGroup();
	if (pgid === undefined) throw new Error('no node process group recorded');
	try {
		process.kill(-pgid, 'SIGKILL');
	} catch {
		// Already gone.
	}
	forgetGroup(pgid);
	const log = openSync(NODE_LOG, 'a');
	let child;
	for (let attempt = 0; attempt < 50; attempt++) {
		child = spawn(
			'anvil',
			['--port', String(NODE_PORT), '--chain-id', String(chainId)],
			{detached: true, stdio: ['ignore', log, log]},
		);
		const exited = await new Promise<boolean>((r) => {
			child!.once('exit', () => r(true));
			setTimeout(() => r(false), 300);
		});
		if (!exited) break;
		child = undefined; // the port was still held: try again
	}
	closeSync(log);
	if (!child?.pid) throw new Error('anvil did not start');
	appendFileSync(PGID_FILE, `${child.pid}\n`);
	child.unref();
	await waitFor('anvil to answer', () => nodeAnswers(NODE_URL), 10_000);
}

/** Whether there is an anvil on PATH at all (any version). */
export function anyAnvil(): boolean {
	const out = spawnSync('anvil', ['--version'], {encoding: 'utf-8'});
	return !out.error && out.status === 0;
}

/** Block 0's hash: what tells one chain from another on the same id. */
export async function genesisHash(url = NODE_URL): Promise<string> {
	const block = await rpc<{hash: string}>(url, 'eth_getBlockByNumber', [
		'0x0',
		false,
	]);
	return block.hash;
}

/**
 * The anvil on PATH, if it is one the preset's persistent mode accepts
 * (>= 1.10, see localup-ethereum), else why not.
 */
export function persistentAnvil(): {ok: true} | {ok: false; reason: string} {
	const out = spawnSync('anvil', ['--version'], {encoding: 'utf-8'});
	if (out.error || out.status !== 0) {
		return {ok: false, reason: 'no anvil on PATH'};
	}
	const match = /(\d+)\.(\d+)\.(\d+)/.exec(out.stdout);
	if (!match)
		return {
			ok: false,
			reason: `unreadable anvil version: ${out.stdout.trim()}`,
		};
	const [major, minor] = [Number(match[1]), Number(match[2])];
	if (major > 1 || (major === 1 && minor >= 10)) return {ok: true};
	return {
		ok: false,
		reason: `anvil ${match[0]} on PATH, persistent mode needs >= 1.10 (foundryup)`,
	};
}
