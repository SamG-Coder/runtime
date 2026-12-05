using System.Runtime.InteropServices; using System.Text.Json;
// The stock SYSTEM_FONT's character widths and string extents on a memory DC (no window), for gdi-host.mjs.
static class Program
{
    [DllImport("gdi32")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32")] static extern IntPtr GetStockObject(int i);
    [DllImport("gdi32")] static extern IntPtr SelectObject(IntPtr dc, IntPtr o);
    [DllImport("gdi32")] static extern unsafe bool GetCharWidth32W(IntPtr dc, uint first, uint last, int* widths);
    [DllImport("gdi32", CharSet = CharSet.Unicode)] static extern unsafe bool GetTextExtentPoint32W(IntPtr dc, string s, int n, int* size);
    [DllImport("gdi32")] static extern unsafe bool GetTextMetricsW(IntPtr dc, int* tm);
    static unsafe void Main(string[] args)
    {
        IntPtr dc = CreateCompatibleDC(0); SelectObject(dc, GetStockObject(13));
        var tm = stackalloc int[15]; GetTextMetricsW(dc, tm);
        int[][] ranges = { new[] { 0x20, 0x7e }, new[] { 0xa0, 0xff } };
        var widths = new List<int>();
        foreach (var r in ranges) { var w = stackalloc int[r[1] - r[0] + 1]; GetCharWidth32W(dc, (uint)r[0], (uint)r[1], w); for (int i = 0; i <= r[1] - r[0]; i++) widths.Add(w[i]); }
        // Check the model: a string's extent is the sum of its widths, by the text metric height.
        var size = stackalloc int[2]; int bad = 0;
        foreach (var s in new[] { "Details", "Orders", "Hello, world!", "WWW iii", "ÀÉÎõü", "Tab 12345" }) {
            GetTextExtentPoint32W(dc, s, s.Length, size);
            int sum = s.Sum(c => widths[c >= 0xa0 ? c - 0xa0 + 95 : c - 0x20]);
            if (size[0] != sum || size[1] != tm[0]) { bad++; Console.WriteLine($"model miss {s}: {size[0]}x{size[1]} vs {sum}x{tm[0]}"); } }
        File.WriteAllText(args[0], JsonSerializer.Serialize(new { source = "tools/SystemFontWidths", windows = Environment.OSVersion.Version.ToString(), ranges, widths, textMetric = Enumerable.Range(0, 11).Select(i => tm[i]).ToArray() }));
        Console.WriteLine($"model misses: {bad}; textMetric " + string.Join(",", Enumerable.Range(0, 11).Select(i => tm[i])));
    }
}
