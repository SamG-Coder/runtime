# GPU graphics for Win32Web: library and browser backend

Date: 2026-12-05. Question from the owner: of MonoGame, OpenTK and FNA, which is closest to WinForms
and best for GPU graphics on Win32Web, and should the browser side be WebGPU or WebGL2? It must be
fast.

**Answer: OpenTK 4 (its WinForms `GLControl`), on WebGL2.** A working proof runs an ordinary OpenTK
4 GLControl app inside a WinForms form in headless Edge: see "The proof" for its frame rates.

## 1. Which library is closest to WinForms

What each one is, on Windows, and what it would need from Win32Web. P/Invoke surfaces were read
from the packages' metadata (every `DllImport` per module), not from documentation.

| | OpenTK 4.9 + GLControl 4.0 | OpenTK 3.1 + GLControl 3.1 | MonoGame 3.8 DesktopGL | MonoGame 3.8 WindowsDX | FNA (+ FNA3D) |
|---|---|---|---|---|---|
| Lives in a WinForms form | **yes**: `GLControl : Control` | **yes**: `GLControl : UserControl` | no: its own SDL2 window | its game window *is* a WinForms `Form`, but not embeddable as a control | no: its own SDL window |
| How it gets an HWND surface | creates a GLFW window and `SetParent`s it into the control (WS_CHILD, WS_DISABLED) | WGL straight on the control's HWND (`GetDC`, `ChoosePixelFormat`, `wglCreateContext`) | SDL2 | DXGI swap chain on the form's HWND | SDL |
| Native modules it P/Invokes (Windows path) | `glfw3.dll` (168 entries, 149 distinct), `user32.dll` 5 (SetParent, Get/SetWindowLong[Ptr]), GL through function pointers only | `opengl32.dll` 12 (wgl*), `gdi32.dll` 7, `user32.dll` 79, `kernel32.dll` 7, plus a temporary window with raw input; GL through function pointers | `SDL2.dll`, `soft_oal.dll` (OpenAL), GL through `SDL_GL_GetProcAddress` | SharpDX: D3D11/DXGI/XAudio2 COM | `SDL2/SDL3`, `FNA3D` (native C: its own GL/Vulkan/D3D11/SDL_GPU backends), `FAudio` |
| GPU API the app speaks | OpenGL 3.3 core (or ES 3) | OpenGL (any, incl. 1.x immediate mode) | OpenGL 3 | Direct3D 11 | FNA3D (not GL from managed code) |
| What Win32Web must add | a GLFW host over user32 + a GL-to-WebGL2 layer | WGL + gdi32 pixel formats + a GL layer, **and** runtime fixes: `CharSet.Auto` must mean Unicode with Windows' A/W probe (the browser runtime binds `CreateWindowEx` as ANSI by its bare name), and OpenTK 3's temp window and raw-input setup | an SDL2 host (windowing, events, GL context) and OpenAL | a D3D11 + DXGI implementation (COM vtables) on WebGPU: by far the largest | compile FNA3D/SDL/FAudio to wasm with emscripten (FNA's own browser route), but then nothing is Win32/WinForms |
| Both OpenTKs gate on the OS | `RuntimeInformation.IsOSPlatform(Windows)` (GLControl throws otherwise) | `Environment.OSVersion.Platform == Win32NT` (else picks X11 and calls `uname`) | | | |

Why OpenTK 4:
- It is the one that is *a WinForms control*. A WinForms app drops `GLControl` on a form beside its
  buttons and labels, which is exactly what Win32Web runs; MonoGame and FNA own the whole window.
- Its native surface is small and well specified: GLFW's C API (only ~70 entries are reached by
  `NativeWindow`/`GLControl`) and five user32 calls. The GLFW window is a real Win32 window here, so
  the reparenting goes through Win32Web's own window manager, as on Windows.
- GL arrives as function pointers (`glfwGetProcAddress`), which this runtime already turns into
  table functions, so every GL call is one wasm `call_indirect` into a JavaScript function that calls
  WebGL2: no generated stub, no host dispatch, no per-call logging.
- OpenGL 3.3 core is almost exactly WebGL2 (OpenGL ES 3.0); the gaps (client-side arrays,
  `glPolygonMode`, buffer mapping, GLSL 330 vs ES 300) are few and are reported by name.
- It is maintained and targets .NET 6+ (netcoreapp3.1 assets); OpenTK 3.1 is a .NET Framework 2.0
  assembly and needs the CharSet fix in the runtime's native code.

MonoGame WindowsDX is the only other one with a WinForms `Form`, but it renders through D3D11 COM,
which would need a Direct3D 11 implementation on WebGPU: a separate project. MonoGame DesktopGL and
FNA would fit better as SDL ports (FNA already has an official emscripten build) than as Win32 apps.

