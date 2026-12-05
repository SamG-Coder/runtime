using System.Runtime.InteropServices;
using System.Text;

// Records what real GDI+ draws for DrawImage with InterpolationMode HighQualityBilinear (6) and
// HighQualityBicubic (7), for Win32Web's gdiplus-images.mjs. WinForms' ScaleHelper.ScaleToSize draws
// 16x16 icons into DPI-scaled bitmaps with HighQualityBicubic and a (-0.5, -0.5) source offset, scaling
// down (PropertyGrid's 7x8 glyphs) and up (16 -> 24 at 150%).
//
// Everything lives in memory bitmaps; no window or DC is created. Each case draws a source bitmap
// (32bppARGB or 32bppPARGB) into a cleared 32bppPARGB or 32bppARGB bitmap with GdipDrawImageRectRect in
// pixel units, then reads the destination's stored pixels back with LockBits in its own format.
//
// Patterns: impulses (a white column, row or pixel on black or on transparent), ramps, and seeded
// pseudo-random ARGB with every alpha class, at down and up scales, integer, -0.5 and other fractional
// source offsets, and non-uniform scales; SourceCopy into PARGB exposes the filter's premultiplied
// output, SourceOver into ARGB is the WinForms path. Offset sweeps in 1/512-pixel steps over many
// downscale ratios show where GDI+ quantizes kernel positions, and near-integer sweeps show where an
// unscaled draw turns into a plain copy. "src" is the straight ARGB pattern (written through a 32bppARGB
// write lock, so GDI+ premultiplies it for PARGB sources) and "out" the destination's stored pixels.
// verify-highquality.mjs replays every case through gdiplus-images.mjs.
//
// The reference is 64-bit gdiplus.dll, so record with the x64 host. 32-bit gdiplus.dll (the x86 host,
// "C:\Program Files (x86)\dotnet\dotnet.exe" bin/.../GdiPlusRecorder.dll) rounds some channels
// differently: 1264 of the 35430 draws differ.
//
// Run on Windows (with the .NET 10 SDK; copy the project out of the runtime tree if its global.json SDK
// is not installed):
//   dotnet run --project tools/GdiPlusRecorder -- tools/GdiPlusRecorder/recorded-highquality.json.gz
// A .gz output name writes the JSON gzipped (about 36 MB of JSON, 2 MB gzipped).
// "GdiPlusRecorder dashes <output>" records dashed pens instead, and "dash-probe" draws ad hoc pen
// cases (DashRecorder.cs).
if (args.Length == 2 && args[0] == "dashes") { DashRecorder.Run(args[1]); return; }
if (args.Length == 3 && args[0] == "dash-probe") { DashRecorder.Probe(args[1], args[2]); return; }
if (args.Length != 1) throw new ArgumentException("usage: GdiPlusRecorder <output.json[.gz]> | GdiPlusRecorder dashes <output.json[.gz]> | GdiPlusRecorder dash-probe <cases.json> <output.json>");

var startup = new GdiPlus.StartupInput { Version = 1 };
Check(GdiPlus.GdiplusStartup(out var token, ref startup, IntPtr.Zero), "GdiplusStartup");

var json = new StringBuilder();
json.Append("{\n  \"recorder\": \"GdiPlusRecorder\",\n");
json.Append($"  \"process\": \"{(Environment.Is64BitProcess ? "x64" : "x86")}\",\n");
json.Append($"  \"os\": \"{Environment.OSVersion.VersionString}\",\n");
json.Append($"  \"gdiplus\": \"{GdiPlusVersion()}\",\n");

// What GdipGetInterpolationMode reports for each InterpolationMode value set (0..7).
json.Append("  \"interpolationReadback\": [");
for (int mode = 0; mode <= 7; mode++)
{
    IntPtr bitmap = Bitmap(1, 1, Format.Pargb, null);
    Check(GdiPlus.GdipGetImageGraphicsContext(bitmap, out var g), "GdipGetImageGraphicsContext");
    Check(GdiPlus.GdipSetInterpolationMode(g, mode), "GdipSetInterpolationMode");
    Check(GdiPlus.GdipGetInterpolationMode(g, out int read), "GdipGetInterpolationMode");
    GdiPlus.GdipDeleteGraphics(g); GdiPlus.GdipDisposeImage(bitmap);
    json.Append(mode == 0 ? "" : ", ").Append(read);
}
json.Append("],\n  \"cases\": [\n");

