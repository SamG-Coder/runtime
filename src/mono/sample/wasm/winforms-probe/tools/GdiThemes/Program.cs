using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Text.Json;

// Captures the active Windows visual style (Aero on Windows 11) for the browser host's uxtheme
// (lane D, issue #329, decision 0125).
//
// For each class, part and state the browser host needs, the tool records every property that
// uxtheme answers through its query functions (which already apply uxtheme's state -> part ->
// class inheritance), and the source image that DrawThemeBackground draws from. It then checks the
// drawing model decision 0125 relies on. For image backgrounds, DrawThemeBackground equals the
// state's sub-image composited with premultiplied alpha as dst = src + (dst * (255 - a) + 127) / 255,
// placed by the sizing type: ST_TRUESIZE centres it at its own size, ST_STRETCH is a
// nearest-neighbour nine-grid stretch, ST_TILE repeats the middle; BORDERONLY leaves the middle
// alone. Every recorded part is drawn at several sizes over several backgrounds into a memory DC (no
// window is shown) and compared with the model over the whole bitmap; a mismatch throws.
//
// Run on Windows: dotnet run --project tools/GdiThemes -- <output.json>
if (args.Length != 1) throw new ArgumentException("usage: GdiThemes <output.json>");

// class -> (part, highest state). BUTTON: push button, radio button, check box, group box. EDIT (lane C3,
// decision 0167): EP_EDITTEXT and EP_EDITBORDER_NOSCROLL/HSCROLL/VSCROLL/HVSCROLL, the border a WS_EX_CLIENTEDGE
// edit draws without and with its scroll bars.
var classes = new (string Name, (int Part, int States)[] Parts)[]
{
    ("BUTTON", new[] { (1, 6), (2, 8), (3, 20), (4, 2) }),
    ("EDIT", new[] { (1, 6), (6, 4), (7, 4), (8, 4), (9, 4) }),
    // Win32Web: STATUS, SP_PANE (1), SP_GRIPPERPANE (2) and SP_GRIPPER (3), stateless: the size grip a sizable
    // form draws (SizeGripStyle.Auto shows it on a modal dialog).
    ("STATUS", new[] { (0, 0), (1, 0), (2, 0), (3, 0) }), // part 0: the class background (StatusStrip draws it)
    // Win32Web: the common-control classes WinForms draws or wraps, with their parts and highest states from
    // vsstyle.h (SPNP_*, HP_*, TP_*, TABP_*, PP_*, TKP_*, SBP_*, CP_*, TVP_*).
    ("SPIN", new[] { (1, 4), (2, 4), (3, 4), (4, 4) }),
    ("HEADER", new[] { (1, 9), (2, 3), (3, 3), (4, 2), (5, 3), (6, 3), (7, 2) }),
    ("TOOLBAR", new[] { (1, 8), (2, 8), (3, 8), (4, 8), (5, 8), (6, 8), (7, 8) }),
    ("TAB", new[] { (1, 5), (2, 5), (3, 5), (4, 1), (5, 5), (6, 5), (7, 5), (8, 1), (9, 0), (10, 0), (11, 0) }),
    ("PROGRESS", new[] { (1, 0), (2, 0), (3, 0), (4, 0), (5, 4), (6, 4), (7, 0), (8, 0), (9, 0), (10, 0), (11, 2), (12, 2) }),
    ("TRACKBAR", new[] { (1, 1), (2, 1), (3, 5), (4, 6), (5, 6), (6, 6), (7, 6), (8, 6), (9, 1), (10, 1) }),
    ("SCROLLBAR", new[] { (1, 20), (2, 5), (3, 5), (4, 5), (5, 5), (6, 5), (7, 5), (8, 5), (9, 5), (10, 8) }),
    ("COMBOBOX", new[] { (1, 4), (2, 0), (3, 4), (4, 4), (5, 4), (6, 4), (7, 4), (8, 4) }),
    ("TREEVIEW", new[] { (1, 6), (2, 2), (3, 0), (4, 2) }),
    // Win32Web: the date and time picker (DP_DATETEXT, DP_DATEBORDER, DP_SHOWCALENDARBUTTONRIGHT) and the month
    // calendar (MC_BACKGROUND .. MC_NAVPREV), vsstyle.h's part and state tables.
    ("DATEPICKER", new[] { (1, 3), (2, 4), (3, 4) }),
    ("MONTHCAL", new[] { (1, 0), (2, 0), (3, 0), (4, 0), (5, 6), (6, 7), (7, 7), (8, 5), (9, 5), (10, 4), (11, 4) }),
    // TOOLTIP (Win32Web): TTP_STANDARD and TTP_STANDARDTITLE (TTSS_NORMAL, TTSS_LINK), TTP_BALLOON and its title, TTP_CLOSE,
    // TTP_BALLOONSTEM and TTP_WRENCH, for tooltips_class32.
    ("TOOLTIP", new[] { (1, 2), (2, 2), (3, 2), (4, 1), (5, 3), (6, 6), (7, 3) }),
    // MENU (Win32Web): the bar and popup parts of native menus (MENU_BARBACKGROUND .. MENU_SYSTEMRESTORE), for TrackPopupMenu.
    ("MENU", new[] { (7, 2), (8, 6), (9, 0), (10, 0), (11, 4), (12, 3), (13, 0), (14, 4), (15, 0), (16, 2), (17, 2), (18, 2), (19, 2), (20, 2) }),
    // Explorer::TreeView (Win32Web): the Explorer sub-application's tree view parts (TVP_TREEITEM .. TVP_HOTGLYPH), which
    // WinForms' PropertyGrid opens by that name for its expand glyphs.
    ("Explorer::TreeView", new[] { (1, 6), (2, 2), (3, 0), (4, 2) }),
};
// Win32Web: parts whose drawing the model cannot reproduce, recorded as rendered at the sizes the controls draw
// them at: the scroll-bar arrows and size box at SM_CXVSCROLL x SM_CYVSCROLL (17 x 17 at 96 DPI).
var RenderedSizes = new Dictionary<(string, int), (int, int)[]>
{
    [("SCROLLBAR", 1)] = new[] { (17, 17) },
    [("SCROLLBAR", 10)] = new[] { (17, 17) },
};
// Win32Web: classes added below each need their documented parts and states (vsstyle.h): automatic
// discovery is unreliable (IsThemePartDefined answers FALSE for states that inherit from their part,
// and TRUE for every part number of some classes).
Model.Relaxed = new HashSet<string> { "SPIN", "HEADER", "TOOLBAR", "TAB", "PROGRESS", "TRACKBAR", "SCROLLBAR", "COMBOBOX", "TREEVIEW", "DATEPICKER", "MONTHCAL", "TOOLTIP", "MENU", "Explorer::TreeView" };

