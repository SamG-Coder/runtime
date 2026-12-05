// Profiles a drag in a served page: CPU profile (CDP Profiler) during the drag, then the functions with
// the most self time, and how long the drag's frames took. Usage:
//   node profile-drag.mjs <wwwroot> <dir with playwright-core> <query> <x1,y1,x2,y2> [steps]
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { createRequire } from 'node:module';
const [root, modules, query = '', drag, steps = '30'] = process.argv.slice(2);
const { chromium } = createRequire(join(modules, 'x.js'))('playwright-core');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' };
const server = http.createServer(async (req, res) => {
    const p = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    try { const b = await readFile(p); res.writeHead(200, { 'Content-Type': types[extname(p)] ?? 'application/octet-stream', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }); res.end(b); }
    catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
await page.goto(`http://127.0.0.1:${server.address().port}/index.html${query}`);
await page.waitForTimeout(6000);
const cdp = await page.context().newCDPSession(page);
await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
await cdp.send('Profiler.start');
const [x1, y1, x2, y2] = drag.split(',').map(Number);
const t0 = Date.now();
await page.mouse.move(x1, y1); await page.mouse.down();
const times = [];
for (let i = 1; i <= +steps; i++) {
    const s = Date.now();
    await page.mouse.move(x1 + (x2 - x1) * i / +steps, y1 + (y2 - y1) * i / +steps);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r())));
    times.push(Date.now() - s);
}
await page.mouse.up();
const total = Date.now() - t0;
const { profile } = await cdp.send('Profiler.stop');
const self = new Map();
const dt = profile.timeDeltas; const byId = new Map(profile.nodes.map(n => [n.id, n]));
profile.samples.forEach((id, i) => { const n = byId.get(id); const f = n.callFrame; const key = `${f.functionName || '(anon)'} ${f.url.split('/').pop()}:${f.lineNumber}`; self.set(key, (self.get(key) ?? 0) + (dt[i] ?? 0)); });
const all = [...self.values()].reduce((a, b) => a + b, 0);
console.log(`drag: ${steps} steps in ${total} ms; per step median ${times.sort((a, b) => a - b)[times.length >> 1]} ms, max ${times.at(-1)} ms`);
for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`${(v / 1000).toFixed(1).padStart(8)} ms ${(100 * v / all).toFixed(1).padStart(5)}%  ${k}`);
await browser.close(); server.close();