var cases = new List<Case>();
var random = new Random(452);

// Straight ARGB patterns, width x height.
uint[] Fill(int w, int h, Func<int, int, uint> at) { var p = new uint[w * h]; for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) p[y * w + x] = at(x, y); return p; }
uint Gray(int v) => 0xff000000u | (uint)(v << 16 | v << 8 | v);
uint[] RandomArgb(int w, int h) => Fill(w, h, (x, y) =>
{
    int kind = random.Next(6);
    uint a = kind switch { 0 => 0u, 1 or 2 => 255u, _ => (uint)random.Next(1, 255) };
    return a << 24 | (uint)random.Next(0, 1 << 24);
});

int[] modes = { 6, 7 };
// 1-D scales along x (source width -> destination width) with rows kept at identity.
(int S, int D)[] scales = { (16, 7), (16, 8), (16, 12), (32, 16), (3, 1), (16, 16), (16, 20), (16, 24), (16, 32), (16, 40), (5, 3), (4, 9), (7, 16), (16, 15), (16, 17) };
float[] offsets = { 0f, -0.5f, 0.25f, 0.5f };
foreach (int mode in modes)
    foreach (var (s, d) in scales)
        foreach (float off in offsets)
        {
            // Every impulse position along x, rows identical (5 rows; the middle one is free of vertical
            // edges). Backgrounds: opaque black (positive weights), mid gray under a white and a black
            // impulse (negative lobes), and transparent (alpha and edges).
            const int Rows = 5;
            for (int k = 0; k < s; k++)
            {
                int kk = k;
                cases.Add(new Case($"col{kk} {s}->{d} off{off}", mode, s, Rows, Fill(s, Rows, (x, y) => x == kk ? 0xffffffffu : 0xff000000u), Format.Pargb,
                    new[] { off, 0f, s, Rows }, d, Rows, Format.Pargb, true));
                cases.Add(new Case($"graycol{kk} {s}->{d} off{off}", mode, s, Rows, Fill(s, Rows, (x, y) => x == kk ? 0xffffffffu : Gray(128)), Format.Pargb,
                    new[] { off, 0f, s, Rows }, d, Rows, Format.Pargb, true));
                cases.Add(new Case($"darkcol{kk} {s}->{d} off{off}", mode, s, Rows, Fill(s, Rows, (x, y) => x == kk ? 0xff000000u : Gray(128)), Format.Pargb,
                    new[] { off, 0f, s, Rows }, d, Rows, Format.Pargb, true));
                if (off == 0f || off == -0.5f)
                    cases.Add(new Case($"alphacol{kk} {s}->{d} off{off}", mode, s, Rows, Fill(s, Rows, (x, y) => x == kk ? 0xffffffffu : 0u), Format.Pargb,
                        new[] { off, 0f, s, Rows }, d, Rows, Format.Pargb, true));
            }
            cases.Add(new Case($"ramp {s}->{d} off{off}", mode, s, Rows, Fill(s, Rows, (x, y) => Gray(s == 1 ? 255 : x * 255 / (s - 1))), Format.Pargb,
                new[] { off, 0f, s, Rows }, d, Rows, Format.Pargb, true));
            cases.Add(new Case($"rows {s}->{d} off{off}", mode, Rows, s, Fill(Rows, s, (x, y) => Gray(s == 1 ? 255 : y * 255 / (s - 1))), Format.Pargb,
                new[] { 0f, off, Rows, s }, Rows, d, Format.Pargb, true));
            cases.Add(new Case($"random {s}->{d} off{off}", mode, s, Rows, RandomArgb(s, Rows), Format.Pargb,
                new[] { off, 0f, s, Rows }, d, Rows, Format.Pargb, true));
        }

// Weight probes: opaque random colors per column, rows identical, so each output channel is one rounded
// linear combination of known inputs (pins the 1-D weights far below 1/255).
foreach (int mode in modes)
    foreach (var (s, d) in new[] { (16, 20), (16, 24), (16, 7), (16, 12), (5, 3), (16, 8) })
        foreach (float off in new[] { 0f, -0.5f })
            for (int n = 0; n < 40; n++)
            {
                var columns = Enumerable.Range(0, s).Select(_ => 0xff000000u | (uint)random.Next(0, 1 << 24)).ToArray();
                cases.Add(new Case($"probe{n} {s}->{d} off{off}", mode, s, 9, Fill(s, 9, (x, y) => columns[x]), Format.Pargb,
                    new[] { off, 0f, s, 9f }, d, 9, Format.Pargb, true));
            }

