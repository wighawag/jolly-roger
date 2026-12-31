import fs from 'node:fs';
const OUT = process.env.GL_OUT!;
const LIMIT_TRACE = 60_000_000n;
export default async () => ({
	async newConnection(context: any, next: any) {
		const c = await next(context);
		const seen = new Set<string>();
		const max = new Map<string, bigint>();
		const p = c.provider;
		const orig = p.request.bind(p);
		p.request = async (a: any) => {
			const r = await orig(a);
			if (a?.method !== 'eth_getTransactionReceipt' || !r || !r.to || seen.has(r.transactionHash)) return r;
			seen.add(r.transactionHash);
			try {
				const tx = await orig({method: 'eth_getTransactionByHash', params: [r.transactionHash]});
				const sel = tx.input === '0x' ? 'transfer' : tx.input.slice(0, 10);
				const gas = BigInt(r.gasUsed);
				const ok = r.status === '0x1' || r.status === 1n || r.status === 'success';
				const line: any = {sel, gas: Number(gas), ok, limit: Number(tx.gas), len: (tx.input.length - 2) / 2, value: tx.value, to: tx.to};
				if (ok && gas > (max.get(sel) ?? 0n) && gas < LIMIT_TRACE) {
					max.set(sel, gas);
					const prestate = await orig({method: 'debug_traceTransaction', params: [r.transactionHash, {tracer: 'prestateTracer'}]});
					const b = await orig({method: 'eth_getBlockByNumber', params: [r.blockNumber, false]});
					line.replay = {prestate, tx: {from: tx.from, to: tx.to, input: tx.input, value: tx.value}, time: b.timestamp};
				}
				fs.appendFileSync(OUT, JSON.stringify(line) + '\n');
			} catch (e: any) { fs.appendFileSync(OUT + '.err', String(e?.message).slice(0, 200) + '\n'); }
			return r;
		};
		return c;
	},
});
