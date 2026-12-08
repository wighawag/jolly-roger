import {afterEach, describe, it, expect} from 'vitest';
import {
	AccountDataLockedError,
	AccountDataUnreadableError,
	createAccountDataStorage,
} from '../../../src/lib/account/local-storage';
import {serializer} from '../../../src/lib/core/utils/data/serializer';

/**
 * The account data's local storage, on the REAL local storage (hence the
 * browser project): encrypted with a key derived from the data secret when
 * there is one, and never read as "nothing" when it cannot be read, since an
 * empty account would then be saved over it.
 */

const KEY = 'account-data-test';
const SECRET = `0x${'5e'.repeat(32)}` as const;
const OTHER_SECRET = `0x${'a1'.repeat(32)}` as const;
const DATA = {$version: 1, data: {operations: {a: {nonce: 3n}}}};

afterEach(() => localStorage.clear());

describe('with the data secret', () => {
	it('stores the data encrypted, and reads it back', async () => {
		const storage = createAccountDataStorage({serializer, secret: SECRET});
		await storage.save(KEY, DATA);
		const raw = localStorage.getItem(KEY)!;
		expect(raw.startsWith('enc:')).toBe(true);
		expect(raw).not.toContain('operations');
		expect(await storage.load(KEY)).toEqual(DATA);
	});

	it('encrypts a record stored in the clear as soon as it reads it', async () => {
		localStorage.setItem(KEY, serializer.serialize(DATA) as string);
		const storage = createAccountDataStorage({serializer, secret: SECRET});
		expect(await storage.load(KEY)).toEqual(DATA);
		expect(localStorage.getItem(KEY)!.startsWith('enc:')).toBe(true);
		expect(await storage.load(KEY)).toEqual(DATA);
	});

	it('refuses a record another secret encrypted, rather than reading nothing', async () => {
		await createAccountDataStorage({serializer, secret: OTHER_SECRET}).save(
			KEY,
			DATA,
		);
		const before = localStorage.getItem(KEY);
		await expect(
			createAccountDataStorage({serializer, secret: SECRET}).load(KEY),
		).rejects.toBeInstanceOf(AccountDataUnreadableError);
		expect(localStorage.getItem(KEY)).toBe(before);
	});

	it('reads nothing where nothing is stored', async () => {
		const storage = createAccountDataStorage({serializer, secret: SECRET});
		expect(await storage.load(KEY)).toBeUndefined();
	});
});

describe('one record, two adapters (a store rebuilt for the same account)', () => {
	it('a load waits for a save of the same record still being encrypted', async () => {
		const old = createAccountDataStorage({serializer, secret: SECRET});
		const fresh = createAccountDataStorage({serializer, secret: SECRET});
		await old.save(KEY, {$version: 1, data: {operations: {}}});
		// The old store's last save, not awaited (stop() starts it), then the
		// new store's load at once: it must read what that save writes.
		const saving = old.save(KEY, DATA);
		expect(await fresh.load(KEY)).toEqual(DATA);
		await saving;
	});
});

describe('a record in the clear that cannot be saved again encrypted', () => {
	it('is still read: the next write encrypts it', async () => {
		localStorage.setItem(KEY, serializer.serialize(DATA) as string);
		const setItem = Storage.prototype.setItem;
		Storage.prototype.setItem = () => {
			throw new DOMException('full', 'QuotaExceededError');
		};
		try {
			const storage = createAccountDataStorage({serializer, secret: SECRET});
			expect(await storage.load(KEY)).toEqual(DATA);
		} finally {
			Storage.prototype.setItem = setItem;
		}
	});
});

describe('without it', () => {
	it('stores and reads in the clear, as before', async () => {
		const storage = createAccountDataStorage({serializer});
		await storage.save(KEY, DATA);
		expect(localStorage.getItem(KEY)!.startsWith('enc:')).toBe(false);
		expect(await storage.load(KEY)).toEqual(DATA);
	});

	it('is locked on an encrypted record: never read as empty', async () => {
		await createAccountDataStorage({serializer, secret: SECRET}).save(
			KEY,
			DATA,
		);
		await expect(
			createAccountDataStorage({serializer}).load(KEY),
		).rejects.toBeInstanceOf(AccountDataLockedError);
	});

	it('reads a record in the clear it cannot parse as nothing, as before', async () => {
		localStorage.setItem(KEY, '{not json');
		expect(
			await createAccountDataStorage({serializer}).load(KEY),
		).toBeUndefined();
	});
});