// Offset sweeps: one opaque white pixel on transparent, the source offset stepped by 1/512 pixel. Where the
// rounded output changes shows where GDI+ quantizes kernel positions.
foreach (int mode in modes)
    foreach (var (s, d) in new[] { (9, 9), (9, 3), (10, 6) })
        for (int k = -512; k <= 512; k++)
        {
            float off = k / 512f;
            cases.Add(new Case($"sweep {s}->{d} off{off:R}", mode, s, 5, Fill(s, 5, (x, y) => x == 4 ? 0xffffffffu : 0u), Format.Pargb,
                new[] { off, 0f, s, 5f }, d, 5, Format.Pargb, true));
        }
// The same sweeps along y (a white row), and 13 -> 5 both ways, coarser.
foreach (int mode in modes)
    foreach (var (s, d) in new[] { (9, 3), (10, 6), (13, 5) })
        for (int k = -512; k <= 512; k += 2)
        {
            float off = k / 512f;
            cases.Add(new Case($"vsweep {s}->{d} off{off:R}", mode, 5, s, Fill(5, s, (x, y) => y == 4 ? 0xffffffffu : 0u), Format.Pargb,
                new[] { 0f, off, 5f, s }, 5, d, Format.Pargb, true));
            if (s == 13)
                cases.Add(new Case($"sweep {s}->{d} off{off:R}", mode, s, 5, Fill(s, 5, (x, y) => x == 4 ? 0xffffffffu : 0u), Format.Pargb,
                    new[] { off, 0f, s, 5f }, d, 5, Format.Pargb, true));
        }

// Downscales whose 16.16 ratio dst/src has fractional parts spread over (0, 1): how the kernel step rounds.
foreach (int mode in modes)
    foreach (var (s, d) in new[] { (21, 4), (19, 8), (11, 10), (10, 2), (9, 8), (23, 16), (11, 4), (23, 11), (5, 2), (23, 9), (23, 12), (5, 4), (19, 11), (21, 17) })
        for (int k = -512; k <= 512; k += 2)
        {
            float off = k / 512f;
            cases.Add(new Case($"rsweep {s}->{d} off{off:R}", mode, s, 5, Fill(s, 5, (x, y) => x == 4 ? 0xffffffffu : 0u), Format.Pargb,
                new[] { off, 0f, s, 5f }, d, 5, Format.Pargb, true));
        }

// Unscaled draws with source offsets near integers: where GDI+ switches to a plain copy.
foreach (int mode in modes)
    foreach (int n in new[] { -2, -1, 0, 1, 2 })
        for (int k = -80; k <= 80; k++)
        {
            float off = n + k / 4096f;
            cases.Add(new Case($"snapx {n}{k:+0;-0;+0}/4096", mode, 9, 5, Fill(9, 5, (x, y) => x == 4 ? 0xffffffffu : 0u), Format.Pargb,
                new[] { off, 0f, 9f, 5f }, 9, 5, Format.Pargb, true));
            cases.Add(new Case($"snapy {n}{k:+0;-0;+0}/4096", mode, 5, 9, Fill(5, 9, (x, y) => y == 4 ? 0xffffffffu : 0u), Format.Pargb,
                new[] { 0f, off, 5f, 9f }, 5, 9, Format.Pargb, true));
        }

// Unscaled with one axis near an integer and the other fractional, or both near integers.
foreach (int mode in modes)
    foreach (var (ox, oy) in new[] { (1 / 128f, 0.25f), (0.25f, 1 / 128f), (1 / 128f, -1 / 128f), (1 + 1 / 128f, 0.5f), (0.5f, -1 - 1 / 128f) })
        cases.Add(new Case($"snap2d {ox:R},{oy:R}", mode, 9, 9, RandomArgb(9, 9), Format.Pargb, new[] { ox, oy, 9f, 9f }, 9, 9, Format.Pargb, true));

