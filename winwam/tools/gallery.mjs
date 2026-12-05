// Loads the probe once per gallery control (?control=<Name>) in headless Edge and records how far each
// got: READY (shown and running), or the first failure. Screenshots go to <outDir>/<Name>.png.
// Usage: node gallery.mjs <wwwroot> <dir with playwright-core> <outDir> [Name,Name,...]
import http from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { createRequire } from 'node:module';
const [root, modules, outDir, only] = process.argv.slice(2);
const { chromium } = createRequire(join(modules, 'x.js'))('playwright-core');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' };
const server = http.createServer(async (req, res) => {
    const p = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    try { const b = await readFile(p); res.writeHead(200, { 'Content-Type': types[extname(p)] ?? 'application/octet-stream', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }); res.end(b); }
    catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
await mkdir(outDir, { recursive: true });
const names = only ? only.split(',') : (await readFile(new URL('./gallery-controls.txt', import.meta.url), 'utf8')).split(/\s+/).filter(Boolean);
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const results = [];
for (const name of names) {
    const page = await browser.newPage({ viewport: { width: 700, height: 500 } });
    await page.goto(`http://127.0.0.1:${server.address().port}/index.html?width=1280&height=720&control=${name}`);
    let text = '';
    for (let i = 0; i < 40; i++) {
        await page.waitForTimeout(250);
        text = await page.evaluate(() => document.getElementById('out').textContent);
        if (/GALLERY READY|== threw|== exit|FAIL /.test(text)) break;
    }
    await page.waitForTimeout(700);
    text = await page.evaluate(() => document.getElementById('out').textContent);
    await page.screenshot({ path: join(outDir, name + '.png'), clip: { x: 0, y: 0, width: 420, height: 300 } });
    const lines = text.split('\n');
    const failure = lines.find(l => /^== threw|^FAIL |ThreadException|^MISSING|^INPUT|^ERR/.test(l));
    const status = failure ? 'FAIL' : /GALLERY READY/.test(text) ? 'OK' : 'TIMEOUT';
    results.push({ name, status, detail: failure ? lines.slice(lines.indexOf(failure), lines.indexOf(failure) + 2).join(' | ').slice(0, 300) : '' });
    console.log(`${status.padEnd(7)} ${name.padEnd(22)} ${results.at(-1).detail}`);
    await page.close();
}
await writeFile(join(outDir, 'results.json'), JSON.stringify(results, null, 1));
await browser.close(); server.close();
