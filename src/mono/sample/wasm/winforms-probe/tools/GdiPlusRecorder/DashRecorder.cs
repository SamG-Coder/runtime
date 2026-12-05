using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;

// Records what real GDI+ draws for dashed pens, for Win32Web's gdiplus-host.mjs (strokeFigures).
// WinForms' PropertyGrid strokes with a dashed pen through GdipDrawLine.
//
//   GdiPlusRecorder dashes <output.json[.gz]>
//
// Every case draws one figure with one pen on a cleared 48x48 32bppPARGB memory bitmap (no window or
// DC is created) with SourceOver, then reads the stored pixels back through a 32bppPARGB lock. "out"
// lists only the pixels that are not 0, as [index, value] pairs. The cases cross:
//   - DashStyle Solid, Dash, Dot, DashDot, DashDotDot and custom dash arrays (GdipSetPenDashArray);
//   - pen widths 1, 2, 3 (and a few 0, 0.5, 1.5, 4 and 5), UnitWorld under the identity transform;
//   - figures: horizontal, vertical, reversed, 45-degree, shallow, steep and fractional lines
//     (GdipDrawLine), polylines (GdipDrawLines/GdipDrawLinesI) with diagonal or only axis-aligned
//     segments, and rectangles (GdipDrawRectangle/I);
//   - SmoothingMode None and AntiAlias, PixelOffsetMode Default and Half;
//   - dash offsets and DashCap Flat, Round and Triangle;
//   - an opaque and a translucent pen color (translucent shows whether overlapping dashes or joins
//     are composited once or twice).
// verify-dashes.mjs replays every case through gdiplus-host.mjs.
static class DashRecorder
{
    const int Size = 48;
    const int Pargb = 0x000E200B;

    record Figure(string Name, string Kind, float[] Coords);
    record DashCase(string Name, int Smoothing, int PixelOffset, float Width, uint Color, int DashStyle, float[] DashArray,
        float DashOffset, int DashCap, Figure Figure);

    // "GdiPlusRecorder dash-probe <cases.json> <output.json>": draws the cases a JSON array lists (the same
    // fields the recording has, without "out"), for experiments that pin a rule down before it gets
    // recorded cases of its own.
    public static void Probe(string input, string output)
    {
        var startup = new StartupInput { Version = 1 };
        Check(GdiplusStartup(out var token, ref startup, IntPtr.Zero), "GdiplusStartup");
        using var document = System.Text.Json.JsonDocument.Parse(File.ReadAllText(input));
        var json = new StringBuilder("[\n");
        bool firstCase = true;
        foreach (var e in document.RootElement.EnumerateArray())
        {
            float[] Floats(string name) => e.TryGetProperty(name, out var v) && v.ValueKind == System.Text.Json.JsonValueKind.Array
                ? v.EnumerateArray().Select(x => x.GetSingle()).ToArray() : null;
            int Int(string name, int fallback = 0) => e.TryGetProperty(name, out var v) ? v.GetInt32() : fallback;
            float Float(string name, float fallback = 0) => e.TryGetProperty(name, out var v) ? v.GetSingle() : fallback;
            var c = new DashCase(e.GetProperty("name").GetString(), Int("smoothing", 3), Int("pixelOffset"), Float("width", 1),
                e.TryGetProperty("color", out var color) ? color.GetUInt32() : 0xff000000, Int("dashStyle"), Floats("dashArray"), Float("dashOffset"),
                Int("dashCap"), new Figure("", e.GetProperty("figure").GetString(), Floats("coords")));
            uint[] pixels = Draw(c);
            json.Append(firstCase ? "" : ",\n").Append("{\"name\": \"").Append(c.Name).Append("\", \"out\": [");
            bool first = true;
            for (int p = 0; p < pixels.Length; p++)
                if (pixels[p] != 0) { json.Append(first ? "" : ",").Append(p).Append(',').Append(pixels[p]); first = false; }
            json.Append("]}");
            firstCase = false;
        }
        File.WriteAllText(output, json.Append("\n]\n").ToString());
        GdiplusShutdown(token);
    }

