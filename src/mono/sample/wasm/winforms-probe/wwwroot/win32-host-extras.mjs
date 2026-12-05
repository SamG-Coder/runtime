// WinWAM additions to the StandardWasm Win32 hosts, for entry points .NET 12 WinForms reaches that
// the StandardWasm hosts (written against .NET 10 WinForms) do not implement yet. Each wraps the
// host's own registry entry and handles only what it adds, so everything else keeps the host's
// behaviour and diagnostics.
//
// TO RECORD: values here are not yet compared with a Windows reference recording; each says what it
// asserts and what WinForms reads from it.

const SPI_GETHIGHCONTRAST = 0x42;

// SystemParametersInfoW actions .NET 12 WinForms queries that return one 32-bit value through pvParam.
// TO RECORD: each is a default Windows 11 value, not yet compared with a reference recording.
const singleValueParameters = new Map([
    [0x1042, 1], // SPI_GETCLIENTAREAANIMATION: animation effects on (the Windows 11 default)
    [0x100a, 0], // SPI_GETKEYBOARDCUES: access-key underlines hidden until Alt (the default)
    [0x2006, 1], // SPI_GETCARETWIDTH: 1 pixel
    [0x200e, 1], // SPI_GETFOCUSBORDERWIDTH: 1 pixel
    [0x2010, 1], // SPI_GETFOCUSBORDERHEIGHT: 1 pixel
]);

export function applyHostExtras(registry, memory, { addSystemMetrics, systemMetric }) {
    // SM_CXMAXTRACK / SM_CYMAXTRACK (59/60): Windows defines them as the virtual screen plus the
    // sizing frame and padded border on both sides. The host has one monitor, so the virtual screen is
    // the primary screen (SM_CXSCREEN/SM_CYSCREEN). Computed when asked, from the host's own metrics.
    const getSystemMetrics = registry["user32!GetSystemMetrics"];
    const metric = (state, index) => registry["user32!GetSystemMetrics"](state, index);
    const frame = (state, size, padded) => 2 * (metric(state, size) + metric(state, padded));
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
        [59, state => metric(state, 0) + frame(state, 32, 92)], // SM_CXSCREEN + 2 (SM_CXSIZEFRAME + SM_CXPADDEDBORDER)
        [60, state => metric(state, 1) + frame(state, 33, 92)], // SM_CYSCREEN + 2 (SM_CYSIZEFRAME + SM_CXPADDEDBORDER)
    ]);
    registry["user32!GetSystemMetrics"] = (state, index) =>
        derived.has(index | 0) ? derived.get(index | 0)(state) : getSystemMetrics(state, index);
    void addSystemMetrics; void systemMetric;

    const systemParametersInfo = registry["user32!SystemParametersInfoW"];
    registry["user32!SystemParametersInfoW"] = (state, action, parameter, pointer, update) => {
        if ((action >>> 0) === SPI_GETHIGHCONTRAST) {
            // HIGHCONTRASTW { UINT cbSize; DWORD dwFlags; LPWSTR lpszDefaultScheme; } (12 bytes on wasm32).
            // Asserts: high contrast is off (HCF_HIGHCONTRASTON clear) with no default scheme. WinForms
            // reads only HCF_HIGHCONTRASTON (SystemInformation.HighContrast). TO RECORD: the remaining
            // HCF_* availability bits a default Windows 11 install reports.
            const at = pointer >>> 0;
            const view = new DataView(memory.buffer);
            if (at === 0 || at + 12 > view.byteLength || view.getUint32(at, true) < 12) {
                state.system = 87; // ERROR_INVALID_PARAMETER
                return 0;
            }
            view.setUint32(at + 4, 0, true);
            view.setUint32(at + 8, 0, true);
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
