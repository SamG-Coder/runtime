// GetClassNameW and GetClassLongW for the browser host (lane D2 of #329, decision 0170), over the
// window-class state win32-host publishes on the window state (windows.classState()). Measured on
// Windows 11 x86 (Stage 497): the BUTTON and STATIC classes' names are "Button" and "Static",
// and their class fields are those registerSystemClass records.
// - GetClassNameW copies the name, truncated to capacity - 1 units, with a terminator, and returns
//   the units copied; an unknown window fails with ERROR_INVALID_WINDOW_HANDLE (1400).
// - GetClassLongW answers the fields createWindowClassState.classLong knows; any other index is a
//   named error.

const invalidWindow = 1400;

export function createWindowClassQueries(windows) {
    const classOf = (state, hwnd) => {
        const record = windows.hasWindow(hwnd) ? windows.getWindowClass(hwnd) : undefined;
        if (!record) state.system = invalidWindow;
        return record;
    };
    const classes = () => {
        const state = windows.classState?.();
        if (!state) throw Error("StandardWasm user32: class queries need the launch's window-class state (win32-host)");
        return state;
    };
    return {
        "user32!GetClassNameW"(state, hwnd, buffer, capacity) {
            const record = classOf(state, hwnd);
            if (!record) return 0;
            const name = classes().className(record) ?? "";
            if ((capacity | 0) <= 0) return 0;
            const count = Math.min(name.length, (capacity | 0) - 1);
            const view = new DataView(state.memory.buffer);
            const at = buffer >>> 0;
            if (at === 0 || at + 2 * (count + 1) > view.byteLength)
                throw Error("StandardWasm: access violation at native address " + at + " in user32!GetClassNameW");
            for (let i = 0; i < count; i++) view.setUint16(at + 2 * i, name.charCodeAt(i), true);
            view.setUint16(at + 2 * count, 0, true);
            return count;
        },
        "user32!GetClassLongW"(state, hwnd, index) {
            const record = classOf(state, hwnd);
            if (!record) return 0;
            const value = classes().classLong(record, index);
            if (value === undefined) throw Error("StandardWasm user32!GetClassLongW: index " + index + " is not implemented");
            return value;
        }
    };
}
