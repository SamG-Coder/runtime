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
const [root, modules, outMap, which = 'MonthCalendar'] = process.argv.slice(2);
// What to compare: the calendar (225 x 160, its #979797 frame), the picker (200 x 23, found by its chevron) or the
// rich edit (200 x 64 with its sunken frame).
const target = which === 'RichTextBox'
    ? { width: 200, height: 64, probe: [[0, 0], [100, 0], [0, 30]], color: 0xa0a0a0, inner: [1, 1, 0x696969], reference: r => r.richEdit.windowPixels }
    : which === 'DateTimePicker'
    ? { width: 200, height: 23, probe: [[189, 12], [192, 12]], color: 0x6f6f6f, inner: [100, 3, 0xffffff], reference: r => r.pickers[0].pixels }
    : { width: 225, height: 160, probe: [[0, 0], [224, 0], [0, 159], [112, 0]], color: 0x979797, inner: [1, 1, 0xffffff], reference: r => r.monthCalendars[0].pixels };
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
await page.goto(`http://127.0.0.1:${server.address().port}/index.html?width=1280&height=720&control=${which}`);
for (let i = 0; i < 60 && !/GALLERY READY|== threw/.test(await page.evaluate(() => document.getElementById('out').textContent)); i++) await page.waitForTimeout(250);
await page.waitForTimeout(800);
// The presenter's canvases hold the screen; read the one with the calendar and find its frame.
const found = await page.evaluate(({ width: w, height: h, probe, color, inner }) => {
    for (const canvas of document.querySelectorAll('canvas')) {
        const { width, height } = canvas, data = canvas.getContext('2d').getImageData(0, 0, width, height).data;
        const at = (x, y) => (data[(y * width + x) * 4] << 16) | (data[(y * width + x) * 4 + 1] << 8) | data[(y * width + x) * 4 + 2];
        for (let y = 0; y + h <= height; y++) for (let x = 0; x + w <= width; x++)
            if (probe.every(([px, py]) => at(x + px, y + py) === color) && at(x + inner[0], y + inner[1]) === inner[2]) {
                const pixels = [];
                for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) pixels.push(at(x + i, y + j));
                return { x, y, pixels };
            }
    }
    return null;
}, { width: target.width, height: target.height, probe: target.probe, color: target.color, inner: target.inner });
await browser.close(); server.close();
if (!found) { console.log(which + ' not found'); process.exit(1); }
const reference = target.reference(recording), W = target.width, H = target.height;
const raw = inflateRawSync(Buffer.from(reference.deflatedBase64, 'base64'));
let differing = 0;
const rows = [];
for (let y = 0; y < H; y++) {
    let line = '';
    for (let x = 0; x < W; x++) {
        // Pixels the recording left translucent (drawn over its green fill) are not compared.
        const k = (y * W + x) * 4, expected = (raw[k + 2] << 16) | (raw[k + 1] << 8) | raw[k], actual = found.pixels[y * W + x];
        const same = raw[k + 3] !== 255 || expected === actual;
        if (!same) differing++;
        line += same ? '.' : '#';
    }
    rows.push(line);
}
console.log(`${which} at ${found.x},${found.y}: ${differing} of ${W * H} pixels differ`);
await writeFile(outMap, rows.join(String.fromCharCode(10)));
await writeFile(outMap + '.json', JSON.stringify(found.pixels));
