using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Text.Json;

// Reference values for Win32Web's SysMonthCal32 and SysDateTimePick32 (comctl32 v6), recorded on Windows.
// The controls are children of a WS_POPUP parent that is never shown; their pixels come from WM_PRINTCLIENT
// into a 32-bpp memory DC (premultiplied BGRA as stored, deflated, base64).
static unsafe class Program
{
    const int WS_CHILD = 0x40000000, WS_VISIBLE = 0x10000000, WS_POPUP = unchecked((int)0x80000000), WS_TABSTOP = 0x10000;
    const int WM_SETFONT = 0x30, WM_PRINTCLIENT = 0x318, PRF_CLIENT = 4, PRF_ERASEBKGND = 8, PRF_CHILDREN = 0x10, PRF_NONCLIENT = 2;
    const int MCM_SETCURSEL = 0x1002, MCM_GETMINREQRECT = 0x1009, MCM_SETTODAY = 0x100C, MCM_GETCALENDARGRIDINFO = 0x1018;
    const int DTM_SETSYSTEMTIME = 0x1002, DTM_GETDATETIMEPICKERINFO = 0x100E, DTM_GETIDEALSIZE = 0x100F, DTS_LONGDATEFORMAT = 0x4;

    [DllImport("comctl32.dll")] static extern int InitCommonControlsEx(long* icc);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateWindowExW(int ex, string cls, string name, int style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr inst, IntPtr param);
    [DllImport("user32.dll")] static extern int DestroyWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr SendMessageW(IntPtr hwnd, int msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern int SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int w, int h, int flags);
    [DllImport("user32.dll")] static extern int GetClientRect(IntPtr hwnd, int* rect);
    [DllImport("user32.dll")] static extern int GetWindowRect(IntPtr hwnd, int* rect);
    [DllImport("gdi32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateFontW(int h, int w, int esc, int orient, int weight, int italic, int underline, int strike, int charset, int outPrec, int clipPrec, int quality, int pitch, string face);
    [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern IntPtr CreateDIBSection(IntPtr dc, int* info, int usage, out IntPtr bits, IntPtr section, int offset);
    [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr obj);
    [DllImport("gdi32.dll")] static extern int DeleteObject(IntPtr obj);
    [DllImport("gdi32.dll")] static extern int DeleteDC(IntPtr dc);
    [DllImport("gdi32.dll")] static extern int GetTextMetricsW(IntPtr dc, int* tm);
    [DllImport("gdi32.dll", CharSet = CharSet.Unicode)] static extern int GetTextExtentPoint32W(IntPtr dc, string text, int count, int* size);

    // GetTextExtentPoint32W widths of the strings the picker's fields can show, to fit its field layout.
    static Dictionary<string, int> Widths(IntPtr font)
    {
        IntPtr dc = CreateCompatibleDC(IntPtr.Zero);
        IntPtr old = SelectObject(dc, font);
        int* size = stackalloc int[2];
        var widths = new Dictionary<string, int>();
        var texts = new List<string> { "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "January", "February", "March",
            "April", "May", "June", "July", "August", "September", "October", "November", "December", ",", ", ", " ", "/", "2026", "0000", "00", "0", "Today:", "Today: 5/12/2026" };
        for (int i = 1; i <= 31; i++) texts.Add(i.ToString());
        foreach (string text in texts) { GetTextExtentPoint32W(dc, text, text.Length, size); widths[text] = size[0]; }
        SelectObject(dc, old); DeleteDC(dc);
        return widths;
    }
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetLocaleInfoEx(string locale, uint type, char* data, int length);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetDateFormatEx(string locale, uint flags, ushort* date, string format, char* data, int length, string calendar);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetUserDefaultLocaleName(char* name, int length);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr LoadLibraryW(string name);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetModuleFileNameW(IntPtr module, char* name, int length);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int VerLanguageNameW(int language, char* name, int length);
    [DllImport("version.dll", CharSet = CharSet.Unicode)] static extern int GetFileVersionInfoSizeExW(int flags, string file, out int handle);
    [DllImport("version.dll", CharSet = CharSet.Unicode)] static extern int GetFileVersionInfoExW(int flags, string file, int handle, int length, byte* data);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageW(IntPtr hwnd, int msg, IntPtr w, string l);

    // msftedit.dll: its version resource as GetFileVersionInfoExW(FILE_VER_GET_NEUTRAL) gives it (RichTextBox reads
    // the product version through FileVersionInfo), the names of its languages, and a RICHEDIT50W as WinForms creates
    // it (ES_MULTILINE | ES_WANTRETURN | ES_NOHIDESEL | ES_AUTOVSCROLL, WS_EX_CLIENTEDGE, both scroll bars when
    // needed, Segoe UI 9): its rectangles, character positions and pixels.
    static object RecordRichEdit(IntPtr parent, IntPtr font)
    {
        IntPtr module = LoadLibraryW("msftedit.dll");
        char* path = stackalloc char[260];
        GetModuleFileNameW(module, path, 260);
        string file = new string(path);
        int size = GetFileVersionInfoSizeExW(2, file, out int _);
        byte[] block = new byte[size];
        fixed (byte* b = block) GetFileVersionInfoExW(2, file, 0, size, b);
        var languages = new Dictionary<string, string>();
        char* name = stackalloc char[128];
        foreach (int language in new[] { 0x0409, 0x0000, 0x0c09, 0x0809 }) { VerLanguageNameW(language, name, 128); languages["0x" + language.ToString("x4")] = new string(name); }
        const int ES_MULTILINE = 0x4, ES_AUTOVSCROLL = 0x40, ES_NOHIDESEL = 0x100, ES_WANTRETURN = 0x1000;
        IntPtr hwnd = CreateWindowExW(0x200, "RICHEDIT50W", "", WS_CHILD | WS_VISIBLE | WS_TABSTOP | ES_MULTILINE | ES_AUTOVSCROLL | ES_NOHIDESEL | ES_WANTRETURN | 0x00300000,
            0, 0, 200, 64, parent, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
        if (hwnd == IntPtr.Zero) throw new Exception("RICHEDIT50W " + Marshal.GetLastWin32Error());
        SendMessageW(hwnd, WM_SETFONT, font, (IntPtr)1);
        SendMessageW(hwnd, 0x000C, IntPtr.Zero, "Rich text"); // WM_SETTEXT
        int* client = stackalloc int[4], window = stackalloc int[4], format = stackalloc int[4];
        GetClientRect(hwnd, client); GetWindowRect(hwnd, window);
        SendMessageW(hwnd, 0x00B2, IntPtr.Zero, (IntPtr)format); // EM_GETRECT
        var positions = new List<int[]>();
        int* point = stackalloc int[2];
        for (int i = 0; i <= 9; i++) { SendMessageW(hwnd, 0x00D6, (IntPtr)point, (IntPtr)i); positions.Add(new[] { point[0], point[1] }); } // EM_POSFROMCHAR (POINTL*, index)
        var record = new { file, versionBlock = Convert.ToBase64String(block), languages, style = 0, window = new[] { window[2] - window[0], window[3] - window[1] },
            client = new[] { client[2], client[3] }, formatRect = new[] { format[0], format[1], format[2], format[3] }, positions,
            pixels = Print(hwnd, window[2] - window[0], window[3] - window[1], true),
            windowPixels = Print(hwnd, window[2] - window[0], window[3] - window[1], true, 0x0317) }; // WM_PRINT, the frame included
        DestroyWindow(hwnd);
        return record;
    }

    // The calendar strings the date controls use, per locale: day names (LOCALE_SDAYNAME1.., Monday first),
    // abbreviated and shortest day names, month names, first day of week, date formats; and GetDateFormatEx
    // results for sample dates, to check a JavaScript formatter against.
    static object Locale(string name)
    {
        char* buffer = stackalloc char[256];
        string Info(uint type) => GetLocaleInfoEx(name, type, buffer, 256) > 0 ? new string(buffer) : null;
        var strings = new Dictionary<string, string>();
        void Range(uint first, int count) { for (uint t = first; t < first + count; t++) strings["0x" + t.ToString("x")] = Info(t); }
        Range(0x2a, 7); Range(0x31, 7); Range(0x60, 7); Range(0x38, 12); Range(0x44, 12); Range(0x100c, 1);
        foreach (uint t in new uint[] { 0x1d, 0x1f, 0x20, 0x1006, 0x1003, 0x1e, 0x28, 0x29, 0x100d }) strings["0x" + t.ToString("x")] = Info(t);
        var samples = new List<object>();
        foreach (var (y, m, d) in new[] { (2026, 12, 5), (2026, 1, 1), (2027, 9, 30), (2024, 2, 29) })
            foreach (string format in new[] { null, "dddd, MMMM d, yyyy", "MMMM yyyy", "ddd d MMM yy", "M/d/yyyy", "dd/MM/yyyy" })
                foreach (uint flags in format == null ? new uint[] { 1, 2, 8 } : new uint[] { 0 }) // DATE_SHORTDATE, DATE_LONGDATE, DATE_YEARMONTH
                {
                    fixed (ushort* date = Date(y, m, d))
                        if (GetDateFormatEx(name, flags, date, format, buffer, 256, null) > 0)
                            samples.Add(new { date = $"{y}-{m}-{d}", flags, format, text = new string(buffer) });
                }
        return new { name, strings, samples };
    }

    static int Main(string[] args)
    {
        long icc = 8 | ((long)0x100 << 32); // INITCOMMONCONTROLSEX { 8, ICC_DATE_CLASSES }
        if (InitCommonControlsEx(&icc) == 0) throw new Exception("InitCommonControlsEx failed");
        IntPtr parent = CreateWindowExW(0, "STATIC", "", WS_POPUP, 0, 0, 800, 600, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
        if (parent == IntPtr.Zero) throw new Exception("parent " + Marshal.GetLastWin32Error());
        var fonts = new (string Face, int Height)[] { ("Segoe UI", -12), ("Segoe UI", -16), ("Tahoma", -11), ("Microsoft Sans Serif", -11) };
        var monthCalendars = new List<object>();
        var pickers = new List<object>();
        foreach (var (face, height) in fonts)
        {
            IntPtr font = CreateFontW(height, 0, 0, 0, 400, 0, 0, 0, 1, 0, 0, 0, 0, face);
            monthCalendars.Add(RecordMonthCalendar(parent, font, face, height));
            pickers.Add(RecordPicker(parent, font, face, height));
            // WinForms creates its DateTimePicker with WS_EX_CLIENTEDGE.
            if (face == "Segoe UI" && height == -12) pickers.Add(RecordPicker(parent, font, face, height, 0x200));
            DeleteObject(font);
        }
        IntPtr segoe = CreateFontW(-12, 0, 0, 0, 400, 0, 0, 0, 1, 0, 0, 0, 0, "Segoe UI");
        object richEdit = RecordRichEdit(parent, segoe);
        DeleteObject(segoe);
        DestroyWindow(parent);
        char* user = stackalloc char[85];
        GetUserDefaultLocaleName(user, 85);
        var locales = new[] { Locale("en-US"), Locale(new string(user)) };
        File.WriteAllText(args[0], JsonSerializer.Serialize(new { os = Environment.OSVersion.VersionString, userLocale = new string(user), locales, monthCalendars, pickers, richEdit },
            new JsonSerializerOptions { WriteIndented = true }));
        Console.WriteLine("Wrote " + args[0]);
        return 0;
    }

    static ushort[] Date(int year, int month, int day) => new ushort[] { (ushort)year, (ushort)month, (ushort)new DateTime(year, month, day).DayOfWeek, (ushort)day, 0, 0, 0, 0 };

    static Dictionary<string, object> Metrics(IntPtr font)
    {
        IntPtr dc = CreateCompatibleDC(IntPtr.Zero);
        IntPtr old = SelectObject(dc, font);
        int* tm = stackalloc int[15];
        GetTextMetricsW(dc, tm);
        SelectObject(dc, old); DeleteDC(dc);
        return new() { ["tmHeight"] = tm[0], ["tmAscent"] = tm[1], ["tmDescent"] = tm[2], ["tmInternalLeading"] = tm[3], ["tmExternalLeading"] = tm[4], ["tmAveCharWidth"] = tm[5], ["tmMaxCharWidth"] = tm[6] };
    }

    static object RecordMonthCalendar(IntPtr parent, IntPtr font, string face, int height)
    {
        IntPtr hwnd = CreateWindowExW(0, "SysMonthCal32", "", WS_CHILD | WS_VISIBLE | WS_TABSTOP, 0, 0, 300, 300, parent, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
        if (hwnd == IntPtr.Zero) throw new Exception("SysMonthCal32 " + Marshal.GetLastWin32Error());
        SendMessageW(hwnd, WM_SETFONT, font, (IntPtr)1);
        fixed (ushort* today = Date(2026, 12, 5)) { SendMessageW(hwnd, MCM_SETTODAY, IntPtr.Zero, (IntPtr)today); SendMessageW(hwnd, MCM_SETCURSEL, IntPtr.Zero, (IntPtr)today); }
        int* rect = stackalloc int[4];
        SendMessageW(hwnd, MCM_GETMINREQRECT, IntPtr.Zero, (IntPtr)rect);
        int[] minimum = { rect[0], rect[1], rect[2], rect[3] };
        SetWindowPos(hwnd, IntPtr.Zero, 0, 0, rect[2] - rect[0], rect[3] - rect[1], 0x4 | 0x10);
        var parts = new List<object>();
        // MCGRIDINFO (x64): cbSize, dwPart, dwFlags, iCalendar, iRow, iCol, bSelected, stStart, stEnd, rc, pszName, cchName.
        byte* info = stackalloc byte[96];
        char* name = stackalloc char[128];
        void Query(int part, int row, int column)
        {
            new Span<byte>(info, 96).Clear();
            *(int*)info = 96; *(int*)(info + 4) = part; *(int*)(info + 8) = 1 | 2 | 4; // MCGIF_DATE | MCGIF_RECT | MCGIF_NAME
            *(int*)(info + 16) = row; *(int*)(info + 20) = column;
            *(long*)(info + 80) = (long)name; *(long*)(info + 88) = 128; name[0] = '\0';
            if (SendMessageW(hwnd, MCM_GETCALENDARGRIDINFO, IntPtr.Zero, (IntPtr)info) == IntPtr.Zero) return;
            int* r = (int*)(info + 60);
            ushort* start = (ushort*)(info + 28), end = (ushort*)(info + 44);
            parts.Add(new { part, row, column, selected = *(int*)(info + 24), rect = new[] { r[0], r[1], r[2], r[3] },
                name = new string(name), start = $"{start[0]}-{start[1]}-{start[3]}", end = $"{end[0]}-{end[1]}-{end[3]}" });
        }
        foreach (int part in new[] { 0, 1, 2, 3, 4, 5, 6 }) Query(part, 0, 0);
        for (int row = -1; row < 6; row++) { Query(7, row, 0); for (int column = 0; column < 7; column++) Query(8, row, column); }
        // The pixels before the queries below: navigating (MCM_SETCURSEL to another month) starts the calendar's
        // animation, during which WM_PRINTCLIENT draws nothing.
        int* printed = stackalloc int[4];
        GetClientRect(hwnd, printed);
        object pixels = Print(hwnd, printed[2], printed[3]);
        // At the size WinForms gives it (MCM_GETMINREQRECT plus 2 each way): where the frame and the grid go.
        var larger = new List<object>();
        foreach (var (w, h) in new[] { (227, 162), (240, 170) })
        {
            SetWindowPos(hwnd, IntPtr.Zero, 0, 0, w, h, 0x4 | 0x10);
            int before = parts.Count;
            foreach (int part in new[] { 0, 1, 2, 3, 4, 5, 6 }) Query(part, 0, 0);
            Query(8, 0, 0); Query(8, 5, 6);
            larger.Add(new { size = new[] { w, h }, parts = parts.Skip(before).ToList(), pixels = Print(hwnd, w, h) });
            parts.RemoveRange(before, parts.Count - before);
        }
        SetWindowPos(hwnd, IntPtr.Zero, 0, 0, minimum[2] - minimum[0], minimum[3] - minimum[1], 0x4 | 0x10);
        // The first grid cell for a month that starts on the first day of the week (June 2026 starts on a Monday).
        var leading = new List<object>();
        foreach (var (y, m) in new[] { (2026, 6), (2026, 2) })
        {
            fixed (ushort* shown = Date(y, m, 15)) SendMessageW(hwnd, MCM_SETCURSEL, IntPtr.Zero, (IntPtr)shown);
            int before = parts.Count;
            Query(8, 0, 0);
            leading.Add(new { month = $"{y}-{m}", firstCell = parts.Count > before ? parts[^1] : null });
            if (parts.Count > before) parts.RemoveAt(parts.Count - 1);
        }
        fixed (ushort* back = Date(2026, 12, 5)) SendMessageW(hwnd, MCM_SETCURSEL, IntPtr.Zero, (IntPtr)back);
        // The footer for other today dates (its width follows the today text).
        var footers = new List<object>();
        foreach (var (y, m, d) in new[] { (2026, 1, 1), (2026, 12, 25), (2027, 11, 30), (2026, 12, 5) })
        {
            fixed (ushort* other = Date(y, m, d)) SendMessageW(hwnd, MCM_SETTODAY, IntPtr.Zero, (IntPtr)other);
            int* minimumNow = stackalloc int[4];
            SendMessageW(hwnd, MCM_GETMINREQRECT, IntPtr.Zero, (IntPtr)minimumNow);
            int before = parts.Count;
            Query(3, 0, 0);
            footers.Add(new { today = $"{y}-{m}-{d}", minReqRect = new[] { minimumNow[0], minimumNow[1], minimumNow[2], minimumNow[3] }, footer = parts.Count > before ? parts[^1] : null });
            if (parts.Count > before) parts.RemoveAt(parts.Count - 1);
        }
        int* client = stackalloc int[4];
        GetClientRect(hwnd, client);
        var record = new { face, height, metrics = Metrics(font), footers, leading, larger, minReqRect = minimum, client = new[] { client[2], client[3] }, parts, pixels };
        DestroyWindow(hwnd);
        return record;
    }

    static object RecordPicker(IntPtr parent, IntPtr font, string face, int height, int exStyle = 0)
    {
        IntPtr hwnd = CreateWindowExW(exStyle, "SysDateTimePick32", "", WS_CHILD | WS_VISIBLE | WS_TABSTOP | DTS_LONGDATEFORMAT, 0, 0, 200, 23, parent, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
        if (hwnd == IntPtr.Zero) throw new Exception("SysDateTimePick32 " + Marshal.GetLastWin32Error());
        SendMessageW(hwnd, WM_SETFONT, font, (IntPtr)1);
        fixed (ushort* date = Date(2026, 12, 5)) SendMessageW(hwnd, DTM_SETSYSTEMTIME, IntPtr.Zero, (IntPtr)date); // GDT_VALID
        // DATETIMEPICKERINFO (x64): cbSize, rcCheck, stateCheck, rcButton, stateButton, (pad), hwndEdit, hwndUD, hwndDropDown.
        byte* info = stackalloc byte[72];
        new Span<byte>(info, 72).Clear();
        *(int*)info = 72;
        SendMessageW(hwnd, DTM_GETDATETIMEPICKERINFO, IntPtr.Zero, (IntPtr)info);
        int* check = (int*)(info + 4), button = (int*)(info + 24);
        int* size = stackalloc int[2];
        SendMessageW(hwnd, DTM_GETIDEALSIZE, IntPtr.Zero, (IntPtr)size);
        int* client = stackalloc int[4], window = stackalloc int[4];
        GetClientRect(hwnd, client); GetWindowRect(hwnd, window);
        var record = new { face, height, exStyle, metrics = Metrics(font), widths = Widths(font), window = new[] { window[2] - window[0], window[3] - window[1] }, client = new[] { client[2], client[3] },
            checkRect = new[] { check[0], check[1], check[2], check[3] }, buttonRect = new[] { button[0], button[1], button[2], button[3] },
            buttonState = *(int*)(info + 40), idealSize = new[] { size[0], size[1] }, pixels = Print(hwnd, window[2] - window[0], window[3] - window[1], true) };
        DestroyWindow(hwnd);
        return record;
    }

    static object Print(IntPtr hwnd, int width, int height, bool nonClient = false, int message = WM_PRINTCLIENT)
    {
        IntPtr dc = CreateCompatibleDC(IntPtr.Zero);
        int* bmi = stackalloc int[10];
        bmi[0] = 40; bmi[1] = width; bmi[2] = -height; bmi[3] = 1 | (32 << 16);
        IntPtr bitmap = CreateDIBSection(dc, bmi, 0, out IntPtr bits, IntPtr.Zero, 0);
        IntPtr old = SelectObject(dc, bitmap);
        new Span<uint>((void*)bits, width * height).Fill(0xff00ff00); // a green that no control draws, to see untouched pixels
        SendMessageW(hwnd, message, dc, (IntPtr)(PRF_CLIENT | PRF_ERASEBKGND | PRF_CHILDREN | (nonClient ? PRF_NONCLIENT : 0)));
        byte[] raw = new Span<byte>((void*)bits, width * height * 4).ToArray();
        SelectObject(dc, old); DeleteObject(bitmap); DeleteDC(dc);
        using var stream = new MemoryStream();
        using (var deflate = new DeflateStream(stream, CompressionLevel.Optimal, true)) deflate.Write(raw);
        return new { width, height, deflatedBase64 = Convert.ToBase64String(stream.ToArray()) };
    }
}
