// Decision 0142 (Stage 416), lane E of #329: SHLWAPI SHAutoComplete, which WinForms calls on a TextBox or
// ComboBox edit when its AutoCompleteSource is a shell source.
//
// Windows attaches the shell's autocompletion to the edit and returns S_OK, even for a window that no
// longer exists. A null window is E_INVALIDARG (Stage 416 records both). The URL sources (history and
// most-recently-used, SHACF_URLHISTORY and SHACF_URLMRU) are a profile's browsing lists, which a launch
// doesn't have: they are empty, as on a fresh Windows profile, so attaching them offers no suggestions.
// The file-system sources would have to list the launch's mounted files; they are diagnosed until that
// is modelled, as is SHACF_DEFAULT (0), which includes them.
const sOk = 0, eInvalidArg = 0x80070057 | 0;
const fileSystemSources = 0x1 | 0x10 | 0x20 | 0x40; // FILESYSTEM, FILESYS_ONLY, FILESYS_DIRS, VIRTUAL_NAMESPACE
const sourceBits = 0xff;

export function createShellRegistry() {
    return {
        // SHAutoComplete(HWND hwndEdit, DWORD dwFlags)
        "shlwapi!SHAutoComplete": (state, window, flags) => {
            if ((window >>> 0) === 0) return eInvalidArg;
            const sources = flags & sourceBits;
            if (sources === 0 || (sources & fileSystemSources) !== 0)
                throw new Error("StandardWasm: shlwapi SHAutoComplete with file-system sources (flags 0x" +
                    (flags >>> 0).toString(16) + ") is not modelled; the launch's files are not offered as suggestions.");
            return sOk;
        },
    };
}
