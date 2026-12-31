import {createArrivals} from './core/device-link/arrivals';

/**
 * The private links this page is opened with (`core/device-link/arrivals.ts`):
 * PROCESS-SCOPED, and a module of its own, for the reasons `./push-handoffs.ts`
 * gives. `src/hooks.client.ts` installs it where players are given an account.
 */
export const privateLinks = createArrivals();
