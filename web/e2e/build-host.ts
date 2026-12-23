import {createServer} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import type {AddressInfo} from 'node:net';
import {extname, join, normalize} from 'node:path';

/** Where the build is, from the web package, which Playwright runs in. */
export const BUILD = 'build';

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
		 * install, not by the page.
		 */
		refuse?: (path: string, byWorker: boolean) => boolean;
	} = {},
) {
	/** Every path asked for, in order. */
	const requested: string[] = [];
	const server = createServer(async (request, response) => {
		const path = decodeURIComponent(
			new URL(request.url ?? '/', 'http://host').pathname,
		);
		const byWorker = !!request.headers.referer?.endsWith('/service-worker.js');
		requested.push(path);
		try {
			if (options.refuse?.(path, byWorker)) throw new Error('refused');
			let file = join(BUILD, normalize(path));
			if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
			const body = await readFile(file);
			response.writeHead(200, {
				'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
				// nothing but the service worker keeps a file
				'Cache-Control': 'no-store',
			});
			response.end(body);
		} catch {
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
