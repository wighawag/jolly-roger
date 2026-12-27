type Contracts = Record<string, {address: string}>;

/** The words rocketh ends the records of one contract with. */
const PARTS: Record<string, string> = {
	_Proxy: 'proxy',
	_Router: 'router',
	_Implementation: 'implementation',
};

/**
 * What the app calls its contracts, by address in lower case.
 *
 * A proxied contract has several records, and two of them the same address: the contract
 * as it is used, and its proxy. The proxy's name is the one to give, since the debugger
 * names the code that runs there.
 */
export function namesOf(contracts: Contracts): Record<string, string> {
	const names: Record<string, string> = {};
	const isPart = new Set<string>();
	for (const [record, {address}] of Object.entries(contracts)) {
		const key = address.toLowerCase();
		const end = Object.keys(PARTS).find((part) => record.endsWith(part));
		if (end) {
			names[key] = `${record.slice(0, -end.length)} (${PARTS[end]})`;
			isPart.add(key);
		} else if (!isPart.has(key)) {
			names[key] = record;
		}
	}
	return names;
}
