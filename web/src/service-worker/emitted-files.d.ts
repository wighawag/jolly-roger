/** The files the build put out: see web/vite.emitted-files.ts. */
declare module 'virtual:emitted-files' {
	/** The app's code, its web workers, and what they import. */
	export const app: readonly string[];
	/** The static files, those a plugin wrote during the build included. */
	export const files: readonly string[];
}
