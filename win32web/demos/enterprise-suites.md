# Third-party WinForms suites under Win32Web (2026-12-05)

How far commercial and open-source WinForms UI suites get when their unmodified .NET assemblies run in the
probe (CoreCLR browser-wasm, JSPI, the JS Win32 hosts). Branch `enterprise-winforms-suites`, based on
`Win32Web/main` at 8f7de419414 (33 of 37 standard controls running).

## Summary

| Suite | Package (nuget.org) | Licence | Demo | Result | First failure |
|---|---|---|---|---|---|
| Krypton Toolkit | Krypton.Toolkit / .Ribbon / .Navigator 110.26.11.334 | BSD-3-Clause | `?demo=Krypton` | **Fails before any window** | `KryptonManager` static init: `new Bitmap(Stream)` → `ComWrappers.GetOrCreateComInterfaceForObject` → `PlatformNotSupportedException`. Then every control: `DllNotFoundException USER32.dll` from WinForms' own `AdjustWindowRectEx` (dropped by the P/Invoke table, see gap 2) |
| ReaLTaiizor, Material theme | ReaLTaiizor 3.8.2.1 | MIT | `?demo=ReaLTaiizor` | **Fails in the form's constructor** | `MISSING gdiplus!GdipNewPrivateFontCollection` (MaterialSkinManager loads its embedded Roboto fonts) |
| ReaLTaiizor, Poison theme | ReaLTaiizor 3.8.2.1 | MIT | `?demo=ReaLTaiizorPoison` | **Form and tiles construct; the form cannot be shown** | `form.Show()`: `Win32Exception (50) Error creating window handle` (CreateWindowExW refuses the borderless form's styles with ERROR_NOT_SUPPORTED). Then `PoisonTextBox` → `new Bitmap(Stream)` (gap 1), then host error `GdipCreateFontFamilyFromName: font family "Segoe UI Light" is not in gdiplus-font-families.json` ends the runtime |
| DevExpress, Telerik, Syncfusion, ComponentOne, Infragistics | see below | commercial | not tried | **Waiting for the owner's decision** | Their packages need EULA acceptance or a licence key; not downloaded |

No suite reaches a visible screen yet. The screenshots show the probe's log console at the point each demo
stopped (the desktop behind it is empty): `enterprise-suites/Krypton-log.png`,
`enterprise-suites/ReaLTaiizor-log.png` and `enterprise-suites/ReaLTaiizorPoison-log.png`. The full logs (every step, every
failure with its managed stack, the host-call trace) are next to them (`*.log`), with the runner's verdicts
in `results-*.json`.

What does work: both suites' assemblies load and JIT. Their Win32 imports now link (the regenerated stubs),
the probe's own steps pass, and `PoisonForm`, `PoisonTile` and `PoisonProgressBar` construct. Every blocker
below is a general gap, not something specific to these suites.

## Gaps by cause (the next host and runtime work)

### 1. Runtime: `ComWrappers` is not supported on browser (blocks both suites)
`System.Drawing.Bitmap(Stream)` wraps the stream as a COM `IStream` (`StreamExtensions.ToIStream` →
`ComWrappers.GetOrCreateComInterfaceForObject`). CoreLib is built without `FeatureComWrappers` for browser
(`src/coreclr/clr.featuredefines.props`), so this throws `PlatformNotSupportedException`. Every image a
.NET (not .NET Framework) assembly keeps in a resx is preserialized and read through
`System.Resources.Extensions` → `Activator.CreateInstance(typeof(Bitmap), stream)`, so **any app or
library with images in its resources hits this**: Krypton's palettes (`KryptonManager`'s static
constructor), the Krypton ribbon, ReaLTaiizor's `PoisonTextBox` (its clear-button image) and `PoisonComboBox`.
`gdiplus-codecs.mjs` already decodes a guest `IStream` through its vtable once one exists. What's missing
is the managed-object COM wrapper (CCW) on wasm: the CoreLib feature, plus the runtime's vtable thunks as
portable entry points. This is the single biggest gap for real-world apps.

