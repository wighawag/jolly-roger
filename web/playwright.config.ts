import {defineConfig, devices} from '@playwright/test';
import {PATH_GATEWAY_PORT, PLAIN_PORT, SW_GATEWAY_PORT} from './e2e/ports';

const env = (globalThis as any).process.env;

/**
 * Ports are overridable so a run can step aside from whatever else is on the
 * machine. `webServer.reuseExistingServer` is false (a stale server must never
 * silently serve the tests), which means a busy port fails the run outright -
 * so there has to be a way to move, short of killing a process that may belong
 * to someone else. Keep in step with e2e/fixtures/test.ts.
 */
const PORT = Number(env.E2E_PORT || 4173);

/**
 * NO IMPERSONATED ACCOUNTS, for the modes that do NOT go through
 * scripts/run-e2e-tests.sh too (`test:e2e:headed`, `:ui`, `:debug`, or a bare
 * `playwright test`). The suites send from the burner's own generated accounts
 * (e2e/fixtures/accounts.ts), and the fixtures refuse a run configured to
 * impersonate, since impersonated rows come first in the burner's picker and
 * would shift every claimed index. The script pins the build to the same.
 */
env.PUBLIC_IMPERSONATE_ADDRESSES = '';

/**
 * Playwright configuration for E2E tests.
 *
 * Tests run against a local Ethereum node with deployed contracts.
 *
 * Use scripts/run-e2e-tests.sh to run the full E2E test suite which handles:
 * - Starting the Hardhat node
 * - Deploying contracts
 * - Building the web app
 * - Running these tests
 * - Cleaning up after tests
 *
 * Or use pnpm test:e2e which runs the script automatically.
 */
