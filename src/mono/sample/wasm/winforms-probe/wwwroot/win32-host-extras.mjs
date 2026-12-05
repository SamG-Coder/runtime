// WinWAM additions to the StandardWasm Win32 hosts, for entry points .NET 12 WinForms reaches that
// the StandardWasm hosts (written against .NET 10 WinForms) do not implement yet. Each wraps the
// host's own registry entry and handles only what it adds, so everything else keeps the host's
// behaviour and diagnostics.
//
// Recorded values come from tools/Win32Recorder (Windows 11 10.0.26300, a DPI-unaware process at 96
// DPI with default settings, plus SystemParametersInfoForDpi at 72-288 DPI); its output is
// tools/Win32Recorder/recorded.json.

import { isProcessDpiAware } from "./win32-host/dpi-awareness.mjs";
import { processView } from "./win32-display.mjs";
import { metricsByDpi } from "./win32-host/system-metrics-dpi.mjs";

const SPI_GETHIGHCONTRAST = 0x42;
const SPI_GETNONCLIENTMETRICS = 0x29;

// HIGHCONTRASTW.dwFlags, recorded: 0x7e = HCF_AVAILABLE | HCF_HOTKEYACTIVE | HCF_CONFIRMHOTKEY |
// HCF_HOTKEYSOUND | HCF_INDICATOR | HCF_HOTKEYAVAILABLE, with HCF_HIGHCONTRASTON (1) clear.
const recordedHighContrastFlags = 0x7e;