    public static void Run(string output)
    {
        var startup = new StartupInput { Version = 1 };
        Check(GdiplusStartup(out var token, ref startup, IntPtr.Zero), "GdiplusStartup");

        var figures = new[]
        {
            new Figure("h", "line", new[] { 4f, 10f, 44f, 10f }),
            new Figure("hrev", "line", new[] { 44f, 10f, 4f, 10f }),
            new Figure("v", "line", new[] { 10f, 4f, 10f, 44f }),
            new Figure("d45", "line", new[] { 4f, 4f, 40f, 40f }),
            new Figure("shallow", "line", new[] { 3f, 5f, 44f, 17f }),
            new Figure("steep", "line", new[] { 5f, 3f, 17f, 44f }),
            new Figure("frac", "line", new[] { 3.3f, 7.6f, 41.7f, 29.2f }),
            new Figure("hhalf", "line", new[] { 4.5f, 10.5f, 40.5f, 10.5f }),
            new Figure("lines", "lines", new[] { 4f, 4f, 30f, 4f, 30f, 30f, 10f, 40f }),
            new Figure("linesodd", "linesI", new[] { 3f, 3f, 13f, 3f, 13f, 8f, 40f, 20f }),
            new Figure("rect", "rect", new[] { 5f, 5f, 30f, 20f }),
            new Figure("rectI", "rectI", new[] { 6f, 6f, 29f, 21f }),
            new Figure("rectfrac", "rect", new[] { 5.5f, 5.5f, 30f, 20f }),
            // Axis-aligned polylines: segments shorter than a dash, both turn directions, a U-turn, a
            // collinear reversal, fractional vertices; a rectangle smaller than one period; a line
            // shorter than a dash; an upward line.
            new Figure("zigzag", "linesI", new[] { 4f, 4f, 20f, 4f, 20f, 6f, 30f, 6f, 30f, 30f, 28f, 30f, 28f, 40f }),
            new Figure("uturn", "lines", new[] { 4f, 10f, 40f, 10f, 40f, 12f, 4f, 12f }),
            new Figure("reverse", "lines", new[] { 4f, 10f, 30f, 10f, 15f, 10f }),
            new Figure("lfrac", "lines", new[] { 4.5f, 4.25f, 30.25f, 4.25f, 30.25f, 30.75f }),
            new Figure("tiny", "rect", new[] { 10f, 10f, 3f, 2f }),
            new Figure("short", "line", new[] { 10f, 10f, 12f, 10f }),
            new Figure("vrev", "line", new[] { 10f, 44f, 10f, 4f }),
        };
        var styles = new (string Name, int Style, float[] Array)[]
        {
            ("solid", 0, null), ("dash", 1, null), ("dot", 2, null), ("dashdot", 3, null), ("dashdotdot", 4, null),
            ("custom2-2", 5, new[] { 2f, 2f }), ("custom1-2", 5, new[] { 1f, 2f }), ("custom4-1-2-1", 5, new[] { 4f, 1f, 2f, 1f }),
            ("custom.5-.5", 5, new[] { 0.5f, 0.5f }), ("custom1.5-2.5", 5, new[] { 1.5f, 2.5f }), ("custom3", 5, new[] { 3f }),
        };
        const uint Opaque = 0xff204080, Translucent = 0x80c02010;
        var cases = new List<DashCase>();
        foreach (int smoothing in new[] { 3, 4 })
            foreach (int pixelOffset in new[] { 0, 4 })
                foreach (var f in figures)
                {
                    foreach (float width in new[] { 1f, 2f, 3f })
                    {
                        foreach (var s in styles)
                            cases.Add(new DashCase($"{s.Name} w{width} {f.Name}", smoothing, pixelOffset, width, Opaque, s.Style, s.Array, 0, 0, f));
                        foreach (var s in new[] { styles[1], styles[2], styles[7] })
                            foreach (float offset in new[] { 0.5f, 1f, 2.5f, -1f, 7f })
                                cases.Add(new DashCase($"{s.Name} w{width} off{offset.ToString(CultureInfo.InvariantCulture)} {f.Name}", smoothing, pixelOffset, width, Opaque, s.Style, s.Array, offset, 0, f));
                        foreach (var s in new[] { styles[1], styles[2], styles[3], styles[5] })
                            foreach (int cap in new[] { 2, 3 })
                                cases.Add(new DashCase($"{s.Name} w{width} cap{cap} {f.Name}", smoothing, pixelOffset, width, Opaque, s.Style, s.Array, 0, cap, f));
                        foreach (var s in new[] { styles[0], styles[1], styles[2], styles[4] })
                            cases.Add(new DashCase($"{s.Name} w{width} translucent {f.Name}", smoothing, pixelOffset, width, Translucent, s.Style, s.Array, 0, 0, f));
                    }
                    foreach (float width in new[] { 0f, 4f, 5f })
                        foreach (var s in new[] { styles[1], styles[2], styles[7], styles[9] })
                            cases.Add(new DashCase($"{s.Name} w{width} {f.Name}", smoothing, pixelOffset, width, Opaque, s.Style, s.Array, 0, 0, f));
                    foreach (float width in new[] { 0.5f, 1.5f })
                        foreach (var s in new[] { styles[0], styles[1], styles[2], styles[3] })
                            cases.Add(new DashCase($"{s.Name} w{width.ToString(CultureInfo.InvariantCulture)} {f.Name}", smoothing, pixelOffset, width, Opaque, s.Style, s.Array, 0, 0, f));
                }

        var json = new StringBuilder();
        json.Append("{\n  \"recorder\": \"GdiPlusRecorder dashes\",\n");
        json.Append($"  \"process\": \"{(Environment.Is64BitProcess ? "x64" : "x86")}\",\n");
        json.Append($"  \"os\": \"{Environment.OSVersion.VersionString}\",\n");
        json.Append($"  \"size\": {Size},\n  \"cases\": [\n");
        string F(float v) => v.ToString("R", CultureInfo.InvariantCulture);
        for (int i = 0; i < cases.Count; i++)
        {
            var c = cases[i];
            uint[] pixels = Draw(c);
            json.Append("    {\"name\": \"").Append(c.Name).Append("\", \"smoothing\": ").Append(c.Smoothing)
                .Append(", \"pixelOffset\": ").Append(c.PixelOffset).Append(", \"width\": ").Append(F(c.Width))
                .Append(", \"color\": ").Append(c.Color).Append(", \"dashStyle\": ").Append(c.DashStyle)
                .Append(", \"dashArray\": ").Append(c.DashArray == null ? "null" : "[" + string.Join(", ", c.DashArray.Select(F)) + "]")
                .Append(", \"dashOffset\": ").Append(F(c.DashOffset)).Append(", \"dashCap\": ").Append(c.DashCap)
                .Append(", \"figure\": \"").Append(c.Figure.Kind).Append("\", \"coords\": [").Append(string.Join(", ", c.Figure.Coords.Select(F))).Append("]")
                .Append(",\n     \"out\": [");
            bool first = true;
            for (int p = 0; p < pixels.Length; p++)
                if (pixels[p] != 0) { json.Append(first ? "" : ",").Append(p).Append(',').Append(pixels[p]); first = false; }
            json.Append("]}").Append(i + 1 < cases.Count ? ",\n" : "\n");
        }
        json.Append("  ]\n}\n");
        if (output.EndsWith(".gz", StringComparison.OrdinalIgnoreCase))
        {
            using var file = File.Create(output);
            using var gzip = new System.IO.Compression.GZipStream(file, System.IO.Compression.CompressionLevel.SmallestSize);
            gzip.Write(Encoding.UTF8.GetBytes(json.ToString()));
        }
        else File.WriteAllText(output, json.ToString());
        GdiplusShutdown(token);
        Console.WriteLine($"{cases.Count} dash cases -> {output} ({(Environment.Is64BitProcess ? "x64" : "x86")})");
    }

