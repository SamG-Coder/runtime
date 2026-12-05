// Drives each gallery control (?control=<Name>) with real browser input in headless Edge: hover, clicks at
// several points, double and right clicks, drags, the wheel and the keyboard (navigation, editing, clipboard,
// F2/F4, Tab). A host gap (a JavaScript error, which ends the runtime) is recorded with the action that caused
// it and the page is reloaded to go on with the next action; managed ThreadExceptions are recorded as they come.
// The desktop is 1280 x 720 and so is the viewport, so screen coordinates are page coordinates.
// Writes <outDir>/input-results.json and prints a line per failure as it goes.
// Usage: node input-sweep.mjs <wwwroot> <dir with playwright-core> <outDir> [Name,Name,...] [extra query, e.g. &style=classic]
import http from 'node:http';
import { readFile, mkdir, writeFile, appendFile } from 'node:fs/promises';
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
const log = join(outDir, 'input-log.txt');
const names = only ? only.split(',') : (await readFile(new URL('./gallery-controls.txt', import.meta.url), 'utf8')).split(/\s+/).filter(Boolean);
const browser = await chromium.launch({ channel: 'msedge', headless: true });

// The input script, relative to the control's screen rectangle { x, y, w, h }.
const at = (b, fx, fy) => [Math.round(b.x + Math.min(Math.max(fx < 0 ? b.w + fx : fx <= 1 ? b.w * fx : fx, 1), b.w - 2)),
    Math.round(b.y + Math.min(Math.max(fy < 0 ? b.h + fy : fy <= 1 ? b.h * fy : fy, 1), b.h - 2))];
const key = k => ({ name: 'key ' + k, run: async page => page.keyboard.press(k) });
const actions = [
    { name: 'hover centre', run: async (page, b) => { await page.mouse.move(...at(b, 0.5, 0.5), { steps: 3 }); await page.waitForTimeout(900); } },
    { name: 'click centre', run: async (page, b) => page.mouse.click(...at(b, 0.5, 0.5)) },
    { name: 'click top-left', run: async (page, b) => page.mouse.click(...at(b, 6, 6)) },
    { name: 'click right edge (drop/up-down buttons)', run: async (page, b) => page.mouse.click(...at(b, -6, 0.5)) },
    { name: 'key Escape', run: async page => page.keyboard.press('Escape') },
    { name: 'click lower right (scroll bars)', run: async (page, b) => page.mouse.click(...at(b, -6, -6)) },
    { name: 'double click centre', run: async (page, b) => page.mouse.dblclick(...at(b, 0.5, 0.5)) },
    { name: 'key Escape', run: async page => page.keyboard.press('Escape') },
    { name: 'right click centre', run: async (page, b) => page.mouse.click(...at(b, 0.5, 0.5), { button: 'right' }) },
    { name: 'key Escape', run: async page => page.keyboard.press('Escape') },
    { name: 'drag horizontally', run: async (page, b) => { await page.mouse.move(...at(b, 6, 0.5)); await page.mouse.down();
        await page.mouse.move(...at(b, -6, 0.5), { steps: 8 }); await page.mouse.up(); } },
    { name: 'drag vertically', run: async (page, b) => { await page.mouse.move(...at(b, 0.5, 6)); await page.mouse.down();
        await page.mouse.move(...at(b, 0.5, -6), { steps: 8 }); await page.mouse.up(); } },
    { name: 'wheel down and up', run: async (page, b) => { await page.mouse.move(...at(b, 0.5, 0.5)); await page.mouse.wheel(0, 240);
        await page.waitForTimeout(150); await page.mouse.wheel(0, -240); } },
    { name: 'click centre (focus)', run: async (page, b) => page.mouse.click(...at(b, 0.5, 0.5)) },
    ...['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp', 'End', 'Home', 'Shift+ArrowRight', 'Shift+End',
        'Control+ArrowRight', 'Space', 'Enter', 'Escape', 'F4', 'Escape', 'Alt+ArrowDown', 'Escape', 'F2', 'Escape', 'NumpadAdd',
        'NumpadSubtract', 'NumpadMultiply'].map(key),
    { name: 'type text', run: async page => page.keyboard.type('Ab1 ') },
    ...['Backspace', 'Delete', 'Control+A', 'Control+C', 'Control+X', 'Control+V', 'Control+Z', 'Shift+F10', 'Escape', 'ContextMenu',
        'Escape', 'Tab', 'Shift+Tab'].map(key),
];

async function load(name, from) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const consoleErrors = [];
    page.on('pageerror', e => consoleErrors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/index.html?width=1280&height=720&taskbar=0&control=${name}${extraQuery}`);
    let text = '';
    for (let i = 0; i < 80; i++) {
        await page.waitForTimeout(250);
        text = await page.evaluate(() => document.getElementById('out')?.textContent ?? '');
        if (/GALLERY READY|== threw|== exit/.test(text)) break;
    }
    const match = /GALLERY BOUNDS (-?\d+) (-?\d+) (\d+) (\d+)/.exec(text);
    return { page, text, bounds: match ? { x: +match[1], y: +match[2], w: +match[3], h: +match[4] } : null, consoleErrors };
}

const outText = page => page.evaluate(() => document.getElementById('out')?.textContent ?? '');
const results = [];
for (const name of names) {
    const failures = [];
    let index = 0, attempts = 0;
    while (index < actions.length && attempts++ < actions.length + 2) {
        const { page, text, bounds } = await load(name, index);
        if (!bounds || /== threw/.test(text)) {
            const line = text.split('\n').find(l => l.startsWith('== threw') || l.startsWith('FAIL ')) ?? 'no GALLERY BOUNDS';
            failures.push({ action: '(startup)', detail: line.slice(0, 300) });
            await page.close();
            break;
        }
        let seen = text.length;
        for (; index < actions.length; index++) {
            const action = actions[index];
            try { await action.run(page, bounds); } catch (e) { failures.push({ action: action.name, detail: 'driver: ' + e.message.slice(0, 200) }); }
            await page.waitForTimeout(350);
            const now = await outText(page);
            const fresh = now.slice(seen);
            seen = now.length;
            for (const line of fresh.split('\n').filter(l => l.startsWith('ThreadException'))) {
                failures.push({ action: action.name, detail: line.slice(0, 300) });
                await appendFile(log, `${name}\t${action.name}\t${line.slice(0, 300)}\n`);
            }
            const threw = fresh.split('\n').find(l => l.startsWith('== threw'));
            if (threw) {
                failures.push({ action: action.name, detail: threw.slice(0, 300) });
                await appendFile(log, `${name}\t${action.name}\t${threw.slice(0, 300)}\n`);
                console.log(`  ${name}: ${action.name} -> ${threw.slice(9, 220)}`);
                index++;
                break;
            }
        }
        await page.close();
    }
    results.push({ name, failures });
    console.log(`${failures.length ? 'FAIL' : 'OK  '} ${name.padEnd(22)} ${failures.length} failures`);
    await writeFile(join(outDir, 'input-results.json'), JSON.stringify(results, null, 1));
}
await browser.close(); server.close();
