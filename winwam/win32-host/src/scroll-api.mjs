// WinWAM: the user32 scroll bar functions. For SB_CTL (2) the window is a ScrollBar control and each call
// is its SBM_* message, as Windows routes them. A window's own scroll bars (SB_HORZ 0, SB_VERT 1, SB_BOTH 3)
// are not implemented yet, so those are diagnosed.

const SB_CTL = 2;
const SBM_SETPOS = 0xe0, SBM_GETPOS = 0xe1, SBM_SETRANGE = 0xe2, SBM_SETRANGEREDRAW = 0xe6, SBM_GETRANGE = 0xe3,
    SBM_ENABLE_ARROWS = 0xe4, SBM_SETSCROLLINFO = 0xe9, SBM_GETSCROLLINFO = 0xea;
const invalidWindow = 1400;

export function createScrollApi(windows) {
    const send = (hwnd, message, wparam, lparam) => windows.dispatchWindowMessage(hwnd, message, wparam | 0, lparam | 0) | 0;
    function control(state, entry, hwnd, bar) {
        if (!windows.hasWindow(hwnd >>> 0)) { state.system = invalidWindow; return false; }
        if ((bar | 0) !== SB_CTL) throw Error(`WinWAM: user32!${entry} for a window's own scroll bar (bar ${bar | 0}) is not implemented`);
        return true;
    }
    return {
        "user32!SetScrollInfo": (state, hwnd, bar, info, redraw) => control(state, "SetScrollInfo", hwnd, bar) ? send(hwnd, SBM_SETSCROLLINFO, redraw, info) : 0,
        "user32!GetScrollInfo": (state, hwnd, bar, info) => control(state, "GetScrollInfo", hwnd, bar) ? send(hwnd, SBM_GETSCROLLINFO, 0, info) : 0,
        "user32!SetScrollPos": (state, hwnd, bar, position, redraw) => control(state, "SetScrollPos", hwnd, bar) ? send(hwnd, SBM_SETPOS, position, redraw) : 0,
        "user32!GetScrollPos": (state, hwnd, bar) => control(state, "GetScrollPos", hwnd, bar) ? send(hwnd, SBM_GETPOS, 0, 0) : 0,
        "user32!SetScrollRange": (state, hwnd, bar, min, max, redraw) => {
            if (!control(state, "SetScrollRange", hwnd, bar)) return 0;
            send(hwnd, redraw ? SBM_SETRANGEREDRAW : SBM_SETRANGE, min, max);
            return 1;
        },
        "user32!GetScrollRange": (state, hwnd, bar, min, max) => control(state, "GetScrollRange", hwnd, bar) ? (send(hwnd, SBM_GETRANGE, min, max), 1) : 0,
        "user32!EnableScrollBar": (state, hwnd, bar, arrows) => control(state, "EnableScrollBar", hwnd, bar) ? send(hwnd, SBM_ENABLE_ARROWS, arrows, 0) : 0,
        "user32!ShowScrollBar": (state, hwnd, bar, show) => {
            if (!control(state, "ShowScrollBar", hwnd, bar)) return 0;
            return registryShow(hwnd, show);
        },
    };
    function registryShow(hwnd, show) {
        // SB_CTL: the control itself is shown or hidden, as ShowWindow does.
        throw Error("WinWAM: user32!ShowScrollBar(SB_CTL) is not implemented");
    }
}
