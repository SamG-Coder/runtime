// Win32Web: comctl32 v6's progress bar, the msctls_progress32 system class (WinForms' ProgressBar).
//
// Documented behaviour (Microsoft's progress bar reference; not yet recorded against a Windows oracle,
// so marked TO RECORD):
//   - State: range [0, 100], position 0, step 10, PBST_NORMAL. PBM_SETRANGE (16-bit limits) and
//     PBM_SETRANGE32 return the previous range as MAKELONG(low, high); the position is clamped into a new
//     range. PBM_SETPOS clamps and returns the previous position; PBM_DELTAPOS adds and clamps;
//     PBM_STEPIT adds the step and, past the maximum, starts over from the minimum (both return the
//     previous position). PBM_GETRANGE returns the low (wParam TRUE) or high limit and fills a PBRANGE;
//     PBM_SETSTEP, PBM_SETSTATE, PBM_SETBARCOLOR and PBM_SETBKCOLOR return the previous value.
//   - Paint (themed, as comctl32 v6 draws it): the PROGRESS theme's PP_BAR (PP_BARVERT under
//     PBS_VERTICAL) over the client area, then PP_FILL (PP_FILLVERT) in the state's PBFS_* across the
//     bar's content rectangle in proportion to the position: MulDiv(position - low, extent, high - low).
//     Colours set with PBM_SETBARCOLOR/PBM_SETBKCOLOR do not apply while themed.
//   - Any change invalidates the control; it paints at the next WM_PAINT.
// Not implemented, so diagnosed: PBS_MARQUEE and PBM_SETMARQUEE (an animation), and the moving
// highlight comctl32 draws over a normal fill from time to time (TO RECORD: its timing); without it the
// bar shows the fill between highlights.

const WM_CREATE = 0x0001, WM_DESTROY = 0x0002, WM_PAINT = 0x000f, WM_ERASEBKGND = 0x0014, WM_PRINTCLIENT = 0x0318, WM_NCDESTROY = 0x0082;
const PBM_SETRANGE = 0x401, PBM_SETPOS = 0x402, PBM_DELTAPOS = 0x403, PBM_SETSTEP = 0x404, PBM_STEPIT = 0x405,
    PBM_SETRANGE32 = 0x406, PBM_GETRANGE = 0x407, PBM_GETPOS = 0x408, PBM_SETBARCOLOR = 0x409, PBM_SETMARQUEE = 0x40a,
    PBM_GETSTEP = 0x40d, PBM_GETBKCOLOR = 0x40e, PBM_GETBARCOLOR = 0x40f, PBM_SETSTATE = 0x410, PBM_GETSTATE = 0x411,
    PBM_SETBKCOLOR = 0x2001; // CCM_SETBKCOLOR
const PBS_VERTICAL = 0x04, PBS_MARQUEE = 0x08;
const PP_BAR = 1, PP_BARVERT = 2, PP_FILL = 5, PP_FILLVERT = 6;
const CLR_DEFAULT = 0xff000000 | 0;

