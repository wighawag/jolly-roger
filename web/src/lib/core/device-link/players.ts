/**
 * THE PLAYERS OF THIS BROWSER: the one it plays as, and those it had before.
 */
export type PlayerStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Where @etherkit/burner-wallet keeps the player of this browser. */
const CURRENT = 'burner-wallet:mnemonic';
const SELECTED = 'burner-wallet:selected';

export function currentPhrase(storage: PlayerStorage): string | undefined {
	return storage.getItem(CURRENT) ?? undefined;
}

/** `key` is where the others are kept. */
export function otherPhrases(storage: PlayerStorage, key: string): string[] {
	try {
		const list: unknown = JSON.parse(storage.getItem(key) ?? '[]');
		return Array.isArray(list)
			? list.filter((p): p is string => typeof p === 'string')
			: [];
	} catch {
		return [];
	}
}

/**
 * Makes `phrase` the player of this browser, keeping the one it had: a switch
 * never loses one. The wallet reads its key as the page loads, so a page that
 * has one already has to be opened again after this.
 */
export function switchPlayer(
	storage: PlayerStorage,
	key: string,
	phrase: string,
): void {
	const current = currentPhrase(storage);
	if (current === phrase) return;
	const others = otherPhrases(storage, key);
	if (current && !others.includes(current)) others.push(current);
	// the one leaving is kept first, and the one coming is taken out of the list
	// last: a write that fails in between loses neither
	storage.setItem(key, JSON.stringify(others));
	storage.setItem(CURRENT, phrase);
	storage.setItem(key, JSON.stringify(others.filter((p) => p !== phrase)));
	storage.removeItem(SELECTED);
}

/** Keeps the player of this browser among the others, and has none play. */
export function setAside(storage: PlayerStorage, key: string): void {
	const current = currentPhrase(storage);
	if (!current) return;
	const others = otherPhrases(storage, key);
	if (!others.includes(current)) others.push(current);
	storage.setItem(key, JSON.stringify(others));
	storage.removeItem(CURRENT);
	storage.removeItem(SELECTED);
}
