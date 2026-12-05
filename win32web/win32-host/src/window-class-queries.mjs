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
    function readWide(state, entry, pointer) {
        const view = new DataView(state.memory.buffer);
        let text = "";
        for (let at = pointer >>> 0; ; at += 2) {
            if (at + 2 > view.byteLength) throw Error("StandardWasm: access violation at native address " + at + " in user32!" + entry);
            const unit = view.getUint16(at, true);
            if (unit === 0) return text;
            text += String.fromCharCode(unit);
        }
    }
    function readAnsi(state, entry, pointer) {
        const bytes = new Uint8Array(state.memory.buffer);
        let text = "";
        for (let at = pointer >>> 0; ; at++) {
            if (at >= bytes.length) throw Error("StandardWasm: access violation at native address " + at + " in user32!" + entry);
            if (bytes[at] === 0) return text;
            if (bytes[at] > 0x7f) throw Error("StandardWasm user32!" + entry + ": non-ASCII code-page text is not implemented");
            text += String.fromCharCode(bytes[at]);
        }
    }
    function findWindow(state, entry, className, title, read) {
        className >>>= 0; title >>>= 0;
        if (className !== 0 && className < 0x10000) throw Error("StandardWasm user32!" + entry + " by class atom is not implemented");
        const wantedClass = className === 0 ? undefined : read(state, entry, className).toLowerCase();
        const wantedTitle = title === 0 ? undefined : read(state, entry, title).toLowerCase();
        for (const hwnd of [...windows.zOrder(), ...(windows.messageOnlyWindows?.() ?? [])]) {
            if (!windows.hasWindow(hwnd)) continue;
            if (wantedClass !== undefined) {
                const record = windows.getWindowClass(hwnd);
                if (!record || (classes().className(record) ?? "").toLowerCase() !== wantedClass) continue;
            }
            if (wantedTitle !== undefined && (windows.getWindowTitle(hwnd) ?? "").toLowerCase() !== wantedTitle) continue;
            return hwnd;
        }
        return 0;
    }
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
        // Win32Web: FindWindowW and FindWindowA. Recorded on Windows 11 (private desktop): the class name and the title
        // each match case-insensitively and in full (NULL matches any; "" only an empty title); hidden top-level and
        // message-only windows are found, child windows are not; the search runs from the top of the z-order; a miss
        // returns NULL and sets no error. A class atom and non-ASCII ANSI text are named errors.
        "user32!FindWindowW"(state, className, title) {
            return findWindow(state, "FindWindowW", className, title, readWide);
        },
        "user32!FindWindowA"(state, className, title) {
            return findWindow(state, "FindWindowA", className, title, readAnsi);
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
