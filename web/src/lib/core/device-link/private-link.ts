import {sha256} from 'viem';
import {english, mnemonicToAccount} from 'viem/accounts';
import {PRIVATE_LINK_MARK} from './arrivals.js';

/**
 * GOING ON FROM ANOTHER DEVICE, for a player who was given their account
 * (`#lib/core/auto-account`): a link that carries it.
 *
 * That account is a key kept by one browser (the burner wallet's twelve words).
 * The link holds it, so whoever opens it IS that player.
 *
 * IN THE FRAGMENT, which a browser never sends to a server, and taken out of
 * the address bar as soon as it is read (`./arrivals.ts`). Never in the query,
 * never logged, and never beside a link that is meant for somebody else.
 */
const ALPHABET =
	'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Twelve words are 132 bits, the last four a checksum: 22 characters. */
function encode(phrase: string): string {
	let bits = 0n;
	for (const word of phrase.split(' '))
		bits = (bits << 11n) | BigInt(english.indexOf(word));
	let code = '';
	for (let i = 21n; i >= 0n; i--)
		code += ALPHABET[Number((bits >> (6n * i)) & 63n)];
	return code;
}

function decode(code: string): string | undefined {
	if (!/^[\w-]{22}$/.test(code)) return undefined;
	let bits = 0n;
	for (const c of code) bits = (bits << 6n) | BigInt(ALPHABET.indexOf(c));
	const entropy = (bits >> 4n).toString(16).padStart(32, '0');
	// a link cut short or mistyped must not open as some other player
	if (BigInt(sha256(`0x${entropy}`)) >> 252n !== (bits & 15n)) return undefined;
	return Array.from(
		{length: 12},
		(_, i) => english[Number((bits >> (11n * BigInt(11 - i))) & 2047n)],
	).join(' ');
}

/** `query` is what else the link opens, a match for example: `?match=7`. */
export function privateLink(
	page: {origin: string; pathname: string},
	phrase: string,
	query = '',
): string {
	return `${page.origin}${page.pathname}${query}${PRIVATE_LINK_MARK}${encode(phrase)}`;
}

/** What a fragment brings: nothing private, a player, or a broken link. */
export function readPrivateLink(
	hash: string,
): {phrase: string | undefined} | undefined {
	return hash.startsWith(PRIVATE_LINK_MARK)
		? {phrase: decode(hash.slice(PRIVATE_LINK_MARK.length))}
		: undefined;
}

/** Kept, since making an address out of words takes a while. */
const addresses = new Map<string, `0x${string}`>();

/** The account a player's words are: the wallet's first. */
export function playerAddress(phrase: string): `0x${string}` {
	let address = addresses.get(phrase);
	if (!address) {
		address = mnemonicToAccount(phrase).address;
		addresses.set(phrase, address);
	}
	return address;
}
