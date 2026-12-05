using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO.Compression;
using System.Runtime.InteropServices;

// Win32Web: records GDI+'s gamma-corrected source-over (Graphics.CompositingQuality GammaCorrected, and HighQuality,
// which draws the same) for win32-host's gdiplus-gamma.bin. No closed form found reproduces it bit for bit (sRGB
// linearisation with 13-bit tables gets about 70% of samples), so the function is recorded whole: for a solid brush of
// alpha a and channel value fg over an opaque destination channel bg, out[a][fg][bg].
// Checks: HighQuality equals GammaCorrected; the result does not depend on the pixel position; channels blend
// independently (random colours equal the table channel by channel); alpha 255 gives fg and alpha 0 gives bg.
// Output: raw deflate of the table delta-coded along bg (each 256-byte row: first byte, then differences mod 256).
// Measurement modes: "transdump <csv>" (over translucent destinations: the host's declared approximation), "sourcecopy"
// (CompositingMode.SourceCopy fills, antialiased edges and DrawImage), "imagecheck <table>" (images, unscaled and
// filtered, through the table at their straight colour).
//
// Run on Windows (x86, as the oracle), drawing only into memory bitmaps; copy the folder outside the repo to build it:
//   dotnet build -c Release
//   "C:/Program Files (x86)/dotnet/dotnet.exe" bin/Release/net10.0-windows/GdiPlusGammaCompositing.dll <repo>/win32web/win32-host/src/gdiplus-gamma.bin
if (args.Length == 2 && args[0] == "imagecheck")
{
    // Images drawn (unscaled) with GammaCorrected compositing over opaque destinations, against the recorded table
    // (args[1], gdiplus-gamma.bin) applied to each image pixel's straight colour and alpha.
    var recorded = new byte[1 << 24];
    using (var file = File.OpenRead(args[1])) using (var inflate = new DeflateStream(file, CompressionMode.Decompress)) { int read = 0; while (read < recorded.Length) read += inflate.Read(recorded, read, recorded.Length - read); }
    for (int row = 0; row < recorded.Length; row += 256) for (int i = row + 1; i < row + 256; i++) recorded[i] = (byte)(recorded[i] + recorded[i - 1]);
    var rng = new Random(4);
    foreach (var format in new[] { PixelFormat.Format32bppArgb, PixelFormat.Format32bppPArgb })
    {
        int bad = 0, n = 0; string first = null;
        for (int trial = 0; trial < 40; trial++)
        {
            using var image = new Bitmap(16, 16, format);
            var pixels = new int[256];
            for (int i = 0; i < 256; i++) pixels[i] = rng.Next();
            var data = image.LockBits(new Rectangle(0, 0, 16, 16), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
            Marshal.Copy(pixels, 0, data.Scan0, 256); image.UnlockBits(data);
            // What the image holds, as straight ARGB (a PARGB image stores the premultiplied value).
            data = image.LockBits(new Rectangle(0, 0, 16, 16), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
            Marshal.Copy(data.Scan0, pixels, 0, 256); image.UnlockBits(data);
            int bg = rng.Next() | unchecked((int)0xff000000);
            using var target = new Bitmap(16, 16, PixelFormat.Format32bppArgb);
            using (var g = Graphics.FromImage(target)) { g.Clear(Color.FromArgb(bg)); g.CompositingQuality = CompositingQuality.GammaCorrected; g.InterpolationMode = InterpolationMode.NearestNeighbor; g.DrawImage(image, 0, 0, 16, 16); }
            for (int i = 0; i < 256; i++)
            {
                int p = pixels[i], a = (p >> 24) & 255, expected = unchecked((int)0xff000000);
                if (a == 0) expected = bg; else if (a == 255) expected = p;
                else for (int sh = 0; sh <= 16; sh += 8) expected |= recorded[(a << 16) | (((p >> sh) & 255) << 8) | ((bg >> sh) & 255)] << sh;
                int got = target.GetPixel(i % 16, i / 16).ToArgb();
                n++;
                if (got != expected) { bad++; first ??= $"{format} pixel {(uint)p:x8} over {(uint)bg:x8}: got {(uint)got:x8} table {(uint)expected:x8}"; }
            }
        }
        Console.WriteLine($"{format} image: {bad} of {n} pixels differ from the table at the pixel's straight colour" + (first != null ? "; first " + first : ""));
    }
    // Scaled draws (each interpolation mode): the filtered pixel, read from the same draw onto a transparent PARGB
    // bitmap at the default compositing, unpremultiplied (as GDI+ converts PARGB to ARGB), through the table.
    foreach (var mode in new[] { InterpolationMode.HighQualityBicubic, InterpolationMode.HighQualityBilinear, InterpolationMode.Bilinear, InterpolationMode.NearestNeighbor })
    {
        int bad = 0, n = 0; string first = null;
        for (int trial = 0; trial < 20; trial++)
        {
            using var image = new Bitmap(13, 11, PixelFormat.Format32bppArgb);
            for (int i = 0; i < 143; i++) image.SetPixel(i % 13, i / 13, Color.FromArgb(rng.Next()));
            var dest = new Rectangle(1, 2, 7 + rng.Next(20), 5 + rng.Next(20));
            int bg = rng.Next() | unchecked((int)0xff000000);
            using var filtered = new Bitmap(32, 32, PixelFormat.Format32bppPArgb);
            using (var g = Graphics.FromImage(filtered)) { g.Clear(Color.Transparent); g.InterpolationMode = mode; g.DrawImage(image, dest); }
            using var target = new Bitmap(32, 32, PixelFormat.Format32bppArgb);
            using (var g = Graphics.FromImage(target)) { g.Clear(Color.FromArgb(bg)); g.InterpolationMode = mode; g.CompositingQuality = CompositingQuality.GammaCorrected; g.DrawImage(image, dest); }
            for (int y = 0; y < 32; y++) for (int x = 0; x < 32; x++)
            {
                int p = filtered.GetPixel(x, y).ToArgb(), a = (p >> 24) & 255, expected = unchecked((int)0xff000000);
                if (a == 0) expected = bg; else if (a == 255) expected = p;
                else for (int sh = 0; sh <= 16; sh += 8) expected |= recorded[(a << 16) | (((p >> sh) & 255) << 8) | ((bg >> sh) & 255)] << sh;
                int got = target.GetPixel(x, y).ToArgb();
                n++;
                if (got != expected) { bad++; first ??= $"({x},{y}) filtered {(uint)p:x8} over {(uint)bg:x8}: got {(uint)got:x8} table {(uint)expected:x8}"; }
            }
        }
        Console.WriteLine($"{mode} scaled: {bad} of {n} pixels differ" + (first != null ? "; first " + first : ""));
    }
    return;
}
if (args.Length == 1 && args[0] == "sourcecopy")
{
    // CompositingMode.SourceCopy: fills (solid, translucent), antialiased edges, DrawImage, over ARGB and PARGB.
    uint Read(Bitmap b, int x, int y, PixelFormat f) { var d = b.LockBits(new Rectangle(x, y, 1, 1), ImageLockMode.ReadOnly, f); uint v = (uint)Marshal.ReadInt32(d.Scan0); b.UnlockBits(d); return v; }
    foreach (var format in new[] { PixelFormat.Format32bppArgb, PixelFormat.Format32bppPArgb })
    {
        int fillsBad = 0, fills = 0;
        var rnd = new Random(5);
        for (int i = 0; i < 2000; i++)
        {
            uint dst = (uint)rnd.Next(); if (format == PixelFormat.Format32bppPArgb) { uint a0 = dst >> 24; dst = (a0 << 24) | ((uint)rnd.Next((int)a0 + 1) << 16) | ((uint)rnd.Next((int)a0 + 1) << 8) | (uint)rnd.Next((int)a0 + 1); }
            int src = rnd.Next(); if (i % 3 == 0) src |= unchecked((int)0xff000000);
            foreach (var quality in new[] { CompositingQuality.Default, CompositingQuality.GammaCorrected })
            {
                using var b = new Bitmap(4, 4, format);
                var d = b.LockBits(new Rectangle(0, 0, 4, 4), ImageLockMode.WriteOnly, format); for (int k = 0; k < 16; k++) Marshal.WriteInt32(d.Scan0, 4 * k, (int)dst); b.UnlockBits(d);
                using (var g = Graphics.FromImage(b)) using (var br = new SolidBrush(Color.FromArgb(src)))
                { g.CompositingMode = CompositingMode.SourceCopy; g.CompositingQuality = quality; g.FillRectangle(br, 0, 0, 4, 4); }
                // Expected: the brush itself as stored in this format (ARGB straight; PARGB premultiplied).
                uint got = Read(b, 1, 1, PixelFormat.Format32bppArgb);
                uint want = (uint)src;
                fills++;
                if (format == PixelFormat.Format32bppArgb ? got != want : Read(b, 1, 1, format) != Premultiply((uint)src)) { if (fillsBad++ < 3) Console.WriteLine($"  {format} {quality} dst {dst:x8} src {(uint)src:x8}: got {got:x8} (raw {Read(b, 1, 1, format):x8})"); }
            }
        }
        Console.WriteLine($"{format}: SourceCopy fills: {fillsBad} of {fills} differ from the brush stored as is");
        // Antialiased edges: compare with candidates per pixel.
        int edge = 0, lerpOk = 0, scaledOk = 0;
        foreach (uint dst in new uint[] { 0xff336699, 0x80204060, 0x00000000, 0xffffffff })
        foreach (uint src in new uint[] { 0xffc0ffee, 0x80ff0000, 0xff000000 })
        {
            using var cov = new Bitmap(40, 40, PixelFormat.Format32bppArgb);
            using (var g = Graphics.FromImage(cov)) { g.Clear(Color.Black); g.SmoothingMode = SmoothingMode.AntiAlias; g.FillEllipse(Brushes.White, 3.3f, 4.6f, 31.5f, 27.2f); }
            using var b = new Bitmap(40, 40, format);
            var d = b.LockBits(new Rectangle(0, 0, 40, 40), ImageLockMode.WriteOnly, format); for (int k = 0; k < 1600; k++) Marshal.WriteInt32(d.Scan0, 4 * k, (int)(format == PixelFormat.Format32bppPArgb ? Premultiply(dst) : dst)); b.UnlockBits(d);
            using (var g = Graphics.FromImage(b)) using (var br = new SolidBrush(Color.FromArgb((int)src)))
            { g.CompositingMode = CompositingMode.SourceCopy; g.SmoothingMode = SmoothingMode.AntiAlias; g.FillEllipse(br, 3.3f, 4.6f, 31.5f, 27.2f); }
            for (int y = 0; y < 40; y++) for (int x = 0; x < 40; x++)
            {
                int c = cov.GetPixel(x, y).R; if (c == 0 || c == 255) continue;
                edge++;
                uint got = Read(b, x, y, PixelFormat.Format32bppPArgb);
                uint sp = Premultiply(src), dp = Premultiply(dst);
                uint lerp = 0, scaled = 0;
                for (int sh = 0; sh <= 24; sh += 8)
                {
                    uint s1 = (sp >> sh) & 255, d1 = (dp >> sh) & 255;
                    lerp |= (uint)((s1 * c + d1 * (255 - c) + 127) / 255) << sh;
                    scaled |= (uint)((s1 * c + 127) / 255) << sh;
                }
                if (Near(got, lerp)) lerpOk++;
                if (Near(got, scaled)) scaledOk++;
                if (edge < 4) Console.WriteLine($"  edge c {c} dst {dst:x8} src {src:x8}: got {got:x8} lerp {lerp:x8} scaled {scaled:x8}");
            }
        }
        Console.WriteLine($"{format}: antialiased SourceCopy edges: {edge} pixels; within 1 of lerp(dst, src, coverage): {lerpOk}; of src x coverage: {scaledOk}");
    }
    // DrawImage under SourceCopy: an image with translucent pixels over an opaque destination.
    {
        using var img = new Bitmap(8, 8, PixelFormat.Format32bppArgb);
        for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) img.SetPixel(x, y, Color.FromArgb(x * 36, 200, y * 30, 50));
        using var b = new Bitmap(8, 8, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(b)) { g.Clear(Color.FromArgb(255, 10, 20, 30)); g.CompositingMode = CompositingMode.SourceCopy; g.DrawImage(img, 0, 0, 8, 8); }
        int same = 0; for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) if (b.GetPixel(x, y).ToArgb() == img.GetPixel(x, y).ToArgb() || (img.GetPixel(x, y).A == 0 && b.GetPixel(x, y).A == 0)) same++;
        Console.WriteLine($"DrawImage SourceCopy (unscaled): {same} of 64 pixels equal the image's");
    }
    return;
}
static uint Premultiply(uint argb) { uint a = argb >> 24; if (a == 255) return argb; if (a == 0) return 0; uint r = 0; for (int sh = 0; sh <= 16; sh += 8) { uint c = (argb >> sh) & 255; uint x = c * a + 128; r |= ((x + (x >> 8)) >> 8) << sh; } return (a << 24) | r; }
static bool Near(uint a, uint b) { for (int sh = 0; sh <= 24; sh += 8) if (Math.Abs((int)((a >> sh) & 255) - (int)((b >> sh) & 255)) > 1) return false; return true; }
if (args.Length == 2 && args[0] == "transdump")
{
    // CSV format,a,fg,da,dc,out_a,out_c: a grey brush of alpha a over a translucent grey destination (stored channel dc,
    // alpha da) with GammaCorrected compositing.
    using var w = new StreamWriter(args[1]);
    w.WriteLine("format,a,fg,da,dc,oa,oc");
    foreach (var format in new[] { PixelFormat.Format32bppPArgb, PixelFormat.Format32bppArgb })
    using (var bitmap = new Bitmap(256, 1, format))
    foreach (int da in new[] { 0, 1, 17, 64, 128, 200, 254 })
    for (int a = 1; a < 255; a += 3)
    for (int fg = 0; fg < 256; fg += 15)
    {
        var data = bitmap.LockBits(new Rectangle(0, 0, 256, 1), ImageLockMode.WriteOnly, format);
        int n = format == PixelFormat.Format32bppPArgb ? da + 1 : 256;
        for (int x = 0; x < 256; x++) { int dc = Math.Min(x, n - 1); Marshal.WriteInt32(data.Scan0, 4 * x, (da << 24) | (dc * 0x010101)); }
        bitmap.UnlockBits(data);
        using (var g = Graphics.FromImage(bitmap)) using (var br = new SolidBrush(Color.FromArgb(a, fg, fg, fg)))
        { g.CompositingQuality = CompositingQuality.GammaCorrected; g.FillRectangle(br, 0, 0, 256, 1); }
        data = bitmap.LockBits(new Rectangle(0, 0, 256, 1), ImageLockMode.ReadOnly, format);
        var raw = new int[256]; Marshal.Copy(data.Scan0, raw, 0, 256); bitmap.UnlockBits(data);
        for (int x = 0; x < n; x++) w.WriteLine($"{(format == PixelFormat.Format32bppPArgb ? "pargb" : "argb")},{a},{fg},{da},{x},{(uint)raw[x] >> 24},{raw[x] & 255}");
    }
    return;
}
if (args.Length != 1) throw new ArgumentException("usage: GdiPlusGammaCompositing <output.bin>");

