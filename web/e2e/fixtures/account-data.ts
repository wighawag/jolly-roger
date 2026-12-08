import type {Page} from '@playwright/test';

/**
 * Every account data envelope in the page's local storage, as stored, the
 * encrypted ones decrypted with the signed-in account's data secret (the one
 * connect keeps when the sign-in is kept: see the `keepWalletSignIn` option).
 * An encrypted envelope with no secret to read it is left out.
 *
 * The decryption is the app's (account/local-storage: synqable's AES-GCM over a
 * key derived with HKDF-SHA256, salt `synqable-v1`, under the app's label),
 * written again here on purpose: a test that read it through the app's own
 * code would prove nothing about what is on disk.
 */
export async function storedAccountData(
	page: Page,
): Promise<{data?: {operations?: Record<string, any>}}[]> {
	return page.evaluate(async () => {
		const encoder = new TextEncoder();
		const account = JSON.parse(
			localStorage.getItem('__origin_account') ?? 'null',
		) as {dataSecret?: string} | null;
		let key: CryptoKey | undefined;
		if (account?.dataSecret) {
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
			key = await crypto.subtle.deriveKey(
				{
					name: 'HKDF',
					hash: 'SHA-256',
					salt: encoder.encode('synqable-v1'),
					info: encoder.encode('account data: local storage, v1'),
				},
				material,
				{name: 'AES-GCM', length: 256},
				false,
				['decrypt'],
			);
		}
		const found: {data?: {operations?: Record<string, any>}}[] = [];
		for (let i = 0; i < localStorage.length; i++) {
			const name = localStorage.key(i);
			if (!name?.startsWith('__private__')) continue;
			let text = localStorage.getItem(name) ?? '';
			if (text.startsWith('enc:')) {
				if (!key) continue;
				const bytes = Uint8Array.from(atob(text.slice(4)), (c) =>
					c.charCodeAt(0),
				);
				try {
					text = new TextDecoder().decode(
						await crypto.subtle.decrypt(
							{name: 'AES-GCM', iv: bytes.slice(0, 12)},
							key,
							bytes.slice(12),
						),
					);
				} catch {
					continue;
				}
			}
			try {
				found.push(JSON.parse(text));
			} catch {
				// Other things share the prefix; only account data parses this way.
			}
		}
		return found;
	});
}
