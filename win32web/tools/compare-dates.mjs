// Compares the browser host's SysMonthCal32 with the Windows recording (tools/ComctlRecorder's
// recorded-dates.json, Segoe UI 9 at 96 DPI): loads ?control=MonthCalendar in headless Edge, switches the date
// controls to the recording's locale (globalThis.win32HostDateLocale) and diffs the
// calendar's 225 x 160 pixels. The gallery's calendar has the focus and the recording's does not, so the
// selected cell differs by design. Usage: node compare-dates.mjs <wwwroot> <dir with playwright-core> <out.txt> (a map of differing pixels)
// The recording's "today" is 2026-12-05; run it on that date or read the today cell's differences accordingly.
import http from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { createRequire } from 'node:module';
import { inflateRawSync } from 'node:zlib';
const [root, modules, outMap] = process.argv.slice(2);
const { chromium } = createRequire(join(modules, 'x.js'))('playwright-core');
const recording = JSON.parse(await readFile(new URL('../../src/mono/sample/wasm/winforms-probe/tools/ComctlRecorder/recorded-dates.json', import.meta.url), 'utf8'));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' };
const server = http.createServer(async (req, res) => {
    const p = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    try { const b = await readFile(p); res.writeHead(200, { 'Content-Type': types[extname(p)] ?? 'application/octet-stream', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }); res.end(b); }
    catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 700, height: 500 } });
await page.addInitScript(() => { globalThis.win32HostDateLocale = 'en-AU'; });
await page.goto(`http://127.0.0.1:${server.address().port}/index.html?width=1280&height=720&control=MonthCalendar`);
for (let i = 0; i < 60 && !/GALLERY READY|== threw/.test(await page.evaluate(() => document.getElementById('out').textContent)); i++) await page.waitForTimeout(250);
await page.waitForTimeout(800);
// The presenter's canvases hold the screen; read the one with the calendar and find its frame.
const found = await page.evaluate(() => {
    for (const canvas of document.querySelectorAll('canvas')) {
        const { width, height } = canvas, data = canvas.getContext('2d').getImageData(0, 0, width, height).data;
        const at = (x, y) => (data[(y * width + x) * 4] << 16) | (data[(y * width + x) * 4 + 1] << 8) | data[(y * width + x) * 4 + 2];
        for (let y = 0; y + 160 <= height; y++) for (let x = 0; x + 225 <= width; x++)
            if (at(x, y) === 0x979797 && at(x + 224, y) === 0x979797 && at(x, y + 159) === 0x979797 && at(x + 1, y + 1) === 0xffffff && at(x + 112, y) === 0x979797) {
                const pixels = [];
                for (let j = 0; j < 160; j++) for (let i = 0; i < 225; i++) pixels.push(at(x + i, y + j));
                return { x, y, pixels };
            }
    }
    return null;
});
await browser.close(); server.close();
if (!found) { console.log('calendar frame not found'); process.exit(1); }
const reference = recording.monthCalendars[0].pixels;
const raw = inflateRawSync(Buffer.from(reference.deflatedBase64, 'base64'));
let differing = 0;
const rows = [];
for (let y = 0; y < 160; y++) {
    let line = '';
    for (let x = 0; x < 225; x++) {
        const k = (y * 225 + x) * 4, expected = (raw[k + 2] << 16) | (raw[k + 1] << 8) | raw[k], actual = found.pixels[y * 225 + x];
        const same = expected === actual;
        if (!same) differing++;
        line += same ? '.' : '#';
    }
    rows.push(line);
}
for (const [x, y] of [[0, 0], [1, 1], [50, 20], [100, 48], [170, 55]]) { const k = (y * 225 + x) * 4; console.log(x, y, 'expected', ((raw[k + 2] << 16) | (raw[k + 1] << 8) | raw[k]).toString(16), 'actual', found.pixels[y * 225 + x].toString(16)); }
console.log(`calendar at ${found.x},${found.y}: ${differing} of ${225 * 160} pixels differ`);
await writeFile(outMap, rows.join(String.fromCharCode(10)));
await writeFile(outMap + '.json', JSON.stringify(found.pixels));
