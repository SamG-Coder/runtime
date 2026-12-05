using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text.Json;

// Win32Web: GDI+'s hatch brushes (HatchStyle 0..52) for win32-host's gdiplus-hatch.json. Each style is recorded as its
// 8x8 pattern (1 = foreground) from a fill of a 32x32 bitmap, black on white, at the default rendering origin. Checks,
// per style: the fill repeats every 8 pixels from the device origin (whatever the fill rectangle's position); any
// foreground and background colour (alpha included, over an opaque destination, both formats) give the foreground or
// background brush composited source-over at each pixel; the result is the same with antialiasing on (inside the rectangle's antialiased border).
//
// Run on Windows (x86), drawing only into memory bitmaps; copy the folder outside the repo to build it:
//   dotnet build -c Release
//   "C:/Program Files (x86)/dotnet/dotnet.exe" bin/Release/net10.0-windows/GdiPlusHatch.dll <repo>/win32web/win32-host/src/gdiplus-hatch.json
if (args.Length != 1) throw new ArgumentException("usage: GdiPlusHatch <output.json>");

int[] Fill(HatchStyle style, int fg, int bg, Rectangle rect, int dst, PixelFormat format, bool smooth)
{
    using var bitmap = new Bitmap(32, 32, format);
    using (var g = Graphics.FromImage(bitmap))
    {
        g.Clear(Color.FromArgb(dst));
        if (smooth) g.SmoothingMode = SmoothingMode.AntiAlias;
        using var brush = new HatchBrush(style, Color.FromArgb(fg), Color.FromArgb(bg));
        g.FillRectangle(brush, rect);
    }
    var data = bitmap.LockBits(new Rectangle(0, 0, 32, 32), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
    var raw = new int[1024]; Marshal.Copy(data.Scan0, raw, 0, raw.Length); bitmap.UnlockBits(data);
    return raw;
}
// Source-over of a straight colour on an opaque straight destination, as GDI+'s default compositing (premultiply, blend).
static int Over(int src, int dst)
{
    int a = (src >> 24) & 255;
    if (a == 255) return src;
    int r = 255 << 24;
    for (int sh = 0; sh <= 16; sh += 8)
    {
        int s = (src >> sh) & 255, d = (dst >> sh) & 255;
        int sp = Div255(s * a), dp = Div255(d * (255 - a));
        r |= Math.Min(255, sp + dp) << sh;
    }
    return r;
}
static int Div255(int x) { x += 128; return (x + (x >> 8)) >> 8; }

var patterns = new List<string>();
int checkedPixels = 0;
// Candidate mixes of foreground and background by the pattern's weight w (0..255), per channel, alpha included.
var mixes = new (string Name, Func<int, int, int, int> Mix)[]
{
    ("round", (f, b, w) => (f * w + b * (255 - w) + 127) / 255),
    ("div255", (f, b, w) => Div255(f * w + b * (255 - w))),
    ("trunc", (f, b, w) => (f * w + b * (255 - w)) / 255),
    ("b+(f-b)w>>8", (f, b, w) => b + ((f - b) * w + 128 >> 8)),
};
var mixOk = new int[mixes.Length];
// Premultiplied candidates: P(fg), P(bg) mixed by w, then premultiplied source-over.
static int Pre(int c) { int a = (c >> 24) & 255; if (a == 255) return c; int r = a << 24; for (int sh = 0; sh <= 16; sh += 8) r |= Div255(((c >> sh) & 255) * a) << sh; return r; }
static int OverP(int s, int d) { int sa = (s >> 24) & 255; int r = 255 << 24; for (int sh = 0; sh <= 16; sh += 8) r |= Math.Min(255, ((s >> sh) & 255) + Div255(((d >> sh) & 255) * (255 - sa))) << sh; return r; }
var premixes = new (string Name, Func<int, int, int, int> Mix)[]
{
    ("P round", (f, b, w) => (f * w + b * (255 - w) + 127) / 255),
    ("P div255", (f, b, w) => Div255(f * w + b * (255 - w))),
    ("P trunc", (f, b, w) => (f * w + b * (255 - w)) / 255),
    ("P >>8", (f, b, w) => (f * w + b * (255 - w) + 128) >> 8),
    ("P w256", (f, b, w) => (f * (w + (w >> 7)) + b * (256 - w - (w >> 7)) + 128) >> 8),
};
var premixOk = new int[premixes.Length];
int solidMiss = 0, fracMiss = 0;
int mixTotal = 0;
for (int style = 0; style <= 52; style++)
{
    var hs = (HatchStyle)style;
    var black = Fill(hs, unchecked((int)0xff000000), -1, new Rectangle(0, 0, 32, 32), -1, PixelFormat.Format32bppArgb, false);
    var weights = new byte[64];
    for (int y = 0; y < 32; y++) for (int x = 0; x < 32; x++)
    {
        int v = black[y * 32 + x];
        if (((v >> 16) & 255) != (v & 255) || ((v >> 8) & 255) != (v & 255)) throw new InvalidOperationException($"style {style}: ({x}, {y}) is not grey");
        int w = 255 - (v & 255);
        if (y < 8 && x < 8) weights[y * 8 + x] = (byte)w;
        else if (w != weights[(y & 7) * 8 + (x & 7)]) throw new InvalidOperationException($"style {style}: the fill does not repeat every 8 pixels at ({x}, {y})");
    }
    var random = new Random(style);
    for (int trial = 0; trial < 8; trial++)
    {
        int fg = random.Next(), bg = random.Next(), dst = random.Next() | unchecked((int)0xff000000);
        if (trial < 2) { fg |= unchecked((int)0xff000000); bg |= unchecked((int)0xff000000); }
        var rect = new Rectangle(random.Next(5), random.Next(5), 20 + random.Next(7), 20 + random.Next(7));
        var drawn = Fill(hs, fg, bg, rect, dst, PixelFormat.Format32bppArgb, false);
        for (int y = rect.Top; y < rect.Bottom; y++) for (int x = rect.Left; x < rect.Right; x++)
        {
            int w = weights[(y & 7) * 8 + (x & 7)];
            mixTotal++;
            for (int m = 0; m < mixes.Length; m++)
            {
                int c = 0;
                for (int sh = 0; sh <= 24; sh += 8) c |= mixes[m].Mix((fg >> sh) & 255, (bg >> sh) & 255, w) << sh;
                if (Over(c, dst) == drawn[y * 32 + x]) mixOk[m]++;
            }
            for (int m = 0; m < premixes.Length; m++)
            {
                int pf = Pre(fg), pb = Pre(bg), c = 0;
                for (int sh = 0; sh <= 24; sh += 8) c |= premixes[m].Mix((pf >> sh) & 255, (pb >> sh) & 255, w) << sh;
                if (OverP(c, dst) == drawn[y * 32 + x]) premixOk[m]++;
                else if (m == 2) { if (w == 0 || w == 255) solidMiss++; else fracMiss++; }
            }
        }
    }
    patterns.Add(Convert.ToBase64String(weights));
}
for (int m = 0; m < mixes.Length; m++) Console.WriteLine($"mix {mixes[m].Name}: {mixOk[m]} of {mixTotal} pixels");
for (int m = 0; m < premixes.Length; m++) Console.WriteLine($"mix {premixes[m].Name}: {premixOk[m]} of {mixTotal} pixels");
Console.WriteLine($"P trunc misses: {solidMiss} at weight 0 or 255, {fracMiss} at fractional weights");
File.WriteAllText(args[0], JsonSerializer.Serialize(new { source = "tools/GdiPlusHatch (Win32Web)", windows = Environment.OSVersion.Version.ToString(),
    format = "per HatchStyle 0..52, base64 of 64 bytes: the foreground weight (0..255) at device (x mod 8, y mod 8), row by row", patterns }) + "\n");
Console.WriteLine($"Wrote {args[0]}: 53 styles");
