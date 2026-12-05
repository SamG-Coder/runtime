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
        ["TreeView"] = () => TreeView(),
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
    static Control TreeView()
    {
        var tree = new TreeView { Size = new Size(200, 100) };
        var root = tree.Nodes.Add("Root");
        root.Nodes.Add("Child one"); root.Nodes.Add("Child two");
        root.Expand();
        return tree;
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
        Console.WriteLine("GALLERY READY " + name);
        Application.Run(form);
        return 0;
    }
}