// NONCLIENTMETRICSW including iPaddedBorderWidth (504 bytes; no pointers, so wasm32 has the same
// layout), recorded byte for byte per DPI (SystemParametersInfoForDpi). At 96 DPI: border 1, scroll
// bars 17, caption 36x22, small caption 22x22, menu 19x19, padded border 4, and every font Segoe UI
// lfHeight -12, weight 400, DEFAULT_CHARSET. Other DPIs do not scale linearly (border 1 up to 120 DPI,
// 2 from 144, 3 from 240), which is why they are recorded.
const recordedNonClientMetrics = new Map([
    [72, "+AEAAAEAAAANAAAADQAAABwAAAARAAAA9////wAAAAAAAAAAAAAAAJABAAAAAAABAAAAAFMAZQBnAG8AZQAgAFUASQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAARAAAAEQAAAPf///8AAAAAAAAAAAAAAACQAQAAAAAAAQAAAABTAGUAZwBvAGUAIABVAEkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADgAAAA4AAAD3////AAAAAAAAAAAAAAAAkAEAAAAAAAEAAAAAUwBlAGcAbwBlACAAVQBJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPf///8AAAAAAAAAAAAAAACQAQAAAAAAAQAAAABTAGUAZwBvAGUAIABVAEkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA9////wAAAAAAAAAAAAAAAJABAAAAAAABAAAAAFMAZQBnAG8AZQAgAFUASQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADAAAA"],
    [96, "+AEAAAEAAAARAAAAEQAAACQAAAAWAAAA9P///wAAAAAAAAAAAAAAAJABAAAAAAABAAAAAFMAZQBnAG8AZQAgAFUASQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWAAAAFgAAAPT///8AAAAAAAAAAAAAAACQAQAAAAAAAQAAAABTAGUAZwBvAGUAIABVAEkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEwAAABMAAAD0////AAAAAAAAAAAAAAAAkAEAAAAAAAEAAAAAUwBlAGcAbwBlACAAVQBJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPT///8AAAAAAAAAAAAAAACQAQAAAAAAAQAAAABTAGUAZwBvAGUAIABVAEkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA9P///wAAAAAAAAAAAAAAAJABAAAAAAABAAAAAFMAZQBnAG8AZQAgAFUASQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAA"],
    [120, "+AEAAAEAAAAVAAAAFQAAAC4AAAAcAAAA8f///wAAAAAAAAAAAAAAAJABAAAAAAABAAAAAFMAZQBnAG8AZQAgAFUASQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAcAAAAHAAAAPH///8AAAAAAAAAAAAAAACQAQAAAAAAAQAAAABTAGUAZwBvAGUAIABVAEkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGAAAABgAAADx////AAAAAAAAAAAAAAAAkAEAAAAAAAEAAAAAUwBlAGcAbwBlACAAVQBJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPH///8AAAAAAAAAAAAAAACQAQAAAAAAAQAAAABTAGUAZwBvAGUAIABVAEkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA8f///wAAAAAAAAAAAAAAAJABAAAAAAABAAAAAFMAZQBnAG8AZQAgAFUASQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFAAAA"],
    [144, "+AEAAAIAAAAaAAAAGgAAADYAAAAhAAAA7v///wAAAAAAAAAAAAAAAJABAAAAAAABAAAAAFMAZQBnAG8AZQAgAFUASQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAhAAAAIQAAAO7///8AAAAAAAAAAAAAAACQAQAAAAAAAQAAAABTAGUAZwBvAGUAIABVAEkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHQAAAB0AAADu////AAAAAAAAAAAAAAAAkAEAAAAAAAEAAAAAUwBlAGcAbwBlACAAVQBJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAO7///8AAAAAAAAAAAAAAACQAQAAAAAAAQAAAABTAGUAZwBvAGUAIABVAEkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA7v///wAAAAAAAAAAAAAAAJABAAAAAAABAAAAAFMAZQBnAG8AZQAgAFUASQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGAAAA"],
    [168, "+AEAAAIAAAAeAAAAHgAAAEAAAAAnAAAA6////wAAAAAAAAAAAAAAAJABAAAAAAABAAAAAFMAZQBnAG8AZQAgAFUASQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAnAAAAJwAAAOv///8AAAAAAAAAAAAAAACQAQAAAAAAAQAAAABTAGUAZwBvAGUAIABVAEkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIQAAACEAAADr////AAAAAAAAAAAAAAAAkAEAAAAAAAEAAAAAUwBlAGcAbwBlACAAVQBJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOv///8AAAAAAAAAAAAAAACQAQAAAAAAAQAAAABTAGUAZwBvAGUAIABVAEkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA6////wAAAAAAAAAAAAAAAJABAAAAAAABAAAAAFMAZQBnAG8AZQAgAFUASQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHAAAA"],
    [192, "+AEAAAIAAAAiAAAAIgAAAEgAAAAsAAAA6P///wAAAAAAAAAAAAAAAJABAAAAAAABAAAAAFMAZQBnAG8AZQAgAFUASQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAsAAAALAAAAOj///8AAAAAAAAAAAAAAACQAQAAAAAAAQAAAABTAGUAZwBvAGUAIABVAEkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJgAAACYAAADo////AAAAAAAAAAAAAAAAkAEAAAAAAAEAAAAAUwBlAGcAbwBlACAAVQBJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOj///8AAAAAAAAAAAAAAACQAQAAAAAAAQAAAABTAGUAZwBvAGUAIABVAEkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA6P///wAAAAAAAAAAAAAAAJABAAAAAAABAAAAAFMAZQBnAG8AZQAgAFUASQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAA"],
    [240, "+AEAAAMAAAArAAAAKwAAAFsAAAA3AAAA4v///wAAAAAAAAAAAAAAAJABAAAAAAABAAAAAFMAZQBnAG8AZQAgAFUASQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA3AAAANwAAAOL///8AAAAAAAAAAAAAAACQAQAAAAAAAQAAAABTAGUAZwBvAGUAIABVAEkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMAAAADAAAADi////AAAAAAAAAAAAAAAAkAEAAAAAAAEAAAAAUwBlAGcAbwBlACAAVQBJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOL///8AAAAAAAAAAAAAAACQAQAAAAAAAQAAAABTAGUAZwBvAGUAIABVAEkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA4v///wAAAAAAAAAAAAAAAJABAAAAAAABAAAAAFMAZQBnAG8AZQAgAFUASQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAKAAAA"],
    [288, "+AEAAAMAAAAzAAAAMwAAAG0AAABCAAAA3P///wAAAAAAAAAAAAAAAJABAAAAAAABAAAAAFMAZQBnAG8AZQAgAFUASQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABCAAAAQgAAANz///8AAAAAAAAAAAAAAACQAQAAAAAAAQAAAABTAGUAZwBvAGUAIABVAEkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOQAAADkAAADc////AAAAAAAAAAAAAAAAkAEAAAAAAAEAAAAAUwBlAGcAbwBlACAAVQBJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAANz///8AAAAAAAAAAAAAAACQAQAAAAAAAQAAAABTAGUAZwBvAGUAIABVAEkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA3P///wAAAAAAAAAAAAAAAJABAAAAAAABAAAAAFMAZQBnAG8AZQAgAFUASQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMAAAA"],
].map(([dpi, base64]) => [dpi, Uint8Array.from(atob(base64), c => c.charCodeAt(0))]));

