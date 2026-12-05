// Win32Web: ScrollWindowEx and ScrollWindow, as WinForms' AutoScroll (ScrollableControl.SetDisplayRectLocation) calls it:
// SW_SCROLLCHILDREN | SW_INVALIDATE | SW_ERASE.
//
// Documented behaviour (Microsoft's ScrollWindowEx reference; TO RECORD against Windows):
//   - The client area (or prcScroll, clipped to prcClip) scrolls by (dx, dy). SW_SCROLLCHILDREN moves every child
//     window that intersects prcScroll (all children when prcScroll is NULL) by (dx, dy), as SetWindowPos would.
//   - SW_INVALIDATE invalidates the area the scroll uncovers, and SW_ERASE erases it (WM_ERASEBKGND) when painted.
//   - hrgnUpdate (if not NULL) receives the uncovered region, prcUpdate (if not NULL) its bounding rectangle.
//   - The result is the region type: NULLREGION (1), SIMPLEREGION (2) or COMPLEXREGION (3); ERROR (0) on failure.
// Win32Web: the host does not move the scrolled pixels. With SW_INVALIDATE it repaints the whole scrolled area (the
// window's client and all its children, erased), a superset of the uncovered area that gives the same picture, and
// reports that area as the update (decision 0134's precedent for SetWindowPos). Without SW_INVALIDATE the app would
// rely on the moved pixels, and SW_SMOOTHSCROLL animates: both are named errors.

const SW_SCROLLCHILDREN = 0x1, SW_INVALIDATE = 0x2, SW_ERASE = 0x4;
const SWP_NOSIZE = 0x1, SWP_NOZORDER = 0x4, SWP_NOREDRAW = 0x8, SWP_NOACTIVATE = 0x10;
const NULLREGION = 1, SIMPLEREGION = 2, invalidWindowHandle = 1400;

// setWindowPos: the launch's user32!SetWindowPos (state, hwnd, after, x, y, cx, cy, flags); setRectRegion: gdi32's
// SetRectRgn (state, hrgn, left, top, right, bottom), or undefined when the launch has no GDI host.
export function createWindowScroll(windows, { setWindowPos, setRectRegion }) {
    const fail = problem => Error("Win32Web user32!ScrollWindowEx: " + problem);
    const view = state => new DataView(state.memory.buffer);
    const readRect = (state, at) => [0, 4, 8, 12].map(offset => view(state).getInt32((at >>> 0) + offset, true));
    const intersects = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

    const entries = {
        "user32!ScrollWindowEx"(state, hwnd, dx, dy, scrollRect, clipRect, updateRegion, updateRect, flags) {
            hwnd >>>= 0; dx |= 0; dy |= 0; flags >>>= 0;
            if (!hwnd || !windows.hasWindow(hwnd)) { state.system = invalidWindowHandle; return 0; }
            if (flags & ~(SW_SCROLLCHILDREN | SW_INVALIDATE | SW_ERASE))
                throw fail("flags 0x" + flags.toString(16) + " (smooth scrolling) are not implemented");
            if (!(flags & SW_INVALIDATE) && (dx || dy))
                throw fail("scrolling without SW_INVALIDATE (the app keeps the moved pixels) is not implemented");
            const geometry = windows.getWindowGeometry(hwnd);
            if (!geometry) throw fail("a window without geometry is not implemented");
            const [left, top, right, bottom] = geometry.client;
            const client = [0, 0, right - left, bottom - top];
            const scrolled = scrollRect >>> 0 ? readRect(state, scrollRect) : client;
            if (flags & SW_SCROLLCHILDREN && (dx || dy)) {
                for (const child of [...windows.childWindows(hwnd)]) {
                    const outer = windows.getWindowGeometry(child)?.outer;
                    if (!outer) continue;
                    // The child's rectangle in the parent's client coordinates.
                    const placed = [outer[0] - left, outer[1] - top, outer[2] - left, outer[3] - top];
                    if (scrollRect >>> 0 && !intersects(placed, scrolled)) continue;
                    setWindowPos(state, child, 0, placed[0] + dx, placed[1] + dy, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOREDRAW);
                    if (!windows.hasWindow(hwnd)) return 0;
                }
            }
            const nothing = !dx && !dy;
            // The whole scrolled area, clipped, is the update (a superset of the uncovered strip).
            let update = scrolled;
            if (clipRect >>> 0) {
                const clip = readRect(state, clipRect);
                update = [Math.max(update[0], clip[0]), Math.max(update[1], clip[1]), Math.min(update[2], clip[2]), Math.min(update[3], clip[3])];
            }
            const empty = nothing || update[0] >= update[2] || update[1] >= update[3];
            if (empty) update = [0, 0, 0, 0];
            if (!empty && windows.isWindowVisible(hwnd)) windows.invalidateShownWindow(hwnd);
            if (updateRect >>> 0) update.forEach((value, i) => view(state).setInt32((updateRect >>> 0) + 4 * i, value, true));
            if (updateRegion >>> 0) {
                if (!setRectRegion) throw fail("an update region needs the launch's GDI host");
                setRectRegion(state, updateRegion, ...update);
            }
            return empty ? NULLREGION : SIMPLEREGION;
        },
        // ScrollWindow(hwnd, dx, dy, lpRect, lpClipRect): ScrollWindowEx with SW_INVALIDATE | SW_ERASE, and
        // SW_SCROLLCHILDREN when lpRect is NULL (documented: with a rectangle, children do not move; Wine's user32).
        // The result is BOOL.
        "user32!ScrollWindow"(state, hwnd, dx, dy, scrollRect, clipRect) {
            const result = entries["user32!ScrollWindowEx"](state, hwnd, dx, dy, scrollRect, clipRect, 0, 0,
                SW_INVALIDATE | SW_ERASE | ((scrollRect >>> 0) ? 0 : SW_SCROLLCHILDREN));
            return result ? 1 : 0;
        },
    };
    return entries;
}
