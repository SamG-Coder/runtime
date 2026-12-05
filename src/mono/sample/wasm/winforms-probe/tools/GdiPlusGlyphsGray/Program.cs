using System.Drawing;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Text.Json;

// Win32Web: records how GDI+ draws AntiAliasGridFit text (TextRenderingHint 3), for win32-host's
// gdiplus-glyphs-gray.json, and checks the model gdiplus-glyphs.mjs / gdiplus-text.mjs draw it with:
//   * each glyph drawn alone through an HDC-backed Graphics gives one grey level (0..15) per pixel; some faces (Segoe UI)
//     sit at quarter pixels vertically (the origin's y rounds to the nearest 1/4), so their glyphs are kept at 4 phases;
//   * where glyphs overlap the larger level wins;
//   * a touched pixel is premultiplied source-over with alpha e = round(brush alpha x coverage), coverage being 255 less
//     the level's black-on-white value (checked against every text/destination pair at every level);
//   * placement is decision 0230's grid fit with GDI's ANTIALIASED_QUALITY advances.
// Whole strings drawn by GDI+ (several colours, fractional origins, both layouts) must equal the composition, or the
// record is left out ("excluded"). Each record also lists the fractional pixel sizes verified to draw as it.
// Measurement modes (one argument): phase (vertical/horizontal phases), bitmap (bitmap Graphics vs DC), alpha/alpha2
// (translucent brushes), dcalpha (the same over a DC), transdst and roundtrip (translucent bitmap destinations: a
// fill with alpha e, and the ink box GDI+ converts through PARGB), frac (fractional sizes), contrast (TextContrast
// changes AntiAliasGridFit and ClearType text, not SingleBitPerPixelGridFit), fromgraphics
// (Bitmap(int, int, Graphics)); "gdump <csv>" and "filldump <csv>" dump samples for offline checks.
//
// Run on Windows (x86, as the oracle), drawing only into memory bitmaps; copy the folder outside the repo to build it:
//   dotnet build -c Release
//   "C:/Program Files (x86)/dotnet/dotnet.exe" bin/Release/net10.0-windows/GdiPlusGlyphsGray.dll
//       <repo>/win32web/win32-host/src/gdiplus-advances.json <repo>/win32web/win32-host/src/gdiplus-glyphs-gray.json
if (args.Length == 1 && args[0] == "transdst")
{
    // Win32Web: text over translucent bitmap pixels vs a solid fill with alpha e = round(a * coverage).
    var lv = new[] { 255, 243, 230, 217, 204, 191, 177, 163, 148, 133, 116, 99, 81, 60, 37, 0 };
    using var font = new Font("Segoe UI", 12, FontStyle.Regular, GraphicsUnit.Pixel);
    string text = "Hello, Wg!fiAVry@MW%& ilm";
    var refBW = HdcCanvas.Draw(font, text, 2, 2, true, TextRenderingHint.AntiAliasGridFit, 0, 0xffffff);
    var fillCache = new Dictionary<(int, int, uint, PixelFormat), int>();
    int Fill(int e, int fg, uint dst, PixelFormat format)
    {
        if (fillCache.TryGetValue((e, fg, dst, format), out int v)) return v;
        using var b = new Bitmap(1, 1, format);
        if (format == PixelFormat.Format32bppPArgb)
        {
            var d0 = b.LockBits(new Rectangle(0, 0, 1, 1), ImageLockMode.WriteOnly, format); Marshal.WriteInt32(d0.Scan0, (int)dst); b.UnlockBits(d0);
        }
        else b.SetPixel(0, 0, Color.FromArgb((int)dst));
        using (var g = Graphics.FromImage(b)) using (var br = new SolidBrush(Color.FromArgb(e, (fg >> 16) & 255, (fg >> 8) & 255, fg & 255))) g.FillRectangle(br, 0, 0, 1, 1);
        var d = b.LockBits(new Rectangle(0, 0, 1, 1), ImageLockMode.ReadOnly, format); v = Marshal.ReadInt32(d.Scan0); b.UnlockBits(d);
        return fillCache[(e, fg, dst, format)] = v;
    }
    foreach (var format in new[] { PixelFormat.Format32bppArgb, PixelFormat.Format32bppPArgb })
    {
        int n = 0, bad = 0; string first = null;
        foreach (uint dst in new uint[] { 0x00000000, 0x80ff0000, 0x40203040, 0xc0e0d0c0, 0x01ffffff, 0xfe102030 })
        foreach (int a in new[] { 255, 0x40, 0x80 })
        foreach (int fg in new[] { 0x000000, 0xffffff, 0x1e395b })
        {
            using var bitmap = new Bitmap(400, 64, format);
            var data = bitmap.LockBits(new Rectangle(0, 0, 400, 64), ImageLockMode.WriteOnly, format);
            for (int i = 0; i < 400 * 64; i++) Marshal.WriteInt32(data.Scan0, 4 * i, (int)dst);
            bitmap.UnlockBits(data);
            using (var g = Graphics.FromImage(bitmap))
            using (var brush = new SolidBrush(Color.FromArgb(a, (fg >> 16) & 255, (fg >> 8) & 255, fg & 255)))
            {
                g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
                g.DrawString(text, font, brush, 2, 2, StringFormat.GenericTypographic);
            }
            data = bitmap.LockBits(new Rectangle(0, 0, 400, 64), ImageLockMode.ReadOnly, format);
            var raw = new int[400 * 64]; Marshal.Copy(data.Scan0, raw, 0, raw.Length); bitmap.UnlockBits(data);
            for (int i = 0; i < raw.Length; i++)
            {
                int l = Array.IndexOf(lv, refBW[i] & 0xff); n++;
                int expected = l == 0 ? (int)dst : Fill((a * (255 - lv[l]) + 127) / 255, fg, dst, format);
                if (raw[i] != expected) { bad++; first ??= $"{format} dst {dst:x8} a {a:x} fg {fg:x6} level {l}: got {raw[i]:x8} fill {expected:x8}"; }
            }
        }
        Console.WriteLine($"{format}: {bad} of {n} pixels differ from a fill with alpha e" + (first != null ? "; first " + first : ""));
    }
    return;
}
if (args.Length == 1 && args[0] == "roundtrip")
{
    // Win32Web: which untouched ARGB pixels does AntiAliasGridFit text round-trip through PARGB?
    uint dst = 0x40203040;
    uint rt; { using var b = new Bitmap(1, 1, PixelFormat.Format32bppArgb); b.SetPixel(0, 0, Color.FromArgb((int)dst)); using (var g = Graphics.FromImage(b)) using (var br = new SolidBrush(Color.FromArgb(0, 0, 0, 0))) g.FillRectangle(br, 0, 0, 1, 1); rt = (uint)b.GetPixel(0, 0).ToArgb(); }
    Console.WriteLine($"fill alpha 0 round trip: {dst:x8} -> {rt:x8}");
    foreach (var (face, em, text, x, y) in new[] { ("Segoe UI", 12f, "Hello", 2f, 2f), ("Segoe UI", 12f, "i", 20.4f, 10.3f), ("Segoe UI", 12f, "W g", 5f, 30f), ("Tahoma", 13f, "Ty", 7f, 7f), ("Segoe UI Symbol", 9.3f, "▼", 50f, 5f) })
    foreach (bool typographic in new[] { true, false })
    {
        using var font = new Font(face, em, FontStyle.Regular, GraphicsUnit.Pixel);
        var refBW = HdcCanvas.Draw(font, text, x, y, typographic, TextRenderingHint.AntiAliasGridFit, 0, 0xffffff);
        using var bitmap = new Bitmap(400, 64, PixelFormat.Format32bppArgb);
        var data = bitmap.LockBits(new Rectangle(0, 0, 400, 64), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
        for (int i = 0; i < 400 * 64; i++) Marshal.WriteInt32(data.Scan0, 4 * i, (int)dst);
        bitmap.UnlockBits(data);
        SizeF measured;
        using (var g = Graphics.FromImage(bitmap)) using (var brush = new SolidBrush(Color.Black))
        { g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit; g.DrawString(text, font, brush, x, y, typographic ? StringFormat.GenericTypographic : StringFormat.GenericDefault); measured = g.MeasureString(text, font, 1000, typographic ? StringFormat.GenericTypographic : StringFormat.GenericDefault); }
        data = bitmap.LockBits(new Rectangle(0, 0, 400, 64), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        var raw = new int[400 * 64]; Marshal.Copy(data.Scan0, raw, 0, raw.Length); bitmap.UnlockBits(data);
        (int, int, int, int) Box(Func<int, bool> pick) { int l = 400, t = 64, r = -1, b = -1; for (int i = 0; i < raw.Length; i++) if (pick(i)) { l = Math.Min(l, i % 400); r = Math.Max(r, i % 400); t = Math.Min(t, i / 400); b = Math.Max(b, i / 400); } return (l, t, r, b); }
        var ink = Box(i => refBW[i] != 0xffffff);
        var changed = Box(i => (uint)raw[i] != dst);
        var rtBox = Box(i => refBW[i] == 0xffffff && (uint)raw[i] != dst);
        int holes = 0; for (int i = 0; i < raw.Length; i++) { int px = i % 400, py = i / 400; if (px >= rtBox.Item1 && px <= rtBox.Item3 && py >= rtBox.Item2 && py <= rtBox.Item4 && refBW[i] == 0xffffff && (uint)raw[i] == dst) holes++; }
        Console.WriteLine($"{face} {em} \"{text}\" at ({x},{y}) {(typographic ? "typo" : "default")}: ink {ink}, round-tripped untouched {rtBox} (holes {holes}), measured {measured.Width}x{measured.Height}");
    }
    return;
}
if (args.Length == 2 && args[0] == "filldump")
{
    // fill results: format,dst,e,fg,result for random translucent destinations
    var random = new Random(7);
    using var w = new StreamWriter(args[1]);
    w.WriteLine("format,dst,e,fg,result");
    foreach (var format in new[] { PixelFormat.Format32bppArgb, PixelFormat.Format32bppPArgb })
    for (int k = 0; k < 20000; k++)
    {
        int da = random.Next(4) switch { 0 => 0, 1 => 255, _ => random.Next(256) };
        uint dst;
        if (format == PixelFormat.Format32bppPArgb) { int r = random.Next(da + 1), g = random.Next(da + 1), b = random.Next(da + 1); dst = (uint)((da << 24) | (r << 16) | (g << 8) | b); }
        else dst = (uint)((da << 24) | random.Next(1 << 24));
        int e = random.Next(3) == 0 ? 255 : random.Next(256), fg = random.Next(1 << 24);
        using var b1 = new Bitmap(1, 1, format);
        var d0 = b1.LockBits(new Rectangle(0, 0, 1, 1), ImageLockMode.WriteOnly, format); Marshal.WriteInt32(d0.Scan0, (int)dst); b1.UnlockBits(d0);
        using (var g = Graphics.FromImage(b1)) using (var br = new SolidBrush(Color.FromArgb(e, (fg >> 16) & 255, (fg >> 8) & 255, fg & 255))) g.FillRectangle(br, 0, 0, 1, 1);
        var d = b1.LockBits(new Rectangle(0, 0, 1, 1), ImageLockMode.ReadOnly, format); uint v = (uint)Marshal.ReadInt32(d.Scan0); b1.UnlockBits(d);
        w.WriteLine($"{(format == PixelFormat.Format32bppArgb ? "argb" : "pargb")},{dst},{e},{fg},{v}");
    }
    return;
}
if (args.Length == 1 && args[0] == "fromgraphics")
{
    using (var g = Graphics.FromHdc(HdcCanvas.Dc))
    using (var b = new Bitmap(41, 25, g))
        Console.WriteLine($"from HDC graphics: format {b.PixelFormat} (0x{(int)b.PixelFormat:x}), dpi {b.HorizontalResolution}x{b.VerticalResolution} (graphics {g.DpiX}), pixel {b.GetPixel(3, 3).ToArgb():x8}, flags 0x{b.Flags:x}");
    foreach (var format in new[] { PixelFormat.Format24bppRgb, PixelFormat.Format32bppArgb, PixelFormat.Format16bppRgb565 })
    using (var src = new Bitmap(10, 10, format))
    {
        src.SetResolution(144, 120);
        using var g = Graphics.FromImage(src);
        using var b = new Bitmap(41, 25, g);
        Console.WriteLine($"from {format} image graphics: format {b.PixelFormat}, dpi {b.HorizontalResolution}x{b.VerticalResolution} (graphics {g.DpiX}x{g.DpiY}), pixel {b.GetPixel(3, 3).ToArgb():x8}, flags 0x{b.Flags:x}");
    }
    return;
}
if (args.Length == 1 && args[0] == "contrast")
{
    // Win32Web: does TextContrast (0..12, default 4) change grid-fitted text, over a DC and on a bitmap?
    foreach (var hint in new[] { TextRenderingHint.SingleBitPerPixelGridFit, TextRenderingHint.AntiAliasGridFit, TextRenderingHint.ClearTypeGridFit, TextRenderingHint.AntiAlias, TextRenderingHint.SystemDefault })
    foreach (bool onBitmap in new[] { false, true })
    {
        int[] Draw(int contrast)
        {
            using var font = new Font("Segoe UI", 12, FontStyle.Regular, GraphicsUnit.Pixel);
            using var bitmap = new Bitmap(400, 64, PixelFormat.Format32bppArgb);
            Graphics g = onBitmap ? Graphics.FromImage(bitmap) : Graphics.FromHdc(HdcCanvas.Dc);
            using (g)
            {
                g.Clear(Color.FromArgb(255, 240, 224, 192));
                g.TextRenderingHint = hint;
                g.TextContrast = contrast;
                using var brush = new SolidBrush(Color.FromArgb(255, 32, 80, 160));
                g.DrawString("Hello, World! fiWg", font, brush, 3.4f, 3.25f, StringFormat.GenericTypographic);
            }
            if (!onBitmap) { var d = HdcCanvas.Draw(new Font("Segoe UI", 1, GraphicsUnit.Pixel), "", 0, 0, true, hint, 0, 0); }
            var data = bitmap.LockBits(new Rectangle(0, 0, 400, 64), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
            var raw = new int[400 * 64]; Marshal.Copy(data.Scan0, raw, 0, raw.Length); bitmap.UnlockBits(data);
            return raw;
        }
        if (!onBitmap) continue; // the DC canvas is checked below with HdcCanvas
        var baseline = Draw(4);
        var diffs = Enumerable.Range(0, 13).Select(c => Draw(c).Zip(baseline).Count(t => t.First != t.Second)).ToArray();
        Console.WriteLine($"{hint} bitmap: pixels differing from contrast 4 at 0..12: {string.Join(" ", diffs)}");
    }
    foreach (var hint in new[] { TextRenderingHint.SingleBitPerPixelGridFit, TextRenderingHint.AntiAliasGridFit, TextRenderingHint.ClearTypeGridFit })
    {
        int[] DrawDc(int contrast)
        {
            using var font = new Font("Segoe UI", 12, FontStyle.Regular, GraphicsUnit.Pixel);
            HdcCanvas.Contrast = contrast;
            var r = HdcCanvas.Draw(font, "Hello, World! fiWg", 3.4f, 3.25f, true, hint, 0x2050a0, 0xf0e0c0);
            HdcCanvas.Contrast = 4;
            return r;
        }
        var baseline = DrawDc(4);
        var diffs = Enumerable.Range(0, 13).Select(c => DrawDc(c).Zip(baseline).Count(t => t.First != t.Second)).ToArray();
        Console.WriteLine($"{hint} over a DC: pixels differing from contrast 4 at 0..12: {string.Join(" ", diffs)}");
    }
    return;
}
if (args.Length == 1 && args[0] == "frac")
{
    string Sig(int[] d) => string.Join(",", d.Select((v, i) => (v, i)).Where(t => t.v != 0xffffff).Select(t => (t.i % 400) + ":" + (t.i / 400) + ":" + (t.v & 0xff)));
    int Left(int[] d, int skip) { var xs = d.Select((v, i) => (v, i)).Where(t => t.v != 0xffffff).Select(t => t.i % 400).Distinct().OrderBy(x => x).ToList(); return xs.Count > 0 ? xs[0] : -1; }
    foreach (float em in new[] { 9f, 9.3f, 9.333333f, 9.5f, 10f })
    {
        using var font = new Font("Segoe UI Symbol", em, FontStyle.Regular, GraphicsUnit.Pixel);
        var one = HdcCanvas.Draw(font, "▼", 40, 20, true, TextRenderingHint.AntiAliasGridFit, 0, 0xffffff);
        var two = HdcCanvas.Draw(font, "▼▼▼▼", 40, 20, true, TextRenderingHint.AntiAliasGridFit, 0, 0xffffff);
        using var g = Graphics.FromHdc(HdcCanvas.Dc);
        g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
        var size = g.MeasureString("▼", font, 1000, StringFormat.GenericTypographic);
        var size4 = g.MeasureString("▼▼▼▼", font, 1000, StringFormat.GenericTypographic);
        var ink = one.Select((v, i) => (v, i)).Where(t => t.v != 0xffffff).ToList();
        int minx = ink.Min(t => t.i % 400), maxx = ink.Max(t => t.i % 400);
        var ink4 = two.Select((v, i) => (v, i)).Where(t => t.v != 0xffffff).Select(t => t.i % 400).ToList();
        Console.WriteLine($"em {em}: lone ink x {minx}..{maxx} ({ink.Count} px, hash {Sig(one).GetHashCode():x}); four ink x {ink4.Min()}..{ink4.Max()}; measure {size.Width} / {size4.Width}");
    }
    return;
}
if (args.Length == 1 && args[0] == "dcalpha")
{
    var lv = new[] { 255, 243, 230, 217, 204, 191, 177, 163, 148, 133, 116, 99, 81, 60, 37, 0 };
    int R(int x) => (x + 127) / 255;
    int bad = 0, n = 0;
    foreach (var (face, style, em) in new[] { ("Segoe UI", 0, 12), ("Tahoma", 1, 13) })
    {
        using var font = new Font(face, em, (FontStyle)style, GraphicsUnit.Pixel);
        HdcCanvas.Alpha = 255;
        var refBW = HdcCanvas.Draw(font, "Hello, World! fiWg", 3, 3, true, TextRenderingHint.AntiAliasGridFit, 0, 0xffffff);
        foreach (int a in new[] { 0x40, 0x80, 0xc8, 1, 254 })
        foreach (var (fg, bg) in new[] { (0x1e395b, 0xf0e0c0), (0xffffff, 0x406080), (0x000000, 0xffffff) })
        {
            HdcCanvas.Alpha = a;
            var d = HdcCanvas.Draw(font, "Hello, World! fiWg", 3, 3, true, TextRenderingHint.AntiAliasGridFit, fg, bg);
            for (int i = 0; i < d.Length; i++)
            {
                int l = Array.IndexOf(lv, refBW[i] & 0xff); n++;
                int expected;
                if (l == 0) expected = bg;
                else { int e = R(a * (255 - lv[l])); expected = 0; for (int sh = 16; sh >= 0; sh -= 8) expected |= (R(((fg >> sh) & 255) * e) + R(((bg >> sh) & 255) * (255 - e))) << sh; }
                if (d[i] != expected) { if (bad++ < 3) Console.WriteLine($"{face} a={a:x} {fg:x6} on {bg:x6} px {i % 400},{i / 400}: got {d[i]:x6} expected {expected:x6}"); }
            }
        }
    }
    HdcCanvas.Alpha = 255;
    Console.WriteLine($"DC path, translucent brushes: {bad} of {n} pixels differ from the source-over model");
    return;
}
if (args.Length == 2 && args[0] == "gdump")
{
    // G(e, fg, bg): full-coverage pixels of "l" text drawn with brush alpha e; CSV fg,bg,e,out.
    var lv = new[] { 255, 243, 230, 217, 204, 191, 177, 163, 148, 133, 116, 99, 81, 60, 37, 0 };
    using var font = new Font("Segoe UI", 16, FontStyle.Bold, GraphicsUnit.Pixel);
    var refBW = HdcCanvas.Draw(font, "l", 2, 2, true, TextRenderingHint.AntiAliasGridFit, 0, 0xffffff);
    int at = Array.FindIndex(refBW, v => (v & 0xff) == 0);
    using var bitmap = new Bitmap(400, 64, PixelFormat.Format32bppArgb);
    using var w = new StreamWriter(args[1]);
    w.WriteLine("fg,bg,e,out");
    for (int fg = 0; fg < 256; fg += 17) for (int bg = 0; bg < 256; bg += 17) for (int e = 0; e < 256; e++)
    {
        using (var g = Graphics.FromImage(bitmap))
        {
            g.Clear(Color.FromArgb(255, bg, bg, bg));
            g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
            using var brush = new SolidBrush(Color.FromArgb(e, fg, fg, fg));
            g.DrawString("l", font, brush, 2, 2, StringFormat.GenericTypographic);
        }
        w.WriteLine($"{fg},{bg},{e},{bitmap.GetPixel(at % 400, at / 400).R}");
    }
    return;
}
if (args.Length == 1 && args[0] == "alpha2")
{
    var lv = new[] { 255, 243, 230, 217, 204, 191, 177, 163, 148, 133, 116, 99, 81, 60, 37, 0 };
    using var font = new Font("Segoe UI", 12, FontStyle.Regular, GraphicsUnit.Pixel);
    string text = "Hello, Wg!fiAVry@MW%& ilm";
    var refBW = HdcCanvas.Draw(font, text, 2, 2, true, TextRenderingHint.AntiAliasGridFit, 0, 0xffffff);
    var pos = new int[16]; for (int l = 1; l < 16; l++) pos[l] = Array.FindIndex(refBW, v => (v & 0xff) == lv[l]);
    int[] DrawA(int a, int fg, int bg)
    {
        using var bitmap = new Bitmap(400, 64, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(bitmap))
        {
            g.Clear(Color.FromArgb(255, bg, bg, bg));
            g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
            using var brush = new SolidBrush(Color.FromArgb(a, fg, fg, fg));
            g.DrawString(text, font, brush, 2, 2, StringFormat.GenericTypographic);
        }
        var data = bitmap.LockBits(new Rectangle(0, 0, 400, 64), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        var raw = new int[400 * 64]; Marshal.Copy(data.Scan0, raw, 0, raw.Length); bitmap.UnlockBits(data);
        return raw;
    }
    foreach (var (fg, bg) in new[] { (32, 240), (200, 60), (100, 180) })
    {
        // value[a][l]
        var value = new int[256, 16];
        for (int a = 0; a < 256; a++) { var d = DrawA(a, fg, bg); for (int l = 1; l < 16; l++) value[a, l] = d[pos[l]] & 0xff; }
        Console.Write($"fg {fg} bg {bg} L15 curve a=0..255 step 17: "); for (int a = 0; a < 256; a += 17) Console.Write(value[a, 15] + " "); Console.WriteLine();
        Console.Write("  opaque per level: "); for (int l = 1; l < 16; l++) Console.Write(value[255, l] + " "); Console.WriteLine();
        // effective alpha hypotheses: e = round/trunc(a * w_l) for w_l from a set
        foreach (var (name, w) in new (string, Func<int, double>)[] { ("bw", l => (255 - lv[l]) / 255.0), ("l/15", l => l / 15.0) })
        foreach (var (rname, r) in new (string, Func<double, int>)[] { ("round", x => (int)Math.Round(x, MidpointRounding.AwayFromZero)), ("trunc", x => (int)x), ("ceil", x => (int)Math.Ceiling(x - 1e-9)) })
        {
            int hits = 0, total = 0;
            for (int a = 0; a < 256; a++) for (int l = 1; l < 16; l++) { total++; if (value[a, l] == value[r(a * w(l)), 15]) hits++; }
            Console.WriteLine($"  e = {rname}(a*{name}): {hits}/{total}");
        }
    }
    return;
}
if (args.Length == 1 && args[0] == "alpha")
{
    // Win32Web: AntiAliasGridFit text with a translucent brush, against candidate models.
    var lv = new[] { 255, 243, 230, 217, 204, 191, 177, 163, 148, 133, 116, 99, 81, 60, 37, 0 };
    using var font = new Font("Segoe UI", 12, FontStyle.Regular, GraphicsUnit.Pixel);
    string text = "Hello, Wg!fiAVry@MW%& ilm";
    var alphaRef = HdcCanvas.Draw(font, text, 2, 2, true, TextRenderingHint.AntiAliasGridFit, 0, 0xffffff);
    int Opaque(int level, int fg, int bg) { var d = DrawA(255, fg, bg); return -1; }
    int[] DrawA(int a, int fg, int bg)
    {
        using var bitmap = new Bitmap(400, 64, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(bitmap))
        {
            g.Clear(Color.FromArgb(255, bg, bg, bg));
            g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
            using var brush = new SolidBrush(Color.FromArgb(a, fg, fg, fg));
            g.DrawString(text, font, brush, 2, 2, StringFormat.GenericTypographic);
        }
        var data = bitmap.LockBits(new Rectangle(0, 0, 400, 64), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        var raw = new int[400 * 64]; Marshal.Copy(data.Scan0, raw, 0, raw.Length); bitmap.UnlockBits(data);
        return raw;
    }
    foreach (int a in new[] { 255, 200, 128, 64, 1 })
    foreach (var (fg, bg) in new[] { (0, 255), (255, 0), (32, 240), (200, 60) })
    {
        var opaque = DrawA(255, fg, bg); var drawn = DrawA(a, fg, bg);
        int m1 = 0, m2 = 0, m3 = 0, m4 = 0, total = 0;
        for (int i = 0; i < drawn.Length; i++)
        {
            int l = Array.IndexOf(lv, alphaRef[i] & 0xff); if (l <= 0) continue;
            total++;
            int o = drawn[i] & 0xff, op = opaque[i] & 0xff;
            double cov = (255 - lv[l]) / 255.0;  // linear coverage from black-on-white
            // 1: lerp between bg and the opaque result by a
            if (o == (int)Math.Round(bg + (op - bg) * a / 255.0)) m1++;
            // 2: plain source-over with alpha a*coverage (coverage = level/15)
            double c2 = a / 255.0 * l / 15.0; if (o == (int)Math.Round(bg + (fg - bg) * c2)) m2++;
            // 3: source-over with alpha a * black-on-white coverage
            double c3 = a / 255.0 * cov; if (o == (int)Math.Round(bg + (fg - bg) * c3)) m3++;
            // 4: integer: alpha' = a*level/15 truncated, then (fg*alpha' + bg*(255-alpha'))/255
            int a4 = a * l / 15; if (o == (fg * a4 + bg * (255 - a4) + 127) / 255) m4++;
        }
        Console.WriteLine($"a={a} fg={fg} bg={bg}: {total} px; lerp-opaque {m1}, a*l/15 {m2}, a*cov {m3}, int a*l/15 {m4}");
        if (a == 128 && fg == 0 && bg == 255)
            for (int l = 1; l <= 15; l++) { int i = Array.FindIndex(alphaRef, v => (v & 0xff) == lv[l]); if (i >= 0) Console.Write($"L{l}:{drawn[i] & 0xff}/{opaque[i] & 0xff} "); }
        if (a == 128 && fg == 0 && bg == 255) Console.WriteLine();
    }
    return;
}
if (args.Length == 1 && args[0] == "bitmap")
{
    // Win32Web: does AntiAliasGridFit text on an opaque 32bpp bitmap Graphics equal the DC path?
    foreach (var format in new[] { PixelFormat.Format32bppArgb, PixelFormat.Format32bppPArgb, PixelFormat.Format32bppRgb, PixelFormat.Format24bppRgb })
    {
        int strings = 0, differing = 0; string firstDiff = null;
        foreach (var (face, style) in new[] { ("Segoe UI", 0), ("Segoe UI", 1), ("Tahoma", 0), ("Microsoft Sans Serif", 0) })
        foreach (int em in new[] { 11, 12, 13, 16 })
        {
            using var font = new Font(face, em, (FontStyle)style, GraphicsUnit.Pixel);
            foreach (bool typographic in new[] { true, false })
            foreach (string text in new[] { "Hello, World!", "OK Cancel Apply Help", "The quick brown fox", "WWWW", "button1" })
            foreach (var (x, y, fg, bg) in new[] { (10f, 10f, 0x000000, 0xffffff), (10.4f, 10.25f, 0x2050a0, 0xf0e0c0), (10.6f, 10.5f, 0xffffff, 0x406080) })
            {
                var dcDrawn = HdcCanvas.Draw(font, text, x, y, typographic, TextRenderingHint.AntiAliasGridFit, fg, bg);
                using var bitmap = new Bitmap(400, 64, format);
                using (var g = Graphics.FromImage(bitmap))
                {
                    g.Clear(Color.FromArgb(255, (bg >> 16) & 255, (bg >> 8) & 255, bg & 255));
                    g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
                    using var brush = new SolidBrush(Color.FromArgb(255, (fg >> 16) & 255, (fg >> 8) & 255, fg & 255));
                    g.DrawString(text, font, brush, x, y, typographic ? StringFormat.GenericTypographic : StringFormat.GenericDefault);
                }
                var data = bitmap.LockBits(new Rectangle(0, 0, 400, 64), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
                var raw = new int[400 * 64]; Marshal.Copy(data.Scan0, raw, 0, raw.Length); bitmap.UnlockBits(data);
                int n = Enumerable.Range(0, raw.Length).Count(i => (raw[i] & 0xffffff) != dcDrawn[i]);
                strings++;
                if (n > 0) { differing++; if (firstDiff == null) { int i = Enumerable.Range(0, raw.Length).First(i => (raw[i] & 0xffffff) != dcDrawn[i]); firstDiff = $"{face} {style} {em} \"{text}\" at ({x},{y}) {fg:x6} on {bg:x6}: {n} px, first ({i % 400},{i / 400}) dc {dcDrawn[i]:x6} bitmap {raw[i] & 0xffffff:x6}"; } }
            }
        }
        Console.WriteLine($"{format}: {differing} of {strings} strings differ from the DC path" + (firstDiff != null ? "; " + firstDiff : ""));
    }
    return;
}
if (args.Length == 1 && args[0] == "phase")
{
    foreach (var face in new[] { "Segoe UI", "Tahoma" })
    {
        using var f = new Font(face, 12, FontStyle.Regular, GraphicsUnit.Pixel);
        foreach (string axis in new[] { "x", "y" })
        {
            var seenHash = new List<string>();
            for (int k = 0; k < 16; k++)
            {
                float px = axis == "x" ? 10 + k / 16f : 10, py = axis == "y" ? 10 + k / 16f : 10;
                var d = HdcCanvas.Draw(f, "Hello", px, py, true, TextRenderingHint.AntiAliasGridFit, 0, 0xffffff);
                int first = Array.FindIndex(d, v => v != 0xffffff);
                string h = string.Join(",", d.Select((v, i) => (v, i)).Where(t => t.v != 0xffffff).Take(400).Select(t => t.i + ":" + (t.v & 0xff)));
                int id = seenHash.IndexOf(h); if (id < 0) { seenHash.Add(h); id = seenHash.Count - 1; }
                Console.Write(id + " ");
            }
            Console.WriteLine($" <- {face} {axis} phases k/16");
        }
        foreach (var (fg, bg) in new[] { (0x2050a0, 0xf0e0c0), (0xffffff, 0x406080) })
        {
            var a = HdcCanvas.Draw(f, "Hello", 10, 10, true, TextRenderingHint.AntiAliasGridFit, fg, bg);
            var g = HdcCanvas.Draw(f, "Hello", 10, 10, true, TextRenderingHint.AntiAliasGridFit, 0, 0xffffff);
            int diff = 0; for (int i = 0; i < a.Length; i++) if ((a[i] == bg) != (g[i] == 0xffffff)) diff++;
            Console.WriteLine($"{face} colour {fg:x6} on {bg:x6}: touched-set differences vs black on white: {diff}");
        }
    }
    return;
}
if (args.Length != 2) throw new ArgumentException("usage: GdiPlusGlyphsGray <gdiplus-advances.json> <output.json>");
// Win32Web: GDI+ AntiAliasGridFit text through an HDC-backed Graphics (as WinForms paints), in the same model as the
// ClearType capture: each glyph drawn alone gives one level per pixel (16 grey steps black on white); levels add,
// capped at the full level, where glyphs overlap; a touched pixel blends text and destination through a table sampled
// for every grey text/destination pair at each level; where glyphs overlap the larger level wins (measured: GDI+ does not
// add them); placement is decision 0230's with GDI's ANTIALIASED_QUALITY
// advances. Strings drawn by GDI+ (several colours, fractional origins, both layouts) must equal the composition, or
// the record is left out.
int[][] ranges = { new[] { 0x20, 0x7e }, new[] { 0xa0, 0xff }, new[] { 0x2013, 0x2014 }, new[] { 0x2018, 0x2019 },
    new[] { 0x201c, 0x201d }, new[] { 0x2022, 0x2022 }, new[] { 0x2026, 0x2026 }, new[] { 0x20ac, 0x20ac }, new[] { 0x2122, 0x2122 } };
var codes = ranges.SelectMany(r => Enumerable.Range(r[0], r[1] - r[0] + 1)).ToArray();
int[] ems = { 9, 10, 11, 12, 13, 15, 16, 18 };
var styles = new (string Face, int Style)[] { ("Segoe UI", 0), ("Segoe UI", 1), ("Segoe UI", 2), ("Microsoft Sans Serif", 0), ("Tahoma", 0), ("Tahoma", 1), ("Segoe UI Symbol", 0) };
// Symbol faces: arrows and geometric shapes (drop-down and expander glyphs) instead of the Latin ranges.
int[][] symbolRanges = { new[] { 0x2190, 0x2199 }, new[] { 0x25a0, 0x25a1 }, new[] { 0x25b2, 0x25c5 }, new[] { 0x25cb, 0x25cb }, new[] { 0x25cf, 0x25cf } };
bool IsSymbolFace(string face) => face == "Segoe UI Symbol";
int[][] RangesFor(string face) => IsSymbolFace(face) ? symbolRanges : ranges;
// Sizes recorded in their own right: whole pixels, and for symbol faces fractional sizes apps use that do not draw as the
// rounded size (Krypton's 6.05 px arrows); placement uses the rounded size's GDI advances, and the strings check decides.
float[] EmsFor(string face) => (IsSymbolFace(face) ? new[] { 6, 7, 8 }.Concat(ems).Select(e => (float)e).Concat(new[] { 6.05f }) : ems.Select(e => (float)e)).ToArray();
int[] CodesFor(string face) => RangesFor(face).SelectMany(r => Enumerable.Range(r[0], r[1] - r[0] + 1)).ToArray();
// Fractional pixel sizes to verify against each whole-pixel record (point sizes at 96 DPI, and 9.3): GDI+ draws some
// as the rounded size (measured for 9.3 and 9.33), but not all (9.5 differs), so only verified ones are listed.
var fractionalCandidates = Enumerable.Range(24, 49).Select(q => (float)(q / 4.0 * 4 / 3)).Concat(new[] { 9.3f }).Where(v => Math.Abs(v - Math.Round(v)) > 1e-4).Distinct().ToArray();
var advancesSnapshot = JsonDocument.Parse(File.ReadAllText(args[0]));
using (var first = new Font("Segoe UI", 12, FontStyle.Regular, GraphicsUnit.Pixel))
    HdcCanvas.Draw(first, "OK", 10, 10, true, TextRenderingHint.SystemDefault, 0, 0xffffff);
// The grey values black on white, from lone glyphs of every record: level 0 is the destination, the darkest is full.
var seen = new SortedSet<int>();
foreach (var (face, style) in styles) foreach (float em in EmsFor(face))
{
    using var font = new Font(face, em, (FontStyle)style, GraphicsUnit.Pixel);
    foreach (int code in CodesFor(face)) foreach (int v in HdcCanvas.Draw(font, ((char)code).ToString(), 40, 20, true, TextRenderingHint.AntiAliasGridFit, 0, 0xffffff)) if (v != 0xffffff) seen.Add(v & 0xff);
}
var levelValues = new[] { 255 }.Concat(seen.Reverse()).ToArray();   // level i: its black-on-white value
Console.WriteLine("levels: " + string.Join(" ", levelValues));
int full = levelValues.Length - 1;
int LevelOf(int value) { int l = Array.IndexOf(levelValues, value); if (l < 0) throw new InvalidOperationException("grey value " + value + " is not a level"); return l; }
// The blend: a pixel position carrying each level in a reference drawing.
var blendFont = new Font("Segoe UI", 16, FontStyle.Regular, GraphicsUnit.Pixel);
string blendText = "Hello, Wg!fiAVry@MW%& ilm/\\|_~";
var reference = HdcCanvas.Draw(blendFont, blendText, 2, 2, true, TextRenderingHint.AntiAliasGridFit, 0, 0xffffff);
var position = Enumerable.Repeat(-1, levelValues.Length).ToArray();
for (int i = 0; i < reference.Length; i++) { if (reference[i] == 0xffffff) continue; int l = LevelOf(reference[i] & 0xff); if (position[l] < 0) position[l] = i; }
var missing = Enumerable.Range(1, full).Where(l => position[l] < 0).ToArray();
if (missing.Length > 0) Console.WriteLine("levels missing from the blend reference: " + string.Join(",", missing));
var table = new byte[levelValues.Length * 256 * 256];
for (int fg = 0; fg < 256; fg++)
    for (int bg = 0; bg < 256; bg++)
    {
        var drawn = HdcCanvas.Draw(blendFont, blendText, 2, 2, true, TextRenderingHint.AntiAliasGridFit, fg * 0x010101, bg * 0x010101);
        for (int l = 1; l <= full; l++) if (position[l] >= 0) table[(l * 256 + fg) * 256 + bg] = (byte)(drawn[position[l]] & 0xff);
        // Grey stays grey: every channel of a sampled pixel must be equal.
        for (int l = 1; l <= full; l++) if (position[l] >= 0) { int v = drawn[position[l]]; if (((v >> 16) & 0xff) != (v & 0xff) || ((v >> 8) & 0xff) != (v & 0xff)) throw new InvalidOperationException("grey text on grey is not grey"); }
    }
Console.WriteLine("gray blend sampled");
// The sampled table is GDI+'s premultiplied source-over with the level's coverage as alpha (e = 255 - its black-on-white
// value): round(text * e / 255) + round(destination * (255 - e) / 255). The host computes it; check every entry.
for (int l = 1; l <= full; l++)
{
    if (position[l] < 0) continue;
    int e = 255 - levelValues[l];
    for (int fg = 0; fg < 256; fg++) for (int bg = 0; bg < 256; bg++)
        if (table[(l * 256 + fg) * 256 + bg] != (fg * e + 127) / 255 + (bg * (255 - e) + 127) / 255)
            throw new InvalidOperationException($"the grey blend at level {l}, text {fg}, destination {bg} is not source-over");
}
Console.WriteLine("gray blend is source-over with the level's coverage");
int Blend(int level, int fg, int bg) => level == 0 ? bg : table[(level * 256 + fg) * 256 + bg];
var records = new List<object>();
var excluded = new List<object>();
int checkedStrings = 0, declined = 0;
foreach (var (face, style) in styles)
foreach (float emF0 in EmsFor(face))
{
    int em = (int)Math.Round(emF0); bool whole = emF0 == em;
    var faceCodes = CodesFor(face);
    using var font = new Font(face, emF0, (FontStyle)style, GraphicsUnit.Pixel);
    var widths = Gdi.Widths(face, em, style, faceCodes, 4);
    var design = Design.Of(advancesSnapshot, face, style, faceCodes);
    float emHeight = new FontFamily(face).GetEmHeight((FontStyle)style);
    // Vertical phases: GDI+ places some faces' anti-aliased glyphs (Segoe UI) at quarter pixels vertically (the origin's
    // y rounds to the nearest 1/4: q = floor(4y + 1/2), whole pixel q >> 2, phase q & 3); x rounds to whole pixels.
    var glyphs = new Dictionary<(int, int), (int Left, int Top, int Width, int Height, byte[] Levels)>();
    var stream = new MemoryStream();
    var phaseStreams = new MemoryStream[4];
    for (int phase = 0; phase < 4; phase++)
    {
    var stream0 = phaseStreams[phase] = new MemoryStream();
    foreach (int code in faceCodes)
    {
        var drawn = HdcCanvas.Draw(font, ((char)code).ToString(), 40, 20 + phase / 4f, true, TextRenderingHint.AntiAliasGridFit, 0, 0xffffff);
        int left = 400, top = 64, right = -1, bottom = -1;
        for (int i = 0; i < drawn.Length; i++) if (drawn[i] != 0xffffff) { int px = i % 400, py = i / 400; left = Math.Min(left, px); right = Math.Max(right, px); top = Math.Min(top, py); bottom = Math.Max(bottom, py); }
        (int, int, int, int, byte[]) glyph = (0, 0, 0, 0, Array.Empty<byte>());
        if (right >= 0)
        {
            int w = right - left + 1, h = bottom - top + 1; var levels = new byte[w * h];
            for (int py = top; py <= bottom; py++) for (int px = left; px <= right; px++) { int v = drawn[py * 400 + px]; if (v != 0xffffff) levels[(py - top) * w + px - left] = (byte)LevelOf(v & 0xff); }
            glyph = (left - 40, top - 20, w, h, levels);
        }
        glyphs[(code, phase)] = glyph;
        stream0.WriteByte((byte)(sbyte)glyph.Item1); stream0.WriteByte((byte)(sbyte)glyph.Item2); stream0.WriteByte((byte)glyph.Item3); stream0.WriteByte((byte)glyph.Item4);
        stream0.Write(glyph.Item5);
    }
    }
    int phases = Enumerable.Range(1, 3).All(ph => phaseStreams[ph].ToArray().SequenceEqual(phaseStreams[0].ToArray())) ? 1 : 4;
    for (int phase = 0; phase < phases; phase++) phaseStreams[phase].WriteTo(stream);
    int[] Compose(string text, int[] pen, float x, float y, bool typographic, int fg, int bg, float emF)
    {
        float left = typographic ? x : (float)(x + (float)(emF * (1.0f / 6)));
        int originX = (int)Math.Floor(left + 0.5), quarter = (int)Math.Floor(4 * y + 0.5), originY = quarter >> 2, phase = phases == 1 ? 0 : quarter & 3;
        var levels = new int[400 * 64];
        for (int i = 0; i < text.Length; i++)
        {
            var g = glyphs[(text[i], phase)];
            for (int gy = 0; gy < g.Height; gy++) for (int gx = 0; gx < g.Width; gx++)
            {
                int l = g.Levels[gy * g.Width + gx]; if (l == 0) continue;
                int px = originX + pen[i] + g.Left + gx, py = originY + g.Top + gy;
                if (px < 0 || px >= 400 || py < 0 || py >= 64) continue;
                levels[py * 400 + px] = Math.Max(levels[py * 400 + px], l);   // overlapping glyphs: the larger level (measured)
            }
        }
        var result = new int[400 * 64];
        for (int p = 0; p < result.Length; p++)
        {
            if (levels[p] == 0) { result[p] = bg; continue; }
            int color = 0;
            for (int shift = 16; shift >= 0; shift -= 8) color |= Blend(levels[p], (fg >> shift) & 0xff, (bg >> shift) & 0xff) << shift;
            result[p] = color;
        }
        return result;
    }
    string Check(bool spaces, Font drawFont, float emF)
    {
        foreach (bool typographic in new[] { true, false })
            foreach (string text in IsSymbolFace(face) ? Strings.FromCodes(faceCodes, em) : Strings.For(face, em, style))
                foreach (var (x, y, fg, bg) in new[] { (10f, 10f, 0x000000, 0xffffff), (10.4f, 10.25f, 0x2050a0, 0xf0e0c0), (10.6f, 10.5f, 0xffffff, 0x406080), (11.5f, 9.75f, 0x000000, 0xffffff) })
                {
                    var positions = Placement.Fit(text, widths, design, faceCodes, emF, emHeight, typographic, spaces);
                    if (positions == null) { declined++; continue; }
                    var expected = Compose(text, positions, x, y, typographic, fg, bg, emF);
                    var actual = HdcCanvas.Draw(drawFont, text, x, y, typographic, TextRenderingHint.AntiAliasGridFit, fg, bg);
                    if (!expected.SequenceEqual(actual))
                    {
                        int firstDiff = Enumerable.Range(0, actual.Length).First(i => actual[i] != expected[i]);
                        return $"{(typographic ? "typographic" : "default")} at ({x}, {y}), {fg:x6} on {bg:x6}: \"{text}\" differs ({Enumerable.Range(0, actual.Length).Count(i => actual[i] != expected[i])} pixels, first ({firstDiff % 400}, {firstDiff / 400}) expected {expected[firstDiff]:x6} got {actual[firstDiff]:x6})";
                    }
                    checkedStrings++;
                }
        return null;
    }
    bool graySpaces = true;
    string failure = Check(true, font, emF0);
    if (failure != null && Check(false, font, emF0) == null) { failure = null; graySpaces = false; }
    if (failure != null) { excluded.Add(new { face, style, em = emF0, mode = "gray", failure }); Console.WriteLine($"{face} {style} {emF0}: gray excluded, {failure}"); continue; }
    // Fractional sizes that draw as this record (verified with the same strings).
    var fractionalEms = new List<float>();
    foreach (float f in fractionalCandidates.Where(f => whole && (int)Math.Round(f) == em))
    {
        using var fractionalFont = new Font(face, f, (FontStyle)style, GraphicsUnit.Pixel);
        string why = Check(graySpaces, fractionalFont, f);
        if (why == null) fractionalEms.Add(f); else Console.WriteLine($"  {face} {style} at {f} px does not draw as {em} px: {why}");
    }
    var compressed = new MemoryStream();
    using (var deflate = new DeflateStream(compressed, CompressionLevel.SmallestSize, true)) stream.WriteTo(deflate);
    records.Add(new { face, style, em = emF0, ranges = RangesFor(face), fractionalEms, antialiased = Convert.ToBase64String(widths.Select(w => (byte)w).ToArray()), graySpaces, phases, gray = Convert.ToBase64String(compressed.ToArray()) });
    Console.WriteLine($"{face} {style} {emF0}: gray recorded ({checkedStrings} strings checked so far, {declined} declined)");
}
var coded = new byte[table.Length];
for (int row = 0; row < table.Length; row += 256) { coded[row] = table[row]; for (int i = row + 1; i < row + 256; i++) coded[i] = (byte)(table[i] - table[i - 1]); }
var blendCompressed = new MemoryStream();
using (var deflate = new DeflateStream(blendCompressed, CompressionLevel.SmallestSize, true)) deflate.Write(coded);
File.WriteAllText(args[1], JsonSerializer.Serialize(new { source = "tools/GdiPlusGlyphsGray (Win32Web)", windows = Environment.OSVersion.Version.ToString(), levelValues,
    grayFormat = "deflate-raw; per vertical phase (record's phases: 1, or 4 for y at 0, 1/4, 1/2, 3/4), per glyph: int8 left, int8 top, uint8 width, uint8 height, levels[height][width] (0.." + full + ")",
    antialiasedFormat = "base64 uint8 per code point: GDI ANTIALIASED_QUALITY advance at the em size",
    grayBlend = "source-over: alpha e = round(brush alpha * (255 - levelValues[level]) / 255); channel = round(text * e / 255) + round(destination * (255 - e) / 255) (checked against every sampled entry, and translucent brushes over DCs and bitmaps)",
    missingBlendLevels = missing, checkedStrings, excluded, records }) + "\n");
Console.WriteLine("Wrote " + args[1]);

record Glyph(int Left, int Top, int Width, int Height, bool[] Ink);
record ClearGlyph(int Left, int Top, int Width, int Height, byte[] Levels);

static class Strings
{
    // Strings of a symbol face's own code points (seeded).
    public static IEnumerable<string> FromCodes(int[] codes, int em)
    {
        foreach (int code in codes) yield return ((char)code).ToString();
        var random = new Random(em * 17 + codes.Length);
        for (int i = 0; i < 30; i++)
        {
            var chars = new char[random.Next(2, 9)];
            for (int j = 0; j < chars.Length; j++) chars[j] = (char)codes[random.Next(codes.Length)];
            yield return new string(chars);
        }
    }
    // Fixed strings plus random ones per font record (seeded, so the capture is reproducible).
    public static IEnumerable<string> For(string face, int em, int style)
    {
        string[] fixedStrings = { "Hello, World!", "OK", "Cancel", "File", "Edit", "View", "Help", "button1", "label1", "Form1",
            "iiiiiiiiiiiiiiiiiiii", "mmmmmmmmmm", "WWWW", "The quick brown fox", "a b c d e f",
            "a b c d e f g h", "i i i i i i i i i i i i", "ii ii ii ii ii ii ii ii", "l l l l l l l", "Hellooooooo World", "OK Cancel Apply Help", "\u00c0\u00e9\u00f1\u00fc\u00df\u20ac\u2122" };
        foreach (string text in fixedStrings) yield return text;
        var random = new Random(em * 31 + style * 7 + face.Length);
        const string alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .,:;!?()-'\"";
        for (int i = 0; i < 40; i++)
        {
            int length = random.Next(2, 28);
            var chars = new char[length];
            for (int j = 0; j < length; j++) chars[j] = alphabet[random.Next(alphabet.Length)];
            string text = new string(chars).Trim();
            if (text.Length > 0) yield return text;
        }
    }
}

static class Design
{
    public static int[] Of(JsonDocument snapshot, string face, int style, int[] codes)
    {
        var root = snapshot.RootElement;
        var map = new Dictionary<int, int>();
        int index = 0;
        foreach (var range in root.GetProperty("ranges").EnumerateArray())
            for (int code = range[0].GetInt32(); code <= range[1].GetInt32(); code++) map[code] = index++;
        var bytes = Convert.FromBase64String(root.GetProperty("faces").GetProperty(face).GetProperty(style.ToString()).GetString());
        return codes.Select(code => map.TryGetValue(code, out int i) ? BitConverter.ToUInt16(bytes, 2 * i) : 0xffff).Select(v => (int)v).ToArray();
    }
}

// Decision 0230's grid-fit placement: pen advances relative to the first glyph, or null where the
// model declines.
static class Placement
{
    // spaces: whether excess may be spread over spaces (the full rule). Without it, as for records
    // where the full rule did not hold, lines needing that are declined.
    public static int[] Fit(string text, int[] hinted, int[] design, int[] codes, float em, float emHeight, bool typographic, bool spaces = true)
    {
        int n = text.Length;
        var advance = new int[n];
        var idealOf = new double[n];
        double ideal = 0;
        for (int i = 0; i < n; i++)
        {
            int index = Array.IndexOf(codes, (int)text[i]);
            if (index < 0 || design[index] >= 0xfffe) return null;
            advance[i] = hinted[index];
            int units = typographic ? design[index] : (int)Math.Round(design[index] * 1.03, MidpointRounding.AwayFromZero);
            idealOf[i] = units * (double)em / emHeight;
            ideal += idealOf[i];
        }
        int target = ((int)Math.Floor(16 * ideal) + 7) >> 4;
        int excess = advance.Sum() - target;
        var spaceIndices = Enumerable.Range(0, n - 1).Where(i => text[i] == ' ').ToArray();
        if (-excess >= 12) return null;                                       // GDI+ may widen the line
        if (excess >= 2 && !typographic) return null;                          // the default format's rule is not modelled
        if (excess >= 2 && spaceIndices.Length > 0 && !spaces) return null;
        var cut = new HashSet<int>();
        if (excess > 0)
        {
            advance[n - 1]--; excess--;
            if (excess > 0 && spaceIndices.Length > 0)
            {
                // Spaces first: each may give up its hinted width less half its ideal width
                // (rounded up); the cuts spread evenly by a float32 step k/m over an accumulator
                // that starts at 0.5 and cuts each time it exceeds 1.
                int m = spaceIndices.Length, first = spaceIndices[0];
                int cap = advance[first] - (int)Math.Ceiling(idealOf[first] / 2);
                int k = Math.Min(excess, Math.Max(0, cap) * m);
                double accumulator = 0.5, step = (float)((double)k / m);
                foreach (int i in spaceIndices)
                {
                    accumulator += step;
                    while (accumulator > 1) { accumulator -= 1; advance[i]--; excess--; cut.Add(i); }
                }
            }
            // Then from the end, skipping spaces and a glyph whose following space was cut.
            for (int i = n - 2; excess > 0 && i >= 0; i--)
            {
                if (text[i] == ' ' || (text[i + 1] == ' ' && cut.Contains(i + 1))) continue;
                advance[i]--; excess--;
            }
            if (excess > 0) return null;
        }
        var pen = new int[n];
        for (int i = 1; i < n; i++) pen[i] = pen[i - 1] + advance[i - 1];
        return pen;
    }
}

static unsafe class Canvas
{
    const int Width = 400, Height = 64;
    static readonly Bitmap bitmap = new(Width, Height, PixelFormat.Format32bppRgb);
    static readonly Graphics graphics = Graphics.FromImage(bitmap);

    public static bool[] Draw(Font font, string text, float x, float y, bool typographic)
    {
        graphics.Clear(Color.White);
        graphics.TextRenderingHint = TextRenderingHint.SingleBitPerPixelGridFit;
        graphics.DrawString(text, font, Brushes.Black, x, y, typographic ? StringFormat.GenericTypographic : StringFormat.GenericDefault);
        graphics.Flush();
        var data = bitmap.LockBits(new Rectangle(0, 0, Width, Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
        var ink = new bool[Width * Height];
        for (int row = 0; row < Height; row++)
        {
            int* line = (int*)((byte*)data.Scan0 + row * data.Stride);
            for (int column = 0; column < Width; column++)
            {
                int pixel = line[column] & 0xffffff;
                if (pixel != 0 && pixel != 0xffffff) throw new InvalidOperationException("SingleBitPerPixelGridFit drew a partial pixel");
                ink[row * Width + column] = pixel == 0;
            }
        }
        bitmap.UnlockBits(data);
        return ink;
    }

    // A lone glyph's ink, relative to the drawing origin (40, 20) of a typographic draw.
    public static Glyph Lone(Font font, char c)
    {
        var ink = Draw(font, c.ToString(), 40, 20, true);
        int left = Width, top = Height, right = -1, bottom = -1;
        for (int i = 0; i < ink.Length; i++)
            if (ink[i]) { int x = i % Width, y = i / Width; left = Math.Min(left, x); right = Math.Max(right, x); top = Math.Min(top, y); bottom = Math.Max(bottom, y); }
        if (right < 0) return new Glyph(0, 0, 0, 0, Array.Empty<bool>());
        if (left == 0 || top == 0 || right == Width - 1 || bottom == Height - 1) throw new InvalidOperationException("glyph U+" + ((int)c).ToString("X4") + " touches the canvas edge");
        var mask = new bool[(right - left + 1) * (bottom - top + 1)];
        for (int y = top; y <= bottom; y++) for (int x = left; x <= right; x++) mask[(y - top) * (right - left + 1) + x - left] = ink[y * Width + x];
        return new Glyph(left - 40, top - 20, right - left + 1, bottom - top + 1, mask);
    }

    // The model's picture: the origin rounds half up in x (the default format adds em/6 first) and
    // in y, and moves the glyphs from their capture at (40, 20).
    public static bool[] Compose(string text, Dictionary<int, Glyph> glyphs, int[] pen, float x, float y, int em, bool typographic, float cellAscent, float emHeight)
    {
        float ascent = (float)(cellAscent * em / emHeight);
        float left = typographic ? x : (float)(x + (float)(em * (1.0f / 6)));
        int originX = (int)Math.Floor(left + 0.5);
        int shiftY = (int)Math.Floor(y + 0.5) - 20;
        var ink = new bool[Width * Height];
        for (int i = 0; i < text.Length; i++)
        {
            var glyph = glyphs[text[i]];
            for (int gy = 0; gy < glyph.Height; gy++)
                for (int gx = 0; gx < glyph.Width; gx++)
                {
                    if (!glyph.Ink[gy * glyph.Width + gx]) continue;
                    int px = originX + pen[i] + glyph.Left + gx, py = 20 + shiftY + glyph.Top + gy;
                    if (px >= 0 && px < Width && py >= 0 && py < Height) ink[py * Width + px] = true;
                }
        }
        return ink;
    }
}

static unsafe class Gdi
{
    [DllImport("gdi32", CharSet = CharSet.Unicode)]
    static extern IntPtr CreateFontW(int height, int width, int escapement, int orientation, int weight, int italic, int underline,
        int strikeOut, int charSet, int outPrecision, int clipPrecision, int quality, int pitchAndFamily, string face);
    [DllImport("gdi32")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32")] static extern int DeleteDC(IntPtr dc);
    [DllImport("gdi32")] static extern IntPtr SelectObject(IntPtr dc, IntPtr gdiObject);
    [DllImport("gdi32")] static extern int DeleteObject(IntPtr gdiObject);
    [DllImport("gdi32")] static extern int GetCharWidth32W(IntPtr dc, int first, int last, int* widths);

    // ClearType widths need a DC that can show ClearType: on a new memory DC (a 1-bpp bitmap) GDI
    // reports CLEARTYPE_NATURAL_QUALITY widths without ClearType. Those use the 32-bpp DIB DC.
    public static int[] Widths(string face, int em, int style, int[] codes, int quality = 3)
    {
        IntPtr dc = quality == 3 ? CreateCompatibleDC(IntPtr.Zero) : HdcCanvas.Dc;
        IntPtr font = CreateFontW(-em, 0, 0, 0, (style & 1) != 0 ? 700 : 400, (style & 2) != 0 ? 1 : 0, 0, 0, 1, 0, 0, quality, 0, face);
        IntPtr previous = SelectObject(dc, font);
        var widths = new int[codes.Length];
        for (int i = 0; i < codes.Length; i++) { int w; GetCharWidth32W(dc, codes[i], codes[i], &w); widths[i] = w; }
        SelectObject(dc, previous);
        DeleteObject(font);
        if (quality == 3) DeleteDC(dc);
        return widths;
    }
}

// GDI+ drawing through an HDC-backed Graphics on a 32-bpp DIB section, as WinForms paints.
static unsafe class HdcCanvas
{
    const int Width = 400, Height = 64;
    [DllImport("gdi32")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32")] static extern IntPtr CreateDIBSection(IntPtr dc, int* info, int usage, out IntPtr bits, IntPtr section, int offset);
    [DllImport("gdi32")] static extern IntPtr SelectObject(IntPtr dc, IntPtr gdiObject);
    [DllImport("gdi32")] static extern int GdiFlush();
    static readonly IntPtr dc;
    static readonly int* pixels;
    public static IntPtr Dc => dc;
    public static int Alpha = 255;
    public static int Contrast = 4;
    // Black-on-white channel values of ClearType levels 0..6 (GDI+ on Windows 11).
    static readonly int[] levelValues = { 255, 224, 191, 156, 116, 72, 0 };

    static HdcCanvas()
    {
        dc = CreateCompatibleDC(IntPtr.Zero);
        int* info = stackalloc int[10];
        for (int i = 0; i < 10; i++) info[i] = 0;
        info[0] = 40; info[1] = Width; info[2] = -Height; info[3] = 1 | (32 << 16);
        SelectObject(dc, CreateDIBSection(dc, info, 0, out IntPtr bits, IntPtr.Zero, 0));
        pixels = (int*)bits;
    }

    public static int[] Draw(Font font, string text, float x, float y, bool typographic, TextRenderingHint hint, int fg, int bg)
    {
        GdiFlush();
        for (int i = 0; i < Width * Height; i++) pixels[i] = bg;
        using (var graphics = Graphics.FromHdc(dc))
        using (var brush = new SolidBrush(Color.FromArgb(Alpha, (fg >> 16) & 255, (fg >> 8) & 255, fg & 255)))
        {
            graphics.TextRenderingHint = hint;
            graphics.TextContrast = Contrast;
            graphics.DrawString(text, font, brush, x, y, typographic ? StringFormat.GenericTypographic : StringFormat.GenericDefault);
        }
        GdiFlush();
        var result = new int[Width * Height];
        for (int i = 0; i < result.Length; i++) result[i] = pixels[i] & 0xffffff;
        return result;
    }

    static int LevelOf(int value)
    {
        int level = Array.IndexOf(levelValues, value);
        if (level < 0) throw new InvalidOperationException("ClearType channel value " + value + " is not a black-on-white level");
        return level;
    }

    // A lone glyph's ClearType levels, relative to the drawing origin (40, 20).
    public static ClearGlyph LoneClearType(Font font, char c)
    {
        var drawn = Draw(font, c.ToString(), 40, 20, true, TextRenderingHint.ClearTypeGridFit, 0, 0xffffff);
        int left = Width, top = Height, right = -1, bottom = -1;
        for (int i = 0; i < drawn.Length; i++)
            if (drawn[i] != 0xffffff) { int px = i % Width, py = i / Width; left = Math.Min(left, px); right = Math.Max(right, px); top = Math.Min(top, py); bottom = Math.Max(bottom, py); }
        if (right < 0) return new ClearGlyph(0, 0, 0, 0, Array.Empty<byte>());
        if (left == 0 || top == 0 || right == Width - 1 || bottom == Height - 1) throw new InvalidOperationException("glyph U+" + ((int)c).ToString("X4") + " touches the canvas edge");
        int w = right - left + 1, h = bottom - top + 1;
        var levels = new byte[w * h * 3];
        for (int py = top; py <= bottom; py++)
            for (int px = left; px <= right; px++)
            {
                int value = drawn[py * Width + px], at = ((py - top) * w + px - left) * 3;
                if (value == 0xffffff) continue;
                for (int channel = 0; channel < 3; channel++) levels[at + channel] = (byte)LevelOf((value >> (16 - 8 * channel)) & 0xff);
            }
        return new ClearGlyph(left - 40, top - 20, w, h, levels);
    }

    // The model's picture: levels add per channel (capped at 6); a pixel with no level stays the
    // destination, all three at 6 is the exact text colour, anything else blends per channel.
    public static int[] ComposeClearType(string text, Dictionary<int, ClearGlyph> glyphs, int[] pen, float x, float y, int em, bool typographic, int fg, int bg, ClearTypeBlend blend)
    {
        float left = typographic ? x : (float)(x + (float)(em * (1.0f / 6)));
        int originX = (int)Math.Floor(left + 0.5), originY = (int)Math.Floor(y + 0.5);
        var levels = new int[Width * Height * 3];
        var touched = new bool[Width * Height];
        for (int i = 0; i < text.Length; i++)
        {
            var glyph = glyphs[text[i]];
            for (int gy = 0; gy < glyph.Height; gy++)
                for (int gx = 0; gx < glyph.Width; gx++)
                {
                    int at = (gy * glyph.Width + gx) * 3;
                    if (glyph.Levels[at] == 0 && glyph.Levels[at + 1] == 0 && glyph.Levels[at + 2] == 0) continue;
                    int px = originX + pen[i] + glyph.Left + gx, py = originY + glyph.Top + gy;
                    if (px < 0 || px >= Width || py < 0 || py >= Height) continue;
                    int p = py * Width + px;
                    touched[p] = true;
                    for (int channel = 0; channel < 3; channel++) levels[p * 3 + channel] = Math.Min(6, levels[p * 3 + channel] + glyph.Levels[at + channel]);
                }
        }
        var result = new int[Width * Height];
        for (int p = 0; p < result.Length; p++)
        {
            if (!touched[p]) { result[p] = bg; continue; }
            if (levels[p * 3] == 6 && levels[p * 3 + 1] == 6 && levels[p * 3 + 2] == 6) { result[p] = fg; continue; }
            int color = 0;
            for (int channel = 0; channel < 3; channel++)
            {
                int shift = 16 - 8 * channel;
                color |= blend.Output(levels[p * 3 + channel], (fg >> shift) & 0xff, (bg >> shift) & 0xff) << shift;
            }
            result[p] = color;
        }
        return result;
    }

    // GDI+'s ClearType blend: for each grey text/destination pair, one channel per level, read from
    // pixels of a reference string that carry that level in a touched (not all-6) pixel.
    public static ClearTypeBlend SampleClearTypeBlend()
    {
        using var font = new Font("Segoe UI", 16, FontStyle.Regular, GraphicsUnit.Pixel);
        const string text = "Hello, Wg!fiAVry@MW%&";
        var reference = Draw(font, text, 2, 2, true, TextRenderingHint.ClearTypeGridFit, 0, 0xffffff);
        var position = new (int Pixel, int Shift)[7];
        for (int i = 0; i < 7; i++) position[i] = (-1, 0);
        for (int i = 0; i < reference.Length; i++)
        {
            if (reference[i] == 0xffffff || reference[i] == 0) continue;
            for (int shift = 16; shift >= 0; shift -= 8)
            {
                int level = LevelOf((reference[i] >> shift) & 0xff);
                if (position[level].Pixel < 0) position[level] = (i, shift);
            }
        }
        if (position.Any(p => p.Pixel < 0)) throw new InvalidOperationException("The ClearType reference string does not show every level");
        var blend = new ClearTypeBlend();
        for (int fg = 0; fg < 256; fg++)
            for (int bg = 0; bg < 256; bg++)
            {
                var drawn = Draw(font, text, 2, 2, true, TextRenderingHint.ClearTypeGridFit, fg * 0x010101, bg * 0x010101);
                for (int level = 0; level < 7; level++) blend.Set(level, fg, bg, (drawn[position[level].Pixel] >> position[level].Shift) & 0xff);
            }
        return blend;
    }
}

sealed class ClearTypeBlend
{
    readonly byte[] table = new byte[7 * 256 * 256];
    public int Output(int level, int text, int destination) => table[(level * 256 + text) * 256 + destination];
    public void Set(int level, int text, int destination, int value) => table[(level * 256 + text) * 256 + destination] = (byte)value;
    public string Encode()
    {
        var coded = new byte[table.Length];
        for (int row = 0; row < table.Length; row += 256)
        {
            coded[row] = table[row];
            for (int i = row + 1; i < row + 256; i++) coded[i] = (byte)(table[i] - table[i - 1]);
        }
        var compressed = new MemoryStream();
        using (var deflate = new DeflateStream(compressed, CompressionLevel.SmallestSize, true)) deflate.Write(coded);
        return Convert.ToBase64String(compressed.ToArray());
    }
}
