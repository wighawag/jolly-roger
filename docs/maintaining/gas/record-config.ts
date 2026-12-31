import base from './hardhat.config.js';
const hf = process.env.GL_HF;
const networks: any = {};
for (const [k, n] of Object.entries((base as any).networks ?? {})) networks[k] = (n as any).type === 'edr-simulated' && hf && !(n as any).forking ? {...(n as any), hardfork: hf} : n;
export default {...(base as any), networks, plugins: [...((base as any).plugins ?? []), {id: 'gl-measure', hookHandlers: {network: () => import('./gl-hook.js')}}]};