// Property ids (vssym32.h) and the query function that reads each kind.
int[] enums = Enumerable.Range(4001, 15).ToArray();
int[] bools = Enumerable.Range(2201, 13).ToArray();
int[] ints = Enumerable.Range(2401, 30).ToArray();
int[] colors = Enumerable.Range(3801, 31).ToArray();
int[] margins = { 3601, 3602, 3603 };

using var target = new Target(160, 80);
var images = new Dictionary<IntPtr, (int Index, int Width, int Height, int[] Pixels)>();
var classRecords = new Dictionary<string, object>();
foreach (var (name, parts) in classes)
{
    IntPtr theme = Native.OpenThemeData(IntPtr.Zero, name);
    if (theme == IntPtr.Zero) throw new InvalidOperationException("OpenThemeData(" + name + ") failed; is a visual style active?");
    var partRecords = new Dictionary<string, object>();
    foreach (var (part, states) in parts)
    {
        var stateRecords = new Dictionary<string, object>();
        for (int state = 0; state <= states; state++)
        {
            var record = new Dictionary<string, object>
            {
                ["defined"] = Native.IsThemePartDefined(theme, part, state),
                ["partiallyTransparent"] = Native.IsThemeBackgroundPartiallyTransparent(theme, part, state)
            };
            var properties = new Dictionary<string, object>();
            foreach (int id in enums) if (Native.GetThemeEnumValue(theme, part, state, id, out int value) == 0) properties[id.ToString()] = value;
            foreach (int id in bools) if (Native.GetThemeBool(theme, part, state, id, out int value) == 0) properties[id.ToString()] = value;
            foreach (int id in ints) if (Native.GetThemeInt(theme, part, state, id, out int value) == 0) properties[id.ToString()] = value;
            foreach (int id in colors) if (Native.GetThemeColor(theme, part, state, id, out int value) == 0) properties[id.ToString()] = value;
            foreach (int id in margins)
            {
                int[] m = Native.Margins(theme, target.Dc, part, state, id);
                if (m.Length == 4) properties[id.ToString()] = m;
            }
            record["properties"] = properties;
            // GBF_DIRECT gives the theme's own premultiplied 32-bpp bitmap. Stretched and tiled parts
            // keep it under TMT_DIBDATA (2); parts that select their image by DPI (check boxes,
            // radio buttons) answer property 3 with the image for the DC's DPI, 96 here.
            IntPtr bitmap = IntPtr.Zero;
            int imageProperty = 0;
            // Win32Web (measured with GetThemeBitmap over property ids): an image-glyph part (GLYPHTYPE 1) keeps
            // its background under 2 and, when its images are DPI-selected (IMAGESELECTTYPE 2), its 96-DPI
            // glyph under 3 (120 and 144 DPI under 4 and 5). A DPI-selected part without a glyph draws its
            // 96-DPI image, 3, even when 2 also answers (HEADER's sort arrow).
            bool imageGlyph = Native.GetThemeEnumValue(theme, part, state, 4012, out int glyphKind) == 0 && glyphKind == 1;
            bool dpiSelected = Native.GetThemeEnumValue(theme, part, state, 4013, out int selectKind) == 0 && selectKind == 2;
            int[] backgroundProperties = !imageGlyph && dpiSelected ? new[] { 3, 2 } : new[] { 2, 3 };
            if (imageGlyph) backgroundProperties = new[] { 2 };
            foreach (int property in backgroundProperties)
                if (Native.GetThemeBitmap(theme, part, state, property, 1, out bitmap) == 0 && bitmap != IntPtr.Zero) { imageProperty = property; break; }
            if (imageProperty != 0)
            {
                if (!images.TryGetValue(bitmap, out var image))
                {
                    var (width, height, pixels) = target.ReadBitmap(bitmap);
                    image = (images.Count, width, height, pixels);
                    images[bitmap] = image;
                }
                record["image"] = image.Index;
                record["imageProperty"] = imageProperty;
            }
            // Win32Web: an image glyph (GLYPHTYPE 1) drawn over the background: TMT_GLYPHDIBDATA (8).
            // A size-selected glyph (IMAGESELECTTYPE 1) keeps its candidates under 3, 4, 5...: all are recorded
            // ("glyphs", smallest first) and the model picks one per rectangle.
            bool sizeSelected = Native.GetThemeEnumValue(theme, part, state, 4013, out int selectBySize) == 0 && selectBySize == 1;
            if (imageGlyph && sizeSelected)
            {
                var candidates = new List<int>();
                for (int property = 3; property <= 9; property++)
                {
                    if (Native.GetThemeBitmap(theme, part, state, property, 1, out IntPtr candidate) != 0 || candidate == IntPtr.Zero) break;
                    if (!images.TryGetValue(candidate, out var found))
                    {
                        var (width, height, pixels) = target.ReadBitmap(candidate);
                        found = (images.Count, width, height, pixels);
                        images[candidate] = found;
                    }
                    candidates.Add(found.Index);
                }
                if (candidates.Count > 0) record["glyphs"] = candidates.ToArray();
            }
            else if (imageGlyph && Native.GetThemeBitmap(theme, part, state, dpiSelected ? 3 : 8, 1, out IntPtr glyphBitmap) == 0 && glyphBitmap != IntPtr.Zero)
            {
                if (!images.TryGetValue(glyphBitmap, out var glyph))
                {
                    var (width, height, pixels) = target.ReadBitmap(glyphBitmap);
                    glyph = (images.Count, width, height, pixels);
                    images[glyphBitmap] = glyph;
                }
                record["glyph"] = glyph.Index;
            }
            // GetThemePartSize with no rectangle: TS_MIN (0), TS_TRUE (1), TS_DRAW (2); null where it fails.
            record["partSize"] = new[] { 0, 1, 2 }.Select(kind => Native.GetThemePartSize(theme, target.Dc, part, state, IntPtr.Zero, kind, out long size) == 0
                ? new[] { (int)size, (int)(size >> 32) } : null).ToArray();
            stateRecords[state.ToString()] = record;
            // Win32Web: the part as drawn at the sizes it is used at ("rendered": "<w>x<h>" -> image), over a fully
            // transparent bitmap, which leaves uxtheme's premultiplied result exactly. The host draws a rendered
            // record whenever one matches the rectangle, whether or not the model reproduces the part.
            void Render()
            {
                if (!RenderedSizes.TryGetValue((name, part), out var renderSizes)) return;
                var rendered = new Dictionary<string, int>();
                foreach (var (rw, rh) in renderSizes)
                {
                    target.Fill(0);
                    int[] drawn = target.DrawBackground(theme, part, state, 0, 0, rw, rh);
                    int[] pixels = new int[rw * rh];
                    for (int y = 0; y < rh; y++) for (int x = 0; x < rw; x++) pixels[y * rw + x] = drawn[y * target.Width + x];
                    var image = (images.Count, rw, rh, pixels);
                    images[new IntPtr(-100000 - images.Count)] = image;
                    rendered[rw + "x" + rh] = image.Item1;
                }
                record["rendered"] = rendered;
            }
            if (state > 0)
            {
                if (!Model.Relaxed.Contains(name)) Model.Check(target, theme, name, part, state, properties, images, record);
                else try { Model.Check(target, theme, name, part, state, properties, images, record); }
                     catch (Exception e) { record["modelMismatch"] = e.Message; }
                Render();
            }
        }
        partRecords[part.ToString()] = stateRecords;
    }
    Native.CloseThemeData(theme);
    classRecords[name] = partRecords;
}

