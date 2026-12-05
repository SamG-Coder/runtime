// Runs bench.html (the WebGL2 vs WebGPU benchmark) in headless Edge, once per API, and prints the results.
// Usage: node run-bench.mjs <dir with playwright-core's node_modules> [runs=1]
// Headless Edge 158 on Windows gets both APIs on the real GPU with no flags: WebGL2 through ANGLE (D3D11),
// WebGPU through Dawn (D3D12). The page must come from http://127.0.0.1 (a secure context) for WebGPU.
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { readFileSync } from 'node:fs';
const [modules = 'C:/sw-g-stage/node_modules', runs = '1'] = process.argv.slice(2);
const { chromium } = createRequire(join(modules, 'x.js'))('playwright-core');
const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'bench.html'));
const server = http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html' }); r.end(html); });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ channel: 'msedge', headless: true });
for (let run = 0; run < +runs; run++)
    for (const api of ['webgl2', 'webgpu']) {
        const page = await browser.newPage();
        page.on('console', m => { if (!m.text().startsWith('The powerPreference')) console.log(m.text()); });
        page.on('pageerror', e => console.log('ERR', e.message));
        await page.goto(`http://127.0.0.1:${server.address().port}/?api=${api}`);
        await page.waitForFunction(() => window.benchResult, null, { timeout: 300000 });
        const info = await page.evaluate(async api => {
            if (api === 'webgpu') { const a = await navigator.gpu.requestAdapter(); return `WebGPU adapter: ${a.info.vendor} ${a.info.architecture}`; }
            const gl = document.createElement('canvas').getContext('webgl2'), d = gl.getExtension('WEBGL_debug_renderer_info');
            return 'WebGL2 renderer: ' + gl.getParameter(d.UNMASKED_RENDERER_WEBGL);
        }, api);
        console.log(info);
        await page.close();
    }
console.log(await (await browser.newPage()).evaluate(() => navigator.userAgent));
await browser.close(); server.close();
