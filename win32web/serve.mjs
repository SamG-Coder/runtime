// Serves a published Win32Web app folder (its wwwroot) for a browser, with the cross-origin isolation
// headers the .NET browser runtime expects. Usage: node serve.mjs <wwwroot> [port]
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';

const [root = '.', port = '5280'] = process.argv.slice(2);
const base = resolve(root);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm',
    '.json': 'application/json', '.dat': 'application/octet-stream', '.png': 'image/png', '.ico': 'image/x-icon' };

http.createServer(async (request, response) => {
    let path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(base, path));
    if (file !== base && !file.startsWith(base + sep)) { response.writeHead(403); response.end(); return; }
    try {
        const bytes = await readFile(file);
        response.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream',
            'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cache-Control': 'no-store' });
        response.end(bytes);
    } catch {
        response.writeHead(404);
        response.end();
    }
}).listen(+port, '127.0.0.1', () => console.log(`Win32Web: serving ${base} on http://localhost:${port}/`));