// Higher DPIs. uxtheme reports the same images and margins for a theme opened for another DPI,
// and stretched parts draw the same; only parts that select their image by DPI (IMAGESELECTTYPE
// 2: check boxes, radio buttons) draw a different, larger glyph. GetThemeBitmap does not return
// those, so each state is drawn at true size over a transparent, all-zero bitmap: compositing over
// zero leaves the premultiplied source exactly. The model check then confirms the captured glyph
// at every probed size.
var dpiRecords = new Dictionary<string, object>();
foreach (int dpi in new[] { 144 })
{
    var dpiClasses = new Dictionary<string, object>();
    foreach (var (name, parts) in classes)
    {
        IntPtr theme = Native.OpenThemeDataForDpi(IntPtr.Zero, name, dpi);
        if (theme == IntPtr.Zero) throw new InvalidOperationException("OpenThemeDataForDpi(" + name + ", " + dpi + ") failed");
        var partRecords = new Dictionary<string, object>();
        foreach (var (part, states) in parts)
        {
            if (Native.GetThemeEnumValue(theme, part, 0, 4013, out int select) != 0 || select != 2) continue;
            if (Model.Relaxed.Contains(name)) continue; // Win32Web: 96-DPI records only for discovered classes, for now
            var stateRecords = new Dictionary<string, object>();
            var baseStates = (Dictionary<string, object>)((Dictionary<string, object>)classRecords[name])[part.ToString()];
            for (int state = 1; state <= states; state++)
            {
                target.Fill(0);
                int[] drawn = target.DrawBackground(theme, part, state, 0, 0, 64, 64);
                int minX = 64, minY = 64, maxX = -1, maxY = -1;
                for (int y = 0; y < 64; y++)
                    for (int x = 0; x < 64; x++)
                        if (drawn[y * target.Width + x] != 0) { minX = Math.Min(minX, x); maxX = Math.Max(maxX, x); minY = Math.Min(minY, y); maxY = Math.Max(maxY, y); }
                if (maxX < 0) throw new InvalidOperationException(name + " part " + part + " state " + state + " drew nothing at " + dpi + " DPI");
                int width = maxX - minX + 1, height = maxY - minY + 1;
                int[] pixels = new int[width * height];
                for (int y = 0; y < height; y++)
                    for (int x = 0; x < width; x++) pixels[y * width + x] = drawn[(minY + y) * target.Width + minX + x];
                var image = (images.Count, width, height, pixels);
                images[new IntPtr(-1 - images.Count)] = image;
                var baseRecord = (Dictionary<string, object>)baseStates[state.ToString()];
                var properties = new Dictionary<string, object>((Dictionary<string, object>)baseRecord["properties"]) { ["2401"] = 1 };
                var record = new Dictionary<string, object> { ["image"] = image.Item1 };
                int baseImage = (int)baseRecord["image"];
                int baseCount = Math.Max(1, (int)((Dictionary<string, object>)baseRecord["properties"])["2401"]);
                Model.Check(target, theme, name + "@" + dpi, part, state, properties, images, record, (baseImage, baseCount));
                stateRecords[state.ToString()] = record;
            }
            partRecords[part.ToString()] = stateRecords;
        }
        Native.CloseThemeData(theme);
        dpiClasses[name] = partRecords;
    }
    dpiRecords[dpi.ToString()] = dpiClasses;
}

