using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;

// Reference values for Win32Web's Win32 host, recorded on Windows (no window is created).
static unsafe class Program
{
    [DllImport("user32.dll", SetLastError = true)] static extern int SystemParametersInfoW(uint action, uint param, void* pv, uint winIni);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll", SetLastError = true)] static extern int SetCursorPos(int x, int y);
    [DllImport("user32.dll", SetLastError = true)] static extern int GetCursorPos(out long point);
    [DllImport("user32.dll")] static extern uint GetDpiForSystem();
    [DllImport("user32.dll")] static extern int GetSystemMetricsForDpi(int index, uint dpi);
    [DllImport("user32.dll", SetLastError = true)] static extern int SystemParametersInfoForDpi(uint action, uint param, void* pv, uint winIni, uint dpi);

    static int Main(string[] args)
    {
        // --cursor: how Windows clamps the cursor to the screen. This moves the real cursor for a moment
        // (SetCursorPos) and puts it back; no window is created.
        if (args.Contains("--cursor")) return RecordCursor();
        var o = new Dictionary<string, object>();
        o["os"] = Environment.OSVersion.VersionString;
        o["dpiForSystem"] = GetDpiForSystem();

        // SPI_GETNONCLIENTMETRICS (0x29): NONCLIENTMETRICSW with iPaddedBorderWidth, 504 bytes.
        byte[] ncm = new byte[504];
        fixed (byte* p = ncm)
        {
            *(uint*)p = 504;
            if (SystemParametersInfoW(0x29, 504, p, 0) == 0) throw new Exception("SPI_GETNONCLIENTMETRICS failed " + Marshal.GetLastWin32Error());
        }
        o["nonClientMetrics"] = new Dictionary<string, object>
        {
            ["bytesBase64"] = Convert.ToBase64String(ncm),
            ["iBorderWidth"] = BitConverter.ToInt32(ncm, 4), ["iScrollWidth"] = BitConverter.ToInt32(ncm, 8),
            ["iScrollHeight"] = BitConverter.ToInt32(ncm, 12), ["iCaptionWidth"] = BitConverter.ToInt32(ncm, 16),
            ["iCaptionHeight"] = BitConverter.ToInt32(ncm, 20), ["lfCaptionFont"] = LogFont(ncm, 24),
            ["iSmCaptionWidth"] = BitConverter.ToInt32(ncm, 116), ["iSmCaptionHeight"] = BitConverter.ToInt32(ncm, 120),
            ["lfSmCaptionFont"] = LogFont(ncm, 124), ["iMenuWidth"] = BitConverter.ToInt32(ncm, 216),
            ["iMenuHeight"] = BitConverter.ToInt32(ncm, 220), ["lfMenuFont"] = LogFont(ncm, 224),
            ["lfStatusFont"] = LogFont(ncm, 316), ["lfMessageFont"] = LogFont(ncm, 408),
            ["iPaddedBorderWidth"] = BitConverter.ToInt32(ncm, 500),
        };

        // SPI_GETNONCLIENTMETRICS at each DPI the host has recorded system metrics for: what a DPI-aware
        // process sees on a display at that DPI (SystemParametersInfoForDpi).
        var byDpi = new Dictionary<string, string>();
        foreach (uint dpi in new uint[] { 72, 96, 120, 144, 168, 192, 240, 288 })
        {
            byte[] scaled = new byte[504];
            fixed (byte* p = scaled)
            {
                *(uint*)p = 504;
                if (SystemParametersInfoForDpi(0x29, 504, p, 0, dpi) == 0) throw new Exception($"SystemParametersInfoForDpi({dpi}) failed " + Marshal.GetLastWin32Error());
            }
            byDpi[dpi.ToString()] = Convert.ToBase64String(scaled);
        }
        o["nonClientMetricsByDpi"] = byDpi;
        // SM_CXMAXTRACK/SM_CYMAXTRACK (59/60) per DPI, with the virtual screen (78/79) they extend.
        var maxTrack = new Dictionary<string, int[]>();
        foreach (uint dpi in new uint[] { 72, 96, 120, 144, 168, 192, 240, 288 })
            maxTrack[dpi.ToString()] = new[] { GetSystemMetricsForDpi(59, dpi), GetSystemMetricsForDpi(60, dpi), GetSystemMetricsForDpi(78, dpi), GetSystemMetricsForDpi(79, dpi) };
        o["maxTrackByDpi"] = maxTrack;

        // SPI_GETHIGHCONTRAST (0x42): HIGHCONTRASTW { cbSize; dwFlags; lpszDefaultScheme } (x64: 16 bytes).
        byte[] hc = new byte[16];
        fixed (byte* p = hc) { *(uint*)p = 16; SystemParametersInfoW(0x42, 16, p, 0); }
        o["highContrastFlags"] = BitConverter.ToUInt32(hc, 4);

        var single = new Dictionary<string, uint>();
        foreach (var (name, action) in new (string, uint)[] {
            ("SPI_GETCLIENTAREAANIMATION", 0x1042), ("SPI_GETKEYBOARDCUES", 0x100a), ("SPI_GETCARETWIDTH", 0x2006),
            ("SPI_GETFOCUSBORDERWIDTH", 0x200e), ("SPI_GETFOCUSBORDERHEIGHT", 0x2010),
            ("SPI_GETSNAPTODEFBUTTON", 0x5f), ("SPI_GETKEYBOARDSPEED", 0x0a), ("SPI_GETKEYBOARDDELAY", 0x16),
            ("SPI_GETFONTSMOOTHING", 0x4a), ("SPI_GETDRAGFULLWINDOWS", 0x26), ("SPI_GETMOUSEHOVERWIDTH", 0x62),
            ("SPI_GETMOUSEHOVERHEIGHT", 0x64), ("SPI_GETMOUSEHOVERTIME", 0x66), ("SPI_GETWHEELSCROLLLINES", 0x68),
            ("SPI_GETMENUSHOWDELAY", 0x6a), ("SPI_GETWHEELSCROLLCHARS", 0x6c), ("SPI_GETMENUANIMATION", 0x1002),
            ("SPI_GETCOMBOBOXANIMATION", 0x1004), ("SPI_GETLISTBOXSMOOTHSCROLLING", 0x1006),
            ("SPI_GETGRADIENTCAPTIONS", 0x1008), ("SPI_GETHOTTRACKING", 0x100e), ("SPI_GETMENUFADE", 0x1012),
            ("SPI_GETSELECTIONFADE", 0x1014), ("SPI_GETTOOLTIPANIMATION", 0x1016), ("SPI_GETTOOLTIPFADE", 0x1018),
            ("SPI_GETCURSORSHADOW", 0x101a), ("SPI_GETUIEFFECTS", 0x103e), ("SPI_GETDROPSHADOW", 0x1024),
            ("SPI_GETFOREGROUNDLOCKTIMEOUT", 0x2000), ("SPI_GETCARETWIDTH_", 0x2006), ("SPI_GETFONTSMOOTHINGTYPE", 0x200a),
            ("SPI_GETFONTSMOOTHINGCONTRAST", 0x200c), ("SPI_GETMENUDROPALIGNMENT", 0x1b), ("SPI_GETICONTITLEWRAP", 0x19),
            ("SPI_GETBEEP", 0x01), ("SPI_GETBORDER", 0x05), ("SPI_GETSCREENSAVEACTIVE", 0x10), ("SPI_GETKEYBOARDPREF", 0x44),
            ("SPI_GETSCREENREADER", 0x46), ("SPI_GETACTIVEWINDOWTRACKING", 0x1000), ("SPI_GETMOUSEVANISH", 0x1020),
            ("SPI_GETCARETBROWSING", 0x104c), ("SPI_GETMOUSESPEED", 0x70), ("SPI_GETMOUSESONAR", 0x101c) })
        {
            uint v = 0;
            SystemParametersInfoW(action, 0, &v, 0);
            single[$"0x{action:x}"] = v;
            single[name] = v;
        }
        o["singleValueParameters"] = single;
        o["systemMetrics"] = new Dictionary<string, int> { ["0"] = GetSystemMetrics(0), ["1"] = GetSystemMetrics(1), ["59"] = GetSystemMetrics(59), ["60"] = GetSystemMetrics(60), ["5"] = GetSystemMetrics(5), ["6"] = GetSystemMetrics(6), ["7"] = GetSystemMetrics(7), ["8"] = GetSystemMetrics(8), ["32"] = GetSystemMetrics(32), ["33"] = GetSystemMetrics(33), ["92"] = GetSystemMetrics(92), ["76"] = GetSystemMetrics(76), ["77"] = GetSystemMetrics(77), ["78"] = GetSystemMetrics(78), ["79"] = GetSystemMetrics(79) };
        Console.WriteLine(JsonSerializer.Serialize(o, new JsonSerializerOptions { WriteIndented = true }));
        return 0;
    }

