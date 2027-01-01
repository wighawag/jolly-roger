/**
 * THE PLAYERS OF THIS BROWSER: the one it plays as, and those it had before.
 */
export type PlayerStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Where @etherkit/burner-wallet keeps its words, unless told otherwise: the
 * `wallet` of the functions below, for a player kept in another place.
 */
export const BURNER_STORAGE = 'burner-wallet:';
const current = (wallet: string) => `${wallet}mnemonic`;
const selected = (wallet: string) => `${wallet}selected`;

/** The player of this browser. */
export function currentPhrase(
	storage: PlayerStorage,
	wallet = BURNER_STORAGE,
): string | undefined {
	return storage.getItem(current(wallet)) ?? undefined;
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
	wallet = BURNER_STORAGE,
): void {
	const leaving = currentPhrase(storage, wallet);
	if (leaving === phrase) return;
	const others = otherPhrases(storage, key);
	if (leaving && !others.includes(leaving)) others.push(leaving);
	// the one leaving is kept first, and the one coming is taken out of the list
	// last: a write that fails in between loses neither
	storage.setItem(key, JSON.stringify(others));
	storage.setItem(current(wallet), phrase);
	storage.setItem(key, JSON.stringify(others.filter((p) => p !== phrase)));
	storage.removeItem(selected(wallet));
}

/** Keeps the player of this browser among the others, and has none play. */
export function setAside(
	storage: PlayerStorage,
	key: string,
	wallet = BURNER_STORAGE,
): void {
	const leaving = currentPhrase(storage, wallet);
	if (!leaving) return;
	const others = otherPhrases(storage, key);
	if (!others.includes(leaving)) others.push(leaving);
	storage.setItem(key, JSON.stringify(others));
	storage.removeItem(current(wallet));
	storage.removeItem(selected(wallet));
}