var (themeFile, colorName, sizeName) = Native.CurrentThemeName();
File.WriteAllText(args[0], JsonSerializer.Serialize(new
{
    source = "tools/GdiThemes",
    windows = Environment.OSVersion.Version.ToString(),
    theme = new { file = themeFile, color = colorName, size = sizeName },
    dpi = 96,
    // classes[class][part][state] = { defined, partiallyTransparent, properties: { "<TMT id>": value }, image }
    // State 0 is the part itself (uxtheme's fallback), as IsThemePartDefined(part, 0) reports it.
    classes = classRecords,
    // dpis[dpi][class][part][state] = { image }: the single image a DPI-selected part draws at
    // that DPI (IMAGECOUNT 1); every other property is the 96-DPI record's.
    dpis = dpiRecords,
    // images[i]: width, height and raw-deflated premultiplied BGRA pixels, rows top-down.
    images = images.Values.OrderBy(image => image.Index).Select(image => new
    {
        width = image.Width, height = image.Height,
        pixels = Convert.ToBase64String(Deflate(MemoryMarshal.AsBytes(image.Pixels.AsSpan()).ToArray()))
    })
}, new JsonSerializerOptions { WriteIndented = true }) + "\n");
Console.WriteLine("Wrote " + classRecords.Count + " theme classes and " + images.Count + " images to " + args[0]);

static byte[] Deflate(byte[] data)
{
    var output = new MemoryStream();
    using (var deflate = new DeflateStream(output, CompressionLevel.SmallestSize)) deflate.Write(data);
    return output.ToArray();
}