// Destinations away from the target's origin, at whole pixels: the kernel positions follow the destination.
foreach (int mode in modes)
    foreach (var (sw, sh, dw, dh) in new[] { (16, 16, 7, 8), (16, 16, 24, 24), (9, 13, 21, 5) })
        foreach (float off in new[] { 0f, -0.5f })
        {
            cases.Add(new Case($"placed {sw}x{sh}->{dw}x{dh}@3,2 off{off}", mode, sw, sh, RandomArgb(sw, sh), Format.Argb,
                new[] { off, off, sw, sh }, dw, dh, Format.Pargb, true, 3, 2));
            cases.Add(new Case($"placed-winforms {sw}x{sh}->{dw}x{dh}@3,2 off{off}", mode, sw, sh, RandomArgb(sw, sh), Format.Argb,
                new[] { off, off, sw, sh }, dw, dh, Format.Argb, false, 3, 2));
        }

// 2-D: uniform and non-uniform scales, random content, both source formats and both destination paths.
(int SW, int SH, int DW, int DH)[] sizes = { (16, 16, 7, 8), (16, 16, 8, 7), (16, 16, 24, 24), (16, 16, 32, 32), (16, 16, 20, 20), (16, 16, 40, 40),
    (16, 16, 12, 12), (32, 32, 16, 16), (16, 16, 24, 12), (16, 16, 10, 28), (3, 3, 1, 1), (16, 16, 16, 16), (9, 13, 21, 5) };
foreach (int mode in modes)
    foreach (var (sw, sh, dw, dh) in sizes)
        foreach (float off in new[] { 0f, -0.5f, 0.3f })
        {
            cases.Add(new Case($"random2d {sw}x{sh}->{dw}x{dh} off{off}", mode, sw, sh, RandomArgb(sw, sh), Format.Pargb,
                new[] { off, off, sw, sh }, dw, dh, Format.Pargb, true));
            cases.Add(new Case($"argb-src {sw}x{sh}->{dw}x{dh} off{off}", mode, sw, sh, RandomArgb(sw, sh), Format.Argb,
                new[] { off, off, sw, sh }, dw, dh, Format.Pargb, true));
            // The WinForms path: a 32bppARGB icon, SourceOver into a transparent 32bppARGB bitmap.
            cases.Add(new Case($"winforms {sw}x{sh}->{dw}x{dh} off{off}", mode, sw, sh, RandomArgb(sw, sh), Format.Argb,
                new[] { off, off, sw, sh }, dw, dh, Format.Argb, false));
            int px = sw / 2, py = sh / 3;
            cases.Add(new Case($"pixel {sw}x{sh}->{dw}x{dh} off{off}", mode, sw, sh, Fill(sw, sh, (x, y) => x == px && y == py ? 0xffffffffu : 0xff000000u), Format.Pargb,
                new[] { off, off, sw, sh }, dw, dh, Format.Pargb, true));
        }
// Opaque 32bppRGB and 24bppRGB sources (opaque patterns, so the write lock's conversion keeps the colors).
foreach (int mode in modes)
    foreach (int format in new[] { Format.Rgb32, Format.Rgb24 })
        foreach (var (sw, sh, dw, dh, off) in new[] { (16, 16, 7, 8, -0.5f), (16, 16, 24, 24, -0.5f), (9, 13, 21, 5, 0.3f) })
            cases.Add(new Case($"{Format.Name(format)}-src {sw}x{sh}->{dw}x{dh} off{off}", mode, sw, sh, Fill(sw, sh, (x, y) => 0xff000000u | (uint)random.Next(0, 1 << 24)),
                format, new[] { off, off, sw, sh }, dw, dh, Format.Pargb, true));

// Source sub-rectangles inside a larger image (are pixels outside the rectangle read?).
foreach (int mode in modes)
    foreach (var (dw, dh) in new[] { (5, 5), (12, 12), (3, 7) })
        cases.Add(new Case($"subrect 16x16[4,4,8,8]->{dw}x{dh}", mode, 16, 16, RandomArgb(16, 16), Format.Pargb,
            new[] { 4f, 4f, 8f, 8f }, dw, dh, Format.Pargb, true));

