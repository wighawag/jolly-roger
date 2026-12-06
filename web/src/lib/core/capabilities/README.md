# Capabilities

Optional, independently-constructable enhancements provided at the app root and
consumed by descendant components. For _why_ this is a separate system from the
app context, see ADR-0001 (`work` branch).

The ADRs live on jolly-roger's `work` branch rather than here, in whichever
repository this file is read
(<https://github.com/wighawag/jolly-roger/tree/work/docs/adr>,
`0001-capabilities-vs-app-context.md` for this one). `web/README.md` says more;
everywhere else just cites the ADR by number.

## Use one

```ts
import {
	useRoute,
	useENS,
	useBlockExplorer,
	useFaucet,
} from '#lib/core/capabilities/index.js';
const route = useRoute(); // always usable (falls back to base-path resolution)
const ens = useENS(); // ENSService | undefined (pure enhancement)
const explorer = useBlockExplorer(); // BlockExplorer | undefined (no explorer links without it)
const faucet = useFaucet(); // Faucet | undefined (no faucet offered without it)
```

## Provide at the app root

```ts
import {
	provideRoute,
	provideENS,
	provideBlockExplorer,
	provideFaucet,
} from '#lib/core/capabilities/index.js';
provideRoute(route);
provideENS(createENSService({nodeURL: PUBLIC_ENS_NODE_URL}));
provideBlockExplorer(blockExplorer); // composed in #lib/index.ts
provideFaucet(faucet); // composed in #lib/index.ts
```

## Define a new one

```ts
import {defineCapability} from '#lib/core/capabilities/index.js';

// optional: use() -> T | undefined
const {provide, use} = defineCapability<MyThing>('my-thing');
// fallback: use() -> T (falls back when unprovided)
const c = defineCapability<MyThing>('my-thing', {fallback: () => defaultThing});
// required: use() throws when unprovided
const c = defineCapability<MyThing>('my-thing', {required: true});
```

## Capability vs. app context

- Independently constructable and optional/fallback-able? -> **capability** (here).
- Part of the app's composed, required, async runtime? -> **app context**
  (`#lib/context/index.js`, read via `getAppContext()`).