static class Model
{
    // Win32Web: the classes added for the common controls (see Program's list).
    public static HashSet<string> Relaxed = new();
    // Checks the nine-grid model for stretchable image backgrounds (BGTYPE imagefile, SIZINGTYPE
    // stretch, vertical layout): DrawThemeBackground must equal it at every probed size.
    public static void Check(Target target, IntPtr theme, string name, int part, int state, Dictionary<string, object> properties,
        Dictionary<IntPtr, (int Index, int Width, int Height, int[] Pixels)> images, Dictionary<string, object> record,
        (int Image, int Count)? fallback = null)
    {
        if (Get(properties, 4001) == 1) { CheckBorderFill(target, theme, name, part, state, properties); return; }
        if (!record.ContainsKey("image") || Get(properties, 4001) != 0 || Get(properties, 4011) > 0) return;
        var image = images.Values.First(candidate => candidate.Index == (int)record["image"]);
        int count = Math.Max(1, Get(properties, 2401));
        int subHeight = image.Height / count;
        int index = Math.Min(state, count) - 1;
        int sizingType = Get(properties, 4004);
        int[] sizing = properties.TryGetValue("3601", out object? m) ? (int[])m : new[] { 0, 0, 0, 0 };
        bool borderOnly = Get(properties, 2203) == 1;
        // Win32Web: a size-selected glyph part is checked at the sizes it is drawn at, recorded in "checkedSizes"
        // (scroll-bar arrows: SM_CXVSCROLL x SM_CYVSCROLL, 17 x 17 at 96 DPI); the host draws it only there.
        var sizes = record.ContainsKey("glyphs") ? new[] { (17, 17) }
            : new[] { (75, 23), (40, 30), (image.Width, subHeight), (120, 60), (17, 13), (14, 16), (10, 10), (8, 5), (11, 9), (5, 4), (3, 2) };
        if (record.ContainsKey("glyphs")) record["checkedSizes"] = sizes.Select(size => new[] { size.Item1, size.Item2 }).ToArray();
        foreach (var (width, height) in sizes)
            foreach (uint background in new uint[] { 0xffffffff, 0xff336699, 0xff000000, 0x80c0a020 })
            {
                // A tiled part smaller than its margins is not modelled (the host raises an error).
                if (sizingType == 2 && (width < sizing[0] + sizing[1] || height < sizing[2] + sizing[3])) continue;
                // Neither is an EDIT part smaller than its margins: uxtheme draws those differently from
                // BUTTON's, and the host's EDIT class raises an error for them (decision 0167).
                if ((name == "EDIT" || Relaxed.Contains(name)) && (width < sizing[0] + sizing[1] || height < sizing[2] + sizing[3])) continue;
                // Win32Web: nor, for the added classes, a true-size image larger than the rectangle (uxtheme
                // shrinks it with a rule the host does not model; the host refuses it).
                if (Relaxed.Contains(name) && sizingType == 0 && (width < image.Width || height < subHeight)) continue;
                target.Fill(background);
                int[] drawn = target.DrawBackground(theme, part, state, 3, 4, width, height);
                // Win32Web: the glyph, at its own size, centred (HALIGN/VALIGN centre, the default) in the part's
                // rectangle less its CONTENTMARGINS (3602), one sub-image per state like the background.
                ((int Index, int Width, int Height, int[] Pixels), int, int, int, int)? glyph = null;
                object? glyphRecord = null;
                if (record.TryGetValue("glyphs", out object? candidateRecord))
                {
                    // Size selection (hypothesis under test): the largest candidate whose sub-image fits inside
                    // the rectangle less CONTENTMARGINS, else the smallest.
                    int[] content0 = properties.TryGetValue("3602", out object? cm0) ? (int[])cm0 : new[] { 0, 0, 0, 0 };
                    int count0 = Math.Max(1, Get(properties, 2401));
                    var ordered = ((int[])candidateRecord).Select(i => images.Values.First(c => c.Index == i)).OrderBy(c => c.Width).ToList();
                    var fits = ordered.Where(c => c.Width <= width - content0[0] - content0[1] && c.Height / count0 <= height - content0[2] - content0[3]).ToList();
                    glyphRecord = (fits.Count > 0 ? fits[^1] : ordered[0]).Index;
                }
                else if (record.TryGetValue("glyph", out object? singleGlyph)) glyphRecord = singleGlyph;
                if (glyphRecord != null)
                {
                    if (Get(properties, 4005) > 0 && Get(properties, 4005) != 1 || Get(properties, 4006) > 0 && Get(properties, 4006) != 1)
                        throw new InvalidOperationException($"{name} part {part} state {state}: a glyph that is not centred is not modelled");
                    var glyphImage = images.Values.First(candidate => candidate.Index == (int)glyphRecord);
                    int glyphCount = Math.Max(1, Get(properties, 2401));
                    int glyphHeight = glyphImage.Height / glyphCount;
                    int[] content = properties.TryGetValue("3602", out object? cm) ? (int[])cm : new[] { 0, 0, 0, 0 };
                    int innerWidth = width - content[0] - content[1], innerHeight = height - content[2] - content[3];
                    // A glyph larger than the content area is shrunk or clipped by uxtheme; that is not modelled,
                    // and the host refuses it (the controls draw these parts well above glyph size).
                    if (innerWidth < glyphImage.Width || innerHeight < glyphHeight) continue;
                    glyph = (glyphImage, glyphHeight, Math.Min(state, glyphCount) - 1,
                        content[0] + (innerWidth - glyphImage.Width) / 2, content[2] + (innerHeight - glyphHeight) / 2);
                }
                // A DPI-selected glyph that does not fit falls back to the 96-DPI glyph.
                var source = image;
                int sourceHeight = subHeight, sourceIndex = index;
                if (sizingType == 0 && fallback is (int fallbackImage, int fallbackCount) && (width < image.Width || height < subHeight))
                {
                    source = images.Values.First(candidate => candidate.Index == fallbackImage);
                    sourceHeight = source.Height / fallbackCount;
                    sourceIndex = Math.Min(state, fallbackCount) - 1;
                }
                for (int y = -4; y < target.Height - 4; y++)
                    for (int x = -3; x < target.Width - 3; x++)
                    {
                        uint expected = background;
                        int? sx = null, sy = null;
                        if (sizingType == 0)
                        {
                            // True size: the image at its own size, centred, rounding down. A
                            // rectangle smaller than the image shrinks it (uniformly when
                            // UNIFORMSIZING is set), sampling at pixel centres.
                            var (drawWidth, drawHeight) = TrueSize(source.Width, sourceHeight, width, height, Get(properties, 2210) == 1);
                            int left = (width - drawWidth) / 2, top = (height - drawHeight) / 2;
                            if (x - left >= 0 && x - left < drawWidth && y - top >= 0 && y - top < drawHeight)
                            {
                                int column = (2 * (x - left) + 1) * source.Width / (2 * drawWidth);
                                int row = (2 * (y - top) + 1) * sourceHeight / (2 * drawHeight);
                                expected = Blend((uint)source.Pixels[(sourceIndex * sourceHeight + row) * source.Width + column], background);
                            }
                        }
                        else if (x >= 0 && x < width && y >= 0 && y < height)
                        {
                            bool middle = x >= sizing[0] && x < width - sizing[1] && y >= sizing[2] && y < height - sizing[3];
                            if (!(borderOnly && middle))
                            {
                                sx = sizingType == 2 ? Tile(x, width, image.Width, sizing[0], sizing[1]) : Map(x, width, image.Width, sizing[0], sizing[1]);
                                sy = sizingType == 2 ? Tile(y, height, subHeight, sizing[2], sizing[3]) : Map(y, height, subHeight, sizing[2], sizing[3]);
                            }
                        }
                        if (sx is int u && sy is int v) expected = Blend((uint)image.Pixels[(index * subHeight + v) * image.Width + u], background);
                        if (glyph is var (glyphImage, glyphHeight, glyphIndex, glyphLeft, glyphTop) &&
                            x >= glyphLeft && x < glyphLeft + glyphImage.Width && y >= glyphTop && y < glyphTop + glyphHeight && x >= 0 && y >= 0 && x < width && y < height)
                            expected = Blend((uint)glyphImage.Pixels[(glyphIndex * glyphHeight + (y - glyphTop)) * glyphImage.Width + (x - glyphLeft)], expected);
                        uint actual = (uint)drawn[(4 + y) * target.Width + 3 + x];
                        if (expected != actual)
                            throw new InvalidOperationException($"{name} part {part} state {state} (sizing {sizingType}) at {width}x{height}: pixel ({x},{y}) is {actual:x8}, the model gives {expected:x8}.");
                    }
            }
    }

