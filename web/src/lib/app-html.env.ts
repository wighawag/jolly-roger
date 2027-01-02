import {defineEnvVars} from '@sveltejs/kit/env';

/**
 * The variables `src/app.html` names as `%sveltekit.env.NAME%`, gathered by
 * `src/env.ts`. SvelteKit 3 fills such a placeholder only from a declared
 * variable (an undeclared one silently renders empty), so each is declared
 * here, `test/app-html-env.test.ts` holding it.
 */
export const variables = defineEnvVars({
	PUBLIC_ERUDA_PLUGINS: {
		public: true,
		static: true,
		description:
			'Set to true to let ?eruda=<package> load eruda plugins (a debug build); unset or empty keeps them off.',
		// Optional: unset is the normal build, plugins off (fail-closed).
		schema: (value: string | undefined) => value ?? '',
	},
	PUBLIC_LOAD_RECOVERY: {
		public: true,
		static: true,
		description:
			'Set to false for a page that does not start again by itself when its files did not all arrive; anything else keeps it on.',
		schema: (value: string | undefined) =>
			value === 'false' ? 'false' : 'true',
	},
});
