# WinWAM (in this .NET 12 runtime fork)

WinWAM runs unchanged .NET WinForms applications in the browser on this fork's CoreCLR browser-wasm
runtime, with the Win32 surface (user32, gdi32, GDI+, uxtheme, kernel32...) provided by JavaScript hosts.
The probe app is `src/mono/sample/wasm/winforms-probe`; the plan and results are in D:\WinWAM\README.md.

## win32-host/

The Win32 hosts, as JavaScript modules in `win32-host/src/`. The probe publishes them as
`wwwroot/win32-host/` (WinForms.Probe.csproj) and binds them to the generated P/Invoke stubs through
`wwwroot/win32-adapter.mjs`.

Origin: copied on 2026-12-05 from StandardWasm (SamG-Coder/StandardWasm, commit 89829198 on top of
the WinForms milestone branch, 513e4db4): `demos/stage-74-executable-entry/` plus `scripts/native-imports.mjs`
and `demos/stage-73-executable-intake/loader/pe.mjs`. Only the import closure of what WinWAM loads was
copied (92 files: modules and the recorded Windows data they import). The two cross-folder imports
were rewritten to `./native-imports.mjs` and `./pe.mjs`. StandardWasm itself is unchanged; from here on
these hosts are maintained here.

## Goals

- **Fast**: startup to a painted window, and painting and input at interactive rates. Measure, don't assume.
- **Every control looks right**: the standard WinForms controls render as on Windows 11 (visual styles),
  checked against recorded Windows references, not approximated silently.
- **A proper host window**: the embedding page chooses the virtual screen resolution, DPI and style
  (Windows 11 visual styles or classic) when it creates the host, instead of these being fixed or taken
  from the browser.