    static int RecordCursor()
    {
        static (int x, int y) Get() { GetCursorPos(out long p); return ((int)p, (int)(p >> 32)); }
        var original = Get();
        int w = GetSystemMetrics(0), h = GetSystemMetrics(1);
        var results = new List<object>();
        try
        {
            foreach (var (x, y) in new[] { (-500, -500), (-1, -1), (0, 0), (w - 1, h - 1), (w, h), (w + 500, h + 500), (-200, h + 300), (w / 2, -7) })
            {
                int ok = SetCursorPos(x, y);
                var got = Get();
                results.Add(new { set = new[] { x, y }, result = ok, get = new[] { got.x, got.y } });
            }
        }
        finally { SetCursorPos(original.x, original.y); }
        Console.WriteLine(JsonSerializer.Serialize(new { screen = new[] { w, h },
            virtualScreen = new[] { GetSystemMetrics(76), GetSystemMetrics(77), GetSystemMetrics(78), GetSystemMetrics(79) }, cursor = results },
            new JsonSerializerOptions { WriteIndented = false }));
        return 0;
    }

    static Dictionary<string, object> LogFont(byte[] b, int at) => new()
    {
        ["lfHeight"] = BitConverter.ToInt32(b, at), ["lfWidth"] = BitConverter.ToInt32(b, at + 4),
        ["lfWeight"] = BitConverter.ToInt32(b, at + 16), ["lfItalic"] = b[at + 20], ["lfCharSet"] = b[at + 23],
        ["lfQuality"] = b[at + 26], ["lfFaceName"] = Encoding.Unicode.GetString(b, at + 28, 64).TrimEnd('\0'),
    };
}
