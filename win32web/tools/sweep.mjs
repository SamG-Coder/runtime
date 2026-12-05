// Runs the probe's settings sweep (ControlSweep.cs) for each gallery control in headless Edge: every public
// bool and enum property set to every value, and every parameterless method of the control's own classes
// called, with a repaint after each step. A managed exception is listed and the sweep goes on; a host gap
// (a JavaScript error, which ends the runtime) is listed and the page is reloaded from the next step.
// Writes <outDir>/sweep-results.json and prints one line per failure.
// Usage: node sweep.mjs <wwwroot> <dir with playwright-core> <outDir> [Name,Name,...] [query, e.g. &style=classic]
import http from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { createRequire } from 'node:module';
const [root, modules, outDir, only, extraQuery = ''] = process.argv.slice(2);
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

// One page load from step `from`; returns { lines, done, lastStep, hostError }.
async function load(name, from) {
    const page = await browser.newPage({ viewport: { width: 700, height: 500 } });
    await page.goto(`http://127.0.0.1:${server.address().port}/index.html?width=1280&height=720&control=${name}&sweep=${from}${extraQuery}`);
    let text = '', quiet = 0, lastLength = -1;
    // Ends at SWEEP DONE, a host error, or 20 s without new output.
    for (let i = 0; i < 1200; i++) {
        await page.waitForTimeout(250);
        text = await page.evaluate(() => document.getElementById('out')?.textContent ?? '');
        if (/SWEEP DONE|== threw|== exit/.test(text)) break;
        quiet = text.length === lastLength ? quiet + 1 : 0;
        lastLength = text.length;
        if (quiet > 80) break;
    }
    await page.close();
    const lines = text.split('\n');
    const steps = lines.filter(l => l.startsWith('SWEEP STEP ')).map(l => +l.split(' ')[2]);
    const threw = lines.findIndex(l => l.startsWith('== threw'));
    return { lines, done: /SWEEP DONE/.test(text), lastStep: steps.length ? Math.max(...steps) : from - 1,
        hostError: threw >= 0 ? lines[threw].replace('== threw: ', '') : null,
        stalled: !/SWEEP DONE/.test(text) && threw < 0 };
}

for (const name of names) {
    const failures = [];
    let from = 0, count = null;
    for (let attempt = 0; attempt < 60; attempt++) {
        const run = await load(name, from);
        count ??= +(run.lines.find(l => l.startsWith('SWEEP COUNT ')) ?? 'SWEEP COUNT 0').split(' ')[2];
        for (const line of run.lines.filter(l => l.startsWith('SWEEP FAIL ') || l.startsWith('ThreadException')))
            failures.push({ kind: 'managed', detail: line.slice(0, 400) });
        if (run.done) break;
        const step = run.lines.find(l => l.startsWith(`SWEEP STEP ${run.lastStep} `)) ?? `(before step ${from})`;
        failures.push({ kind: run.hostError ? 'host' : 'stalled', step, detail: (run.hostError ?? 'no output for 20 s').slice(0, 400) });
        console.log(`  ${name}: ${step} -> ${(run.hostError ?? 'stalled').slice(0, 200)}`);
        if (run.lastStep < from) break; // failed before the first step: nothing to skip past
        from = run.lastStep + 1;
        if (count && from >= count) break;
    }
    results.push({ name, steps: count, failures });
    console.log(`${failures.length ? 'FAIL' : 'OK  '} ${name.padEnd(22)} ${count} steps, ${failures.length} failures`);
    for (const f of failures.filter(f => f.kind === 'managed')) console.log('    ' + f.detail);
    await writeFile(join(outDir, 'sweep-results.json'), JSON.stringify(results, null, 1)); // as it goes
}
await writeFile(join(outDir, 'sweep-results.json'), JSON.stringify(results, null, 1));
await browser.close(); server.close();
