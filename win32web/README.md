# Win32Web (in this .NET 12 runtime fork)

Win32Web runs unchanged .NET WinForms applications in the browser on this fork's CoreCLR browser-wasm
runtime, with the Win32 surface (user32, gdi32, GDI+, uxtheme, kernel32...) provided by JavaScript hosts.
The probe app is `src/mono/sample/wasm/winforms-probe`; the plan and results are in D:\WinWAM\README.md.

**Live demo: <https://samg-coder.github.io/runtime/>** (Edge or Chrome 137+). `win32web/publish-demo-site.ps1`
publishes the probe locally (with the runtime pack already built) and force-pushes its wwwroot to the
`win32web-demo-site` branch, which GitHub Pages serves; each update appears in the Actions tab as a
"pages build and deployment" run, and `version.txt` on the site names the commit it was built from.

## win32-host/

The Win32 hosts, as JavaScript modules in `win32-host/src/`. The probe publishes them as
`wwwroot/win32-host/` (WinForms.Probe.csproj) and binds them to the generated P/Invoke stubs through
`wwwroot/win32-adapter.mjs`.

Origin: copied on 2026-12-05 from StandardWasm (SamG-Coder/StandardWasm, commit 89829198 on top of
the WinForms milestone branch, 513e4db4): `demos/stage-74-executable-entry/` plus `scripts/native-imports.mjs`
and `demos/stage-73-executable-intake/loader/pe.mjs`. Only the import closure of what Win32Web loads was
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
display the app runs on. The probe page takes it from its start-up chooser (see "The host shell"
below) or from its URL: `index.html?width=2560&height=1440&dpi=144&style=windows11`.

| option | default | meaning |
| --- | --- | --- |
| `width`, `height` | 1920, 1080 | the screen in device pixels (320-16384) |
| `dpi` | 96 | the display DPI; one of 72, 96, 120, 144, 168, 192, 240, 288 (the DPIs with recorded Windows metrics) |
| `style` | `windows11` | `windows11`: visual styles on; `classic`: visual styles off (IsAppThemed FALSE) |
| `taskbar` | `true` (`?taskbar=1`) | a taskbar along the bottom, in the style's look; `false` (`?taskbar=0`): none, and the work area is the whole screen |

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

## The host shell (2026-12-05)

The probe page (`wwwroot/index.html`, `main.js`, `host-shell.mjs`) looks and works like a Windows 11
desktop:

- **Start-up chooser.** Before the runtime loads, a dialog asks for the screen:
  - resolution: presets from 1024 x 768 to 3840 x 2160, "Fit this browser window", or a custom
    width x height;
  - scale: 100% to 300%, the recorded DPIs 96, 120, 144, 168, 192, 240, 288;
  - style: Windows 11 (visual styles on) or Classic;
  - whether to show the taskbar.

  It refuses a size that a DPI-unaware app would see as fractional (for example, at 125% the width
  and height must be multiples of 5). The last choice is remembered in `localStorage`
  (`win32web.display`) and prefills the chooser next time. The choice becomes
  `createWin32Bridge({ display })`.
  - URL display options (`width`, `height`, `dpi`, `style`, `taskbar`) skip the chooser and are used
    as given.
  - An automated browser (`navigator.webdriver`) skips it too, so scripted runs keep working as before.
  - `?chooser=1` shows it anyway, prefilled from the URL. `?chooser=0` never shows it.
  - The start menu's "Display settings..." entry reloads the page with the chooser.
- **Borderless.** The screen sits alone in a stage that fills the browser window: no margin, border,
  outline or scroll bars.
  - When the screen's CSS size (width * 96 / dpi) differs from the window, a CSS transform scales it
    to fit, keeping the aspect ratio and centring it. The scale is
    `s = min(window width / screen width, window height / screen height)`, and the rest of the stage
    is a dark letterbox.
  - The windows' own pixels are unchanged. A whole-number scale keeps them pixelated (sharp); any
    other scale resamples them smoothly.
  - Mouse input divides the same scale out (`win32-adapter.mjs` passes
    `scale / (rendered width / CSS width)` to `attachMouseInput`), so clicks land on the same guest
    pixels at any fit.
  - `?fit=contain` scales (the default). `?fit=none` shows the screen unscaled at the top left. That
    is the default for an automated browser that skips the chooser, whose click coordinates are screen
    coordinates. Without the old 8-pixel body margin, those coordinates are now exactly screen pixels.