## 2. WebGL2 or WebGPU

Measured, not guessed: `win32web/tools/gpu-bench` runs the same three workloads on both APIs in
headless Edge 158 (`node run-bench.mjs <playwright-core dir> 2`). Machine: NVIDIA RTX 5080,
Windows 11. WebGL2 is ANGLE on D3D11, WebGPU is Dawn on D3D12; both on the real GPU, no flags (the
page must be a secure context, e.g. `http://127.0.0.1`). Each case: 200 frames back to back to a
1280x720 canvas, then a wait for the GPU; "ms/frame" is CPU submission plus GPU work. Two runs:

| workload | WebGL2 ms/frame | WebGPU ms/frame | |
|---|---|---|---|
| sprite batch, 10k sprites (CPU-written vertices, one draw) | 0.37 - 0.39 | 0.38 - 0.39 | equal (JS vertex fill dominates) |
| sprite batch, 100k sprites | 3.2 - 3.3 | 3.5 - 3.7 | WebGL2 ~10% faster |
| 1,000 draw calls, a uniform each | 0.08 | 0.40 - 0.43 | **WebGL2 5x faster** |
| 10,000 draw calls, a uniform each | 0.72 | 3.97 - 4.12 | **WebGL2 5.5x faster** |
| 512x512 RGBA texture upload + draw | 0.17 - 0.22 | 0.23 | WebGL2 a little faster |
| 1920x1080 RGBA texture upload + draw | 0.86 - 1.18 | 3.67 - 3.97 | **WebGL2 3-4x faster** |

(Earlier single runs agreed: WebGL2 0.71-1.17 ms vs WebGPU 4.27-4.48 ms for 10k draws.)

Reading:
- An OpenGL-shaped workload (state changes and a draw per object, uniforms set per draw, textures
  re-uploaded) is what the apps send, and WebGL2 runs it 3-5x faster than the WebGPU translation of
  it. WebGPU's cost is per draw (`setBindGroup` with a dynamic offset, encoder work) and per
  `writeTexture` (a staging copy); a GL-to-WebGPU layer would pay it on every GL call.
- WebGPU wins when the *app* is written for it: render bundles, few large draws, compute. No
  library on the list emits that from WinForms code.
- WebGL2 needs nothing: Edge/Chrome 56+, Firefox 51+, Safari 15+. WebGPU needs Edge/Chrome 113+ on
  Windows (no flag), a secure context, Safari 26 / Firefox 141 on some platforms. JSPI, which
  Win32Web already requires, is Edge/Chrome 137+.