// SystemParametersInfoW actions .NET 12 WinForms queries that return one 32-bit value through pvParam.
// Recorded (they match the Windows 11 defaults).
const singleValueParameters = new Map([
    [0x1042, 1], // SPI_GETCLIENTAREAANIMATION: animation effects on
    [0x100a, 0], // SPI_GETKEYBOARDCUES: access-key underlines hidden until Alt
    [0x2006, 1], // SPI_GETCARETWIDTH: 1 pixel
    [0x200e, 1], // SPI_GETFOCUSBORDERWIDTH: 1 pixel
    [0x2010, 1], // SPI_GETFOCUSBORDERHEIGHT: 1 pixel
]);

// display: win32-display.mjs's resolved display. windows: the window state, whose process DPI
// awareness (SetProcessDpiAwarenessContext) decides which DPI the app's metrics are for.
export function applyHostExtras(registry, memory, { display, windows }) {
    if (!display) throw Error("WinWAM: applyHostExtras needs the display (win32-display.mjs)");
    // What the process sees: the display once it is DPI aware, a virtualized 96-DPI screen before.
    const view = processView(display, () => isProcessDpiAware(windows));
    const metricsDpi = view.dpi, screenSize = view.screenSize;
    // SM_CXMAXTRACK / SM_CYMAXTRACK (59/60): the virtual screen plus a fixed margin. Recorded at 96
    // DPI on a 2560x1440 screen: 2580x1460, so the margin is 20 on each axis (with SM_CXSIZEFRAME 4 and
    // SM_CXPADDEDBORDER 4; the margin is not 2 x (frame + padded), which would be 16). Not recorded at
    // other DPIs.
    const maxTrack = axis => {
        if (metricsDpi() !== 96) throw Error(`WinWAM: SM_C${axis ? "Y" : "X"}MAXTRACK is recorded at 96 DPI only, not ${metricsDpi()}`);
        return screenSize(axis) + 20;
    };
    const screenMetrics = new Map([
        [0, () => screenSize(0)], [1, () => screenSize(1)],     // SM_CXSCREEN, SM_CYSCREEN
        [76, () => 0], [77, () => 0],                           // SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN
        [78, () => screenSize(0)], [79, () => screenSize(1)],   // SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN
        [80, () => 1],                                          // SM_CMONITORS
        [59, () => maxTrack(0)], [60, () => maxTrack(1)],
    ]);
    // Every other metric: the host's 96-DPI answer, or for a DPI-aware process on a display at another
    // DPI, the recorded GetSystemMetricsForDpi table at that DPI (what Windows answers such a process).
    const getSystemMetrics = registry["user32!GetSystemMetrics"];
    registry["user32!GetSystemMetrics"] = (state, index) => {
        index |= 0;
        if (screenMetrics.has(index)) return screenMetrics.get(index)();
        const dpi = metricsDpi();
        if (dpi === 96) return getSystemMetrics(state, index);
        const table = metricsByDpi[dpi];
        if (!table || !Object.hasOwn(table, index))
            throw Error(`WinWAM: user32!GetSystemMetrics(${index}) has no recorded value at ${dpi} DPI`);
        return table[index];
    };

    // DefWindowProc's window icons (WM_SETICON 0x80 / WM_GETICON 0x7f), for every window: three slots
    // (ICON_SMALL 0, ICON_BIG 1, and ICON_SMALL2 2, which only WM_GETICON accepts). WM_SETICON stores
    // the HICON and returns the slot's previous one; WM_GETICON returns the slot. Windows also answers
    // ICON_SMALL2 with a small icon derived from the big one; that derivation is not modelled, so it is
    // diagnosed. Limitation: StandardWasm's browser-drawn frame does not draw the caption icon yet.
    const iconSlots = new Map(); // hwnd -> [small, big]
    const defWindowProc = registry["user32!DefWindowProcW"];
    registry["user32!DefWindowProcW"] = (state, hwnd, message, wParam, lParam) => {
        const msg = message >>> 0;
        if (msg === 0x80 || msg === 0x7f) {
            const slot = wParam >>> 0;
            const icons = iconSlots.get(hwnd >>> 0) ?? [0, 0];
            if (msg === 0x80 && slot <= 1) {
                const previous = icons[slot];
                icons[slot] = lParam >>> 0;
                iconSlots.set(hwnd >>> 0, icons);
                return previous;
            }
            if (msg === 0x7f && slot <= 1) return icons[slot];
            if (msg === 0x7f && slot === 2 && (icons[0] !== 0 || icons[1] === 0)) return icons[0];
            throw Error(`WinWAM: DefWindowProcW(${msg === 0x80 ? "WM_SETICON" : "WM_GETICON"}, ${slot}) is not implemented`);
        }
        if (msg === 0x82) iconSlots.delete(hwnd >>> 0); // WM_NCDESTROY: the window's icon slots go with it
        return defWindowProc(state, hwnd, message, wParam, lParam);
    };

    const systemParametersInfo = registry["user32!SystemParametersInfoW"];
    registry["user32!SystemParametersInfoW"] = (state, action, parameter, pointer, update) => {
        if ((action >>> 0) === SPI_GETHIGHCONTRAST) {
            // HIGHCONTRASTW { UINT cbSize; DWORD dwFlags; LPWSTR lpszDefaultScheme; } (12 bytes on wasm32).
            // Recorded flags (high contrast off) and no default scheme. WinForms reads only
            // HCF_HIGHCONTRASTON (SystemInformation.HighContrast).
            const at = pointer >>> 0;
            const view = new DataView(memory.buffer);
            if (at === 0 || at + 12 > view.byteLength || view.getUint32(at, true) < 12) {
                state.system = 87; // ERROR_INVALID_PARAMETER
                return 0;
            }
            view.setUint32(at + 4, recordedHighContrastFlags, true);
            view.setUint32(at + 8, 0, true);
            return 1;
        }
        if ((action >>> 0) === SPI_GETNONCLIENTMETRICS && (update >>> 0) === 0) {
            // Windows checks cbSize: the current size (504) or the pre-Vista one without
            // iPaddedBorderWidth (500); anything else fails with ERROR_INVALID_PARAMETER.
            const at = pointer >>> 0;
            const view = new DataView(memory.buffer);
            const size = at === 0 || at + 4 > view.byteLength ? 0 : view.getUint32(at, true);
            if ((size !== 504 && size !== 500) || at + size > view.byteLength) { state.system = 87; return 0; }
            new Uint8Array(memory.buffer, at + 4, size - 4).set(recordedNonClientMetrics.get(metricsDpi()).subarray(4, size));
            return 1;
        }
        if (singleValueParameters.has(action >>> 0) && (update >>> 0) === 0) {
            const at = pointer >>> 0;
            const view = new DataView(memory.buffer);
            if (at === 0 || at + 4 > view.byteLength) { state.system = 87; return 0; }
            view.setUint32(at, singleValueParameters.get(action >>> 0), true);
            return 1;
        }
        return systemParametersInfo(state, action, parameter, pointer, update);
    };

    // WinRT strings (HSTRING): opaque handles to immutable UTF-16 strings. WinWAM keeps them in a handle
    // table; no WinForms path reads their raw buffer through this host.
    const strings = new Map();
    let nextString = 0x48000000;
    const E_INVALIDARG = 0x80070057 | 0;
    registry["api-ms-win-core-winrt-string-l1-1-0!WindowsCreateString"] = (_state, source, length, result) => {
        const out = result >>> 0, src = source >>> 0, units = length >>> 0;
        const view = new DataView(memory.buffer);
        if (out === 0 || out + 4 > view.byteLength || (units !== 0 && src === 0)) return E_INVALIDARG;
        if (units === 0) { view.setUint32(out, 0, true); return 0; } // the empty string is the null HSTRING
        if (src + units * 2 > view.byteLength) return E_INVALIDARG;
        const text = String.fromCharCode(...new Uint16Array(memory.buffer, src, units));
        const handle = nextString++;
        strings.set(handle, text);
        view.setUint32(out, handle, true);
        return 0;
    };
    registry["api-ms-win-core-winrt-string-l1-1-0!WindowsDeleteString"] = (_state, handle) => {
        strings.delete(handle >>> 0);
        return 0;
    };

    // WinRT activation. WinWAM has no WinRT runtime, so every class answers as an unregistered one
    // does on Windows (REGDB_E_CLASSNOTREG, null instance). Callers take their documented fallback:
    // .NET 12 WinForms asks for Windows.UI.ViewManagement.UISettings (system colour mode) and falls back
    // to the classic light colours. TO RECORD: compare the resulting colour mode with the reference run.
    const REGDB_E_CLASSNOTREG = 0x80040154 | 0;
    registry["api-ms-win-core-winrt-l1-1-0!RoActivateInstance"] = (_state, classId, instance) => {
        const out = instance >>> 0;
        const view = new DataView(memory.buffer);
        if (out === 0 || out + 4 > view.byteLength) return E_INVALIDARG;
        view.setUint32(out, 0, true);
        return REGDB_E_CLASSNOTREG;
    };
}
