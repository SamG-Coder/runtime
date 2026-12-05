using System.Drawing; using System.Drawing.Drawing2D; using System.Drawing.Imaging;
// Sweep: destination grey d (row), source grey s with alpha a (column) under CompositingQuality.GammaCorrected.
var values = Enumerable.Range(0, 18).Select(i => Math.Min(255, i * 15)).Distinct().ToArray();
using var w = new StreamWriter(args[0]);
foreach (var fmt in new[] { PixelFormat.Format32bppArgb, PixelFormat.Format24bppRgb })
foreach (int d in values)
{
    using var b = new Bitmap(values.Length * values.Length, 1, fmt);
    using (var g = Graphics.FromImage(b)) {
        g.Clear(Color.FromArgb(255, d, d, d));
        g.CompositingQuality = CompositingQuality.GammaCorrected;
        int x = 0;
        foreach (int a in values) foreach (int s in values) { using var br = new SolidBrush(Color.FromArgb(a, s, s, s)); g.FillRectangle(br, x++, 0, 1, 1); }
    }
    int i = 0;
    foreach (int a in values) foreach (int s in values) { var c = b.GetPixel(i++, 0); w.WriteLine($"{fmt},{a},{s},{d},{c.R},{c.A}"); }
}