### 2. Toolchain: two declarations of one Win32 entry make the P/Invoke table drop it (blocks Krypton)
`Krypton.Interop` declares `user32!AdjustWindowRectEx` returning `void`. WinForms declares it returning
`BOOL`. The portable call-helper generator (`PInvokeTableGenerator.cs`) sees two wasm signatures for one
symbol, warns `WASM0001`, and skips **every** declaration of it. WinForms' own `Control` constructor then
fails with a misleading `DllNotFoundException: Unable to load shared library 'USER32.dll'`, so after
linking Krypton not even a plain `Form` can be created. Any library that declares a Win32 function
differently from WinForms (void vs BOOL is common) will break WinForms this way. Fix options:
(a) one table entry per (entry point, wasm signature), with the runtime resolving by signature as well as
name, which handles every case; (b) keep the declaration most callers use and give the others a named
error at call time; and in any case (c) name the dropped entry in the runtime's error instead of
`DllNotFoundException`. The probe can now build one suite at a time (`-p:Suites=`), so each suite is
measured alone. Krypton conflicts with WinForms itself, so building it alone doesn't help Krypton.
Still listed by StubGen (`native/win32/conflicts.txt`): `AdjustWindowRectEx` (void vs BOOL) and
`InvalidateRect` (Krypton passes `RECT` by value; on wasm that is a pointer, the same ABI).

### 3. user32: top-level borderless (WS_POPUP) windows with extended styles (blocks ReaLTaiizor Poison)
`PoisonForm` is a borderless form. `createWindowExW` (`window-state.mjs`) accepts a top-level popup only with
no extended styles (`extendedStyleMask` is 0 unless the window is framed or a child). WinForms always adds
`WS_EX_CONTROLPARENT` to a form, and themed suites add more (`WS_EX_LAYERED`, `CS_DROPSHADOW`). The call
fails with ERROR_NOT_SUPPORTED, which WinForms reports as `Win32Exception (50)`. So **any borderless form**
(splash screens, custom-chrome forms: Poison, Material, Krypton's custom chrome, most commercial
"skinned" forms) is blocked here. Unsupported styles should also fail with a named host error rather than
a bare ERROR_NOT_SUPPORTED, so the cause shows in the log. `PoisonTabControl` hits the same
ERROR_NOT_SUPPORTED a step later: it forces its handle while its parent has none, WinForms parks it under
its parking window, and that window's creation is refused too (not yet narrowed to the exact style bit).

### 4. GDI+: private font collections (blocks ReaLTaiizor Material)
`GdipNewPrivateFontCollection` (and next `GdipPrivateAddMemoryFont`) are not implemented. Material-style
suites embed their fonts (Roboto) and load them this way in the skin manager's constructor. This needs the
GDI+ font model to accept a font from bytes, not only the recorded families in
`gdiplus-font-families.json`.

### 5. GDI+: font families beyond the recorded set
`GdipCreateFontFamilyFromName("Segoe UI Light")` is a host error that ends the runtime (Poison's combo
box). The recorded families don't cover the weights suites use: Segoe UI Light and Semibold, Segoe UI
Symbol and Emoji, Segoe MDL2 Assets and Segoe Fluent Icons for glyph icons.

### 6. Framework assemblies the probe did not deploy (fixed on this branch)
`System.Resources.Extensions` (part of WindowsDesktop.App) wasn't referenced, so any preserialized
resource failed with `FileNotFoundException`. The probe now references it.

### 7. Stub generation for third-party imports (fixed on this branch)
Suites import Win32 through their own `DllImport`s, spelled differently (`user32.dll`, `user32`,
`Gdi32.dll`) and with types WinForms doesn't use. Only the entries StubGen generated are linked; anything
else fails with `DllNotFoundException`. StubGen now also reads the suites' assemblies (221 more
`module!entry` spellings, including new `dwmapi`, `ntdll!RtlGetVersion`, `uxtheme` ordinals #94-#100
(dark mode), `SetWindowCompositionAttribute`, `UpdateLayeredWindow`, `AddFontMemResourceEx`), and:
- treats `HandleRef` parameters as the handle, as the marshaller passes them;
- resolves structs nested in a class (`Krypton.Toolkit.PI+POINT`), which were skipped before;
- compares by-value structs by shape, not name;
- gives entries imported by ordinal (`#100`) a valid C symbol (this broke the build).

The entries are still implemented or not in the hosts. A call to a missing one is a named
`MISSING module!entry` host error.

Not reached yet (next after the blockers, judging from the imports): DWM (`DwmExtendFrameIntoClientArea`,
`DwmSetWindowAttribute`, thumbnails), layered windows (`UpdateLayeredWindow`,
`SetLayeredWindowAttributes`), window hooks (`SetWindowsHookExW`), `SetWindowCompositionAttribute`
(acrylic), `AnimateWindow`, memory fonts (`AddFontMemResourceEx`), `PrintDlg`, and theme-aware
`DrawThemeTextEx`.

## Commercial suites: what trying them needs (owner's decision)

All five ship .NET 8+ WinForms assemblies on nuget.org, but none can be used without accepting terms.
Nothing was downloaded.