export function createProgressClass(context) {
    const { windows, call, withFrame, view, writeString, writeRect, fail, defWindowProc, paintWindow, style, clientSize, cursor } = context;
    const bars = new Map();
    const failProgress = problem => fail("msctls_progress32", problem);
    const stateOf = hwnd => {
        let bar = bars.get(hwnd >>> 0);
        if (!bar) bars.set(hwnd >>> 0, bar = { low: 0, high: 100, position: 0, step: 10, state: 1, barColor: CLR_DEFAULT, backColor: CLR_DEFAULT });
        return bar;
    };
    const pack = (low, high) => ((low & 0xffff) | ((high & 0xffff) << 16)) | 0;
    const clamp = bar => { bar.position = Math.min(Math.max(bar.position, bar.low), bar.high); };
    const changed = hwnd => { if (windows.isWindowVisible(hwnd)) windows.invalidateShownWindow(hwnd); };

    function paint(hwnd, hdc) {
        const bar = stateOf(hwnd);
        if (style(hwnd) & PBS_MARQUEE) throw failProgress("PBS_MARQUEE (the marquee animation) is not implemented");
        const vertical = (style(hwnd) & PBS_VERTICAL) !== 0;
        const [width, height] = clientSize(hwnd);
        withFrame(frame => {
            const theme = call("uxtheme!OpenThemeData", hwnd, writeString(frame + 64, "Progress"));
            if (!theme) throw failProgress("painting needs the Progress theme class (visual styles off is not implemented)");
            try {
                const client = writeRect(frame, [0, 0, width, height]);
                call("uxtheme!DrawThemeBackground", theme, hdc, vertical ? PP_BARVERT : PP_BAR, 0, client, 0);
                const content = frame + 16;
                if (call("uxtheme!GetThemeBackgroundContentRect", theme, hdc, vertical ? PP_BARVERT : PP_BAR, 0, client, content) !== 0)
                    throw failProgress("the Progress theme has no PP_BAR content rectangle");
                const [left, top, right, bottom] = [0, 4, 8, 12].map(o => view().getInt32(content + o, true));
                const span = bar.high - bar.low;
                const extent = vertical ? bottom - top : right - left;
                const filled = span <= 0 ? 0 : Math.trunc((bar.position - bar.low) * extent / span);
                if (filled > 0) {
                    const fill = vertical ? [left, bottom - filled, right, bottom] : [left, top, left + filled, bottom];
                    call("uxtheme!DrawThemeBackground", theme, hdc, vertical ? PP_FILLVERT : PP_FILL, bar.state, writeRect(frame + 32, fill), 0);
                }
            } finally {
                call("uxtheme!CloseThemeData", theme);
            }
        });
    }

    function procedure(hwnd, message, wparam, lparam) {
        const bar = stateOf(hwnd);
        switch (message) {
            case WM_CREATE: stateOf(hwnd); break;
            case WM_ERASEBKGND: return 1; // the paint covers the whole client area
            case WM_PAINT: return paintWindow(hwnd, hdc => paint(hwnd, hdc));
            case WM_PRINTCLIENT: paint(hwnd, wparam); return 0;
            case WM_NCDESTROY: bars.delete(hwnd >>> 0); break;
            case PBM_SETRANGE: case PBM_SETRANGE32: {
                const previous = pack(bar.low, bar.high);
                [bar.low, bar.high] = message === PBM_SETRANGE ? [lparam & 0xffff, (lparam >>> 16) & 0xffff] : [wparam | 0, lparam | 0];
                clamp(bar); changed(hwnd);
                return previous;
            }
            case PBM_SETPOS: { const previous = bar.position; bar.position = wparam | 0; clamp(bar); changed(hwnd); return previous; }
            case PBM_DELTAPOS: { const previous = bar.position; bar.position += wparam | 0; clamp(bar); changed(hwnd); return previous; }
            case PBM_STEPIT: {
                const previous = bar.position;
                bar.position += bar.step;
                if (bar.position > bar.high) bar.position = bar.low + (bar.position - bar.high) % Math.max(1, bar.high - bar.low);
                clamp(bar); changed(hwnd);
                return previous;
            }
            case PBM_SETSTEP: { const previous = bar.step; bar.step = wparam | 0; return previous; }
            case PBM_GETSTEP: return bar.step;
            case PBM_GETPOS: return bar.position;
            case PBM_GETRANGE: {
                if ((lparam >>> 0) !== 0) { view().setInt32(lparam >>> 0, bar.low, true); view().setInt32((lparam >>> 0) + 4, bar.high, true); }
                return wparam ? bar.low : bar.high;
            }
            case PBM_SETSTATE: {
                const previous = bar.state;
                if (![1, 2, 3].includes(wparam | 0)) return 0;
                bar.state = wparam | 0; changed(hwnd);
                return previous;
            }
            case PBM_GETSTATE: return bar.state;
            case PBM_SETBARCOLOR: { const previous = bar.barColor; bar.barColor = lparam | 0; changed(hwnd); return previous; }
            case PBM_SETBKCOLOR: { const previous = bar.backColor; bar.backColor = lparam | 0; changed(hwnd); return previous; }
            case PBM_GETBARCOLOR: return bar.barColor;
            case PBM_GETBKCOLOR: return bar.backColor;
            case PBM_SETMARQUEE:
                if (wparam) throw failProgress("PBM_SETMARQUEE (the marquee animation) is not implemented");
                return 1;
        }
        return defWindowProc(hwnd, message, wparam, lparam);
    }

    // Class fields, TO RECORD: CS_GLOBALCLASS | CS_VREDRAW | CS_HREDRAW (Wine's), one pointer of window
    // extra bytes, the arrow cursor, no background brush.
    return { name: "msctls_progress32", style: 0x4000 | 0x0001 | 0x0002, extraBytes: 4, cursor, procedure };
}
