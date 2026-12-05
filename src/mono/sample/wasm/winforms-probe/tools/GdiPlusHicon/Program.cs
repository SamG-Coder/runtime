using System.Drawing.Drawing2D;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

// Win32Web: what GdipCreateHICONFromBitmap (Bitmap.GetHicon) makes, read back with GetIconInfo and GetDIBits:
// the icon's size, its color bitmap's pixels (alpha byte included) and its AND mask, for bitmaps with opaque,
// translucent and transparent pixels in 32bppARGB, PARGB, RGB and 24bppRGB. Console only, memory DCs only.
[DllImport("user32")] static extern bool GetIconInfo(IntPtr icon, out ICONINFO info);
[DllImport("user32")] static extern bool DestroyIcon(IntPtr icon);
[DllImport("gdi32")] static extern int GetObjectW(IntPtr h, int size, out BITMAP bm);
[DllImport("gdi32")] static extern unsafe int GetDIBits(IntPtr dc, IntPtr bitmap, int start, int lines, void* bits, int* info, int usage);
[DllImport("gdi32")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
[DllImport("gdi32")] static extern bool DeleteObject(IntPtr o);

unsafe int[] Bits(IntPtr bitmap, int width, int height)
{
    IntPtr dc = CreateCompatibleDC(IntPtr.Zero);
    int* info = stackalloc int[10 + 2];
    for (int i = 0; i < 12; i++) info[i] = 0;
    info[0] = 40; info[1] = width; info[2] = -height; info[3] = 1 | (32 << 16);
    var result = new int[width * height];
    fixed (int* p = result) GetDIBits(dc, bitmap, 0, height, p, info, 0);
    return result;
}

if (args.Length == 2 && args[0] == "hqhalfdump")
{
    // JSON: a source image (premultiplied-free ARGB values) and HighQuality draws under PixelOffsetMode Half onto a
    // transparent 64x64 32bppPARGB bitmap at whole-pixel rectangles, for an offline check of the Half model.
    var random = new Random(9);
    using var image = new Bitmap(29, 23, PixelFormat.Format32bppArgb);
    var source = new int[29 * 23];
    for (int i = 0; i < source.Length; i++) { source[i] = random.Next() | (random.Next(3) == 0 ? unchecked((int)0xff000000) : 0); image.SetPixel(i % 29, i / 29, Color.FromArgb(source[i])); }
    var draws = new List<object>();
    foreach (var mode in new[] { InterpolationMode.HighQualityBicubic, InterpolationMode.HighQualityBilinear })
    foreach (var (dst, src) in new[] { (new Rectangle(0, 0, 16, 16), new Rectangle(0, 0, 29, 23)), (new Rectangle(3, 2, 40, 30), new Rectangle(0, 0, 29, 23)),
        (new Rectangle(5, 7, 13, 11), new Rectangle(4, 3, 20, 15)), (new Rectangle(1, 1, 50, 9), new Rectangle(2, 2, 25, 18)), (new Rectangle(2, 3, 29, 23), new Rectangle(0, 0, 29, 23)) })
    {
        using var target = new Bitmap(64, 64, PixelFormat.Format32bppPArgb);
        using (var g = Graphics.FromImage(target)) { g.Clear(Color.Transparent); g.InterpolationMode = mode; g.PixelOffsetMode = PixelOffsetMode.Half; g.DrawImage(image, dst, src, GraphicsUnit.Pixel); }
        var data = target.LockBits(new Rectangle(0, 0, 64, 64), ImageLockMode.ReadOnly, PixelFormat.Format32bppPArgb);
        var raw = new int[4096]; Marshal.Copy(data.Scan0, raw, 0, raw.Length); target.UnlockBits(data);
        draws.Add(new { mode = (int)mode, dst = new[] { dst.X, dst.Y, dst.Width, dst.Height }, src = new[] { src.X, src.Y, src.Width, src.Height }, pixels = raw });
    }
    File.WriteAllText(args[1], System.Text.Json.JsonSerializer.Serialize(new { width = 29, height = 23, source, draws }));
    return;
}
if (args.Length == 1 && args[0] == "hqhalf")
{
    // HighQuality interpolation with PixelOffsetMode Half / HighQuality vs None / HighSpeed, DrawImage(rect) scaled.
    using var image = new Bitmap(32, 32, PixelFormat.Format32bppArgb);
    for (int y = 0; y < 32; y++) for (int x = 0; x < 32; x++) image.SetPixel(x, y, Color.FromArgb(255 - x * 3, (x * 37 + y * 11) & 255, (y * 53) & 255, (x * y * 7) & 255));
    int[] Draw(InterpolationMode mode, PixelOffsetMode offset, RectangleF dest)
    {
        using var target = new Bitmap(40, 40, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(target)) { g.Clear(Color.FromArgb(255, 30, 60, 90)); g.InterpolationMode = mode; g.PixelOffsetMode = offset; g.DrawImage(image, dest); }
        var r = new int[1600]; for (int i = 0; i < 1600; i++) r[i] = target.GetPixel(i % 40, i / 40).ToArgb(); return r;
    }
    foreach (var mode in new[] { InterpolationMode.HighQualityBicubic, InterpolationMode.HighQualityBilinear, InterpolationMode.Bilinear })
    foreach (var dest in new[] { new RectangleF(0, 0, 16, 16), new RectangleF(3, 2, 24, 20), new RectangleF(1, 1, 32, 32) })
    {
        var none = Draw(mode, PixelOffsetMode.None, dest);
        var half = Draw(mode, PixelOffsetMode.Half, dest);
        var hq = Draw(mode, PixelOffsetMode.HighQuality, dest);
        var shifted = Draw(mode, PixelOffsetMode.None, new RectangleF(dest.X + 0.5f, dest.Y + 0.5f, dest.Width, dest.Height));
        Console.WriteLine($"{mode} {dest}: Half vs None {half.Zip(none).Count(t => t.First != t.Second)} differ; HighQuality vs Half {hq.Zip(half).Count(t => t.First != t.Second)}; Half vs None at +0.5 {half.Zip(shifted).Count(t => t.First != t.Second)}");
    }
    return;
}
if (args.Length == 1 && args[0] == "dpi2")
{
    // Pixels of a patterned image drawn at a point at 95.8088 dpi vs 96 dpi.
    foreach (float dpi in new[] { 95.8088f, 95f, 96.5f, 97f })
    {
        int[] Draw(float d, bool rect)
        {
            using var image = new Bitmap(20, 16, PixelFormat.Format32bppArgb);
            for (int y = 0; y < 16; y++) for (int x = 0; x < 20; x++) image.SetPixel(x, y, Color.FromArgb(x * 12 + 15, (x * 37) & 255, (y * 53) & 255, (x * y * 7) & 255));
            image.SetResolution(d, d);
            using var target = new Bitmap(40, 40, PixelFormat.Format32bppArgb);
            using (var g = Graphics.FromImage(target)) { g.Clear(Color.FromArgb(255, 30, 60, 90)); if (rect) g.DrawImage(image, 3, 4, new RectangleF(2, 1, 15, 12), GraphicsUnit.Pixel); else g.DrawImage(image, 3, 4); }
            var r = new int[1600]; for (int i = 0; i < 1600; i++) r[i] = target.GetPixel(i % 40, i / 40).ToArgb(); return r;
        }
        foreach (bool rect in new[] { false, true })
            Console.WriteLine($"dpi {dpi} {(rect ? "srcRect" : "whole")}: {Draw(dpi, rect).Zip(Draw(96, rect)).Count(t => t.First != t.Second)} pixels differ from 96 dpi");
    }
    return;
}
if (args.Length == 1 && args[0] == "dpi")
{
    // DrawImage at a point (whole image, and a source rectangle in pixels) of images at 72, 95.8 and 144 dpi.
    foreach (float dpi in new[] { 72f, 95.8088f, 96f, 144f })
    {
        using var image = new Bitmap(10, 10, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(image)) g.Clear(Color.Red);
        image.SetResolution(dpi, dpi);
        int Width(Action<Graphics> draw)
        {
            using var target = new Bitmap(64, 64, PixelFormat.Format32bppArgb);
            using (var g = Graphics.FromImage(target)) { g.Clear(Color.White); draw(g); }
            int w = 0; for (int x = 0; x < 64; x++) if (target.GetPixel(x, 5).G < 128) w = x + 1;
            return w;
        }
        Console.WriteLine($"dpi {dpi}: DrawImage(x, y) width {Width(g => g.DrawImage(image, 0, 0))}; DrawImage(x, y, srcRect, Pixel) width {Width(g => g.DrawImage(image, 0, 0, new RectangleF(0, 0, 10, 10), GraphicsUnit.Pixel))}; DrawImageUnscaled {Width(g => g.DrawImageUnscaled(image, 0, 0))}");
    }
    return;
}
foreach (var format in new[] { PixelFormat.Format32bppArgb, PixelFormat.Format32bppPArgb, PixelFormat.Format32bppRgb, PixelFormat.Format24bppRgb })
{
    using var bitmap = new Bitmap(4, 2, format);
    var colors = new[] { Color.FromArgb(255, 10, 20, 30), Color.FromArgb(128, 200, 100, 50), Color.FromArgb(0, 7, 8, 9), Color.FromArgb(1, 255, 255, 255),
                         Color.FromArgb(254, 0, 0, 255), Color.FromArgb(0, 0, 0, 0), Color.FromArgb(64, 255, 0, 0), Color.FromArgb(255, 255, 255, 255) };
    for (int i = 0; i < 8; i++) bitmap.SetPixel(i % 4, i / 4, colors[i]);
    IntPtr icon = bitmap.GetHicon();
    GetIconInfo(icon, out var info);
    GetObjectW(info.hbmMask, Marshal.SizeOf<BITMAP>(), out var maskBm);
    string color = "none";
    if (info.hbmColor != IntPtr.Zero)
    {
        GetObjectW(info.hbmColor, Marshal.SizeOf<BITMAP>(), out var colorBm);
        color = $"{colorBm.width}x{colorBm.height} {colorBm.bitsPixel}bpp: " + string.Join(" ", Bits(info.hbmColor, 4, 2).Select(v => ((uint)v).ToString("x8")));
    }
    var mask = Bits(info.hbmMask, maskBm.width, maskBm.height);
    Console.WriteLine($"{format}: fIcon {info.fIcon} hotspot ({info.xHotspot},{info.yHotspot}); mask {maskBm.width}x{maskBm.height} {maskBm.bitsPixel}bpp: {string.Join(" ", mask.Select(v => ((uint)v & 0xffffff) == 0 ? "0" : "1"))}; color {color}");
    DeleteObject(info.hbmMask); DeleteObject(info.hbmColor); DestroyIcon(icon);
}

struct ICONINFO { public bool fIcon; public int xHotspot, yHotspot; public IntPtr hbmMask, hbmColor; }
struct BITMAP { public int type, width, height, widthBytes; public short planes, bitsPixel; public IntPtr bits; }