| Vendor | Package to try | Targets | Terms |
|---|---|---|---|
| DevExpress WinForms | `DevExpress.Win` 26.1.7 | net8/9/10-windows | `requireLicenseAcceptance` (DevExpress EULA); since v25 a licence key (from a DevExpress account, trial or paid) is needed at build time |
| Telerik UI for WinForms | `Telerik.UI.for.WinForms.GridView` etc. 2026.4.1202 | net8/9-windows | `requireLicenseAcceptance` (Progress EULA); a licence key from a Telerik account (trial) is needed |
| Syncfusion Essential WinForms | `Syncfusion.Grid.Windows`, `Syncfusion.Tools.Windows` 35.2.15 | net8-11-windows | Package needs no acceptance at restore, but the runtime asks for a licence key (`SyncfusionLicenseProvider.RegisterLicense`) from a Syncfusion account (community licence or trial) |
| ComponentOne (MESCIUS) WinForms | `C1.Win.FlexGrid` 11.0.20262.845 | net6/8/10-windows | `requireLicenseAcceptance`; trial licensing through MESCIUS's licence manager |
| Infragistics Ultimate UI for WinForms | `Infragistics.WinForms.WinGrid.Trial` 26.1.78 | trial packages on nuget.org | Infragistics licence (trial) applies to use |

Licence checks are their own likely gap: registry reads (gap: `advapi32` stubs exist, the registry host
is in progress), network activation (the browser has no raw sockets), machine-bound keys
(`GetVolumeInformation`, WMI) and nag dialogs (MessageBox from a static constructor).

## Reproduce

1. Restore the free suites (outside the repo's build props): `dotnet restore
   win32web/demos/enterprise-suites/restore/SuiteRestore.csproj --packages <pkgs>`. The folder has its own
   `nuget.config` (nuget.org only), `global.json` and empty `Directory.Build.*`.
2. Publish one suite at a time (`<obj>` is any folder of its own, so the main checkout's probe build is untouched):
   `dotnet.cmd publish -c Release -nodeReuse:false -p:BaseIntermediateOutputPath=<obj>\ -p:SuitePackages=<pkgs> -p:Suites=ReaLTaiizor src\mono\sample\wasm\winforms-probe\WinForms.Probe.csproj -o <out>`
   (`-p:Suites=Krypton` for Krypton; without `-p:SuitePackages` the probe builds as before).
3. Run: `node win32web/tools/demos.mjs <out>/wwwroot C:\sw-g-stage\node_modules <shots> ReaLTaiizor,ReaLTaiizorPoison`.
   Each demo prints one step per control (`OK`, `FAIL` with a `DETAIL` stack, or `SKIP` when an earlier
   step's result is missing), shows its form as soon as it exists, and prints `DEMO READY` once the message
   loop is about to run.
4. Regenerate the stubs (StubGen, outside the repo):
   `StubGen <out> --suspending=USER32!GetMessageW,USER32!WaitMessage,USER32!MsgWaitForMultipleObjectsEx --native=USER32!DispatchMessageW,USER32!SendMessageW,USER32!CallWindowProcW "--types=<NETCore.App>/System.Drawing.Primitives.dll;<NETCore.App>/System.Private.CoreLib.dll;<artifacts>/System.Security.Principal.Windows/Release/net12.0-windows/System.Security.Principal.Windows.dll" <WindowsDesktop.App>/{System.Windows.Forms,System.Windows.Forms.Primitives,System.Drawing.Common,System.Private.Windows.Core,System.Private.Windows.GdiPlus,Accessibility}.dll <artifacts>/Microsoft.Win32.SystemEvents/Release/net12.0-windows/Microsoft.Win32.SystemEvents.dll <artifacts>/Microsoft.Win32.Registry/Release/net12.0-windows/Microsoft.Win32.Registry.dll <artifacts>/System.Security.AccessControl/Release/net12.0-windows/System.Security.AccessControl.dll <pkgs>/krypton.toolkit/110.26.11.334/lib/net11.0-windows7.0/{Krypton.Interop,Krypton.Resources,Krypton.Toolkit}.dll <pkgs>/krypton.ribbon/110.26.11.334/lib/net11.0-windows7.0/Krypton.Ribbon.dll <pkgs>/krypton.navigator/110.26.11.334/lib/net11.0-windows7.0/Krypton.Navigator.dll <pkgs>/realtaiizor/3.8.2.1/lib/net11.0-windows7.0/ReaLTaiizor.dll`,
   then copy its `*.c` and `*.txt` (not `aliases.txt`) over `native/win32/`. Without the suite assemblies
   the output matches the committed stubs from before this round exactly (checked).
