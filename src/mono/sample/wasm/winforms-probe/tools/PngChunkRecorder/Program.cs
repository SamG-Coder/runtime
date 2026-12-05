// Records the pixels Windows GDI+ decodes from small PNGs that differ only in their colour-management
// chunks, for win32web/win32-host/src/image-codecs.mjs. Each PNG is a 16x1 RGB row of the values 0, 17,
// ..., 255 (grey), so a gamma or colour conversion shows as changed values.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO.Compression;
using System.Text.Json;

static class Program
{
    static byte[] Chunk(string type, byte[] data)
    {
        var ms = new MemoryStream();
        void U32(uint v) { ms.WriteByte((byte)(v >> 24)); ms.WriteByte((byte)(v >> 16)); ms.WriteByte((byte)(v >> 8)); ms.WriteByte((byte)v); }
        U32((uint)data.Length);
        byte[] typeBytes = System.Text.Encoding.ASCII.GetBytes(type);
        ms.Write(typeBytes); ms.Write(data);
        U32(System.IO.Hashing.Crc32.HashToUInt32(typeBytes.Concat(data).ToArray()));
        return ms.ToArray();
    }
    // An iCCP chunk: name, NUL, compression method 0, zlib-compressed profile.
    static byte[] Iccp(string path) => Iccp(File.ReadAllBytes(path));
    static byte[] Iccp(byte[] profile)
    {
        var z = new MemoryStream();
        using (var zl = new ZLibStream(z, CompressionLevel.Optimal, true)) zl.Write(profile);
        return System.Text.Encoding.ASCII.GetBytes("icc").Concat(new byte[] { 0, 0 }).Concat(z.ToArray()).ToArray();
    }
    // A wide-gamut profile: the first .icm/.icc in the colour directory that is not sRGB, else the sRGB one.
    static byte[] WideProfile() => File.ReadAllBytes(Directory.GetFiles("C:/Windows/System32/spool/drivers/color")
        .Where(f => (f.EndsWith(".icm", StringComparison.OrdinalIgnoreCase) || f.EndsWith(".icc", StringComparison.OrdinalIgnoreCase)) && !f.Contains("sRGB"))
        .DefaultIfEmpty("C:/Windows/System32/spool/drivers/color/sRGB Color Space Profile.icm").First());
    static byte[] BE(params uint[] values) => values.SelectMany(v => new[] { (byte)(v >> 24), (byte)(v >> 16), (byte)(v >> 8), (byte)v }).ToArray();

    static byte[] Png(int colorType, params (string type, byte[] data)[] extra)
    {
        int channels = colorType == 6 ? 4 : 3;
        var raw = new MemoryStream();
        raw.WriteByte(0);
        for (int i = 0; i < 16; i++) { byte v = (byte)(i * 17); for (int c = 0; c < 3; c++) raw.WriteByte(v); if (channels == 4) raw.WriteByte(128); }
        var z = new MemoryStream();
        using (var zl = new ZLibStream(z, CompressionLevel.Optimal, true)) zl.Write(raw.ToArray());
        var png = new MemoryStream();
        png.Write(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 });
        png.Write(Chunk("IHDR", BE(16, 1).Concat(new byte[] { 8, (byte)colorType, 0, 0, 0 }).ToArray()));
        foreach (var (type, data) in extra) png.Write(Chunk(type, data));
        png.Write(Chunk("IDAT", z.ToArray()));
        png.Write(Chunk("IEND", Array.Empty<byte>()));
        return png.ToArray();
    }

    static void Main(string[] args)
    {
        var cases = new (string name, byte[] png)[]
        {
            ("none", Png(2)),
            ("sRGB0", Png(2, ("sRGB", new byte[] { 0 }))),
            ("sRGB0+gAMA45455", Png(2, ("sRGB", new byte[] { 0 }), ("gAMA", BE(45455)))),
            ("gAMA45455", Png(2, ("gAMA", BE(45455)))),
            ("gAMA100000", Png(2, ("gAMA", BE(100000)))),
            ("gAMA22727", Png(2, ("gAMA", BE(22727)))),
            ("cHRM-srgb", Png(2, ("cHRM", BE(31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000)))),
            ("cHRM-srgb+gAMA45455", Png(2, ("cHRM", BE(31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000)), ("gAMA", BE(45455)))),
            ("cHRM-wide", Png(2, ("cHRM", BE(31270, 32900, 73470, 26530, 0, 100000, 1000, 1000)))),
            ("rgba-gAMA100000", Png(6, ("gAMA", BE(100000)))),
            ("iCCP-srgb", Png(2, ("iCCP", Iccp("C:/Windows/System32/spool/drivers/color/sRGB Color Space Profile.icm")))),
            ("iCCP-wide", Png(2, ("iCCP", Iccp(WideProfile())))),
        };
        var results = new Dictionary<string, object>();
        foreach (var (name, png) in cases)
        {
            foreach (bool icm in new[] { false, true })
            {
                using var bitmap = new Bitmap(new MemoryStream(png), icm);
                var values = Enumerable.Range(0, 16).Select(x => bitmap.GetPixel(x, 0)).Select(c => new[] { c.R, c.G, c.B, c.A }).ToArray();
                results[name + (icm ? "/icm" : "")] = new { format = bitmap.PixelFormat.ToString(), pixels = values, png = Convert.ToBase64String(png) };
            }
        }
        File.WriteAllText(args[0], JsonSerializer.Serialize(new { windows = Environment.OSVersion.Version.ToString(), results }, new JsonSerializerOptions { WriteIndented = false }));
        Console.WriteLine("Wrote " + args[0]);
    }
}
