// Records how DrawTextExW ends word-broken text (DT_WORDBREAK) with DT_END_ELLIPSIS when the text does not fit its
// rectangle, with and without DT_EDITCONTROL, in Segoe UI 9 pt at 96 DPI, into a 32-bpp memory bitmap (no window).
//
// For each case it hashes the pixels Windows draws, and the pixels of each hypothesis drawn line by line with
// DT_SINGLELINE (Windows' own glyphs, so only the layout differs):
//   lines     the word-broken lines without the ellipsis, against Windows drawing the case without DT_END_ELLIPSIS
//             (checks the line breaker this model uses);
//   wine      Wine's rule: the last line drawn (DT_EDITCONTROL: the last line whose successor would not fit; otherwise the
//             line that reaches the bottom) keeps its own word-broken text and, when text remains, ends in "...", with
//             characters dropped from its end (trailing spaces included) until it fits; none may remain;
//   trimmed   as wine, with the line's trailing spaces dropped before the ellipsis;
//   oneChar   as wine, keeping at least one character;
//   rest...   the last line shows the rest of the paragraph, or of the whole text ("restAll"; "restKeep" keeps the line
//             breaks as characters), end-ellipsized as one line.
// Recorded on Windows 11 (10.0.26300), 180 cases: "restKeep" matches every case; the drawn length (uiLengthDrawn) is the
// length of the text DT_MODIFYSTRING leaves (the text before the last line, then that line's shown text with "...").
// The line breaks keep their GDI advances (Segoe UI 9 pt: CR 1 pixel, LF 0) and draw nothing.
//
// Usage: dotnet run -- <output.json> [bitmap folder]   the cases above
//        dotnet run -- breaks <output.json>             CR and LF advances (and whether they draw) for every font record of
//                                                        tools/GdiFontMetrics (gdi-font-metrics.json), into gdi-line-breaks.json
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;