**Decision: WebGL2** for OpenGL apps (OpenTK, and later WGL apps). WebGPU stays the target for a
future Direct3D 11/12 path (MonoGame WindowsDX, Veldrid's D3D11 backend) where the app's own API is
already explicit, and possibly for GDI/GDI+ composition later; neither is in this change.

## 3. The proof

`?demo=opengl` in the probe (`src/mono/sample/wasm/winforms-probe/GLDemo.cs`): a WinForms form with
a CheckBox, a status Label and an OpenTK 4 `GLControl` docked in it, written as an OpenTK app is
written for Windows (GLSL 330 core shaders, VAOs, a texture uploaded from a managed `byte[]`,
`glDrawArraysInstanced`, `glControl.SwapBuffers()`). It draws a textured spinning quad and N
sprites, either instanced (`?sprites=N`, per-sprite data uploaded once, animated on the GPU) or as a
CPU sprite batch (`&spritemode=cpu`: every vertex written by C# and the whole buffer re-uploaded
each frame, as MonoGame's SpriteBatch does). A `Timer` drives it.

![OpenTK GLControl on Win32Web](opengl-demo.jpg)

Headless Edge 158, RTX 5080, 1280x800 display, the GL area 800x512. "Render" is the app's own
Stopwatch around one frame's GL calls and CPU work, without the swap (which waits for the display);
"frames/s" is what the app counts; the host's `[gl]` line counts swaps and the frames the browser
actually presented. Two render loops (`?loop=`):
- **timer** (default): a WinForms `Timer { Interval = 1 }` whose Tick renders a frame;
- **idle**: the classic game loop, `Application.Idle += ... while (PeekMessage(...) == 0) Render();`.
  It never waits for a message, so it only works because of the swap barrier (below).

| loop | scene | frames/s (app) | render ms/frame | GL calls/frame | presented / swapped |
|---|---|---|---|---|---|
| timer | quad only | 80.0 - 81.3 | 0.03 | 9 | 81.5 / 82.0 |
| timer | quad + 2,000 instanced sprites | 79.9 - 80.7 | 0.03 | 12 | 81.5 / 81.5 |
| timer | quad + 100,000 instanced sprites | 78.6 - 79.4 | 0.03 | 12 | 79.9 / 79.9 |
| timer | quad + 2,000 CPU sprite-batch sprites | 81.8 - 83.0 | 0.86 - 0.88 | 14 | 81.5 / 82.0 |
| timer | quad + 10,000 CPU sprite-batch sprites | 80.0 - 81.9 | 3.77 - 3.86 | 14 | 80.9 / 81.4 |
| idle | quad only | 90.4 - 91.9 | 0.04 - 0.05 | 9 | 91.0 / 91.0 |
| idle | quad + 2,000 instanced sprites | 91.8 - 92.0 | 0.04 - 0.05 | 12 | 92.0 / 92.0 |
| idle | quad + 100,000 instanced sprites | 88.6 - 91.0 | 0.04 | 12 | 89.9 / 89.9 |
| idle | quad + 2,000 CPU sprite-batch sprites | 90.7 - 91.0 | 1.70 - 2.22 | 14 | 90.4 / 90.4 |
| idle | quad + 10,000 CPU sprite-batch sprites | 87.6 - 89.0 | 6.79 - 7.00 | 14 | 88.8 / 88.8 |

(Before the swap barrier, the timer loop alone reached 87-91 frames/s, but only 63-80 of them were
presented; 25,000 CPU sprites cost 8.9 ms a frame.)

What the numbers say:
- **The frame rate is the browser's frame clock, not the GPU's.** Every swap waits for the page's next
  animation frame, so every frame drawn is presented. Headless Edge's frame clock is not a display:
  it ran at ~90 Hz in this batch and at 210 Hz in an earlier one (`?loop=idle` with 2,000 sprites:
  210.0 frames/s, all presented; with 100,000: ~117, where the GPU's fill rate shows). In a visible
  browser it is the display's refresh rate. The timer loop adds the timer's own 10 ms minimum
  (USER_TIMER_MINIMUM, which the host keeps) to that wait.
- **A GPU-side frame costs ~0.04 ms of the app's time**, 100,000 sprites included: each GL call is one
  wasm `call_indirect` into a JavaScript function that calls WebGL2, and the work stays on the GPU.
- **CPU-written geometry costs what the interpreter costs**: ~0.4-0.7 us per sprite (six vertices
  written in interpreted C#), and the 0.2-1 MB upload per frame is a view of wasm memory handed to
  `bufferSubData` (no copy). AOT for the app's hot code is the lever here, not the graphics path.
- Open item: 50,000 CPU-written sprites crashes the page's renderer process within 4 seconds of
  start, during setup; not diagnosed yet.

**The swap barrier** (`native/win32-graphics.c`). On Windows a render loop is paced by its swap: with
vsync, SwapBuffers blocks until the display takes the frame. Here `glfwSwapBuffers` is hand-written:
it swaps, then suspends (JSPI) until the browser's next animation frame, so the page composites and
input arrives between frames, whether the loop is a timer, an Idle handler or anything else that
never waits for a message. It may only suspend with no JavaScript frame under it: the adapter counts
host calls in progress, and a swap reached from app code the host called (a window procedure the host
sent a message to, a GLFW callback) returns at once, unpaced. `glfwSwapInterval(0)` is still paced:
the browser cannot show more frames than it composites.

Run it: publish the probe, then `PAGE_QUERY="?demo=opengl&sprites=2000" node run-page.mjs <wwwroot>
<playwright-core dir> 25000` (or `node win32web/serve.mjs <wwwroot> 5280` and open
`/index.html?demo=opengl`; add `&loop=idle`, `&sprites=N`, `&spritemode=cpu`). Requires JSPI
(Edge/Chrome 137+) and WebGL2.

Two findings on the way, both matching recorded Windows behaviour:
- `glControl.Invalidate()` does not repaint a GLControl: the control has WS_CLIPCHILDREN (every
  WinForms control does) and is covered by its GLFW child, and a WS_CLIPCHILDREN window's update region
  leaves its visible children out (recorded, Stage 520), so it gets no WM_PAINT. On Windows the same
  holds; the demo renders from its timer, as OpenTK's examples do for continuous animation.
- GLControl's class has CS_OWNDC (`ClassStyle |= 0x23`), which needed private DCs in the host.

## 4. What changed (the pull request)

New host modules, separate from the GDI host:
- `win32-host/src/opengl-host.mjs`: OpenGL 3.3 core on WebGL2 (about 150 entry points). Each GL entry
  is a function in the runtime's table, made once per name when the app asks `glfwGetProcAddress`,
  whose JavaScript calls `WebGL2RenderingContext` directly. Uploads (`glBufferData`, `glTexImage2D`...)
  hand WebGL2 a view of the app's memory with an offset (the `srcOffset` overloads), so the data is
  read in place, never copied into a temporary. The context's canvas sits over the window's client
  area inside the window's presenter element, so the browser composites GPU output with the window.
- `win32-host/src/glfw-host.mjs`: glfw3.dll as OpenTK's `NativeWindow` uses it, over the user32 hosts.
- `win32-host/src/user32-bare-names.mjs`: `GetWindowLong(Ptr)`/`SetWindowLong(Ptr)` imported without
  a suffix, bound to the A entry as Windows binds them.

Changes to existing hosts (small, for the reviewer of the window manager and GDI):
- `display-context.mjs` + `gdi-host.mjs`: CS_OWNDC private DCs (GLControl's class style): one GDI DC per
  window whose state persists across GetDC/BeginPaint, re-targeted at the window's current surface
  each time (`retargetWindowDC`, `windowDCDone`). CS_CLASSDC is still a named error.
- `window-geometry.mjs` + `window-state.mjs`: SetParent of a *hidden* top-level window, followed by
  `SetWindowLong(GWL_STYLE)` adding WS_CHILD, makes it its new parent's child. GLControl does exactly
  this with its GLFW window. Visible top-level windows and other WS_CHILD changes stay named errors.
- `native/win32-graphics.c` (new, hand-written stub): `glfwSwapBuffers` with the swap barrier; StubGen
  `--native=glfw3!glfwSwapBuffers`.
- `wwwroot/win32-adapter.mjs`: counts host calls in progress (for the barrier), creates the two hosts, gives them table functions (the existing
  GetProcAddress thunk), keeps GL canvases in place after each presenter flush, and logs `[gl]` frame
  rates every two seconds.
- StubGen output: `glfw3.dll.c` (149 entries) and OpenTK's `kernel32`/`winmm`/bare-name `user32`
  imports, from adding OpenTK.GLControl, OpenTK.Windowing.Desktop and
  OpenTK.Windowing.GraphicsLibraryFramework to StubGen's inputs (the existing inputs reproduce the
  committed stubs byte for byte).

Runtime changes (all general; none knows about OpenTK):
- `System.OperatingSystem`: the opt-in `Win32Web.WindowsPersonality` runtime property. Browser only:
  `IsOSPlatform("Windows")` is true (as well as "Browser") and `Environment.OSVersion` is Win32NT
  10.0.26100. Windows libraries gate on these (both OpenTKs do).
- Browser delegate entry points take `string` parameters (UTF-8 or UTF-16 by `MarshalAs`/`CharSet`)
  and `bool` parameters and returns (BOOL, U1, I1). GLFW's callbacks have both.
- Interpreter: an unmanaged `calli` whose only marshaling is by-value `bool` arguments runs without a
  stub on wasm (the value is an i32 0/1 on both sides). OpenTK's GL bindings have 259 such entries
  (`glVertexAttribPointer`'s `normalized`, `glUniformMatrix4fv`'s `transpose`...). Other marshaling
  calli is still `BADCODE`.
- System.Diagnostics.Process builds for browser (`GetCurrentProcess()` with id and name), and
  System.Native defines `TryConvertSignalCodeToPosixSignal` for it: the same changes as 18973362058
  and faaa7968568 on `suites-host`, which found the gap first.

Probe: `?demo=opengl` (GLDemo.cs). OpenTK 4.9.4 and OpenTK.GLControl 4.0.2 (MIT) are fetched from
nuget.org as `PackageDownload` and referenced as assemblies: their WindowsDesktop framework reference
and native GLFW binaries do not apply to browser-wasm.

## 5. Known limits and next steps

- **Overlap.** The GL canvas is above its top-level window's pixels: sibling windows drawn over the GL
  child, or a menu inside the same top-level, are covered by it. Separate top-level windows (dialogs,
  menus, combo lists) stack correctly. Clipping the canvas to the child's visible region is next.
- **Coverage.** OpenGL 3.3 core minus what WebGL2 lacks; no legacy immediate mode (`glBegin`), so
  OpenTK 3 samples written for the compatibility profile would need a fixed-function emulator.
- **OpenTK 3.1 (WGL) is not covered.** It needs `opengl32.dll` WGL entry points (straightforward on
  opengl-host.mjs) and, in the runtime, CharSet.Auto marshaled as Unicode with Windows' A/W name
  probe for its user32 imports.
- **Direct3D (MonoGame WindowsDX).** WebGPU is the right target for a D3D11 implementation; out of
  scope here.
