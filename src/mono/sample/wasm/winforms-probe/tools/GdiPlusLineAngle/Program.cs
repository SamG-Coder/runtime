using System.Drawing; using System.Drawing.Drawing2D; using System.Drawing.Imaging;
// LinearGradientBrush from an angle (0 and 90, scalable or not) against the same rectangle's Horizontal / Vertical mode.
string Fill(Func<LinearGradientBrush> make, RectangleF fill) {
    using var b = new Bitmap(80, 60, PixelFormat.Format32bppArgb);
    using (var g = Graphics.FromImage(b)) { g.Clear(Color.White); using var br = make(); g.FillRectangle(br, fill); }
    var sb = new System.Text.StringBuilder(); for (int y = 0; y < 60; y++) for (int x = 0; x < 80; x++) sb.Append(b.GetPixel(x, y).ToArgb()).Append(','); return sb.ToString();
}
var c1 = Color.FromArgb(255, 30, 60, 200); var c2 = Color.FromArgb(200, 240, 120, 10);
foreach (var rect in new[] { new RectangleF(5, 7, 50, 30), new RectangleF(0, 0, 17, 41), new RectangleF(2.5f, 3.25f, 60, 12) })
foreach (var fill in new[] { rect, new RectangleF(0, 0, 80, 60) })
foreach (bool scalable in new[] { false, true })
{
    Console.WriteLine($"rect {rect} fill {fill} scalable {scalable}: 0=Horizontal {Fill(() => new LinearGradientBrush(rect, c1, c2, 0f, scalable), fill) == Fill(() => new LinearGradientBrush(rect, c1, c2, LinearGradientMode.Horizontal), fill)}, 90=Vertical {Fill(() => new LinearGradientBrush(rect, c1, c2, 90f, scalable), fill) == Fill(() => new LinearGradientBrush(rect, c1, c2, LinearGradientMode.Vertical), fill)}");
}
