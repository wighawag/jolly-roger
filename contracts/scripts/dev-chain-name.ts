import {
	LOCAL_DEV_CHAIN_ID_EPOCH_MS,
	LOCAL_DEV_CHAIN_ID_RANGE_START,
	isInLocalDevChainIdRange,
} from 'rocketh';

/**
 * THE NAME A FRESH DEV CHAIN IS EXPORTED UNDER, so a wallet's network list says
 * which project and which start each entry is.
 *
 * With `DEV_CHAIN_ID=fresh` every node start is a new chain id, and each one a
 * wallet has seen stays in its network list. MetaMask draws every network's
 * avatar from the first letter of its name, so without a name they are a column
 * of identical entries. rocketh-export takes the name from the project
 * (`--dev-chain-name`, it reads no package.json); this step builds it:
 * `<project> (dev) MM-DD HH:MM`, the project being the root package.json's
 * name, the time the one the id encodes (rocketh's range is `31337` followed by
 * the seconds since 2026-01-01 UTC), written in the developer's local time.
 *
 * Only for an id in that range: 31337 and 1337 keep the name they are exported
 * under today (rocketh-export ignores the option for them anyway).
 */
export function devChainName(params: {
	projectName: string;
	chainId: number;
	timeZone?: string;
}): string | undefined {
	const projectName = params.projectName.trim();
	if (!projectName || !isInLocalDevChainIdRange(params.chainId)) {
		return undefined;
	}
	const startedAt = new Date(
		LOCAL_DEV_CHAIN_ID_EPOCH_MS +
			(params.chainId - LOCAL_DEV_CHAIN_ID_RANGE_START) * 1000,
	);
	const parts = Object.fromEntries(
		new Intl.DateTimeFormat('en-GB', {
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23',
			timeZone: params.timeZone,
		})
			.formatToParts(startedAt)
			.map((part) => [part.type, part.value]),
	);
	return `${projectName} (dev) ${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

/** The rocketh-export arguments for a name: none when there is none. */
export function devChainNameArgs(name: string | undefined): string[] {
	return name ? ['--dev-chain-name', name] : [];
}