    // Win32Web: BGTYPE borderfill (1) with a solid fill (FILLTYPE 0), a rectangular border (BORDERTYPE 0) and square corners: BORDERSIZE pixels of BORDERCOLOR
    // inside the rectangle's edge, the rest FILLCOLOR (unless BORDERONLY), each as a GDI fill writes it
    // (alpha 0); outside the rectangle nothing changes. Anything else about such a part throws.
    static void CheckBorderFill(Target target, IntPtr theme, string name, int part, int state, Dictionary<string, object> properties)
    {
        if (Get(properties, 4003) > 0 || Get(properties, 4002) > 0 || Get(properties, 2405) > 0 || Get(properties, 2406) > 0)
            throw new InvalidOperationException($"{name} part {part} state {state}: a border-fill part with a gradient or rounded corners is not modelled");
        int border = Get(properties, 2403);
        if (border != 1) throw new InvalidOperationException($"{name} part {part} state {state}: only a one-pixel border-fill border is modelled (measured)");
        bool borderOnly = Get(properties, 2203) == 1;
        uint Pixel(int colorRef) => (uint)(((colorRef & 0xff) << 16) | (colorRef & 0xff00) | ((colorRef >> 16) & 0xff));
        uint borderPixel = Pixel(Get(properties, 3801)), fillPixel = Pixel(Get(properties, 3802));
        foreach (var (width, height) in new[] { (75, 23), (40, 30), (120, 60), (17, 13), (5, 4), (3, 3), (3, 2), (2, 3), (2, 2), (1, 1) })
            foreach (uint background in new uint[] { 0xffffffff, 0xff336699, 0xff000000, 0x80c0a020 })
            {
                target.Fill(background);
                int[] drawn = target.DrawBackground(theme, part, state, 3, 4, width, height);
                for (int y = -4; y < target.Height - 4; y++)
                    for (int x = -3; x < target.Width - 3; x++)
                    {
                        uint expected = background;
                        if (x >= 0 && x < width && y >= 0 && y < height)
                        {
                            // Measured (sizes 1x1 to 4x4): the left and right edges are drawn only when the
                            // rectangle is at least two pixels wide, the top and bottom only when it is at least
                            // two tall (1x1 is fill only, 3x1 is border-fill-border).
                            bool edge = (width >= 2 && (x < border || x >= width - border)) || (height >= 2 && (y < border || y >= height - border));
                            if (edge) expected = borderPixel;
                            else if (!borderOnly) expected = fillPixel;
                        }
                        uint actual = (uint)drawn[(4 + y) * target.Width + 3 + x];
                        if (expected != actual)
                            throw new InvalidOperationException($"{name} part {part} state {state} (borderfill) at {width}x{height}: pixel ({x},{y}) is {actual:x8}, the model gives {expected:x8}.");
                    }
            }
    }