for (int i = 0; i < cases.Count; i++)
{
    var c = cases[i];
    uint[] output = Draw(c);
    json.Append("    {\"name\": \"").Append(c.Name).Append("\", \"mode\": ").Append(c.Mode)
        .Append(", \"srcFormat\": \"").Append(Format.Name(c.SrcFormat))
        .Append("\", \"dstFormat\": \"").Append(c.DstFormat == Format.Argb ? "argb" : "pargb")
        .Append("\", \"compositing\": \"").Append(c.SourceCopy ? "copy" : "over")
        .Append("\", \"srcWidth\": ").Append(c.SrcWidth).Append(", \"srcHeight\": ").Append(c.SrcHeight)
        .Append(", \"srcRect\": [").Append(string.Join(", ", c.SrcRect.Select(v => v.ToString("R", System.Globalization.CultureInfo.InvariantCulture)))).Append(']')
        .Append(", \"dstWidth\": ").Append(c.DstWidth).Append(", \"dstHeight\": ").Append(c.DstHeight)
        .Append(", \"dstX\": ").Append(c.DstX).Append(", \"dstY\": ").Append(c.DstY)
        .Append(", \"targetWidth\": ").Append(c.TargetWidth).Append(", \"targetHeight\": ").Append(c.TargetHeight)
        .Append(",\n     \"src\": [").Append(string.Join(",", c.Source)).Append("],\n     \"out\": [").Append(string.Join(",", output)).Append("]}")
        .Append(i + 1 < cases.Count ? ",\n" : "\n");
}
json.Append("  ]\n}\n");
// The decimal JSON is about 36 MB and gzips to about 2 MB (the sweeps repeat themselves), so a .gz
// output name writes it gzipped.
if (args[0].EndsWith(".gz", StringComparison.OrdinalIgnoreCase))
{
    using var file = File.Create(args[0]);
    using var gzip = new System.IO.Compression.GZipStream(file, System.IO.Compression.CompressionLevel.SmallestSize);
    gzip.Write(Encoding.UTF8.GetBytes(json.ToString()));
}
else File.WriteAllText(args[0], json.ToString());
GdiPlus.GdiplusShutdown(token);
Console.WriteLine($"{cases.Count} cases -> {args[0]} ({(Environment.Is64BitProcess ? "x64" : "x86")})");

// Draws one case and returns the destination's stored pixels.
static unsafe uint[] Draw(Case c)
{
    // The source is filled through LockBits in its own format: straight values for ARGB, and for PARGB
    // the straight pattern premultiplied by GDI+ itself (a write-mode lock in ARGB converts).
    IntPtr source = Bitmap(c.SrcWidth, c.SrcHeight, c.SrcFormat, c.Source);
    IntPtr target = Bitmap(c.TargetWidth, c.TargetHeight, c.DstFormat, null);
    Check(GdiPlus.GdipGetImageGraphicsContext(target, out var g), "GdipGetImageGraphicsContext");
    Check(GdiPlus.GdipSetInterpolationMode(g, c.Mode), "GdipSetInterpolationMode");
    if (c.SourceCopy) Check(GdiPlus.GdipSetCompositingMode(g, 1), "GdipSetCompositingMode");
    var r = c.SrcRect;
    Check(GdiPlus.GdipDrawImageRectRect(g, source, c.DstX, c.DstY, c.DstWidth, c.DstHeight, r[0], r[1], r[2], r[3], 2 /* UnitPixel */, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero), "GdipDrawImageRectRect");
    GdiPlus.GdipDeleteGraphics(g);
    uint[] result = Read(target, c.TargetWidth, c.TargetHeight, c.DstFormat);
    GdiPlus.GdipDisposeImage(source); GdiPlus.GdipDisposeImage(target);
    return result;
}

static unsafe IntPtr Bitmap(int width, int height, int format, uint[] straight)
{
    Check(GdiPlus.GdipCreateBitmapFromScan0(width, height, 0, format, IntPtr.Zero, out var bitmap), "GdipCreateBitmapFromScan0");
    if (straight != null)
    {
        var data = new GdiPlus.BitmapData();
        var rect = new GdiPlus.Rect { Width = width, Height = height };
        Check(GdiPlus.GdipBitmapLockBits(bitmap, ref rect, 2 /* WriteOnly */, Format.Argb, ref data), "GdipBitmapLockBits");
        for (int y = 0; y < height; y++)
            for (int x = 0; x < width; x++) ((uint*)((byte*)data.Scan0 + y * data.Stride))[x] = straight[y * width + x];
        Check(GdiPlus.GdipBitmapUnlockBits(bitmap, ref data), "GdipBitmapUnlockBits");
    }
    return bitmap;
}

