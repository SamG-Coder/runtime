import { dotnet, exit } from './_framework/dotnet.js'
const out = document.getElementById('out');
const log = t => { out.textContent += t + '\n'; };
const t0 = performance.now();
try {
    await dotnet.withConfig({ forwardConsole: true }).withModuleConfig({ print: log, printErr: t => log('ERR ' + t) }).create();
    log(`[startup] runtime ready after ${Math.round(performance.now() - t0)} ms`);
    const code = await dotnet.run();
    log(`== exit ${code}`);
} catch (err) { log('== threw: ' + (err?.stack ?? err)); }
window.__probeDone = true;