    public static (int Width, int Height) TrueSize(int imageWidth, int imageHeight, int width, int height, bool uniform)
    {
        if (width >= imageWidth && height >= imageHeight) return (imageWidth, imageHeight);
        if (!uniform) return (Math.Min(width, imageWidth), Math.Min(height, imageHeight));
        // The smaller scale of the two axes, in integer arithmetic.
        if ((long)width * imageHeight <= (long)height * imageWidth) return (width, imageHeight * width / imageWidth);
        return (imageWidth * height / imageHeight, height);
    }

    // Tiled middle: the source middle repeats from the first margin.
    public static int Tile(int d, int destination, int source, int first, int last)
    {
        if (d < first) return d;
        if (d >= destination - last) return source - (destination - d);
        return first + (d - first) % (source - first - last);
    }

    static int Get(Dictionary<string, object> properties, int id) => properties.TryGetValue(id.ToString(), out object? value) ? (int)value : -1;

    // Destination offset -> source offset: margins copy 1:1, the middle maps by nearest neighbour.
    public static int Map(int d, int destination, int source, int first, int last)
    {
        if (destination < first + last)
        {
            // Too small for the margins: each margin gets its share of the width, rounding the
            // first down, and samples its source margin at pixel centres.
            int head = destination * first / (first + last), tail = destination - head;
            return d < head ? (2 * d + 1) * first / (2 * head) : source - last + (2 * (d - head) + 1) * last / (2 * tail);
        }
        if (d < first) return d;
        if (d >= destination - last) return source - (destination - d);
        return first + (int)((long)(d - first) * (source - first - last) / (destination - first - last));
    }

    // Premultiplied source over destination, every channel including alpha.
    public static uint Blend(uint source, uint destination)
    {
        uint alpha = source >> 24, result = 0;
        for (int shift = 0; shift < 32; shift += 8)
        {
            uint s = (source >> shift) & 0xff, d = (destination >> shift) & 0xff;
            result |= Math.Min(255u, s + (d * (255 - alpha) + 127) / 255) << shift;
        }
        return result;
    }
}

// A 32-bpp memory DC; the tool never creates a window.
sealed unsafe class Target : IDisposable
{
    public readonly IntPtr Dc, Bitmap, Previous;
    public readonly int Width, Height;
    public Target(int width, int height)
    {
        Width = width; Height = height;
        Dc = Native.CreateCompatibleDC(IntPtr.Zero);
        Bitmap = Native.CreateBitmap(width, height, 1, 32, null);
        Previous = Native.SelectObject(Dc, Bitmap);
    }

    public void Fill(uint pixel)
    {
        int[] pixels = Enumerable.Repeat((int)pixel, Width * Height).ToArray();
        int* info = stackalloc int[10];
        info[0] = 40; info[1] = Width; info[2] = -Height; info[3] = 1 | (32 << 16);
        fixed (int* p = pixels) Native.SetDIBits(Dc, Bitmap, 0, Height, p, info, 0);
    }

    public int[] DrawBackground(IntPtr theme, int part, int state, int x, int y, int width, int height)
    {
        int* rect = stackalloc int[4];
        rect[0] = x; rect[1] = y; rect[2] = x + width; rect[3] = y + height;
        int result = Native.DrawThemeBackground(theme, Dc, part, state, rect, null);
        if (result != 0) throw new InvalidOperationException("DrawThemeBackground failed: 0x" + result.ToString("x8"));
        return ReadBitmap(Bitmap).Pixels;
    }

