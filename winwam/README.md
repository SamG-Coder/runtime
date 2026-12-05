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

## Host options: the virtual display

`createWin32Bridge({ log, desktop, display })` (the probe's `wwwroot/win32-adapter.mjs`) takes the
display the app runs on. The probe page reads it from its URL:
`index.html?width=2560&height=1440&dpi=144&style=windows11`.

| option | default | meaning |
| --- | --- | --- |
| `width`, `height` | 1920, 1080 | the screen in device pixels (320-16384) |
| `dpi` | 96 | the display DPI; one of 72, 96, 120, 144, 168, 192, 240, 288 (the DPIs with recorded Windows metrics) |
| `style` | `windows11` | `windows11`: visual styles on; `classic`: visual styles off (IsAppThemed FALSE) |

How the app sees it (`wwwroot/win32-display.mjs`, `win32-host-extras.mjs`):
- A **DPI-aware** app (it called SetProcessDpiAwarenessContext, e.g. `Application.SetHighDpiMode`)
  sees the display: GetDeviceCaps LOGPIXELSX/HORZRES, SM_CXSCREEN, GetDpiForSystem, the recorded
  GetSystemMetricsForDpi table for every other metric, NONCLIENTMETRICS recorded at that DPI, and
  themes opened at that DPI.
- A **DPI-unaware** app sees what Windows' DPI virtualization gives it: a 96-DPI screen of
  width * 96 / dpi pixels (it must be whole; Windows' rounding of a fractional size is not recorded).
- The page shows the screen at its logical size, width * 96 / dpi CSS pixels; an aware app's windows
  are drawn at dpi / 96 device pixels per CSS pixel, an unaware app's at one (the browser stretches it).

Not recorded yet, so diagnosed: SM_CXMAXTRACK/SM_CYMAXTRACK for an aware app at a DPI other than 96
(GetSystemMetricsForDpi does not rescale them; it needs a recording on a display at that DPI).

The probe also takes `?highdpi=SystemAware` (the app calls Application.SetHighDpiMode first) and
`?trace=<regex>` (prints every matching host call).

## Visual styles (2026-12-05)

`style=windows11` now really paints with visual styles (the rounded, accent-bordered default button);
`style=classic` paints the classic 3D controls. What it took, all general:
- `CreateActCtxW` with an `lpSource` path reads the manifest from the runtime's own filesystem, where
  .NET 12 WinForms writes it with System.IO (`win32-host/src/activation-context.mjs`; the probe's
  `native/win32runtime.c` publishes `readFile`). Before, the call failed, so EnableVisualStyles was
  silently off and every control drew classic.
- `Microsoft.Win32.SystemEvents` (this fork, `src/libraries/Microsoft.Win32.SystemEvents`): on a runtime
  that cannot start threads it creates its notification window on the calling (UI) thread, whose
  message loop pumps it, instead of failing in Thread.Start. VisualStyleRenderer's static constructor
  subscribes to it, so without this every themed paint threw (WinForms' red X).
- Single-threaded CoreLib (`Thread.CoreCLR.SingleThreading.cs`): the main thread's apartment is what
  the entry point declares ([STAThread] -> STA), not Unknown.

Also: the browser-drawn frame's undrawn resize margin is transparent on the page (it was black), with a
CSS drop shadow standing in for DWM's, and the page's close button is an invisible target over the
frame's own close box.

See it: publish the probe, then `node winwam/serve.mjs <publish>/wwwroot 5280` and open
`http://localhost:5280/index.html?width=1280&height=720&style=windows11`.