- **Taskbar** (`win32-host/src/taskbar.mjs`). A strip along the bottom of the screen. Its look and
  height follow `style`:
  - `windows11`: 48 pixels, in CSS pixels at any scale. Described in the rest of this list.
  - `classic`: 28 pixels, in the classic theme's look. A raised Start button on the left, raised task
    buttons up to 160 pixels wide that sink (bold, dithered) while their window is active, and a
    sunken clock area. The start menu is the classic raised menu with a vertical banner, and the
    wallpaper is the classic plain blue (#3A6EA5).

  The `windows11` taskbar has:
  - A centred start button, and one button per task window with its title and icon. The icon is the
    class icon when there is one, otherwise a generic window glyph.
  - The active window's button is highlighted with the accent indicator. Running windows get a
    short grey one, and buttons have the Windows 11 hover and press look.
  - On the right: a console button and a clock.
  - Windows get a button by Windows' rules: visible, top-level, unowned or `WS_EX_APPWINDOW`, and
    not `WS_EX_TOOLWINDOW`. WinForms' ShowDialog forms get one, as they do on Windows.
  - A click restores a minimized window (WM_SYSCOMMAND SC_RESTORE posted to it). On the active
    window, or on the window whose owned pop-up is active, it minimizes it (SC_MINIMIZE). On any
    other window it activates it through the window manager (`activateTopLevel`, as a caption click
    does). A disabled window activates its enabled owned pop-up instead, its modal dialog.
  - Buttons follow the window manager's `onTopLevelChange` notifications and `window-states.mjs`'s
    `onChange`, coalesced to one update per animation frame. Activating a window that is already on
    top, and title changes, send no notification, so the taskbar also looks again after pointer and
    key input. Nothing is polled.
  - The start menu lists the open windows and has "Display settings...".
  - The taskbar's own pointer input never reaches the app.
  - More windows than fit: each task button keeps a minimum width (112 pixels for Windows 11, 80 for
    classic) and shrinks to it before anything is hidden. Past that:
    - Windows 11 shows as many as fit, plus a "..." button. Its flyout lists the rest, and its entries
      act as their buttons would. The active window always keeps a place on the bar.
    - Classic splits the buttons into pages with the classic up/down arrows. A newly active window
      brings its page into view.
    - The space is the bar less the Start button and the tray. Windows 11 keeps the buttons centred,
      so it leaves the tray's width free on both sides.
    - Checked with a fake window manager (20 windows) in headless Edge, since the probe opens only two.
  - Window title bars do not follow `style` yet. `style=classic` turns the app's visual styles off, and
    on Windows 11 such an app still gets the modern frame from DWM. A real classic frame (an 18-pixel
    gradient caption, beveled caption buttons, different border metrics) belongs to the old Classic
    theme and changes the metrics apps lay out with. It needs those metrics recorded on a Windows
    version that has that theme (TO RECORD), and could then become a separate desktop-theme option.
- **Work area.** The taskbar is part of the screen, so the app's work area excludes it. There is one
  definition, `processView(display).workArea()` in `win32-display.mjs`: the screen less
  h * dpi / 96 pixels for a DPI-aware process, and less h pixels for an unaware one, whose screen is the
  96-DPI virtualized one. h is the style's taskbar height (`taskbarHeights`: 48 or 28), and both are
  whole at every recorded DPI. Every consumer uses it:
  - `GetMonitorInfoW` rcWork (rcMonitor stays the whole screen) and `SystemParametersInfoW`
    SPI_GETWORKAREA, in `win32-host-extras.mjs`;
  - the maximized rectangle, in `window-states.mjs`. WM_GETMINMAXINFO still offers the procedure
    Windows' whole-monitor defaults. If the answer still covers the whole monitor, it is shrunk by the
    part of the monitor outside the work area, Windows' documented adjustment for a monitor with a
    taskbar. A maximized form so ends at the work area's bottom plus its hidden sizing frame, as on
    Windows. A procedure that asks for a smaller size keeps it.
- **Console.** The log (`<pre id="out">`) is hidden and drops down over the screen like a game
  console:
  - The `` ` `` (Backquote) key or the taskbar's console button toggles it, and Esc closes it. While
    the shell uses that key, the app never receives `` ` ``.
  - It follows new output while scrolled to the bottom.
  - When hidden, it is moved out of view, not removed, so the probe's step output and `?trace=` lines
    are still in the page's text for scripted runs.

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

See it: publish the probe, then `node win32web/serve.mjs <publish>/wwwroot 5280` and open
`http://localhost:5280/index.html?width=1280&height=720&style=windows11`.

## The message loop (2026-12-05)

The probe runs `Application.Run(form)`, as every WinForms app does, and the form answers mouse and
keyboard input (a click on its button counts in its label). How:
- **JSPI** (JavaScript Promise Integration, a standard WebAssembly feature; Edge/Chrome 137+). An app
  sets `<WasmEnableJSPI>true</WasmEnableJSPI>`: the link adds `-sJSPI` with `BrowserHost_ExecuteAssembly`
  as a promising export (`src/mono/browser/build/BrowserWasmApp.CoreCLR.targets`), and `runMain`
  awaits it (`src/native/libs/Common/JavaScript/host/host.ts`).
- **Suspending stubs.** `GetMessageW`, `WaitMessage` and `MsgWaitForMultipleObjectsEx` are generated as
  `EM_ASYNC_JS` imports (`tools/StubGen --suspending=...`) calling `win32Host.callSuspending`. When the
  queue is empty the hosts return a Promise (StandardWasm's design, decision 0147), the app's wasm stack
  suspends, and the page keeps running until input, a timer or a paint arrives.
- **Input.** The desktop element's pointer, wheel and keyboard events become raw input
  (`win32-host/src/mouse-input.mjs` with a DPI `scale`, `keyboard-input.mjs`).
- **By-value structs.** StubGen now generates the six entries taking a struct by value (POINT, GUID,
  VARIANT): CoreCLR-wasm passes such a struct by reference (S<size>), and the stub forwards its words.
  WinForms' click needs one: `WindowFromPoint(POINT)` decides whether the mouse-up was on the button.

Regenerate the stubs (run StubGen outside the repo; the repo's build props interfere):
`dotnet run -c Release -- <out> --suspending=USER32!GetMessageW,USER32!WaitMessage,USER32!MsgWaitForMultipleObjectsEx "--types=<NETCore.App>/System.Drawing.Primitives.dll;<NETCore.App>/System.Private.CoreLib.dll" <WindowsDesktop.App>/{System.Windows.Forms,System.Windows.Forms.Primitives,System.Drawing.Common,System.Private.Windows.Core,System.Private.Windows.GdiPlus,Microsoft.Win32.SystemEvents,Accessibility}.dll`
then copy its `*.c` and `*.txt` over `native/win32/`.
The current stubs also take `--native=USER32!DispatchMessageW,USER32!SendMessageW,USER32!CallWindowProcW`, the Windows
builds of Microsoft.Win32.Registry and System.Security.AccessControl (System.Security.Principal.Windows in `--types`)
and NETCore.App's System.Diagnostics.FileVersionInfo (version.dll). An app that declares its own Win32 imports (a UI
suite such as Krypton or ReaLTaiizor) adds its assemblies to the inputs, so its entries are linked too. StubGen:
- passes the host the names .NET on Windows binds a DllImport without ExactSpelling to, in its probing order
  (CharSet Unicode/Auto: `EntryW`, `Entry`; Ansi or none: `Entry`, `EntryA`), as `win32Host.call`'s fourth argument;
- treats a `HandleRef` parameter as the handle the marshaller passes; resolves structs nested in a class
  (`PI+POINT`); compares by-value structs by shape; gives entries imported by ordinal (`#100`) valid C symbols.

Known limit: JSPI cannot suspend through JavaScript frames. A nested message loop started from inside a
window procedure (ShowDialog or MessageBox in a click handler, a modal menu) is reached through the
host's DispatchMessageW (JS), so its wait fails with a SuspendError. Next step: dispatch window
procedures from wasm so nested loops suspend too.

## Window behaviour round (2026-12-05)

- **Nested message loops** (ShowDialog, MessageBox from a click handler) suspend like the main loop:
  - Delegate entry points are pure wasm. The thunk module imports the runtime's memory,
    `__stack_pointer` and the `SystemJS_ExecuteDelegateEntrypoint` export, so no JavaScript frame sits
    under a window procedure (JSPI cannot suspend through one).
  - DispatchMessageW, SendMessageW and CallWindowProcW call the app's own window procedures from wasm
    (`native/win32-direct-calls.c`; StubGen `--native`).
  - The portable call-helper generator keeps [UnmanagedCallersOnly] callbacks and unmanaged calli
    sites of any module whose P/Invokes the app links statically, even under `[SupportedOSPlatform]`.
    WinForms' EnumThreadWindows callback needs this.
  - The host enumerates thread windows and orders paint by its tracked z-order. Single-monitor APIs
    (MonitorFrom*, GetMonitorInfoW), CreateDCW for the display, and IsChild are added. The theme
    snapshot now has the STATUS class (the size grip), via `tools/GdiThemes`.
- **Maximize, minimize and restore** (`win32-host/src/window-states.mjs`), with WM_SIZE reporting the
  state:
  - Minimized windows appear in the taskbar (now the Windows 11-style one; see "The host shell").
  - Dragging a maximized window's caption restores it under the cursor.
  - Exact message order and activation are TO RECORD.
- **Mouse:**
  - The cursor is clamped to the screen per axis, as recorded on Windows (`recorded-cursor.json`).
  - The desktop holds pointer capture from press to release and blocks the browser's selection and
    drag gestures, so a resize released outside the page still ends.
  - The empty desktop shows the arrow cursor.
  - The size loop uses the app's display, not the browser's screen.
- **Paint:**
  - A resized window invalidates its children too (uncovered child areas were black).
  - The page converts pixels a word at a time and flushes once per animation frame. In a 30-step
    resize, the presenter went from 100 ms to 12 ms and backend reads from 40 ms to 11 ms. The rest is
    the interpreter running WinForms' paint code, so AOT for the hot assemblies is the next speed-up.
- **System parameters:** 42 single-value SystemParametersInfoW settings are recorded on the reference
  machine.

Still to do:
- Caption-button hover and pressed looks from the theme. On Windows 11 DWM draws them from the
  DWMWINDOW class, which keeps them as image streams; this needs recording before the frame can draw
  them.
- The browser-drawn frame's maximize glyph does not change to "restore" while maximized.

## Control gallery (2026-12-05)

`?control=<Name>` shows one standard control (`ControlGallery.cs`); `tools/gallery.mjs <wwwroot>
<playwright-core dir> <outDir>` loads each in headless Edge, one page per control (a host gap ends the
runtime, which managed code cannot catch), and writes `results.json` and a screenshot per control.
`tools/gallery-results.json` is the latest run: all 37 work (see "Controls, second round" below).

Working: Label, Button, CheckBox, RadioButton, TextBox, MaskedTextBox, GroupBox, Panel,
FlowLayoutPanel, TableLayoutPanel, SplitContainer, PictureBox, MenuStrip, ToolStrip,
ToolStripContainer, plus the probe's form, its modal dialog and the window states.

What this round added (all general):
- `GetThemePartSize`, recorded per state (TS_MIN, TS_TRUE, TS_DRAW) by `tools/GdiThemes`.
- Border-fill theme backgrounds (BGTYPE 1). The recorder now verifies them against
  DrawThemeBackground, including the measured small-rectangle rule.
- `EnumDisplayMonitors`, `GdipIsVisibleRect(I)`, and `GdipCreateFromHWND` through the window's DC.
- Child-window edges in WM_NCPAINT: WS_BORDER, WS_EX_CLIENTEDGE and WS_EX_STATICEDGE.
- EDIT: a selection change on a shown edit repaints, and borderless or WS_BORDER edits get their format
  rectangle (Wine's rule, TO RECORD).
- Theme classes SPIN, HEADER, TOOLBAR, TAB, PROGRESS, TRACKBAR, SCROLLBAR, COMBOBOX and TREEVIEW are
  recorded from vsstyle.h part and state tables. Parts the host's drawing model cannot reproduce are
  flagged and refused (most draw a glyph image over the background).

Still failing, by cause:
- **Native controls the host does not implement** (13): ComboBox, ListBox, CheckedListBox, ProgressBar,
  TrackBar, scroll bars, DateTimePicker, MonthCalendar, TabControl, ListView, TreeView. WinForms wraps
  the user32 and comctl32 window classes. RichTextBox also needs MsftEdit.
- **Glyph-over-background theme parts** (NumericUpDown, DomainUpDown; later combo, scroll and header
  arrows): record and model the glyph layer.
- **Single gaps:** multiline EDIT, GdipSetStringFormatMeasurableCharacterRanges (LinkLabel),
  GdipGetClipBounds (DataGridView), an icon format (PropertyGrid), STATUS part 0 (StatusStrip).

## Native controls in the JS hosts (2026-12-05)

The owner chose to write the native controls in the JS hosts. Done so far:
- **Theme glyph layer:** image glyphs over a background, recorded (DPI-selected images included) and
  verified against uxtheme by `tools/GdiThemes`, and drawn by the uxtheme host. SPIN, HEADER, TAB,
  PROGRESS, COMBOBOX and TREEVIEW verify fully; flagged parts are refused.
- **msctls_progress32** (`win32-host/src/progress-class.mjs`): ProgressBar.
- **ListBox** (`win32-host/src/listbox-class.mjs`): strings and owner-drawn items, single, multiple and
  extended selection, LB_* and LBN_*, mouse and keyboard. ListBox and CheckedListBox work. A list
  taller than its client area (its scroll bar) is diagnosed.
- **General fixes found on the way:**
  - SetWindowLong(Ptr)W for GWL_ID, GWLP_USERDATA, extra bytes, GWL_STYLE and GWL_EXSTYLE, with
    WM_STYLECHANGING and WM_STYLECHANGED. These failed silently before, so WinForms' control IDs and
    style changes were lost.
  - WS_VSCROLL and WS_HSCROLL are accepted at creation; a child's non-client calculation with one
    still set is diagnosed.
  - DefWindowProc defaults for WM_SETFONT, WM_GETFONT, WM_STYLECHANGING and WM_STYLECHANGED.
  - GetThreadLocale (en-US, as the hosts model it).

Gallery: 23 of 36. Remaining native controls: ComboBox (needs the list as a drop-down), scroll bars
(also what lets long lists, multiline edits and scrolling panels work), TrackBar, TabControl,
ListView, TreeView, DateTimePicker, MonthCalendar and RichTextBox (MsftEdit). Also: multiline EDIT,
LinkLabel's measurable character ranges, GdipGetClipBounds, PropertyGrid's icon, StatusStrip's STATUS
part 0.

## Controls, second round (2026-12-05)

`tools/gallery-results.json`: all 37 gallery controls run. The default page is now a showcase of them (`Showcase.cs`:
tabs of controls, a menu, a toolbar, a context menu and test windows; `?demo=basic` is the old one-form page).

New system classes in `win32-host/src/` (documented behaviour and Wine's geometry, marked TO RECORD
where no Windows recording exists; anything not implemented is a named error):
- **msctls_trackbar32** (`trackbar-class.mjs`): TrackBar.
- **SysTabControl32** (`tabcontrol-class.mjs`): TabControl, one row of top tabs.
- **SysTreeView32** (`treeview-class.mjs`): TreeView with lines, themed buttons, custom draw,
  expansion and selection notifications, mouse and keyboard.
- **SysHeader32** and **SysListView32** (`header-class.mjs`, `listview-class.mjs`): ListView's
  Details view with themed column headers, column resizing, selection, custom draw and the LVM_*
  queries WinForms uses.
- **SysMonthCal32** and **SysDateTimePick32** (`monthcal-class.mjs`, `datetimepicker-class.mjs`,
  `calendar-dates.mjs`): MonthCalendar and DateTimePicker with its drop-down, built from a Windows
  recording (`src/mono/sample/wasm/winforms-probe/tools/ComctlRecorder`: hidden windows only,
  `MCM_GETCALENDARGRIDINFO` geometry and WM_PRINTCLIENT pixels). `tools/compare-dates.mjs` diffs them
  against the recorded pixels in the recording's locale: everything matches except the parts that depend
  on focus (the gallery's controls are focused, the recorded ones are not) and four frame-corner pixels.
- **EDIT, multiline** (`edit-class.mjs`): line breaks, word wrap, vertical and horizontal scrolling,
  window scroll bars, mouse selection and the navigation keys (TextBox with Multiline).

- **RICHEDIT50W** (`richedit-class.mjs`): RichTextBox as plain text with one default character format, on
  the EDIT engine (a variant hook for what the recording shows differs: the classic sunken frame, the
  format rectangle, no font margins, no WM_CTLCOLOR). Text streams in and out through the caller's
  EDITSTREAM callback. RTF, per-selection formatting, zoom, URL detection and OLE are named errors.
- **Image lists** (`imagelist-host.mjs`), and **version resources** (`version-host.mjs`) recorded from
  msftedit.dll for FileVersionInfo.

General fixes found on the way:
- Microsoft.Win32.Registry and System.Diagnostics.FileVersionInfo build their Windows implementations for
  browser, so their advapi32 / version.dll calls reach the hosts instead of not-supported stubs
  (LinkLabel, RichTextBox).
- uxtheme: a part without SIZINGTYPE stretches, as uxtheme does (it was drawn at its true size).
- EDIT borders around window scroll bars use the recorded EP_EDITBORDER_HSCROLL/VSCROLL/HVSCROLL parts.
- DefWindowProc: WM_SETREDRAW, and WM_KEYDOWN/WM_KEYUP/WM_CHAR defaults.
- user32 DrawFocusRect; GDI+ GdipGetRegionScansCount and GdipGetRegionScans(I); 32-bpp icons
  without an AND mask.

## Third-party UI suites round (2026-12-05)

Krypton Toolkit and ReaLTaiizor (free suites, run locally from their NuGet packages) need these general pieces,
now in the runtime and the hosts:
- **P/Invoke table, one native function declared differently.** The wasm call-helper generator declared a statically
  linked function once per signature and dropped it (WASM0001) when two assemblies disagreed, so Krypton's
  `void AdjustWindowRectEx` broke WinForms' `BOOL` one and every Control constructor. Now it declares the function
  once with the signature most declarations use (a value return over void on a tie); a declaration that differs only
  by returning void calls it through an adapter that drops the result, and any other declaration gets a stub that
  names the conflict when called. The runtime resolves an entry per module name, so each module spelling's table
  entry points at what its declarations need (`PInvokeTableGenerator.cs`).
- **Layered windows** (`window-layered.mjs`): WS_EX_LAYERED with SetLayeredWindowAttributes (constant alpha, colour
  key: Form.Opacity, Form.TransparencyKey) and UpdateLayeredWindow (per-pixel alpha content, drop-shadow windows);
  shown once their attributes are set; the presenter composes the alpha, key and content; the mouse passes through
  WS_EX_TRANSPARENT and fully transparent pixels. WS_EX_NOACTIVATE windows are not activated by a click.
- **Borderless top-level windows** (FormBorderStyle.None, custom chrome): a captionless top-level window with
  extended styles; its non-client area is what getNonClientInsets gives (none for a plain one).
- **dwmapi** (`dwm-host.mjs`): DwmIsCompositionEnabled, DWMWA_CLOAK and the attributes at the defaults this host
  shows, DwmExtendFrameIntoClientArea with zero margins, user32 SetWindowCompositionAttribute with accents off;
  anything that would change the look is a named error.
- **GDI+ guest IStream callbacks**: Bitmap(Stream) and every resx image (ComWrappers' IStream) are read through the
  managed object's vtable; Seek's LARGE_INTEGER is one i64 on wasm32.
- **PNG colour chunks**: GDI+ ignores sRGB, cHRM and (without ICM) gAMA, measured on Windows 11 by
  `tools/PngChunkRecorder` (`recorded.json`); iCCP and ICM gamma stay named errors.
- **Fonts**: Segoe UI Light in gdiplus-font-families.json and gdiplus-advances.json (the StandardWasm tools,
  x86 GDI+, Windows 11 10.0.26300; the existing faces regenerate unchanged).
- **System.Diagnostics.Process for browser**: GetCurrentProcess() with the current process's id and name (its entry
  assembly's); other processes and starting one stay not supported.
- **HttpClientHandler.CheckCertificateRevocationList on browser**: true is what the browser does (PictureBox's static
  constructor sets it); false is not supported.
- Smaller: the probe references System.Resources.Extensions (preserialized resx resources), GdipFlush, GdipCloneBrush,
  uxtheme IsThemeActive, user32 GetMonitorInfoA and DisableProcessWindowsGhosting, a hidden fixed tool window (its
  frame is a named error only once shown), presenter frame margins only for shown windows.
- Also: thread WH_SHELL hooks (`window-hooks.mjs`: created, destroyed, activated), user32 GetWindowDC (a DC over the
  whole window), gdi32 GetLayout/SetLayout (left to right only), GetDpiForWindow, DrawText ellipses on one-line text
  drawn without DT_SINGLELINE, and Windows' caption rule (only an overlapped window gets WS_CAPTION; any popup keeps
  its styles). System.Native for browser defines TryConvertSignalCodeToPosixSignal, which pal_process.c needs once an
  app links System.Diagnostics.Process.
- Later in the round: window regions (`window-region.mjs`: SetWindowRgn/GetWindowRgn, the presenter clips to the
  region and the mouse passes outside it); GDI+ regions from paths (polygon regions, their bounds and HRGNs; their
  scan conversion is TO RECORD); GdipSetPenWidth; CompositingQuality (HighQuality/GammaCorrected blend gamma-
  corrected: translucent pixels under them are a named error, measured by `tools/GdiPlusCompositingQuality`); an
  unscaled DrawImage under PixelOffsetMode.Half is a plain copy (measured, `tools/GdiPlusHalfOffset`); the tab
  control measures with the stock SYSTEM_FONT before WM_SETFONT (recorded) and GetTextExtentPoint32W measures that
  font from `system-font-widths.json` (`tools/SystemFontWidths`); GDI glyphs and metrics for Segoe UI Light and
  Webdings, Segoe UI at 14, 15, 20 and 24 px (the StandardWasm tools; existing records regenerate identically);
  DefWindowProc answers WM_FONTCHANGE and WM_TIMECHANGE with 0.

## GPU graphics: OpenTK GLControl on WebGL2 (2026-12-05)

Which library and which browser API, with measurements: [docs/graphics-backend.md](docs/graphics-backend.md).
OpenTK 4's WinForms `GLControl` runs unchanged (`?demo=opengl`): glfw3.dll is `win32-host/src/glfw-host.mjs`,
OpenGL 3.3 core is `win32-host/src/opengl-host.mjs` on WebGL2, each GL entry point a table function that calls
WebGL2 directly. The benchmark is `tools/gpu-bench` (WebGL2 beats WebGPU 3-5x on GL-shaped workloads).
`glfwSwapBuffers` waits for the browser's next animation frame (`native/win32-graphics.c`, the swap barrier), so
render loops that never wait for a message (an `Application.Idle` + `PeekMessage` game loop, `?loop=idle`) work.
