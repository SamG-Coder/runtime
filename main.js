import { dotnet } from './_framework/dotnet.js'
import { displayOptionsFromQuery } from './win32-display.mjs';
import { chooseDisplay, fitScreen, attachConsole, fitMode } from './host-shell.mjs';
const out = document.getElementById('out');
const log = t => { out.textContent += t + '\n'; };
// The host shell (host-shell.mjs): the log is a drop-down console (` key), the screen fills the window.
const toggleConsole = attachConsole(out);
const stage = document.getElementById('stage'), desktop = document.getElementById('desktop');
let t0 = performance.now();

// The generated Win32 stubs (native/win32) call globalThis.win32Host.call(module, entry, args). It
// forwards to Win32Web's Win32 hosts (win32web/win32-host, published as ./win32-host/) through win32-adapter.mjs, created
// once the runtime has published its table and memory (native/win32runtime.c, a constructor).
// ?trace=<regex>: host calls whose name matches are logged as they complete (Application.Run never
// returns, so the end-of-run listing below is not reached while the app runs).
const traceText = new URLSearchParams(location.search).get('trace');
const tracePattern = traceText ? new RegExp(traceText, 'i') : null;
// Win32Web (performance): the log needs the call count and the last 90 calls (and, with ?trace, every call), so
// the calls are kept in a ring of raw records, formatted only when printed.
const recent = new Array(90), keepAll = !!traceText, all = [];
let callCount = 0;
const remember = record => { recent[callCount++ % recent.length] = record; if (keepAll) all.push(record); };
const recordName = record => `${record.module}!${record.entry}${record.direct ? ' (direct)' : ''}`;
const recordArgs = record => record.args.map(a => typeof a === 'bigint' ? a + 'n' : (a >>> 0).toString(16));
const describe = record => `${recordName(record)}(${recordArgs(record).join(', ')}) -> ${record.result === undefined ? '(threw)' : (record.result >>> 0).toString(16)}`;
const traced = record => { if (tracePattern?.test(recordName(record))) log(`  live ${describe(record)}`); };
let bridge;
globalThis.win32Host = {
    // probe: the export names a DllImport without ExactSpelling binds to, in Windows' probing order (StubGen), or undefined.
    call(module, entry, args, probe) {
        const record = { module, entry, args, result: undefined, direct: false };
        remember(record);
        try { record.result = bridge.call(module, entry, args, probe); } finally { if (tracePattern) traced(record); }
        return record.result;
    },
    // The window-procedure entries (native/win32-direct-calls.c): a procedure to call from wasm, or a result.
    target(module, entry, args) {
        const record = { module, entry, args, result: undefined, direct: false };
        remember(record);
        const answer = bridge.target(module, entry, args);
        record.result = answer.target ? 0 : answer.result;
        record.direct = !!answer.target;
        if (tracePattern) traced(record);
        return answer;
    },
    // native/win32-graphics.c: a swap, and the wait for the next animation frame that paces it.
    swapBuffers: window => bridge.swapBuffers(window),
    nextFrame: () => bridge.nextFrame(),
    async callSuspending(module, entry, args) {
        const record = { module, entry, args, result: undefined, direct: false };
        remember(record);
        try { record.result = await bridge.callSuspending(module, entry, args); } finally { if (tracePattern) traced(record); }
        return record.result;
    },
};

try {
    // The display: from the URL, or the start-up chooser before anything loads.
    const display = await chooseDisplay(location.search, displayOptionsFromQuery(location.search));
    // The screen at its logical size (as the adapter sizes it), fitted to the window, while the runtime starts.
    desktop.style.width = (display.width ?? 1920) * 96 / (display.dpi ?? 96) + 'px';
    desktop.style.height = (display.height ?? 1080) * 96 / (display.dpi ?? 96) + 'px';
    desktop.dataset.shellStyle = display.style ?? 'windows11';
    fitScreen(stage, desktop, fitMode(location.search));
    const starting = document.createElement('div');
    starting.className = 'shell-starting';
    starting.innerHTML = '<div class="shell-spinner"></div><div>Starting…</div>';
    desktop.append(starting);
    new MutationObserver((_, observer) => {
        if (!desktop.querySelector('[data-win32-window]')) return;
        observer.disconnect(); starting.style.opacity = '0'; setTimeout(() => starting.remove(), 300);
    }).observe(desktop, { childList: true });
    t0 = performance.now();
    // ?highdpi=SystemAware (or PerMonitorV2...): the probe app calls Application.SetHighDpiMode first.
    const highDpi = new URLSearchParams(location.search).get('highdpi') ?? '';
    // ?run=0: the probe pumps once (DoEvents) instead of running Application.Run.
    const runLoop = new URLSearchParams(location.search).get('run') ?? '1';
    await dotnet.withEnvironmentVariable('WIN32WEB_HIGHDPI', highDpi).withEnvironmentVariable('WIN32WEB_RUN', runLoop).withEnvironmentVariable('WIN32WEB_CONTROL', new URLSearchParams(location.search).get('control') ?? '').withEnvironmentVariable('WIN32WEB_DEMO', new URLSearchParams(location.search).get('demo') ?? '').withEnvironmentVariable('WIN32WEB_SWEEP', new URLSearchParams(location.search).get('sweep') ?? '').withEnvironmentVariable('WIN32WEB_SPRITES', new URLSearchParams(location.search).get('sprites') ?? '').withEnvironmentVariable('WIN32WEB_SPRITEMODE', new URLSearchParams(location.search).get('spritemode') ?? '').withEnvironmentVariable('WIN32WEB_LOOP', new URLSearchParams(location.search).get('loop') ?? '').withConfig({ forwardConsole: true }).withModuleConfig({ print: log, printErr: t => log('ERR ' + t) }).create();
    log(`[startup] runtime ready after ${Math.round(performance.now() - t0)} ms`);
    const { createWin32Bridge } = await import('./win32-adapter.mjs');
    // The virtual display: the chooser's choice or the page URL (?width=1280&height=720&dpi=120&style=classic).
    bridge = createWin32Bridge({ log, desktop, display, shell: {
        onConsole: () => toggleConsole(),
        // Back to the chooser: reload with it forced on, keeping the page's other options.
        onDisplaySettings: () => {
            const query = new URLSearchParams(location.search);
            for (const name of ['width', 'height', 'dpi', 'style', 'taskbar']) query.delete(name);
            query.set('chooser', '1');
            location.search = query.toString();
        },
    } });
    log(`[display] ${desktop.dataset.win32Display}`);
    const code = await dotnet.run();
    log(`== exit ${code}`);
} catch (err) { log('== threw: ' + (err?.stack ?? err)); }
log(`host calls: ${callCount}`);
for (let i = Math.max(0, callCount - recent.length); i < callCount; i++) log(`  ${describe(recent[i % recent.length])}`);
// ?trace=<regex>: every host call whose name matches, in order (e.g. trace=comctl|uxtheme).
if (tracePattern) for (const c of all.filter(c => tracePattern.test(recordName(c)))) log(`  trace ${describe(c)}`);
if (bridge) log('missing: ' + [...bridge.missing.keys()].join(', '));
window.__probeDone = true;
