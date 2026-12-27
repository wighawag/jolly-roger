type Contracts = Record<string, {address: string}>;

/**
 * The words rocketh ends the records of one contract with, and what each is. The first
 * that an address has is the one that says what runs there.
 */
const PARTS = [
	['_Proxy', 'proxy'],
	['_Router', 'router'],
	['_Implementation', 'implementation'],
] as const;

/**
 * What the app calls its contracts, by address in lower case.
 *
 * A proxied contract has several records, and two of them the same address: the contract
 * as it is used, and its proxy. The proxy's name is the one to give, since the debugger
 * names the code that runs there.
 */
export function namesOf(contracts: Contracts): Record<string, string> {
	const names: Record<string, {name: string; rank: number}> = {};
	for (const [record, {address}] of Object.entries(contracts)) {
		const key = address.toLowerCase();
		const found = PARTS.findIndex(([end]) => record.endsWith(end));
		const rank = found < 0 ? PARTS.length : found;
		if (rank >= (names[key]?.rank ?? Infinity)) continue;
		const [end, part] = PARTS[found] ?? ['', ''];
		const name = part ? `${record.slice(0, -end.length)} (${part})` : record;
		names[key] = {name, rank};
	}
	return Object.fromEntries(
		Object.entries(names).map(([key, {name}]) => [key, name]),
	);
}
