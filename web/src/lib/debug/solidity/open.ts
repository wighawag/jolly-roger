/**
 * The debugger itself, and all that comes with it. Only ever imported when a person asks
 * for it (`./index.ts`), and only in a build that has it (`./enabled.ts`).
 */
import {openDebugger, type Debugger} from '@webevm/debugger';
import '@webevm/debugger/style.css';
import wasm from 'solidity-debug-wasm/solidity_debug.wasm?url';
import {resolvePath} from '#lib/kit/paths.js';
import {namesOf} from './names';
import type {DebugRequest} from './requests';
import type {Subject} from './subject';

/** What the contracts were compiled from, as they are now: read again each time. */
async function sources() {
	const response = await fetch(resolvePath('/debug/solidity-sources'));
	const answer = await response.json();
	if (!response.ok) throw new Error(answer.message);
	return answer;
}

export function open(
	subject: Subject,
	world: {
		request: DebugRequest;
		deployments: {
			chain: {id: number};
			contracts: Record<string, {address: string}>;
		};
		onClose: () => void;
	},
): Debugger {
	const {request, deployments, onClose} = world;
	return openDebugger({
		...('transaction' in subject
			? {transaction: subject.transaction}
			: {call: subject.refused.call}),
		request,
		chainId: deployments.chain.id,
		names: namesOf(deployments.contracts),
		sources,
		wasm,
		onClose,
	});
}