export default defineConfig({
	testDir: './e2e/tests',
	testMatch: '**/*.e2e.ts',

	// Run tests in parallel by default
	fullyParallel: true,

	// Fail the build on CI if you accidentally left test.only in the source code
	forbidOnly: !!env.CI,

	// Retry on CI only
	retries: env.CI ? 2 : 0,

	// Limit workers on CI
	//
	// AND LOCALLY, where Playwright's default is half the cores (8 here). Every
	// worker boots a full app against the ONE hardhat node the run starts, and
	// this branch asks far more of it than the template does: a signer, a second
	// payment connection, delegation reads and credits, on top of everything
	// `main` already polls. At 8 the node is the bottleneck and whichever suite
	// happens to be waiting on a chain round-trip loses - which is why the failure
	// moved around (delegation, hosted-signin, escape-hatch, demo) instead of
	// pointing at anything.
	//
	// Measured, not guessed: every one of those passes alone and with fewer
	// workers, and the full suite flaked on five of six runs at the default.
	// `bleeps` capped at 4 for the same reason and the same measurement.
	//
	// ONE NAME IN THAT LIST DID NOT BELONG THERE: escape-hatch. It, and the
	// sending-indicator suite that shares its fixture, were failing on a bug in
	// `waitUntilHolding` - a "Sign in" click with no timeout, resolved against a
	// button the closing modal had already removed, which Playwright waits out
	// forever instead of failing. The loop never reached its own deadline, so the
	// test died on Playwright's 120s timeout with nothing ever dispatched.
	//
	// It is called out because that failure mode is indistinguishable from real
	// contention at a glance (a suite that hangs, and hangs less often when the
	// box is quieter, because worker count moves the timing of the race) and it
	// cost an afternoon. The tell is that a genuinely starved node makes the
	// stalling wallet's error name the RPC method it is waiting on; the fixture
	// bug never let that error print at all.
	//
	// THEN LOWERED TO 2 HERE, FOR THAT SAME WRONG REASON, and left at 2. The
	// story was that a SECOND suite now walked all the way to a held transaction
	// and two of those against one node was more than 4 could feed. The
	// measurements were real - it did fail at 4 and pass at 2 - and the
	// conclusion was still wrong, because what was failing was the bug above.
	// The full suite failed at ONE worker too, which should have settled it.
	//
	// The cap is kept because the paragraph two up stands on its own evidence
	// (the other three suites in that list are real), and because it has not been
	// re-derived since. If you want the wall clock back, raising it is a
	// reasonable thing to measure - just do not read a stalling-wallet failure as
	// proof that you cannot.
	// The real-wallet run takes one worker too (see `projects`).
	workers: env.CI || env.E2E_REAL_WALLETS ? 1 : 2,

	// Reporter to use
	reporter: [
		['html', {open: 'never'}],
		['list'],
		...(env.CI ? [['github'] as const] : []),
	],

	// Shared settings for all projects
	use: {
		baseURL: `http://localhost:${PORT}`,

		// Start each test with empty storage state (no cookies, no localStorage)
		// This ensures tests don't inherit wallet connection state from previous runs
		storageState: {cookies: [], origins: []},

		// EVERY ACTION GETS AN END, because Playwright's default is that none of
		// them do (`actionTimeout: 0`). An action waits for its element to be
		// actionable, so a `click` on a locator that matches NOTHING - a button that
		// closed between the check and the click, a row that went stale - does not
		// fail, it waits for the element to appear, forever.
		//
		// The cost of that is not the lost action, it is where the failure lands: a
		// helper that owns a deadline never gets back to it, no diagnostic it was
		// written to print can run, and the test dies on the 120s timeout above
		// pointing at whatever line happened to be executing. The sign-in click in
		// e2e/fixtures/stalling-wallet.ts did exactly that and cost an afternoon of
		// blaming the hardhat node; the connect-flow clicks in e2e/fixtures/test.ts
		// were the same bug at a second site, found only because this was added.
		//
		// A BACKSTOP, NOT THE FIX. Every click in those loops is bounded at its own
		// call site, because the right timeout there is a few seconds and this is
		// thirty. What this buys is that the NEXT unbounded action fails at its own
		// line instead of as an unexplained test timeout.
		//
		// Well above anything a working app needs, and it does not govern `expect`
		// (which has its own timeout, and is where every long deliberate wait in
		// this suite lives, up to 60s). So it changes no passing test: it only
		// converts a hang into a failure that names itself.
		actionTimeout: 30_000,

		// Collect trace when retrying the failed test
		trace: 'on-first-retry',

		// Capture screenshot on failure
		screenshot: 'only-on-failure',

		// Video recording on failure
		video: 'on-first-retry',
	},

	// Longer timeout for blockchain operations
	timeout: 120000,
	expect: {
		timeout: 20000,
	},

	// Configure projects for major browsers.
	//
	// A run that sets E2E_DEV_CHAIN_ID (scripts/run-e2e-tests.sh then starts its
	// node on that id; see `test:e2e:dev-chain-id`) runs ONLY the suite written
	// for a fresh chain id: every other suite has already run on 31337, and a
	// second full run per id would double the cost. The default run leaves that
	// suite out.
	//
	// A run that sets E2E_AUTO_ACCOUNT (`pnpm test:e2e:auto-account`) is on a
	// build whose players are given an account (PUBLIC_AUTO_ACCOUNT, read when the
	// app is built), and runs ONLY the suite about that: every other one connects
	// a wallet, which such a build does by itself.
	//
	// A run that sets E2E_REAL_WALLETS (`pnpm test:e2e:wallets`, the same
	// script in its real-wallet mode) runs ONLY the real-wallet smoke tests
	// (e2e/wallets/): MetaMask through dappwright, one worker, since some of
	// them replace the chain's node under the others. No other run sees them.
	projects: env.E2E_REAL_WALLETS
		? [
				{
					name: 'real-wallets',
					testDir: './e2e/wallets',
					fullyParallel: false,
					// MetaMask's own UI is in the loop: a send is a popup, a
					// confirmation and a block.
					timeout: 180_000,
				},
			]
		: env.E2E_DEV_CHAIN_ID
			? [
					{
						name: 'dev-chain-id',
						testMatch: '**/dev-chain-id.e2e.ts',
						use: {...devices['Desktop Chrome']},
					},
				]
			: env.E2E_AUTO_ACCOUNT
				? [
						{
							name: 'auto-account',
							testMatch: '**/auto-account.e2e.ts',
							use: {...devices['Desktop Chrome']},
						},
					]
				: [
						{
							name: 'chromium',
							testIgnore: ['**/dev-chain-id.e2e.ts', '**/auto-account.e2e.ts'],
							use: {...devices['Desktop Chrome']},
						},
						// Uncomment to add more browsers
						// {
						// 	name: 'firefox',
						// 	use: {...devices['Desktop Firefox']},
						// },
						// {
						// 	name: 'webkit',
						// 	use: {...devices['Desktop Safari']},
						// },
					],

	// Web server configuration
	// NOTE: reuseExistingServer is false to ensure Playwright always starts a fresh
	// preview server with the newly built app from globalSetup.
	// An ARRAY: this repo's own preview server, plus the three
	// `ipfs-gateway-emulator` servers the inherited service worker gateway
	// suite (e2e/tests/service-worker-gateway.e2e.ts) navigates to. Ports come
	// from e2e/ports.ts so they cannot collide with PORT above.
	webServer: [
		{
			// No `--` before the flag: pnpm passes a bare `--` through verbatim, and
			// `vite preview -- --port N` silently ignores everything after it and serves
			// the default 4173 instead, so Playwright waits on the wrong port until it
			// times out.
			command: `pnpm run preview --port ${PORT}`,
			port: PORT,
			reuseExistingServer: false,
			// Wait for the server to be ready
			timeout: 120000,
		},
		{
			command: `pnpm exec ipfs-emulator --only root -d build -p ${PLAIN_PORT}`,
			port: PLAIN_PORT,
			reuseExistingServer: false,
			stdout: 'ignore',
		},
		{
			command: `pnpm exec ipfs-emulator --gateway sw -d build -p ${SW_GATEWAY_PORT}`,
			port: SW_GATEWAY_PORT,
			reuseExistingServer: false,
			stdout: 'ignore',
		},
		{
			command: `pnpm exec ipfs-emulator --only hash -d build -p ${PATH_GATEWAY_PORT}`,
			port: PATH_GATEWAY_PORT,
			reuseExistingServer: false,
			stdout: 'ignore',
		},
	],
});
