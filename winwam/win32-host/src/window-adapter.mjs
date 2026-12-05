import { sharedWindowSurfaces } from "./window-surfaces.mjs";

// The read-only window-manager adapter lane D's presenter consumes (#329, decision 0128). Everything
// comes from the launch's window state; nothing here changes it.
//   topLevelWindows()   top-level HWNDs (WS_CHILD clear, not message-only), topmost first,
//                       shown or hidden
//   windowInfo(hwnd)    { visible, outer, client } with [l, t, r, b] rectangles in the guest's screen
//                       coordinates (device pixels of the launch's virtual display); visible is
//                       IsWindowVisible. undefined for a destroyed window.
//   windowSurface(hwnd) the top-level window's backing surface, shared with the client DCs, or
//                       undefined before anything drew to it
//   onTopLevelChange(listener(hwnd, kind)) called synchronously after a top-level create,
//                       destroy, move, size, show, hide or zorder change; returns the unsubscribe
//                       function
export function createWindowManagerAdapter(windows) {
    const surfaces = sharedWindowSurfaces(windows);
    return Object.freeze({
        topLevelWindows: () => windows.zOrder(),
        windowInfo(hwnd) {
            hwnd >>>= 0;
            if (!windows.hasWindow(hwnd)) return undefined;
            const geometry = windows.getWindowGeometry(hwnd);
            const empty = [0, 0, 0, 0];
            return { visible: windows.isWindowVisible(hwnd), outer: geometry?.outer ?? empty, client: geometry?.client ?? empty };
        },
        windowSurface: hwnd => windows.hasWindow(hwnd >>> 0) ? surfaces.windowSurface(hwnd >>> 0) : undefined,
        onTopLevelChange: listener => windows.onTopLevelChange(listener)
    });
}
