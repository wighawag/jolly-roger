import {NO_IN_TAB_CHAIN} from './webevm.js';

/**
 * WHAT `webevm` IS in a build made with `IN_TAB_CHAIN=false`
 * (`web/vite.in-tab-chain.ts` resolves `webevm`, `webevm/worker-client` and
 * `webevm/worker-host` here): the names the app uses, each refusing to run a
 * chain in the tab, so a world asked to says so instead of failing somewhere
 * deep. A name the app starts using must be added here, or such a build fails
 * at its use with a missing export.
 */
function refuse(): never {
	throw new Error(NO_IN_TAB_CHAIN);
}

export const createNode = async (): Promise<never> => refuse();
export const createIndexedDBPersistence = (): never => refuse();
export const createWorkerNode = async (): Promise<never> => refuse();
export const createNodeWorkerApi = (): never => refuse();
