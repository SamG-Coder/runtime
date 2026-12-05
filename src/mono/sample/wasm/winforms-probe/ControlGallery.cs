// Win32Web probe: every standard WinForms control, one per page load (?control=<Name>). A host gap ends the
// whole runtime (a JavaScript error unwinds wasm, which managed code cannot catch), so the gallery runner
// loads each control separately and records how far it got.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Drawing;
using System.Windows.Forms;

static class ControlGallery
{
    // name -> a control showing representative content.
    public static readonly Dictionary<string, Func<Control>> Controls = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Label"] = () => new Label { Text = "A Label", AutoSize = true },
        ["LinkLabel"] = () => new LinkLabel { Text = "A LinkLabel", AutoSize = true },
        ["Button"] = () => new Button { Text = "Button" },
        ["CheckBox"] = () => new CheckBox { Text = "CheckBox", Checked = true, AutoSize = true },
        ["RadioButton"] = () => Panel(new RadioButton { Text = "Radio one", Checked = true, AutoSize = true },
            new RadioButton { Text = "Radio two", AutoSize = true, Top = 24 }),
        ["TextBox"] = () => new TextBox { Text = "Some text", Width = 160 },
        ["TextBoxMultiline"] = () => new TextBox { Multiline = true, ScrollBars = ScrollBars.Vertical, Text = "Line one\r\nLine two\r\nLine three", Size = new Size(200, 64) },
        ["MaskedTextBox"] = () => new MaskedTextBox { Mask = "000-0000", Text = "5551234", Width = 120 },
        ["RichTextBox"] = () => new RichTextBox { Text = "Rich text", Size = new Size(200, 64) },
        ["ComboBox"] = () => Fill(new ComboBox { Width = 160 }, "One", "Two", "Three"),
        ["ComboBoxDropDownList"] = () => Select(Fill(new ComboBox { Width = 160, DropDownStyle = ComboBoxStyle.DropDownList }, "One", "Two", "Three")),
        ["ComboBoxLong"] = () => Select(Fill(new ComboBox { Width = 160, DropDownStyle = ComboBoxStyle.DropDownList }, System.Linq.Enumerable.Range(1, 40).Select(i => "Choice " + i).ToArray())),
        ["ListBox"] = () => Fill(new ListBox { Size = new Size(160, 80) }, "Alpha", "Beta", "Gamma", "Delta"),
        ["ListBoxLong"] = () => Fill(new ListBox { Size = new Size(160, 80) }, System.Linq.Enumerable.Range(1, 30).Select(i => "Item " + i).ToArray()),
        ["CheckedListBox"] = () => Fill(new CheckedListBox { Size = new Size(160, 80) }, "Alpha", "Beta", "Gamma"),
        ["GroupBox"] = () => new GroupBox { Text = "GroupBox", Size = new Size(180, 80) },
        ["Panel"] = () => new Panel { BorderStyle = BorderStyle.Fixed3D, Size = new Size(160, 60) },
        ["FlowLayoutPanel"] = () => new FlowLayoutPanel { Size = new Size(240, 60), Controls = { new Button { Text = "A" }, new Button { Text = "B" } } },
        ["TableLayoutPanel"] = () => new TableLayoutPanel { ColumnCount = 2, RowCount = 1, Size = new Size(240, 40), CellBorderStyle = TableLayoutPanelCellBorderStyle.Single },
        ["SplitContainer"] = () => new SplitContainer { Size = new Size(240, 100), BorderStyle = BorderStyle.FixedSingle },
        ["PictureBox"] = () => new PictureBox { Size = new Size(64, 64), BackColor = Color.SteelBlue, BorderStyle = BorderStyle.FixedSingle },
        ["ProgressBar"] = () => new ProgressBar { Value = 60, Width = 200 },
        ["TrackBar"] = () => new TrackBar { Value = 4, Width = 200 },
        ["NumericUpDown"] = () => new NumericUpDown { Value = 42, Width = 80 },
        ["DomainUpDown"] = () => new DomainUpDown { Items = { "One", "Two" }, Text = "One", Width = 100 },
        ["HScrollBar"] = () => new HScrollBar { Width = 200 },
        ["VScrollBar"] = () => new VScrollBar { Height = 80 },
        ["DateTimePicker"] = () => new DateTimePicker { Value = new DateTime(2026, 12, 5), Width = 200 },
        ["MonthCalendar"] = () => new MonthCalendar { SelectionStart = new DateTime(2026, 12, 5) },
        ["TabControl"] = () => new TabControl { Size = new Size(240, 100), TabPages = { new TabPage("First"), new TabPage("Second") } },
        ["ListView"] = () => ListView(),
        // Win32Web list view features: image lists in every view, check boxes, label editing, groups, virtual mode.
        ["ListViewIcons"] = () => ListViewFeatures(View.LargeIcon, groups: false),
        ["ListViewGroups"] = () => ListViewFeatures(View.Details, groups: true),
        ["ListViewVirtual"] = () => ListViewVirtual(),
        ["TreeView"] = () => TreeView(),
        // Win32Web tree view and tab control features (images, check boxes, label editing, tips; tab layouts).
        ["TreeViewImages"] = () => TreeViewFeatures(checkBoxes: false),
        ["TreeViewCheckBoxes"] = () => TreeViewFeatures(checkBoxes: true),
        ["TabControlMany"] = () => TabControlFeatures(t => { t.ShowToolTips = true; }, 10),
        ["TabControlMultiline"] = () => TabControlFeatures(t => { t.Multiline = true; t.SizeMode = TabSizeMode.FillToRight; }, 8),
        ["TabControlBottom"] = () => TabControlFeatures(t => { t.Alignment = TabAlignment.Bottom; }, 3),
        ["TabControlLeft"] = () => TabControlFeatures(t => { t.Alignment = TabAlignment.Left; }, 4),
        ["TabControlButtons"] = () => TabControlFeatures(t => { t.Appearance = TabAppearance.Buttons; }, 4),
        ["TabControlOwnerDraw"] = () => TabControlFeatures(t => { t.DrawMode = TabDrawMode.OwnerDrawFixed; t.DrawItem += DrawTab; }, 4),
        ["DataGridView"] = () => Grid(),
        ["PropertyGrid"] = () => new PropertyGrid { Size = new Size(260, 160), SelectedObject = new Button { Text = "Inspected" } },
        ["MenuStrip"] = () => new MenuStrip { Items = { new ToolStripMenuItem("File", null, new ToolStripMenuItem("Open")), new ToolStripMenuItem("Edit") } },
        ["ToolStrip"] = () => new ToolStrip { Items = { new ToolStripButton("New"), new ToolStripSeparator(), new ToolStripButton("Save") } },
        ["StatusStrip"] = () => new StatusStrip { Items = { new ToolStripStatusLabel("Ready") } },
        ["ToolStripContainer"] = () => new ToolStripContainer { Size = new Size(240, 100) },
    };

    static Control Panel(params Control[] children) { var p = new Panel { Size = new Size(160, 50) }; p.Controls.AddRange(children); return p; }
    static T Fill<T>(T list, params string[] items) where T : Control
    {
        switch (list) { case ComboBox c: c.Items.AddRange(items); break; case ListBox l: l.Items.AddRange(items); break; }
        return list;
    }
    static ComboBox Select(ComboBox c) { c.SelectedIndex = 0; return c; }
    static Control ListView()
    {
        var view = new ListView { View = View.Details, Size = new Size(260, 100), FullRowSelect = true };
        view.Columns.Add("Name", 120); view.Columns.Add("Size", 80);
        view.Items.Add(new ListViewItem(new[] { "readme.txt", "1 KB" }));
        view.Items.Add(new ListViewItem(new[] { "photo.png", "200 KB" }));
        return view;
    }
    // Shapes in 32-bit colour (disc, square, triangle) at the given size, one per colour.
    static ImageList ListViewImages(int size)
    {
        var list = new ImageList { ImageSize = new Size(size, size), ColorDepth = ColorDepth.Depth32Bit };
        Color[] colors = { Color.Firebrick, Color.ForestGreen, Color.RoyalBlue, Color.Goldenrod, Color.MediumOrchid, Color.Teal };
        for (int k = 0; k < colors.Length; k++)
        {
            var bitmap = new Bitmap(size, size);
            for (int y = 0; y < size; y++)
                for (int x = 0; x < size; x++)
                {
                    double cx = x - size / 2.0 + 0.5, cy = y - size / 2.0 + 0.5, r = size / 2.0 - 1;
                    bool inside = (k % 3) switch { 0 => cx * cx + cy * cy <= r * r, 1 => Math.Abs(cx) < r * 0.85 && Math.Abs(cy) < r * 0.85, _ => cy > -r && Math.Abs(cx) < (cy + r) / 2 };
                    bitmap.SetPixel(x, y, inside ? colors[k] : Color.Transparent);
                }
            list.Images.Add(bitmap);
        }
        return list;
    }
    static readonly string[] ListViewNames = { "readme.txt", "photo.png", "A rather long file name that wraps.doc", "notes.md", "chart.svg",
        "budget.xlsx", "holiday.jpg", "script.js", "logo.png", "report final version.pdf", "data.csv", "archive.zip" };
    static Control ListViewFeatures(View view, bool groups)
    {
        var list = new ListView { View = view, Size = new Size(300, 170), LargeImageList = ListViewImages(32), SmallImageList = ListViewImages(16),
            CheckBoxes = true, LabelEdit = true, FullRowSelect = true, ShowItemToolTips = true };
        list.Columns.Add("Name", 150); list.Columns.Add("Size", 60, HorizontalAlignment.Right); list.Columns.Add("Kind", 70);
        list.Columns[0].ImageIndex = 2;
        var documents = new ListViewGroup("Documents", HorizontalAlignment.Left);
        var pictures = new ListViewGroup("Pictures", HorizontalAlignment.Left) { CollapsedState = ListViewGroupCollapsedState.Expanded };
        if (groups) { list.Groups.Add(documents); list.Groups.Add(pictures); }
        for (int i = 0; i < ListViewNames.Length; i++)
        {
            string name = ListViewNames[i];
            var item = new ListViewItem(new[] { name, (i + 1) * 3 + " KB", name.Substring(name.LastIndexOf('.') + 1).ToUpperInvariant() + " file" }, i % 6)
            { Checked = i % 4 == 1, ToolTipText = "Item " + (i + 1) + ": " + name };
            if (groups) item.Group = name.EndsWith(".png") || name.EndsWith(".jpg") || name.EndsWith(".svg") ? pictures : documents;
            list.Items.Add(item);
        }
        list.Items[2].Selected = true;
        return list;
    }
    // VirtualMode: 1000 items made on demand (RetrieveVirtualItem), with check boxes and a search (SearchForVirtualItem).
    static Control ListViewVirtual()
    {
        var list = new ListView { View = View.Details, Size = new Size(300, 170), VirtualMode = true, VirtualListSize = 1000,
            SmallImageList = ListViewImages(16), FullRowSelect = true, CheckBoxes = true };
        list.Columns.Add("Item", 150); list.Columns.Add("Square", 80, HorizontalAlignment.Right);
        var checkedItems = new HashSet<int>();
        list.RetrieveVirtualItem += (_, e) => e.Item = new ListViewItem(new[] { "Item " + e.ItemIndex, (e.ItemIndex * e.ItemIndex).ToString() }, e.ItemIndex % 6)
            { Checked = checkedItems.Contains(e.ItemIndex) };
        list.SearchForVirtualItem += (_, e) =>
        {
            for (int i = Math.Max(0, e.StartIndex); i < 1000; i++)
                if (("Item " + i).StartsWith(e.Text, StringComparison.OrdinalIgnoreCase)) { e.Index = i; return; }
        };
        list.ItemCheck += (_, e) => { if (e.NewValue == CheckState.Checked) checkedItems.Add(e.Index); else checkedItems.Remove(e.Index); };
        return list;
    }
    static Control TreeView()
    {
        var tree = new TreeView { Size = new Size(200, 100) };
        var root = tree.Nodes.Add("Root");
        root.Nodes.Add("Child one"); root.Nodes.Add("Child two");
        root.Expand();
        return tree;
    }
    // Four 16 x 16 images (coloured discs, the last a square), made pixel by pixel.
    static ImageList Images()
    {
        var list = new ImageList { ImageSize = new Size(16, 16), ColorDepth = ColorDepth.Depth32Bit };
        Color[] colors = { Color.Firebrick, Color.ForestGreen, Color.RoyalBlue, Color.Goldenrod };
        for (int k = 0; k < colors.Length; k++)
        {
            var bitmap = new Bitmap(16, 16);
            for (int y = 0; y < 16; y++)
                for (int x = 0; x < 16; x++)
                {
                    double dx = x - 7.5, dy = y - 7.5;
                    bool inside = k == 3 ? x > 1 && x < 14 && y > 1 && y < 14 : dx * dx + dy * dy < 49;
                    bitmap.SetPixel(x, y, inside ? colors[k] : Color.Transparent);
                }
            list.Images.Add(bitmap);
        }
        return list;
    }
    static Control TreeViewFeatures(bool checkBoxes)
    {
        var tree = new TreeView { Size = new Size(220, 120), ImageList = Images(), SelectedImageIndex = 3, CheckBoxes = checkBoxes,
            LabelEdit = true, HotTracking = !checkBoxes, ShowNodeToolTips = true };
        var root = tree.Nodes.Add("root", "Computer", 0);
        var drive = root.Nodes.Add("drive", "Local Disk (C:)", 1);
        drive.Nodes.Add("Program Files").ImageIndex = 2;
        drive.Nodes.Add("Users", "Users", 2).Nodes.Add("Public").ToolTipText = "The shared profile";
        drive.Nodes.Add("A folder with a name too long to fit in the tree's width", "A folder with a name too long to fit in the tree's width", 2);
        root.Nodes.Add("Network", "Network", 1).Checked = true;
        for (int i = 1; i <= 8; i++) tree.Nodes.Add("Item " + i, "Item " + i, i % 4);
        root.Expand();
        drive.Expand();
        return tree;
    }
    static Control TabControlFeatures(Action<TabControl> configure, int pages)
    {
        var tabs = new TabControl { Size = new Size(260, 120), ImageList = Images() };
        configure(tabs);
        string[] names = { "General", "Details", "Security", "Sharing", "Previous Versions", "Customize", "Network", "Sync", "Quota", "Hardware" };
        for (int i = 0; i < pages; i++)
            tabs.TabPages.Add(new TabPage(names[i % names.Length]) { ImageIndex = i % 4, ToolTipText = "Tab " + (i + 1) + ": " + names[i % names.Length] });
        return tabs;
    }
    // TabDrawMode.OwnerDrawFixed: the tab's text in bold when selected.
    static void DrawTab(object sender, DrawItemEventArgs e)
    {
        var tabs = (TabControl)sender;
        bool selected = (e.State & DrawItemState.Selected) != 0;
        using var font = new Font(e.Font, selected ? FontStyle.Bold : FontStyle.Regular);
        TextRenderer.DrawText(e.Graphics, tabs.TabPages[e.Index].Text, font, e.Bounds, selected ? Color.DarkBlue : SystemColors.ControlText,
            TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
    }
    static Control Grid()
    {
        var grid = new DataGridView { Size = new Size(280, 110), AllowUserToAddRows = false };
        grid.Columns.Add("name", "Name"); grid.Columns.Add("qty", "Qty");
        grid.Rows.Add("Apples", "3"); grid.Rows.Add("Pears", "5");
        return grid;
    }

    // Shows the named control on a form and runs the message loop. Steps report as the probe's do.
    public static int Run(string name, Action<string, Func<object>> step)
    {
        if (!Controls.TryGetValue(name, out var create))
        {
            Console.WriteLine("Unknown control " + name + "; known: " + string.Join(", ", Controls.Keys));
            return 2;
        }
        Form form = null;
        Control control = null;
        step("new " + name, () => { control = create(); control.Location = new Point(12, 12); return control.GetType().Name; });
        step("form with " + name, () =>
        {
            form = new Form { Text = name, ClientSize = new Size(320, 200) };
            form.Controls.Add(control);
            return "added";
        });
        step("form.Show()", () => { form.Show(); return form.Visible; });
        step("control.Handle", () => $"0x{control.Handle:x} {control.Bounds}");
        // The control's screen rectangle, for input-driven runs (win32web/tools/sweep.mjs --input).
        Rectangle screen = control.RectangleToScreen(control.ClientRectangle);
        Console.WriteLine($"GALLERY BOUNDS {screen.X} {screen.Y} {screen.Width} {screen.Height}");
        Console.WriteLine("GALLERY READY " + name);
        Application.Run(form);
        return 0;
    }
}
