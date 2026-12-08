import type {Page} from '@playwright/test';

/**
 * The account data on disk, for the e2e: it is encrypted (account/local-storage:
 * synqable's AES-GCM over a key derived with HKDF-SHA256, salt `synqable-v1`,
 * under the app's label) with the signed-in account's data secret, which
 * connect keeps on the device when the sign-in is kept ("do not ask again",
 * the fixture's `keepWalletSignIn`). The crypto is written again here on
 * purpose: a test that read the disk through the app's own code would prove
 * nothing about what is on it.
 */

type Envelope = {data?: Record<string, any>; [field: string]: unknown};

/**
 * The origin's storage with the sign-in kept, for `browser.newContext`'s
 * `storageState.origins`: what the fixture's `page` does with
 * `keepWalletSignIn`, for a test that builds its own context.
 */
export function keptSignInOrigins(
	baseURL: string | undefined,
): {origin: string; localStorage: {name: string; value: string}[]}[] {
	return baseURL
		? [
				{
					origin: new URL(baseURL).origin,
					localStorage: [
						{
							name: '__sign_in_keep__',
							value: JSON.stringify({hosted: true, wallet: true}),
						},
					],
				},
			]
		: [];
}

/**
 * Every account data envelope in the page's local storage, decrypted. One that
 * is encrypted with no secret to read it is left out.
 */
export async function storedAccountData(page: Page): Promise<Envelope[]> {
	return (await readRecords(page)).map((record) => record.envelope);
}

/**
 * Rewrite the account data on disk with no app running to write it back: the
 * page goes to a static file of the origin, every envelope is changed by
 * `mutate` and stored again (encrypted as it was), and the page goes back to
 * where it was, which loads the app afresh.
 */
export async function rewriteStoredAccountData(
	page: Page,
	mutate: (envelope: Envelope) => Envelope,
): Promise<void> {
	const back = page.url();
	// A static file every node serves (a game may omit the app's icon), so no
	// app runs while the data is rewritten.
	await page.goto('/wallets/metamask/MetaMask-icon-fox.svg');
	for (const record of await readRecords(page)) {
		await writeRecord(page, record.key, mutate(record.envelope));
	}
	await page.goto(back);
}

async function readRecords(
	page: Page,
): Promise<{key: string; envelope: Envelope}[]> {
	return page.evaluate(async () => {
		const accountKey = await (async () => {
			const account = JSON.parse(
				localStorage.getItem('__origin_account') ?? 'null',
			) as {dataSecret?: string} | null;
			if (!account?.dataSecret) return undefined;
			const hex = account.dataSecret.slice(2);
			const ikm = new Uint8Array(hex.length / 2);
			for (let i = 0; i < ikm.length; i++) {
				ikm[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
			}
			const material = await crypto.subtle.importKey(
				'raw',
				ikm,
				'HKDF',
				false,
				['deriveKey'],
			);
			return crypto.subtle.deriveKey(
				{
					name: 'HKDF',
					hash: 'SHA-256',
					salt: new TextEncoder().encode('synqable-v1'),
					info: new TextEncoder().encode('account data: local storage, v1'),
				},
				material,
				{name: 'AES-GCM', length: 256},
				false,
				['decrypt'],
			);
		})();
		const found: {key: string; envelope: any}[] = [];
		for (let i = 0; i < localStorage.length; i++) {
			const key = localStorage.key(i);
			if (!key?.startsWith('__private__')) continue;
			let text = localStorage.getItem(key) ?? '';
			if (text.startsWith('enc:')) {
				if (!accountKey) continue;
				const bytes = Uint8Array.from(atob(text.slice(4)), (c) =>
					c.charCodeAt(0),
				);
				try {
					text = new TextDecoder().decode(
						await crypto.subtle.decrypt(
							{name: 'AES-GCM', iv: bytes.slice(0, 12)},
							accountKey,
							bytes.slice(12),
						),
					);
				} catch {
					continue;
				}
			}
			try {
				found.push({key, envelope: JSON.parse(text)});
			} catch {
				// Other things share the prefix; only account data parses this way.
			}
		}
		return found;
	});
}

async function writeRecord(
	page: Page,
	key: string,
	envelope: Envelope,
): Promise<void> {
	await page.evaluate(
		async ({key, text}) => {
			if (!(localStorage.getItem(key) ?? '').startsWith('enc:')) {
				localStorage.setItem(key, text);
				return;
			}
			const account = JSON.parse(
				localStorage.getItem('__origin_account') ?? 'null',
			) as {dataSecret: string};
			const hex = account.dataSecret.slice(2);
			const ikm = new Uint8Array(hex.length / 2);
			for (let i = 0; i < ikm.length; i++) {
				ikm[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
			}
			const material = await crypto.subtle.importKey(
				'raw',
				ikm,
				'HKDF',
				false,
				['deriveKey'],
			);
			const aes = await crypto.subtle.deriveKey(
				{
					name: 'HKDF',
					hash: 'SHA-256',
					salt: new TextEncoder().encode('synqable-v1'),
					info: new TextEncoder().encode('account data: local storage, v1'),
				},
				material,
				{name: 'AES-GCM', length: 256},
				false,
				['encrypt'],
			);
			const iv = crypto.getRandomValues(new Uint8Array(12));
			const sealed = new Uint8Array(
				await crypto.subtle.encrypt(
					{name: 'AES-GCM', iv},
					aes,
					new TextEncoder().encode(text),
				),
			);
			const combined = new Uint8Array(iv.length + sealed.length);
			combined.set(iv);
			combined.set(sealed, iv.length);
			let binary = '';
			for (let i = 0; i < combined.length; i += 0x8000) {
				binary += String.fromCharCode(...combined.subarray(i, i + 0x8000));
			}
			localStorage.setItem(key, 'enc:' + btoa(binary));
		},
		{key, text: JSON.stringify(envelope)},
	);
}