static unsafe class Program
{
    [DllImport("gdi32")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32")] static extern IntPtr CreateDIBSection(IntPtr dc, BitmapInfo* info, uint usage, void** bits, IntPtr section, uint offset);
    [DllImport("gdi32")] static extern IntPtr SelectObject(IntPtr dc, IntPtr obj);
    [DllImport("gdi32")] static extern bool DeleteObject(IntPtr obj);
    [DllImport("gdi32")] static extern bool DeleteDC(IntPtr dc);
    [DllImport("gdi32", CharSet = CharSet.Unicode)] static extern IntPtr CreateFontW(int h, int w, int esc, int orient, int weight, uint italic, uint underline, uint strike, uint charset, uint outPrecision, uint clipPrecision, uint quality, uint pitch, string face);
    [DllImport("gdi32")] static extern int SetBkMode(IntPtr dc, int mode);
    [DllImport("gdi32")] static extern uint SetTextColor(IntPtr dc, uint color);
    [DllImport("gdi32")] static extern bool GetTextMetricsW(IntPtr dc, TextMetric* metric);
    [DllImport("gdi32", CharSet = CharSet.Unicode)] static extern bool GetTextExtentPoint32W(IntPtr dc, string text, int count, out Size size);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern int DrawTextExW(IntPtr dc, char* text, int count, Rect* rect, uint format, DrawTextParams* parameters);

    [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct Size { public int Cx, Cy; }
    [StructLayout(LayoutKind.Sequential)] struct DrawTextParams { public uint Size; public int TabLength, LeftMargin, RightMargin; public uint LengthDrawn; }
    [StructLayout(LayoutKind.Sequential)] struct BitmapInfo { public uint Size; public int Width, Height; public ushort Planes, BitCount; public uint Compression, SizeImage; public int XPels, YPels; public uint ClrUsed, ClrImportant; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct TextMetric
    {
        public int Height, Ascent, Descent, InternalLeading, ExternalLeading, AveCharWidth, MaxCharWidth, Weight, Overhang, DigitizedAspectX, DigitizedAspectY;
        public char FirstChar, LastChar, DefaultChar, BreakChar;
        public byte Italic, Underlined, StruckOut, PitchAndFamily, FontCharSet;
    }

    const uint DT_WORDBREAK = 0x10, DT_SINGLELINE = 0x20, DT_NOCLIP = 0x100, DT_NOPREFIX = 0x800, DT_EDITCONTROL = 0x2000, DT_END_ELLIPSIS = 0x8000;
    const int CanvasWidth = 220, CanvasHeight = 90, Left = 4, Top = 4;

    static IntPtr dc;
    static uint* pixels;

    static void Clear() { for (int i = 0; i < CanvasWidth * CanvasHeight; i++) pixels[i] = 0xffffffff; }
    static string Hash()
    {
        ulong h = 1469598103934665603;
        for (int i = 0; i < CanvasWidth * CanvasHeight; i++) { h ^= pixels[i]; h *= 1099511628211; }
        return h.ToString("x16");
    }
    static string BlankHash() { Clear(); return Hash(); }
    static int Width(string s) { if (s.Length == 0) return 0; GetTextExtentPoint32W(dc, s, s.Length, out Size size); return size.Cx; }

    static (int value, uint drawn) Draw(string text, int width, int height, uint flags)
    {
        Rect rect = new() { Left = Left, Top = Top, Right = Left + width, Bottom = Top + height };
        DrawTextParams parameters = new() { Size = (uint)sizeof(DrawTextParams) };
        fixed (char* chars = text) { int value = DrawTextExW(dc, chars, text.Length, &rect, flags, &parameters); return (value, parameters.LengthDrawn); }
    }
    // The text DT_MODIFYSTRING leaves in the buffer (room for the ellipsis), up to its terminator.
    static string Modified(string text, int width, int height, uint flags)
    {
        char[] buffer = new char[text.Length + 8];
        text.CopyTo(0, buffer, 0, text.Length);
        Rect rect = new() { Left = Left, Top = Top, Right = Left + width, Bottom = Top + height };
        fixed (char* chars = buffer) DrawTextExW(dc, chars, text.Length, &rect, flags | 0x10000, null); // DT_MODIFYSTRING
        int end = Array.IndexOf(buffer, '\0');
        return new string(buffer, 0, end < 0 ? buffer.Length : end);
    }
    // The canvas as a 24-bit BMP, for looking at a case.
    static void SaveBitmap(string path)
    {
        int rowBytes = (CanvasWidth * 3 + 3) & ~3;
        using var file = new BinaryWriter(File.Create(path));
        file.Write((ushort)0x4d42); file.Write(54 + rowBytes * CanvasHeight); file.Write(0); file.Write(54);
        file.Write(40); file.Write(CanvasWidth); file.Write(CanvasHeight); file.Write((ushort)1); file.Write((ushort)24);
        file.Write(0); file.Write(rowBytes * CanvasHeight); file.Write(2835); file.Write(2835); file.Write(0); file.Write(0);
        for (int y = CanvasHeight - 1; y >= 0; y--)
        {
            for (int x = 0; x < CanvasWidth; x++) { uint p = pixels[y * CanvasWidth + x]; file.Write((byte)p); file.Write((byte)(p >> 8)); file.Write((byte)(p >> 16)); }
            for (int pad = CanvasWidth * 3; pad < rowBytes; pad++) file.Write((byte)0);
        }
    }
    // One line at y, clipped to the case's rectangle as DrawText clips its own lines.
    static void DrawLine(string line, int y, int width, int height)
    {
        Rect rect = new() { Left = Left, Top = y, Right = Left + width, Bottom = Top + height };
        fixed (char* chars = line) DrawTextExW(dc, chars, line.Length, &rect, DT_SINGLELINE | DT_NOPREFIX, null);
    }

    // The word-broken lines of one paragraph: a line ends after the last space that fits (the spaces that still fit
    // stay on it); a word longer than the line overflows it, or with DT_EDITCONTROL breaks after its last fitting
    // character (at least one).
    static List<string> Break(string paragraph, int width, bool edit)
    {
        var lines = new List<string>();
        int at = 0;
        do
        {
            string rest = paragraph.Substring(at);
            if (Width(rest) <= width) { lines.Add(rest); break; }
            int fit = 0;
            while (fit < rest.Length && Width(rest.Substring(0, fit + 1)) <= width) fit++;
            int space = -1;
            for (int i = Math.Min(fit, rest.Length - 1); i >= 0; i--) if (rest[i] == ' ') { space = i; break; }
            int lineEnd, next;
            if (space >= 0)
            {
                next = space; while (next < rest.Length && rest[next] == ' ') next++;
                lineEnd = Math.Min(fit, next);
            }
            else if (edit) { lineEnd = Math.Max(1, fit); next = lineEnd; }
            else
            {
                lineEnd = rest.IndexOf(' '); if (lineEnd < 0) lineEnd = rest.Length;
                next = lineEnd; while (next < rest.Length && rest[next] == ' ') next++;
            }
            lines.Add(rest.Substring(0, lineEnd));
            at += next;
        } while (at < paragraph.Length);
        return lines;
    }

    // The text from line i's start to the end, line breaks dropped ("restAll": what DT_EDITCONTROL shows was seen joined).
    static string RestOfText(string text, List<(string line, bool paragraphEnd, string rest)> all, int i, bool keepBreaks = false)
    {
        var after = new StringBuilder(all[i].rest);
        int paragraphsBefore = 0;
        for (int k = 0; k <= i; k++) if (k < i && all[k].paragraphEnd) paragraphsBefore++;
        string[] paragraphs = text.Split("\r\n");
        for (int p = paragraphsBefore + 1; p < paragraphs.Length; p++) { if (keepBreaks) after.Append("\r\n"); after.Append(paragraphs[p]); }
        return after.ToString();
    }

    static string Ellipsify(string line, int width, string variant)
    {
        if (variant == "trimmed") line = line.TrimEnd(' ');
        int min = variant == "oneChar" ? 1 : 0;
        int keep = line.Length;
        if (variant == "cutTrim")
        {
            // Characters dropped from the end until the text and "..." fit, then the spaces it ends with.
            while (keep > 0 && Width(line.Substring(0, keep).TrimEnd(' ') + "...") > width) keep--;
            return line.Substring(0, keep).TrimEnd(' ') + "...";
        }
        while (keep > min && Width(line.Substring(0, keep) + "...") > width) keep--;
        return line.Substring(0, keep) + "...";
    }

    // tools/GdiFontMetrics' records: the same faces, styles and em heights, created the same way (DEFAULT_CHARSET).
    static void RecordBreaks(string output)
    {
        int[] heights = Enumerable.Range(8, 17).Select(h => -h).Append(-32).ToArray();
        var styles = new (string Face, int Weight, int Italic)[]
        {
            ("Segoe UI", 400, 0), ("Segoe UI", 700, 0), ("Segoe UI", 400, 1), ("Segoe UI", 700, 1),
            ("Microsoft Sans Serif", 400, 0), ("Microsoft Sans Serif", 700, 0), ("Tahoma", 400, 0), ("Tahoma", 700, 0)
        };
        var fonts = new List<object>();
        foreach (var (face, weight, italic) in styles)
            foreach (int height in heights)
            {
                IntPtr font = CreateFontW(height, 0, 0, 0, weight, (uint)italic, 0, 0, 1, 0, 0, 0, 0, face);
                IntPtr previous = SelectObject(dc, font);
                Clear(); string blank = Hash();
                Clear(); DrawLine("\r", Top, 100, 60); bool crInk = Hash() != blank;
                Clear(); DrawLine("\n", Top, 100, 60); bool lfInk = Hash() != blank;
                fonts.Add(new { face, height, weight, italic = italic != 0, cr = Width("\r"), lf = Width("\n"), crlf = Width("\r\n"), crInk, lfInk });
                SelectObject(dc, previous);
                DeleteObject(font);
            }
        var result = new { source = "src/mono/sample/wasm/winforms-probe/tools/DrawTextEllipsisRecorder (breaks)", windows = Environment.OSVersion.Version.ToString(), fonts };
        File.WriteAllText(output, JsonSerializer.Serialize(result, new JsonSerializerOptions { WriteIndented = true }));
        Console.WriteLine("recorded " + fonts.Count + " fonts");
    }

    static void Main(string[] args)
    {
        dc = CreateCompatibleDC(IntPtr.Zero);
        BitmapInfo info = new() { Size = (uint)sizeof(BitmapInfo), Width = CanvasWidth, Height = -CanvasHeight, Planes = 1, BitCount = 32 };
        void* bits;
        IntPtr bitmap = CreateDIBSection(dc, &info, 0, &bits, IntPtr.Zero, 0);
        pixels = (uint*)bits;
        SelectObject(dc, bitmap);
        IntPtr font = CreateFontW(-12, 0, 0, 0, 400, 0, 0, 0, 1, 0, 0, 0, 0, "Segoe UI");
        SelectObject(dc, font);
        SetBkMode(dc, 1);
        SetTextColor(dc, 0);
        TextMetric metric;
        GetTextMetricsW(dc, &metric);
        int lineHeight = metric.Height;
        if (args.Length > 1 && args[0] == "breaks") { RecordBreaks(args[1]); return; }

        string[] texts = {
            "The quick brown fox jumps over the lazy dog and keeps on running",
            "Supercalifragilisticexpialidocious is long",
            "a b c d e f g h i j k l m n o p q r s t",
            "Line one\r\nLine two is longer than the others here",
            "The text associated with the control.",
            "Gets or sets the text associated with this control so that it wraps",
        };
        int[] widths = { 60, 100, 150 };
        double[] heights = { 1, 1.5, 2, 2.5, 3 };
        var cases = new List<object>();
        int linesOk = 0, linesAll = 0;
        // Variants ending in "NoBreak" add no ellipsis to a last line that ends its paragraph (a line break follows).
        // "rest" and "restOne" end-ellipsize the rest of the paragraph from the last line's start (none or at least one
        // character kept) instead of that line's own text.
        var matches = new Dictionary<string, int> { ["wine"] = 0, ["trimmed"] = 0, ["oneChar"] = 0, ["rest"] = 0, ["restOne"] = 0,
            ["wineNoBreak"] = 0, ["restNoBreak"] = 0, ["restOneNoBreak"] = 0, ["restAll"] = 0, ["restAllOne"] = 0, ["restAllCutTrim"] = 0, ["restCutTrim"] = 0, ["restKeep"] = 0, ["restKeepOne"] = 0 };
        foreach (bool edit in new[] { false, true })
            foreach (string text in texts)
                foreach (int width in widths)
                    foreach (double rows in heights)
                    {
                        int height = (int)Math.Round(rows * lineHeight);
                        uint plain = DT_WORDBREAK | DT_NOPREFIX | (edit ? DT_EDITCONTROL : 0);
                        // The layout: paragraphs, then word-broken lines, then the lines drawn.
                        var all = new List<(string line, bool paragraphEnd, string rest)>();
                        string[] paragraphs = text.Split("\r\n");
                        for (int p = 0; p < paragraphs.Length; p++)
                        {
                            var broken = Break(paragraphs[p], width, edit);
                            int start = 0;
                            for (int i = 0; i < broken.Count; i++)
                            {
                                // The rest of the paragraph from this line's start (the spaces between lines skipped).
                                while (i > 0 && start < paragraphs[p].Length && paragraphs[p][start] == ' ' &&
                                       !paragraphs[p].Substring(start).StartsWith(broken[i])) start++;
                                all.Add((broken[i], i == broken.Count - 1, paragraphs[p].Substring(start)));
                                start += broken[i].Length;
                            }
                        }
                        int shown = 0;
                        for (int y = Top; shown < all.Count; )
                        {
                            bool last = y + (edit ? 2 * lineHeight - 1 : lineHeight) > Top + height;
                            shown++;
                            y += lineHeight;
                            if (last) break;
                        }
                        bool remains = shown < all.Count;

                        Clear(); var actualPlain = Draw(text, width, height, plain); string plainHash = Hash();
                        Clear(); for (int i = 0; i < shown; i++) DrawLine(all[i].line, Top + i * lineHeight, width, height); string linesHash = Hash();
                        Clear(); var actual = Draw(text, width, height, plain | DT_END_ELLIPSIS); string actualHash = Hash();
                        string modified = Modified(text, width, height, plain | DT_END_ELLIPSIS);
                        if (args.Length > 1) SaveBitmap(Path.Combine(args[1], (edit ? "e" : "p") + "-" + Array.IndexOf(texts, text) + "-" + width + "-" + height + ".bmp"));
                        var hypotheses = new Dictionary<string, string>();
                        foreach (string variant in matches.Keys)
                        {
                            Clear();
                            for (int i = 0; i < shown; i++)
                            {
                                string line = all[i].line;
                                bool lastShown = i == shown - 1;
                                bool overflowsAtEnd = Width(line) > width && all[i].paragraphEnd;
                                bool noBreak = variant.EndsWith("NoBreak");
                                string kind = noBreak ? variant.Substring(0, variant.Length - "NoBreak".Length) : variant;
                                bool tail = lastShown && remains && !(noBreak && all[i].paragraphEnd);
                                if (tail || overflowsAtEnd)
                                    line = kind == "restKeep" ? Ellipsify(RestOfText(text, all, i, true), width, "wine")
                                        : kind == "restKeepOne" ? Ellipsify(RestOfText(text, all, i, true), width, "oneChar")
                                        : kind == "restAllCutTrim" ? Ellipsify(RestOfText(text, all, i), width, "cutTrim")
                                        : kind == "restCutTrim" ? Ellipsify(all[i].rest, width, "cutTrim")
                                        : kind == "restAll" ? Ellipsify(RestOfText(text, all, i), width, "wine")
                                        : kind == "restAllOne" ? Ellipsify(RestOfText(text, all, i), width, "oneChar")
                                        : kind == "rest" ? Ellipsify(all[i].rest, width, "wine")
                                        : kind == "restOne" ? Ellipsify(all[i].rest, width, "oneChar")
                                        : Ellipsify(line, width, kind);
                                DrawLine(line, Top + i * lineHeight, width, height);
                            }
                            hypotheses[variant] = Hash();
                        }
                        linesAll++;
                        bool linesMatch = linesHash == plainHash;
                        if (linesMatch) { linesOk++; foreach (var v in hypotheses) if (v.Value == actualHash) matches[v.Key]++; }
                        cases.Add(new
                        {
                            edit, text, width, height, shown, remains, linesMatch,
                            value = actual.value, lengthDrawn = actual.drawn, modified, restAllLine = shown > 0 && remains ? Ellipsify(RestOfText(text, all, shown - 1), width, "wine") : null, restAllRaw = shown > 0 ? RestOfText(text, all, shown - 1) : null, widthLineOne = Width("Line one"), widthLineOneLineTwo = Width("Line oneLine two..."), plainValue = actualPlain.value, plainLengthDrawn = actualPlain.drawn,
                            matches = hypotheses.Where(v => v.Value == actualHash).Select(v => v.Key).ToArray(),
                            lines = all.Take(shown).Select(l => l.line).ToArray(),
                        });
                    }
        // CR and LF as characters: their advances, and whether drawing them alone marks any pixel.
        Clear(); DrawLine("\r\n", Top, 100, lineHeight); bool breaksInk = Hash() != BlankHash();
        var output = new { font = "Segoe UI -12", lineHeight, crWidth = Width("\r"), lfWidth = Width("\n"), crlfWidth = Width("\r\n"), breaksInk, linesChecked = linesAll, linesMatching = linesOk, hypothesisMatches = matches, cases };
        File.WriteAllText(args.Length > 0 ? args[0] : "drawtext-ellipsis.json", JsonSerializer.Serialize(output, new JsonSerializerOptions { WriteIndented = true }));
        Console.WriteLine($"line breaker matches {linesOk}/{linesAll}; among those: " + string.Join(", ", matches.Select(m => m.Key + " " + m.Value)));
        DeleteObject(font); DeleteObject(bitmap); DeleteDC(dc);
    }
}