static unsafe uint[] Read(IntPtr bitmap, int width, int height, int format)
{
    var data = new GdiPlus.BitmapData();
    var rect = new GdiPlus.Rect { Width = width, Height = height };
    Check(GdiPlus.GdipBitmapLockBits(bitmap, ref rect, 1 /* ReadOnly */, format, ref data), "GdipBitmapLockBits");
    var result = new uint[width * height];
    for (int y = 0; y < height; y++)
        for (int x = 0; x < width; x++) result[y * width + x] = ((uint*)((byte*)data.Scan0 + y * data.Stride))[x];
    Check(GdiPlus.GdipBitmapUnlockBits(bitmap, ref data), "GdipBitmapUnlockBits");
    return result;
}

static string GdiPlusVersion()
{
    string path = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "gdiplus.dll");
    if (!File.Exists(path)) return "winsxs";
    return System.Diagnostics.FileVersionInfo.GetVersionInfo(path).FileVersion ?? "unknown";
}

static void Check(int status, string what)
{
    if (status != 0) throw new InvalidOperationException(what + " returned GDI+ status " + status);
}

// The destination rectangle is (DstX, DstY, DstWidth, DstHeight) in a target bitmap with a DstX, DstY margin on every side.
record Case(string Name, int Mode, int SrcWidth, int SrcHeight, uint[] Source, int SrcFormat, float[] SrcRect, int DstWidth, int DstHeight, int DstFormat, bool SourceCopy,
    int DstX = 0, int DstY = 0)
{
    public int TargetWidth => DstWidth + 2 * DstX;
    public int TargetHeight => DstHeight + 2 * DstY;
}

static class Format
{
    public const int Argb = 0x0026200A, Pargb = 0x000E200B, Rgb32 = 0x00022009, Rgb24 = 0x00021808;
    public static string Name(int format) => format switch { Argb => "argb", Pargb => "pargb", Rgb32 => "rgb32", _ => "rgb24" };
}

static class GdiPlus
{
    [StructLayout(LayoutKind.Sequential)] public struct StartupInput { public int Version; public IntPtr Callback; public int SuppressBackgroundThread; public int SuppressExternalCodecs; }
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int X, Y, Width, Height; }
    [StructLayout(LayoutKind.Sequential)] public struct BitmapData { public int Width, Height, Stride, PixelFormat; public IntPtr Scan0, Reserved; }

    [DllImport("gdiplus.dll")] public static extern int GdiplusStartup(out IntPtr token, ref StartupInput input, IntPtr output);
    [DllImport("gdiplus.dll")] public static extern void GdiplusShutdown(IntPtr token);
    [DllImport("gdiplus.dll")] public static extern int GdipCreateBitmapFromScan0(int width, int height, int stride, int format, IntPtr scan0, out IntPtr bitmap);
    [DllImport("gdiplus.dll")] public static extern int GdipBitmapLockBits(IntPtr bitmap, ref Rect rect, int flags, int format, ref BitmapData data);
    [DllImport("gdiplus.dll")] public static extern int GdipBitmapUnlockBits(IntPtr bitmap, ref BitmapData data);
    [DllImport("gdiplus.dll")] public static extern int GdipGetImageGraphicsContext(IntPtr image, out IntPtr graphics);
    [DllImport("gdiplus.dll")] public static extern int GdipDeleteGraphics(IntPtr graphics);
    [DllImport("gdiplus.dll")] public static extern int GdipDisposeImage(IntPtr image);
    [DllImport("gdiplus.dll")] public static extern int GdipSetInterpolationMode(IntPtr graphics, int mode);
    [DllImport("gdiplus.dll")] public static extern int GdipGetInterpolationMode(IntPtr graphics, out int mode);
    [DllImport("gdiplus.dll")] public static extern int GdipSetCompositingMode(IntPtr graphics, int mode);
    [DllImport("gdiplus.dll")] public static extern int GdipDrawImageRectRect(IntPtr graphics, IntPtr image, float dx, float dy, float dw, float dh,
        float sx, float sy, float sw, float sh, int unit, IntPtr attributes, IntPtr callback, IntPtr callbackData);
}
