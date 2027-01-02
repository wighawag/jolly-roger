import {createServer} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import type {AddressInfo} from 'node:net';
import {extname, join, normalize} from 'node:path';

/** Where the build is, from the web package, which Playwright runs in. */
const BUILD = 'build';

const TYPES: Record<string, string> = {
	'.html': 'text/html',
	'.js': 'text/javascript',
	'.css': 'text/css',
	'.json': 'application/json',
	'.webmanifest': 'application/manifest+json',
	'.wasm': 'application/wasm',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
};

/**
 * THE BUILD, ON A HOST A TEST CONTROLS: one that refuses files, or that goes
 * away. On a port the system picks, so there is none to declare.
 *
 * STOP IT TO TEST A PAGE OFFLINE, rather than put the browser offline:
 * Playwright's `setOffline` is the page's, and its service worker goes on
 * reaching the host, so a file the worker does not hold is not missed.
 */
export async function serveBuild(
	options: {
		/**
		 * Whether to answer 404. `byWorker`: asked for by the service worker's
		 * install, not by the page. `byFetch`: by a `fetch`, not by a tag or an
		 * `import()`.
		 */
		refuse?: (path: string, byWorker: boolean, byFetch: boolean) => boolean;
		/** What a page, a script or a stylesheet says instead of `text`. */
		rewrite?: (text: string, path: string, byWorker: boolean) => string;
		/** The name in the build of the file served at `path`. */
		rename?: (path: string) => string;
		/** Whether to answer an unknown path with `404.html`, as static hosts do. */
		fallback?: boolean;
		/** Let the browser keep the pages a while, as some hosts do. */
		keepPages?: boolean;
	} = {},
) {
	/** Every path asked for, in order. */
	const requested: string[] = [];
	const server = createServer(async (request, response) => {
		const path = decodeURIComponent(
			new URL(request.url ?? '/', 'http://host').pathname,
		);
		const byWorker = !!request.headers.referer?.endsWith('/service-worker.js');
		const byFetch = request.headers['sec-fetch-dest'] === 'empty';
		requested.push(path);
		const send = (status: number, file: string, body: Buffer) => {
			const type = TYPES[extname(file)] ?? 'application/octet-stream';
			response.writeHead(status, {
				'Content-Type': type,
				// nothing but the service worker keeps a file, unless asked
				'Cache-Control':
					options.keepPages && type === 'text/html'
						? 'max-age=600'
						: 'no-store',
			});
			response.end(
				options.rewrite && /^text\//.test(type)
					? options.rewrite(body.toString(), path, byWorker)
					: body,
			);
		};
		try {
			if (options.refuse?.(path, byWorker, byFetch)) throw new Error('refused');
			let file = join(BUILD, normalize(options.rename?.(path) ?? path));
			if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
			send(200, file, await readFile(file));
		} catch {
			if (options.fallback && !path.includes('/_app/')) {
				return send(404, '404.html', await readFile(join(BUILD, '404.html')));
			}
			response.writeHead(404, {'Content-Type': 'text/plain'});
			response.end('Not found');
		}
	});
	await new Promise<void>((resolve) =>
		server.listen(0, '127.0.0.1', () => resolve()),
	);
	return {
		url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
		requested,
		stop: async () => {
			if (!server.listening) return;
			server.closeAllConnections();
			await new Promise((resolve) => server.close(resolve));
		},
	};
}

export type BuildHost = Awaited<ReturnType<typeof serveBuild>>;
