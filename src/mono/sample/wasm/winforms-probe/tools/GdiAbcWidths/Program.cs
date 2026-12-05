using System.Runtime.InteropServices;
using System.Text.Json;

// Win32Web: GDI's ABC widths (GetCharABCWidthsW: A, the left bearing; B, the black box; C, the right bearing) for every
// font record of gdi-font-metrics.json (tools/GdiFontMetrics: face, weight, italic, lfHeight) over its code ranges,
// created the same way (CreateFontW, DEFAULT_CHARSET, default quality) in a memory DC. Each character's A + B + C must
// equal the advance the snapshot recorded, or the tool fails. Output: per record, A and C as int8 (base64), B being
// the advance less A and C.
//
// Run on Windows (x86), drawing nothing; copy the folder outside the repo to build it:
//   dotnet build -c Release
//   "C:/Program Files (x86)/dotnet/dotnet.exe" bin/Release/net10.0-windows/GdiAbcWidths.dll <repo>/win32web/win32-host/src/gdi-font-metrics.json <repo>/win32web/win32-host/src/gdi-abc-widths.json
if (args.Length != 2) throw new ArgumentException("usage: GdiAbcWidths <gdi-font-metrics.json> <output.json>");
var snapshot = JsonDocument.Parse(File.ReadAllText(args[0])).RootElement;
var ranges = snapshot.GetProperty("ranges").EnumerateArray().Select(r => (r[0].GetInt32(), r[1].GetInt32())).ToArray();
var codes = ranges.SelectMany(r => Enumerable.Range(r.Item1, r.Item2 - r.Item1 + 1)).ToArray();
IntPtr dc = Native.CreateCompatibleDC(IntPtr.Zero);
var records = new List<object>();
int checkedChars = 0;
foreach (var font in snapshot.GetProperty("fonts").EnumerateArray())
{
    string face = font.GetProperty("face").GetString();
    int weight = font.GetProperty("weight").GetInt32(), italic = font.GetProperty("italic").GetInt32(), height = font.GetProperty("height").GetInt32();
    var advances = Convert.FromBase64String(font.GetProperty("advances").GetString());
    IntPtr hfont = Native.CreateFontW(height, 0, 0, 0, weight, italic, 0, 0, 1, 0, 0, 0, 0, face);
    IntPtr previous = Native.SelectObject(dc, hfont);
    var a = new sbyte[codes.Length];
    var c = new sbyte[codes.Length];
    for (int i = 0; i < codes.Length; i++)
    {
        var abc = new int[3];
        if (!Native.GetCharABCWidthsW(dc, codes[i], codes[i], abc)) throw new InvalidOperationException($"GetCharABCWidthsW failed for {face} {height} U+{codes[i]:X4}");
        if (abc[0] + abc[1] + abc[2] != advances[i])
            throw new InvalidOperationException($"{face} {weight} {italic} {height} U+{codes[i]:X4}: A+B+C = {abc[0]}+{abc[1]}+{abc[2]} is not the recorded advance {advances[i]}");
        if (abc[0] is < -128 or > 127 || abc[2] is < -128 or > 127) throw new InvalidOperationException("a bearing does not fit int8");
        a[i] = (sbyte)abc[0];
        c[i] = (sbyte)abc[2];
        checkedChars++;
    }
    Native.SelectObject(dc, previous);
    Native.DeleteObject(hfont);
    records.Add(new { face, weight, italic, height, a = Convert.ToBase64String((byte[])(Array)a), c = Convert.ToBase64String((byte[])(Array)c) });
}
File.WriteAllText(args[1], JsonSerializer.Serialize(new { source = "tools/GdiAbcWidths (Win32Web)", windows = Environment.OSVersion.Version.ToString(),
    format = "per record of gdi-font-metrics.json, over its ranges: A and C as base64 int8; B = advance - A - C", ranges = ranges.Select(r => new[] { r.Item1, r.Item2 }), fonts = records }) + "\n");
Console.WriteLine($"Wrote {args[1]}: {records.Count} fonts, {checkedChars} characters whose A+B+C equals the recorded advance");

static class Native
{
    [DllImport("gdi32")] public static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32")] public static extern IntPtr SelectObject(IntPtr dc, IntPtr o);
    [DllImport("gdi32")] public static extern bool DeleteObject(IntPtr o);
    [DllImport("gdi32", CharSet = CharSet.Unicode)] public static extern IntPtr CreateFontW(int h, int w, int esc, int orient, int weight, int italic, int underline, int strike, int charSet, int outPrecision, int clipPrecision, int quality, int pitch, string face);
    [DllImport("gdi32", CharSet = CharSet.Unicode)] public static extern bool GetCharABCWidthsW(IntPtr dc, int first, int last, int[] abc);
}
