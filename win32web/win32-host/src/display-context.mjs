import { sharedWindowSurfaces } from "./window-surfaces.mjs";

export const displayContextImportNames = ["getDC", "getWindowDC", "releaseDC", "getDeviceCaps"];

const bitsPixel = 12, planes = 14, logPixelsX = 88, logPixelsY = 90;
let nextContext = 0x40000000;

export function browserDisplayCapabilities() {
    const ratio = globalThis.devicePixelRatio;
    const colorDepth = globalThis.screen?.colorDepth;
    // The guest sees a single logical display. CSS pixels have a 96-DPI
    // reference, and the browser exposes the scale and color depth separately.
    if (!Number.isFinite(ratio) || ratio <= 0 || !Number.isInteger(colorDepth) || colorDepth <= 0)
        return undefined;
    const dpi = Math.max(1, Math.round(96 * ratio));
    return { [bitsPixel]: colorDepth, [planes]: 1, [logPixelsX]: dpi, [logPixelsY]: dpi };
}

// gdi is lane D's gdi-host (decision 0116). With it, every window DC is a real GDI DC that lane D
// mints, over the surface and visible region window-surfaces.mjs resolves. Without it (a launch
// that imports no GDI entry), handles are opaque tokens for GetDeviceCaps only.
export function createDisplayContexts(windows, windowClassStyle, capabilities, gdi) {
    const contexts = new Map();
    const surfaces = gdi && sharedWindowSurfaces(windows);
    return {
        // clip is the update region in client coordinates (BeginPaint), or undefined.
        getDC(hwnd, clip) {
            hwnd >>>= 0;
            if (hwnd !== 0 && !windows.hasWindow(hwnd)) return 0;
            // CS_OWNDC and CS_CLASSDC require persistent GDI state.
            if ((windowClassStyle(hwnd) & 0x60) !== 0)
                throw Error("StandardWasm GetDC does not support private or class device contexts.");
            let handle;
            if (gdi) handle = gdi.acquireWindowDC(surfaces.clientDC(hwnd, clip)) >>> 0;
            else {
                if (nextContext > 0x7fffffff) throw new RangeError("Win32 display context handles are exhausted.");
                handle = nextContext++;
            }
            contexts.set(handle, hwnd);
            return handle;
        },
        // Stage 521: a DC over a child window's non-client area (window coordinates), released with
        // releaseDC. 0 without the GDI host.
        getWindowDC(hwnd) {
            hwnd >>>= 0;
            if (!gdi || !windows.hasWindow(hwnd)) return 0;
            const handle = gdi.acquireWindowDC(surfaces.childFrameDC(hwnd)) >>> 0;
            contexts.set(handle, hwnd);
            return handle;
        },
        // Win32Web: user32!GetWindowDC, a DC over the whole window (window-surfaces.mjs wholeWindowDC), released
        // with ReleaseDC. 0 for a window that does not exist (Windows: NULL).
        getWholeWindowDC(hwnd) {
            hwnd >>>= 0;
            if (!windows.hasWindow(hwnd)) return 0;
            if (!gdi) throw Error("StandardWasm: GetWindowDC needs the GDI host, which this launch did not create");
            const handle = gdi.acquireWindowDC(surfaces.wholeWindowDC(hwnd)) >>> 0;
            contexts.set(handle, hwnd);
            return handle;
        },
        releaseDC(hwnd, handle) {
            if (contexts.get(handle >>> 0) !== (hwnd >>> 0)) return 0;
            contexts.delete(handle >>> 0);
            // A released common DC loses its state and its handle stops working, as on Windows.
            if (gdi) gdi.releaseWindowDC(handle >>> 0);
            return 1;
        },
        windowSurface: hwnd => surfaces?.windowSurface(hwnd),
        // Stage 520: a GDI region handle over screen-coordinate rectangles, for the region
        // WM_NCPAINT carries, and its release once the message returns.
        createRegion(rects) {
            if (!gdi) throw Error("StandardWasm: WM_NCPAINT with a partial frame region needs the GDI host");
            const entry = name => gdi.registry["gdi32!" + name];
            const region = entry("CreateRectRgn")({}, 0, 0, 0, 0);
            for (const rect of rects) {
                const part = entry("CreateRectRgn")({}, ...rect);
                entry("CombineRgn")({}, region, region, part, 2); // RGN_OR
                entry("DeleteObject")({}, part);
            }
            return region;
        },
        deleteRegion(region) {
            gdi.registry["gdi32!DeleteObject"]({}, region);
        },
        getDeviceCaps(handle, selector) {
            if (!contexts.has(handle >>> 0)) return 0;
            const profile = capabilities ?? browserDisplayCapabilities();
            const value = profile?.[selector | 0];
            if (!Number.isInteger(value) || value < -0x80000000 || value > 0x7fffffff)
                throw Error(`StandardWasm GetDeviceCaps has no display capability for selector ${selector | 0}.`);
            return value;
        }
    };
}
