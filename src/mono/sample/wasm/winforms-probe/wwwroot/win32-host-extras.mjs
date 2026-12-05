// WinWAM additions to the StandardWasm Win32 hosts, for entry points .NET 12 WinForms reaches that
// the StandardWasm hosts (written against .NET 10 WinForms) do not implement yet. Each wraps the
// host's own registry entry and handles only what it adds, so everything else keeps the host's
// behaviour and diagnostics.
//
// Recorded values come from tools/Win32Recorder (Windows 11 10.0.26300, a DPI-unaware
// process at 96 DPI, default settings); its output is tools/Win32Recorder/recorded.json.

const SPI_GETHIGHCONTRAST = 0x42;
const SPI_GETNONCLIENTMETRICS = 0x29;

// HIGHCONTRASTW.dwFlags, recorded: 0x7e = HCF_AVAILABLE | HCF_HOTKEYACTIVE | HCF_CONFIRMHOTKEY |
// HCF_HOTKEYSOUND | HCF_INDICATOR | HCF_HOTKEYAVAILABLE, with HCF_HIGHCONTRASTON (1) clear.
const recordedHighContrastFlags = 0x7e;

// NONCLIENTMETRICSW including iPaddedBorderWidth (504 bytes; no pointers, so wasm32 has the same
// layout), recorded byte for byte: border 1, scroll bars 17, caption 36x22, small caption 22x22,
// menu 19x19, padded border 4, and every font Segoe UI lfHeight -12, weight 400, DEFAULT_CHARSET.
const recordedNonClientMetrics = Uint8Array.from(atob(
    "+AEAAAEAAAARAAAAEQAAACQAAAAWAAAA9P///wAAAAAAAAAAAAAAAJABAAAAAAABAAAAAFMAZQBnAG8AZQAgAFUASQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWAAAAFgAAAPT///8AAAAAAAAAAAAAAACQAQAAAAAAAQAAAABTAGUAZwBvAGUAIABVAEkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEwAAABMAAAD0////AAAAAAAAAAAAAAAAkAEAAAAAAAEAAAAAUwBlAGcAbwBlACAAVQBJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPT///8AAAAAAAAAAAAAAACQAQAAAAAAAQAAAABTAGUAZwBvAGUAIABVAEkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA9P///wAAAAAAAAAAAAAAAJABAAAAAAABAAAAAFMAZQBnAG8AZQAgAFUASQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAA"), c => c.charCodeAt(0));

// SystemParametersInfoW actions .NET 12 WinForms queries that return one 32-bit value through pvParam.
// Recorded (they match the Windows 11 defaults).
const singleValueParameters = new Map([
    [0x1042, 1], // SPI_GETCLIENTAREAANIMATION: animation effects on
    [0x100a, 0], // SPI_GETKEYBOARDCUES: access-key underlines hidden until Alt
    [0x2006, 1], // SPI_GETCARETWIDTH: 1 pixel
    [0x200e, 1], // SPI_GETFOCUSBORDERWIDTH: 1 pixel
    [0x2010, 1], // SPI_GETFOCUSBORDERHEIGHT: 1 pixel
]);

export function applyHostExtras(registry, memory, { addSystemMetrics, systemMetric }) {
    // SM_CXMAXTRACK / SM_CYMAXTRACK (59/60): the virtual screen plus a fixed margin. Recorded at 96
    // DPI on a 2560x1440 screen: 2580x1460, so the margin is 20 on each axis (with SM_CXSIZEFRAME 4 and
    // SM_CXPADDEDBORDER 4; the margin is not 2 x (frame + padded), which would be 16). The host has one
    // monitor, so the virtual screen is the primary screen (SM_CXSCREEN/SM_CYSCREEN).
    const recordedMaxTrackMargin = 20;
    const getSystemMetrics = registry["user32!GetSystemMetrics"];
    const metric = (state, index) => registry["user32!GetSystemMetrics"](state, index);
    // WinWAM's screen is the browser's screen. The StandardWasm hosts treat CSS pixels at 96 DPI as the
    // display's logical pixels (browserDisplayCapabilities), so SM_CXSCREEN/SM_CYSCREEN are
    // screen.width/height in CSS pixels. (StandardWasm's hosts define no screen size; .NET 10 WinForms
    // never asked for one during startup.)
    const screenSize = axis => {
        const value = axis === 0 ? globalThis.screen?.width : globalThis.screen?.height;
        if (!Number.isInteger(value) || value <= 0) throw Error("WinWAM: the browser reports no screen size");
        return value;
    };
    const derived = new Map([
        [0, () => screenSize(0)],  // SM_CXSCREEN
        [1, () => screenSize(1)],  // SM_CYSCREEN
        [59, state => metric(state, 0) + recordedMaxTrackMargin],
        [60, state => metric(state, 1) + recordedMaxTrackMargin],
    ]);
    registry["user32!GetSystemMetrics"] = (state, index) =>
        derived.has(index | 0) ? derived.get(index | 0)(state) : getSystemMetrics(state, index);
    void addSystemMetrics; void systemMetric;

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
            new Uint8Array(memory.buffer, at + 4, size - 4).set(recordedNonClientMetrics.subarray(4, size));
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