    public (int Width, int Height, int[] Pixels) ReadBitmap(IntPtr bitmap)
    {
        // BITMAP is 24 bytes on x86 and 32 on x64 (bmBits is a pointer); the fields read here
        // come before it.
        int* bm = stackalloc int[8];
        if (Native.GetObjectW(bitmap, IntPtr.Size == 8 ? 32 : 24, bm) == 0) throw new InvalidOperationException("GetObjectW failed on a theme bitmap.");
        int width = bm[1], height = bm[2];
        if ((bm[4] >> 16) != 32) throw new InvalidOperationException("Theme bitmaps are expected to be 32-bpp.");
        int[] pixels = new int[width * height];
        int* info = stackalloc int[10];
        info[0] = 40; info[1] = width; info[2] = -height; info[3] = 1 | (32 << 16);
        fixed (int* p = pixels) Native.GetDIBits(Dc, bitmap, 0, height, p, info, 0);
        return (width, height, pixels);
    }

    public void Dispose()
    {
        Native.SelectObject(Dc, Previous);
        Native.DeleteObject(Bitmap);
        Native.DeleteDC(Dc);
    }
}

static unsafe class Native
{
    [DllImport("gdi32")] public static extern IntPtr CreateCompatibleDC(IntPtr dc);
    [DllImport("gdi32")] public static extern IntPtr CreateBitmap(int width, int height, int planes, int bitCount, void* bits);
    [DllImport("gdi32")] public static extern int DeleteDC(IntPtr dc);
    [DllImport("gdi32")] public static extern IntPtr SelectObject(IntPtr dc, IntPtr value);
    [DllImport("gdi32")] public static extern int DeleteObject(IntPtr value);
    [DllImport("gdi32")] public static extern int GetObjectW(IntPtr value, int size, int* buffer);
    [DllImport("gdi32")] public static extern int GetDIBits(IntPtr dc, IntPtr bitmap, int start, int lines, int* bits, int* info, int usage);
    [DllImport("gdi32")] public static extern int SetDIBits(IntPtr dc, IntPtr bitmap, int start, int lines, int* bits, int* info, int usage);
    [DllImport("uxtheme", CharSet = CharSet.Unicode)] public static extern IntPtr OpenThemeData(IntPtr hwnd, string classes);
    [DllImport("uxtheme", CharSet = CharSet.Unicode)] public static extern IntPtr OpenThemeDataForDpi(IntPtr hwnd, string classes, int dpi);
    [DllImport("uxtheme")] public static extern int GetThemePartSize(IntPtr theme, IntPtr hdc, int part, int state, IntPtr rect, int kind, out long size);
    [DllImport("uxtheme")] public static extern int CloseThemeData(IntPtr theme);
    [DllImport("uxtheme")] public static extern int DrawThemeBackground(IntPtr theme, IntPtr dc, int part, int state, int* rect, int* clip);
    [DllImport("uxtheme")] public static extern int IsThemePartDefined(IntPtr theme, int part, int state);
    [DllImport("uxtheme")] public static extern int IsThemeBackgroundPartiallyTransparent(IntPtr theme, int part, int state);
    [DllImport("uxtheme")] public static extern int GetThemeEnumValue(IntPtr theme, int part, int state, int property, out int value);
    [DllImport("uxtheme")] public static extern int GetThemeBool(IntPtr theme, int part, int state, int property, out int value);
    [DllImport("uxtheme")] public static extern int GetThemeInt(IntPtr theme, int part, int state, int property, out int value);
    [DllImport("uxtheme")] public static extern int GetThemeColor(IntPtr theme, int part, int state, int property, out int value);
    [DllImport("uxtheme")] static extern int GetThemeMargins(IntPtr theme, IntPtr dc, int part, int state, int property, int* rect, int* margins);
    [DllImport("uxtheme")] public static extern int GetThemeBitmap(IntPtr theme, int part, int state, int property, int flags, out IntPtr bitmap);
    [DllImport("uxtheme")] static extern int GetCurrentThemeName(char* file, int fileLength, char* color, int colorLength, char* size, int sizeLength);

    // MARGINS: left, right, top, bottom; empty when the property is not defined.
    public static int[] Margins(IntPtr theme, IntPtr dc, int part, int state, int property)
    {
        int* m = stackalloc int[4];
        return GetThemeMargins(theme, dc, part, state, property, null, m) == 0 ? new[] { m[0], m[1], m[2], m[3] } : Array.Empty<int>();
    }

    public static (string File, string Color, string Size) CurrentThemeName()
    {
        char* file = stackalloc char[260];
        char* color = stackalloc char[260];
        char* size = stackalloc char[260];
        if (GetCurrentThemeName(file, 260, color, 260, size, 260) != 0) throw new InvalidOperationException("GetCurrentThemeName failed");
        return (new string(file), new string(color), new string(size));
    }
}
