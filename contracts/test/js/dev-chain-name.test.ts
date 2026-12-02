import {expect} from 'earl';
import {describe, it} from 'node:test';
import {devChainName, devChainNameArgs} from '../../scripts/dev-chain-name.js';

// 313370000000000 is 2026-01-01T00:00:00Z; the last ten digits are seconds.
const AT_11_30_22_34 =
	313370000000000 +
	(Date.UTC(2026, 10, 30, 22, 34, 56) - Date.UTC(2026, 0, 1)) / 1000;

describe('the dev chain name the export step passes', function () {
	it('names an in-range id after the project and the time in its id', function () {
		expect(
			devChainName({
				projectName: 'jolly-roger',
				chainId: AT_11_30_22_34,
				timeZone: 'UTC',
			}),
		).toEqual('jolly-roger (dev) 11-30 22:34');
	});

	it("writes the time in the given time zone (the developer's by default)", function () {
		expect(
			devChainName({
				projectName: 'jolly-roger',
				chainId: AT_11_30_22_34,
				timeZone: 'Asia/Tokyo',
			}),
		).toEqual('jolly-roger (dev) 12-01 07:34');
	});

	it('names nothing for 31337, 1337 or a real network', function () {
		for (const chainId of [31337, 1337, 1, 11155111]) {
			expect(devChainName({projectName: 'jolly-roger', chainId})).toEqual(
				undefined,
			);
		}
	});

	it('names nothing without a project name', function () {
		expect(devChainName({projectName: '  ', chainId: AT_11_30_22_34})).toEqual(
			undefined,
		);
	});

	it('adds --dev-chain-name only when there is a name', function () {
		expect(devChainNameArgs('jolly-roger (dev) 11-30 22:34')).toEqual([
			'--dev-chain-name',
			'jolly-roger (dev) 11-30 22:34',
		]);
		expect(devChainNameArgs(undefined)).toEqual([]);
	});
});