    static unsafe uint[] Draw(DashCase c)
    {
        Check(GdipCreateBitmapFromScan0(Size, Size, 0, Pargb, IntPtr.Zero, out var bitmap), "GdipCreateBitmapFromScan0");
        Check(GdipGetImageGraphicsContext(bitmap, out var g), "GdipGetImageGraphicsContext");
        Check(GdipSetSmoothingMode(g, c.Smoothing), "GdipSetSmoothingMode");
        Check(GdipSetPixelOffsetMode(g, c.PixelOffset), "GdipSetPixelOffsetMode");
        Check(GdipCreatePen1(c.Color, c.Width, 0 /* UnitWorld */, out var pen), "GdipCreatePen1");
        if (c.DashArray != null) Check(GdipSetPenDashArray(pen, c.DashArray, c.DashArray.Length), "GdipSetPenDashArray");
        else Check(GdipSetPenDashStyle(pen, c.DashStyle), "GdipSetPenDashStyle");
        if (c.DashOffset != 0) Check(GdipSetPenDashOffset(pen, c.DashOffset), "GdipSetPenDashOffset");
        if (c.DashCap != 0) Check(GdipSetPenDashCap197819(pen, c.DashCap), "GdipSetPenDashCap197819");
        var k = c.Figure.Coords;
        switch (c.Figure.Kind)
        {
            case "line": Check(GdipDrawLine(g, pen, k[0], k[1], k[2], k[3]), "GdipDrawLine"); break;
            case "lines": Check(GdipDrawLines(g, pen, k, k.Length / 2), "GdipDrawLines"); break;
            case "linesI": Check(GdipDrawLinesI(g, pen, k.Select(v => (int)v).ToArray(), k.Length / 2), "GdipDrawLinesI"); break;
            case "rect": Check(GdipDrawRectangle(g, pen, k[0], k[1], k[2], k[3]), "GdipDrawRectangle"); break;
            case "rectI": Check(GdipDrawRectangleI(g, pen, (int)k[0], (int)k[1], (int)k[2], (int)k[3]), "GdipDrawRectangleI"); break;
            default: throw new InvalidOperationException(c.Figure.Kind);
        }
        GdipDeletePen(pen);
        GdipDeleteGraphics(g);
        var data = new BitmapData();
        var rect = new Rect { Width = Size, Height = Size };
        Check(GdipBitmapLockBits(bitmap, ref rect, 1 /* ReadOnly */, Pargb, ref data), "GdipBitmapLockBits");
        var result = new uint[Size * Size];
        for (int y = 0; y < Size; y++)
            for (int x = 0; x < Size; x++) result[y * Size + x] = ((uint*)((byte*)data.Scan0 + y * data.Stride))[x];
        Check(GdipBitmapUnlockBits(bitmap, ref data), "GdipBitmapUnlockBits");
        GdipDisposeImage(bitmap);
        return result;
    }

