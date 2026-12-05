using System.Drawing; using System.Drawing.Drawing2D; using System.Drawing.Imaging;
var rnd = new Random(7);
foreach (var fmt in new[] { PixelFormat.Format32bppArgb, PixelFormat.Format32bppPArgb, PixelFormat.Format24bppRgb })
foreach (var mode in new[] { InterpolationMode.HighQualityBicubic, InterpolationMode.HighQualityBilinear, InterpolationMode.Bicubic, InterpolationMode.Bilinear, InterpolationMode.NearestNeighbor })
foreach (var (dx, dy) in new[] { (0, 0), (5, 3) })
{
    using var src = new Bitmap(16, 16, PixelFormat.Format32bppArgb);
    for (int y = 0; y < 16; y++) for (int x = 0; x < 16; x++) src.SetPixel(x, y, Color.FromArgb(x * 7 + y * 3 + 40, rnd.Next(256), rnd.Next(256), rnd.Next(256)));
    using var dst = new Bitmap(32, 32, fmt);
    using (var g = Graphics.FromImage(dst)) { g.Clear(Color.FromArgb(255, 10, 20, 30)); g.InterpolationMode = mode; g.PixelOffsetMode = PixelOffsetMode.Half; g.DrawImage(src, new Rectangle(dx, dy, 16, 16)); }
    int same = 0, total = 0, maxd = 0;
    for (int y = 0; y < 16; y++) for (int x = 0; x < 16; x++) {
        Color s = src.GetPixel(x, y), d = dst.GetPixel(x + dx, y + dy); total++;
        // the expected result of a plain SourceOver of the source pixel onto the clear colour
        double a = s.A / 255.0; int er = (int)Math.Round(s.R * a + 10 * (1 - a)), eg = (int)Math.Round(s.G * a + 20 * (1 - a)), eb = (int)Math.Round(s.B * a + 30 * (1 - a));
        int diff = Math.Max(Math.Abs(d.R - er), Math.Max(Math.Abs(d.G - eg), Math.Abs(d.B - eb)));
        if (diff <= 1) same++; maxd = Math.Max(maxd, diff); }
    int outside = 0; for (int y = 0; y < 32; y++) for (int x = 0; x < 32; x++) if ((x < dx || x >= dx + 16 || y < dy || y >= dy + 16) && dst.GetPixel(x, y) != Color.FromArgb(255, 10, 20, 30)) outside++;
    Console.WriteLine($"{fmt} {mode} at {dx},{dy}: {same}/{total} pixels = source-over of the source pixel (max diff {maxd}), {outside} pixels changed outside");
}