byte[] Record(CompositingQuality quality)
{
    var table = new byte[256 * 256 * 256];
    using var bitmap = new Bitmap(256, 1, PixelFormat.Format32bppArgb);
    var raw = new int[256];
    for (int a = 0; a < 256; a++)
    for (int fg = 0; fg < 256; fg++)
    {
        var data = bitmap.LockBits(new Rectangle(0, 0, 256, 1), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb);
        for (int x = 0; x < 256; x++) Marshal.WriteInt32(data.Scan0, 4 * x, unchecked((int)0xff000000) | (x * 0x010101));
        bitmap.UnlockBits(data);
        using (var g = Graphics.FromImage(bitmap)) using (var brush = new SolidBrush(Color.FromArgb(a, fg, fg, fg)))
        { g.CompositingQuality = quality; g.FillRectangle(brush, 0, 0, 256, 1); }
        data = bitmap.LockBits(new Rectangle(0, 0, 256, 1), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        Marshal.Copy(data.Scan0, raw, 0, 256);
        bitmap.UnlockBits(data);
        for (int x = 0; x < 256; x++)
        {
            int v = raw[x];
            if (((v >> 16) & 255) != (v & 255) || ((v >> 8) & 255) != (v & 255) || (uint)v >> 24 != 255)
                throw new InvalidOperationException("grey over opaque grey is not opaque grey");
            table[(a * 256 + fg) * 256 + x] = (byte)v;
        }
    }
    return table;
}

var gamma = Record(CompositingQuality.GammaCorrected);
if (!Record(CompositingQuality.HighQuality).AsSpan().SequenceEqual(gamma)) throw new InvalidOperationException("HighQuality differs from GammaCorrected");
for (int fg = 0; fg < 256; fg++) for (int bg = 0; bg < 256; bg++)
    if (gamma[(255 * 256 + fg) * 256 + bg] != fg || gamma[fg * 256 + bg] != bg) throw new InvalidOperationException("alpha 255 or 0 is not the brush or the destination");

// Position and channel independence, with random colours over a 37x11 block.
var random = new Random(3);
int checkedPixels = 0;
using (var block = new Bitmap(37, 11, PixelFormat.Format32bppArgb))
    for (int i = 0; i < 3000; i++)
    {
        int a = random.Next(256), fg = random.Next(1 << 24), bg = random.Next(1 << 24);
        using (var g = Graphics.FromImage(block))
        {
            g.Clear(Color.FromArgb(unchecked((int)0xff000000) | bg));
            g.CompositingQuality = CompositingQuality.GammaCorrected;
            using var brush = new SolidBrush(Color.FromArgb((a << 24) | fg));
            g.FillRectangle(brush, 0, 0, 37, 11);
        }
        int expected = 0;
        for (int shift = 0; shift <= 16; shift += 8) expected |= gamma[(a * 256 + ((fg >> shift) & 255)) * 256 + ((bg >> shift) & 255)] << shift;
        for (int y = 0; y < 11; y++) for (int x = 0; x < 37; x++)
        {
            int got = block.GetPixel(x, y).ToArgb() & 0xffffff;
            if (got != expected) throw new InvalidOperationException($"a {a} fg {fg:x6} bg {bg:x6} at ({x}, {y}): got {got:x6}, the table gives {expected:x6}");
            checkedPixels++;
        }
    }

// Antialiased edges: the pixel's alpha (brush alpha x coverage, read from the same shape drawn white on black at the
// default quality) goes through the same table.
int edgePixels = 0, edgeTotal = 0, edgeBad = 0, edgeMax = 0;
foreach (int alpha in new[] { 255, 200, 128, 77, 30 })
foreach (var (fg, bg) in new[] { (0xffffff, 0x000000), (0x1e395b, 0xf0e0c0), (0x000000, 0xffffff), (0xc0ffee, 0x406080) })
{
    int[] Draw(CompositingQuality quality, int color, int background, int a)
    {
        using var bitmap = new Bitmap(48, 48, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(bitmap))
        {
            g.Clear(Color.FromArgb(unchecked((int)0xff000000) | background));
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.CompositingQuality = quality;
            using var brush = new SolidBrush(Color.FromArgb((a << 24) | color));
            g.FillEllipse(brush, 3.3f, 4.6f, 37.5f, 29.2f);
            g.FillPolygon(brush, new[] { new PointF(5.2f, 44.1f), new PointF(44.7f, 30.3f), new PointF(30.1f, 46.9f) });
        }
        var data = bitmap.LockBits(new Rectangle(0, 0, 48, 48), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        var raw = new int[48 * 48]; Marshal.Copy(data.Scan0, raw, 0, raw.Length); bitmap.UnlockBits(data);
        return raw;
    }
    var coverage = Draw(CompositingQuality.Default, 0xffffff, 0x000000, alpha);
    var drawn = Draw(CompositingQuality.GammaCorrected, fg, bg, alpha);
    for (int i = 0; i < drawn.Length; i++)
    {
        int pa = coverage[i] & 0xff, expected = 0;
        for (int shift = 0; shift <= 16; shift += 8) expected |= gamma[(pa * 256 + ((fg >> shift) & 255)) * 256 + ((bg >> shift) & 255)] << shift;
        int got = drawn[i] & 0xffffff;
        edgePixels++;
        if (pa != 0 && pa != 255) edgeTotal++;
        if (got != expected) { edgeBad++; int dmax = 0; for (int sh = 0; sh <= 16; sh += 8) dmax = Math.Max(dmax, Math.Abs(((got >> sh) & 255) - ((expected >> sh) & 255))); edgeMax = Math.Max(edgeMax, dmax); }
    }
}
Console.WriteLine($"antialiased fills: {edgeBad} of {edgeTotal} partly covered pixels differ from the table at alpha x coverage (max {edgeMax}); {edgePixels} pixels in all");

var coded = new byte[gamma.Length];
for (int row = 0; row < gamma.Length; row += 256) { coded[row] = gamma[row]; for (int i = row + 1; i < row + 256; i++) coded[i] = (byte)(gamma[i] - gamma[i - 1]); }
using (var file = File.Create(args[0]))
using (var deflate = new DeflateStream(file, CompressionLevel.SmallestSize)) deflate.Write(coded);
Console.WriteLine($"Wrote {args[0]} ({new FileInfo(args[0]).Length} bytes); HighQuality equals GammaCorrected; {checkedPixels} pixels of random colours match the table channel by channel");