    static void Check(int status, string what)
    {
        if (status != 0) throw new InvalidOperationException(what + " returned GDI+ status " + status);
    }

    [StructLayout(LayoutKind.Sequential)] struct StartupInput { public int Version; public IntPtr Callback; public int SuppressBackgroundThread; public int SuppressExternalCodecs; }
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int X, Y, Width, Height; }
    [StructLayout(LayoutKind.Sequential)] struct BitmapData { public int Width, Height, Stride, PixelFormat; public IntPtr Scan0, Reserved; }

    [DllImport("gdiplus.dll")] static extern int GdiplusStartup(out IntPtr token, ref StartupInput input, IntPtr output);
    [DllImport("gdiplus.dll")] static extern void GdiplusShutdown(IntPtr token);
    [DllImport("gdiplus.dll")] static extern int GdipCreateBitmapFromScan0(int width, int height, int stride, int format, IntPtr scan0, out IntPtr bitmap);
    [DllImport("gdiplus.dll")] static extern int GdipBitmapLockBits(IntPtr bitmap, ref Rect rect, int flags, int format, ref BitmapData data);
    [DllImport("gdiplus.dll")] static extern int GdipBitmapUnlockBits(IntPtr bitmap, ref BitmapData data);
    [DllImport("gdiplus.dll")] static extern int GdipGetImageGraphicsContext(IntPtr image, out IntPtr graphics);
    [DllImport("gdiplus.dll")] static extern int GdipDeleteGraphics(IntPtr graphics);
    [DllImport("gdiplus.dll")] static extern int GdipDisposeImage(IntPtr image);
    [DllImport("gdiplus.dll")] static extern int GdipSetSmoothingMode(IntPtr graphics, int mode);
    [DllImport("gdiplus.dll")] static extern int GdipSetPixelOffsetMode(IntPtr graphics, int mode);
    [DllImport("gdiplus.dll")] static extern int GdipCreatePen1(uint argb, float width, int unit, out IntPtr pen);
    [DllImport("gdiplus.dll")] static extern int GdipDeletePen(IntPtr pen);
    [DllImport("gdiplus.dll")] static extern int GdipSetPenDashStyle(IntPtr pen, int style);
    [DllImport("gdiplus.dll")] static extern int GdipSetPenDashArray(IntPtr pen, float[] dashes, int count);
    [DllImport("gdiplus.dll")] static extern int GdipSetPenDashOffset(IntPtr pen, float offset);
    [DllImport("gdiplus.dll")] static extern int GdipSetPenDashCap197819(IntPtr pen, int cap);
    [DllImport("gdiplus.dll")] static extern int GdipDrawLine(IntPtr graphics, IntPtr pen, float x1, float y1, float x2, float y2);
    [DllImport("gdiplus.dll")] static extern int GdipDrawLines(IntPtr graphics, IntPtr pen, float[] points, int count);
    [DllImport("gdiplus.dll")] static extern int GdipDrawLinesI(IntPtr graphics, IntPtr pen, int[] points, int count);
    [DllImport("gdiplus.dll")] static extern int GdipDrawRectangle(IntPtr graphics, IntPtr pen, float x, float y, float width, float height);
    [DllImport("gdiplus.dll")] static extern int GdipDrawRectangleI(IntPtr graphics, IntPtr pen, int x, int y, int width, int height);
}
