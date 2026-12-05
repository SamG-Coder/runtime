// Loads the probe once per third-party suite demo (?demo=<Suite>, Demos/ in the probe) in headless Edge and
// records how far each got: READY (shown and running) or the first failure. Screenshots go to
// <outDir>/<Suite>.png (and <Suite>-log.png with the log console open), the log to <outDir>/<Suite>.log.
// Usage: node demos.mjs <wwwroot> <dir with playwright-core> <outDir> Suite[,Suite...]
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
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const results = [];
for (const name of only.split(',')) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const pageErrors = [];
    page.on('pageerror', e => pageErrors.push('PAGEERROR ' + e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/index.html?width=1280&height=720&demo=${name}`);
    let text = '';
    for (let i = 0; i < 240; i++) {
        await page.waitForTimeout(250);
        text = await page.evaluate(() => document.getElementById('out').textContent);
        if (/DEMO READY|DEMO FAILED|== threw|== exit|Unknown demo/.test(text)) break;
    }
    await page.waitForTimeout(2000);
    text = await page.evaluate(() => document.getElementById('out').textContent);
    await page.screenshot({ path: join(outDir, name + '.png') });
    // The same page with the probe's log console open (the shell's Backquote key), which shows the steps
    // and the failure in the picture.
    await page.keyboard.press('Backquote');
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(outDir, name + '-log.png') });
    await writeFile(join(outDir, name + '.log'), text + (pageErrors.length ? '\n' + pageErrors.join('\n') : ''));
    const lines = text.split('\n').concat(pageErrors);
    const failure = lines.find(l => /^== threw|^FAIL |ThreadException|^MISSING|^INPUT|^ERR|PAGEERROR|not implemented/i.test(l));
    const status = /DEMO READY/.test(text) ? (failure ? 'READY*' : 'READY') : failure ? 'FAIL' : 'TIMEOUT';
    results.push({ name, status, detail: failure ? lines.slice(lines.indexOf(failure), lines.indexOf(failure) + 3).join(' | ').slice(0, 600) : '' });
    console.log(`${status.padEnd(7)} ${name.padEnd(14)} ${results.at(-1).detail}`);
    await page.close();
}
await writeFile(join(outDir, 'results.json'), JSON.stringify(results, null, 1));
await browser.close(); server.close();
