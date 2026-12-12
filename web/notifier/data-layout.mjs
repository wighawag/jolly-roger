// Where the notifier's services keep their databases.
//
// - NOTIFIER_DATA (the e2e gives each run its own folder): that one folder,
//   every database in it, as before localup.
// - else STATE_DIR (set by `localup start`, through .localup/env and ldenv):
//   localup's state generation, one chain. A service keeps its chain-level
//   state in `$STATE_DIR/<service>/` (the push server's devices in
//   `notifier/push.db`), and the state that describes a CONTRACT one level
//   further, under its address (`notifier/<the subject's contract address>/`
//   holds the indexer's `<app>.db` and the trigger service's `triggers.db`,
//   `subject.mjs`). So a
//   persistent restart keeps everything, a redeploy to a new address starts the
//   indexer and the triggers empty while the devices stay, and a fresh start (a
//   new generation) starts everything empty: nothing needs a wipe.
// - else `notifier/.data`, one folder, wiped at each `pnpm start`
//   (reset-data.mjs), as before localup.
//
// An empty value counts as unset (a `.env` line without a value).
import path from 'node:path';

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/**
 * @param {{NOTIFIER_DATA?: string, STATE_DIR?: string}} env
 * @param {string} defaultDir the folder used without either (`notifier/.data`)
 */
export function notifierDataLayout(env, defaultDir) {
	const single = env.NOTIFIER_DATA || (env.STATE_DIR ? '' : defaultDir);
	const stateDir = env.STATE_DIR;
	return {
		/** true when each localup generation has its own databases (no wipe) */
		perGeneration: !single,
		/**
		 * The folder of a service's chain-level state.
		 * @param {string} service e.g. `notifier`, `missiv`
		 */
		service(service) {
			return single || path.join(/** @type {string} */ (stateDir), service);
		},
		/**
		 * The folder of a service's state about one contract.
		 * @param {string} service
		 * @param {string} address the contract's address
		 */
		contract(service, address) {
			if (!ADDRESS.test(address)) {
				throw new Error(`"${address}" is not an address`);
			}
			return single || path.join(this.service(service), address.toLowerCase());
		},
	};
}
