// Win32Web: window hooks (SetWindowsHookExW). Krypton installs a thread WH_SHELL hook to follow its windows'
// activation for its shadows.
//
// Documented Windows behaviour (not recorded here):
//   - SetWindowsHookExW(idHook, lpfn, hmod, dwThreadId) returns an HHOOK; a NULL lpfn fails with
//     ERROR_INVALID_FILTER_PROC (1427). Hooks of one type run newest first; CallNextHookEx calls the next one
//     and returns its result, or 0 after the last. UnhookWindowsHookEx removes a hook (ERROR_INVALID_HOOK_HANDLE,
//     1404, for an unknown one).
//   - WH_SHELL (10), for this thread: ShellProc(nCode, wParam, lParam) is called with HSHELL_WINDOWCREATED (1)
//     when a top-level, unowned window is created and exists (this host: when it is first shown, as the shell
//     sees it), HSHELL_WINDOWDESTROYED (2) while such a window still exists before it is destroyed, and
//     HSHELL_WINDOWACTIVATED (4) when activation moves to a top-level, unowned window; wParam is the window,
//     lParam 0 (HSHELL_WINDOWACTIVATED: TRUE if the window is full-screen, never here).
// Other hook types, and hooks for another thread, are named errors.

const shellHook = 10, created = 1, destroyed = 2, activated = 4;
const invalidFilterProc = 1427, invalidHookHandle = 1404;

// invoke(proc, code, wParam, lParam): calls a guest HOOKPROC (a function-table index) and returns its LRESULT.
export function createWindowHooks(windows, { invoke, currentThreadId = 2 }) {
    const hooks = new Map();   // HHOOK -> { id, proc }
    let next = 1;
    const chain = id => [...hooks.entries()].filter(([, hook]) => hook.id === id).map(([handle]) => handle).reverse();
    const unowned = hwnd => (windows.getWindowAttributes(hwnd)?.owner >>> 0) === 0;
    const announced = new Set();

    function callChain(id, code, wParam, lParam) {
        const first = chain(id)[0];
        return first === undefined ? 0 : invoke(hooks.get(first).proc, code, wParam, lParam);
    }

    windows.onTopLevelChange((hwnd, kind) => {
        if (chain(shellHook).length === 0) return;
        if (kind === "show" && windows.isWindowVisible(hwnd) && unowned(hwnd) && !announced.has(hwnd)) {
            announced.add(hwnd);
            callChain(shellHook, created, hwnd, 0);
        } else if (kind === "destroying" && announced.has(hwnd)) {
            announced.delete(hwnd);
            callChain(shellHook, destroyed, hwnd, 0);
        } else if (kind === "activate" && unowned(hwnd)) {
            callChain(shellHook, activated, hwnd, 0);
        }
    });

    return {
        "user32!SetWindowsHookExW"(state, id, proc, _module, threadId) {
            if ((proc >>> 0) === 0) { state.system = invalidFilterProc; return 0; }
            if (id !== shellHook)
                throw Error("Win32Web: user32!SetWindowsHookExW for hook type " + id + " is not implemented");
            if ((threadId >>> 0) !== currentThreadId)
                throw Error("Win32Web: user32!SetWindowsHookExW for thread " + (threadId >>> 0) + " (not this one) is not implemented");
            const handle = (0x00a00000 + next++) >>> 0;
            hooks.set(handle, { id, proc: proc >>> 0 });
            return handle;
        },
        "user32!UnhookWindowsHookEx"(state, handle) {
            if (!hooks.delete(handle >>> 0)) { state.system = invalidHookHandle; return 0; }
            return 1;
        },
        "user32!CallNextHookEx"(_state, handle, code, wParam, lParam) {
            const hook = hooks.get(handle >>> 0);
            if (!hook) return 0;
            const order = chain(hook.id), at = order.indexOf(handle >>> 0);
            const following = order[at + 1];
            return following === undefined ? 0 : invoke(hooks.get(following).proc, code, wParam, lParam);
        },
    };
}
