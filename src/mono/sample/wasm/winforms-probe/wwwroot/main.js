import { dotnet } from './_framework/dotnet.js'
import { displayOptionsFromQuery } from './win32-display.mjs';
const out = document.getElementById('out');
const log = t => { out.textContent += t + '\n'; };
const t0 = performance.now();

// The generated Win32 stubs (native/win32) call globalThis.win32Host.call(module, entry, args). It
// forwards to WinWAM's Win32 hosts (winwam/win32-host, published as ./win32-host/) through win32-adapter.mjs, created
// once the runtime has published its table and memory (native/win32runtime.c, a constructor).
const calls = [];
let bridge;
globalThis.win32Host = {
    call(module, entry, args) {
        const record = { name: `${module}!${entry}`, args: args.map(a => typeof a === 'bigint' ? a + 'n' : (a >>> 0).toString(16)) };
        calls.push(record);
        record.result = bridge.call(module, entry, args);
        return record.result;
    },
};

try {
    // ?highdpi=SystemAware (or PerMonitorV2...): the probe app calls Application.SetHighDpiMode first.
    const highDpi = new URLSearchParams(location.search).get('highdpi') ?? '';
    await dotnet.withEnvironmentVariable('WINWAM_HIGHDPI', highDpi).withConfig({ forwardConsole: true }).withModuleConfig({ print: log, printErr: t => log('ERR ' + t) }).create();
    log(`[startup] runtime ready after ${Math.round(performance.now() - t0)} ms`);
    const { createWin32Bridge } = await import('./win32-adapter.mjs');
    // The virtual display comes from the page URL: ?width=1280&height=720&dpi=120&style=classic.
    bridge = createWin32Bridge({ log, desktop: document.getElementById('desktop'), display: displayOptionsFromQuery(location.search) });
    log(`[display] ${document.getElementById('desktop').dataset.win32Display}`);
    const code = await dotnet.run();
    log(`== exit ${code}`);
} catch (err) { log('== threw: ' + (err?.stack ?? err)); }
log(`host calls: ${calls.length}`);
for (const c of calls.slice(-90)) log(`  ${c.name}(${c.args.join(', ')}) -> ${c.result === undefined ? '(threw)' : (c.result >>> 0).toString(16)}`);
// ?trace=<regex>: every host call whose name matches, in order (e.g. trace=comctl|uxtheme).
const trace = new URLSearchParams(location.search).get('trace');
if (trace) for (const c of calls.filter(c => new RegExp(trace, 'i').test(c.name)))
    log(`  trace ${c.name}(${c.args.join(', ')}) -> ${c.result === undefined ? '(threw)' : (c.result >>> 0).toString(16)}`);
if (bridge) log('missing: ' + [...bridge.missing.keys()].join(', '));
window.__probeDone = true;
