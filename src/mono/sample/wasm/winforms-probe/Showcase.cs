// Win32Web probe: the showcase, the probe page's default. One main window with a menu, a toolbar, a status bar and
// tabs that hold every standard control Win32Web runs, wired to each other so input visibly does something, and
// buttons that open test windows: a modal dialog, an owned modeless window, a maximized window, a resizable window
// with docked and anchored controls, and a scrolling form. Right-click opens a context menu (ContextMenuStrip).
// ?demo=basic shows the probe's original one-form test instead (Program.cs).
using System;
using System.Drawing;
using System.Linq;
using System.Windows.Forms;

static class Showcase
{
    static ToolStripStatusLabel status;

    static void Say(string text)
    {
        status.Text = text;
        Console.WriteLine("Showcase: " + text);
    }

    public static Form Create()
    {
        var form = new Form { Text = "Win32Web: WinForms in the browser", ClientSize = new Size(760, 520), StartPosition = FormStartPosition.CenterScreen };
        status = new ToolStripStatusLabel("Ready") { Spring = true, TextAlign = ContentAlignment.MiddleLeft };
        var statusStrip = new StatusStrip { Items = { status, new ToolStripStatusLabel(Environment.Version.ToString()) } };

        var tabs = new TabControl { Dock = DockStyle.Fill };
        tabs.TabPages.Add(ButtonsAndText());
        tabs.TabPages.Add(Lists());
        tabs.TabPages.Add(Values());
        tabs.TabPages.Add(Containers());
        tabs.TabPages.Add(Data());
        tabs.TabPages.Add(Windows(form));
        tabs.TabPages.Add(Playground());
        tabs.SelectedIndexChanged += (_, _) => Say("Tab: " + tabs.SelectedTab.Text);

        var menu = new MenuStrip();
        var file = new ToolStripMenuItem("&File");
        file.DropDownItems.Add(new ToolStripMenuItem("&Modal dialog...", null, (_, _) => ModalDialog(form)));
        file.DropDownItems.Add(new ToolStripMenuItem("Modeless &window", null, (_, _) => ModelessWindow(form)));
        file.DropDownItems.Add(new ToolStripSeparator());
        file.DropDownItems.Add(new ToolStripMenuItem("E&xit", null, (_, _) => form.Close()));
        var view = new ToolStripMenuItem("&View");
        foreach (TabPage page in tabs.TabPages)
        {
            TabPage target = page;
            view.DropDownItems.Add(new ToolStripMenuItem(page.Text, null, (_, _) => tabs.SelectedTab = target));
        }
        menu.Items.Add(file);
        menu.Items.Add(view);

        var toolbar = new ToolStrip();
        toolbar.Items.Add(new ToolStripButton("Dialog", null, (_, _) => ModalDialog(form)));
        toolbar.Items.Add(new ToolStripButton("Window", null, (_, _) => ModelessWindow(form)));
        toolbar.Items.Add(new ToolStripSeparator());
        toolbar.Items.Add(new ToolStripButton("Maximized", null, (_, _) => MaximizedWindow(form)));
        toolbar.Items.Add(new ToolStripButton("Layout", null, (_, _) => LayoutWindow(form)));
        toolbar.Items.Add(new ToolStripButton("Scrolling", null, (_, _) => ScrollingWindow(form)));

        // Right-click anywhere on the tabs: a ContextMenuStrip (WM_CONTEXTMENU, a WinForms drop-down window).
        var context = new ContextMenuStrip();
        context.Items.Add("Next tab", null, (_, _) => tabs.SelectedIndex = (tabs.SelectedIndex + 1) % tabs.TabCount);
        context.Items.Add("Previous tab", null, (_, _) => tabs.SelectedIndex = (tabs.SelectedIndex + tabs.TabCount - 1) % tabs.TabCount);
        context.Items.Add(new ToolStripSeparator());
        context.Items.Add("Open a modal dialog...", null, (_, _) => ModalDialog(form));
        context.Opening += (_, _) => Say("Context menu");
        tabs.ContextMenuStrip = context;

        form.Controls.Add(tabs);
        form.Controls.Add(toolbar);
        form.Controls.Add(menu);
        form.Controls.Add(statusStrip);
        form.MainMenuStrip = menu;
        return form;
    }

    // ---------------------------------------------------------------- tabs
    static TabPage Page(string text) => new TabPage(text) { UseVisualStyleBackColor = true, Padding = new Padding(8) };

    static TabPage ButtonsAndText()
    {
        var page = Page("Buttons and text");
        var label = new Label { Text = "Try them: the status bar follows.", AutoSize = true, Location = new Point(12, 12) };
        var link = new LinkLabel { Text = "A LinkLabel", AutoSize = true, Location = new Point(12, 36) };
        link.LinkClicked += (_, _) => Say("LinkLabel clicked");
        int clicks = 0;
        var button = new Button { Text = "Click me", Location = new Point(12, 64), Width = 100 };
        button.Click += (_, _) => Say($"Button clicked {++clicks} time{(clicks == 1 ? "" : "s")}");
        var check = new CheckBox { Text = "A CheckBox", Location = new Point(12, 100), AutoSize = true, Checked = true };
        check.CheckedChanged += (_, _) => Say("CheckBox: " + check.Checked);
        var radioOne = new RadioButton { Text = "Radio one", Location = new Point(12, 128), AutoSize = true, Checked = true };
        var radioTwo = new RadioButton { Text = "Radio two", Location = new Point(110, 128), AutoSize = true };
        radioTwo.CheckedChanged += (_, _) => Say(radioTwo.Checked ? "Radio two" : "Radio one");
        var text = new TextBox { Text = "Type here", Location = new Point(12, 164), Width = 220 };
        text.TextChanged += (_, _) => Say("TextBox: " + text.Text);
        var masked = new MaskedTextBox { Mask = "000-0000", Text = "5551234", Location = new Point(12, 196), Width = 120 };
        var multiline = new TextBox { Multiline = true, ScrollBars = ScrollBars.Vertical, Location = new Point(260, 12), Size = new Size(240, 120),
            Text = string.Join("\r\n", Enumerable.Range(1, 12).Select(i => "Line " + i + " of a multiline TextBox")) };
        var numeric = new NumericUpDown { Location = new Point(260, 148), Width = 90, Value = 42, Maximum = 1000 };
        numeric.ValueChanged += (_, _) => Say("NumericUpDown: " + numeric.Value);
        var domain = new DomainUpDown { Location = new Point(370, 148), Width = 120, Items = { "North", "East", "South", "West" }, Text = "North" };
        domain.SelectedItemChanged += (_, _) => Say("DomainUpDown: " + domain.Text);
        page.Controls.AddRange(new Control[] { label, link, button, check, radioOne, radioTwo, text, masked, multiline, numeric, domain });
        // A ToolTip (tooltips_class32): hover a control for its tip.
        var tips = new ToolTip();
        tips.SetToolTip(button, "A Button: click it to count clicks");
        tips.SetToolTip(check, "A CheckBox: Checked is " + check.Checked);
        tips.SetToolTip(text, "A TextBox: what you type shows in the status bar");
        tips.SetToolTip(numeric, "A NumericUpDown from 0 to 1000");
        return page;
    }

    static TabPage Lists()
    {
        var page = Page("Lists");
        var combo = new ComboBox { Location = new Point(12, 12), Width = 170 };
        combo.Items.AddRange(new object[] { "Apples", "Pears", "Plums", "Cherries" });
        combo.SelectedIndexChanged += (_, _) => Say("ComboBox: " + combo.SelectedItem);
        var dropList = new ComboBox { Location = new Point(12, 44), Width = 170, DropDownStyle = ComboBoxStyle.DropDownList };
        dropList.Items.AddRange(new object[] { "Small", "Medium", "Large" });
        dropList.SelectedIndex = 1;
        dropList.SelectedIndexChanged += (_, _) => Say("Drop-down list: " + dropList.SelectedItem);
        var list = new ListBox { Location = new Point(12, 80), Size = new Size(170, 120) };
        list.Items.AddRange(Enumerable.Range(1, 30).Select(i => (object)("List item " + i)).ToArray());
        list.SelectedIndexChanged += (_, _) => Say("ListBox: " + list.SelectedItem);
        var checkedList = new CheckedListBox { Location = new Point(12, 212), Size = new Size(170, 80), CheckOnClick = true };
        checkedList.Items.AddRange(new object[] { "Milk", "Bread", "Eggs", "Butter" });
        checkedList.ItemCheck += (_, e) => Say($"CheckedListBox: {checkedList.Items[e.Index]} {(e.NewValue == CheckState.Checked ? "checked" : "unchecked")}");
        var listView = new ListView { View = View.Details, FullRowSelect = true, GridLines = true, Location = new Point(200, 12), Size = new Size(300, 140) };
        listView.Columns.Add("Name", 140);
        listView.Columns.Add("Size", 70, HorizontalAlignment.Right);
        listView.Columns.Add("Type", 80);
        foreach (var (name, size, type) in new[] { ("readme.txt", "1 KB", "Text"), ("photo.png", "200 KB", "Image"), ("song.mp3", "4 MB", "Audio"),
            ("report.docx", "38 KB", "Document"), ("data.csv", "12 KB", "Text") })
            listView.Items.Add(new ListViewItem(new[] { name, size, type }));
        listView.SelectedIndexChanged += (_, _) => { if (listView.SelectedItems.Count > 0) Say("ListView: " + listView.SelectedItems[0].Text); };
        var tree = new TreeView { Location = new Point(200, 164), Size = new Size(300, 128) };
        var root = tree.Nodes.Add("Computer");
        var drive = root.Nodes.Add("Local Disk (C:)");
        drive.Nodes.Add("Program Files");
        drive.Nodes.Add("Users").Nodes.Add("Public");
        drive.Nodes.Add("Windows");
        root.Nodes.Add("Network");
        root.Expand();
        drive.Expand();
        tree.AfterSelect += (_, e) => Say("TreeView: " + e.Node.FullPath);
        page.Controls.AddRange(new Control[] { combo, dropList, list, checkedList, listView, tree });
        return page;
    }

    static TabPage Values()
    {
        var page = Page("Values");
        var progress = new ProgressBar { Location = new Point(12, 12), Width = 240, Value = 40 };
        var track = new TrackBar { Location = new Point(12, 44), Width = 240, Maximum = 100, TickFrequency = 10, Value = 40 };
        track.ValueChanged += (_, _) => { progress.Value = track.Value; Say("TrackBar: " + track.Value); };
        var hScroll = new HScrollBar { Location = new Point(12, 100), Width = 240, Maximum = 100 };
        var vScroll = new VScrollBar { Location = new Point(264, 12), Height = 120, Maximum = 100 };
        hScroll.ValueChanged += (_, _) => Say("HScrollBar: " + hScroll.Value);
        vScroll.ValueChanged += (_, _) => Say("VScrollBar: " + vScroll.Value);
        var picker = new DateTimePicker { Location = new Point(12, 132), Width = 240 };
        var calendar = new MonthCalendar { Location = new Point(300, 12) };
        picker.ValueChanged += (_, _) => { calendar.SetDate(picker.Value); Say("DateTimePicker: " + picker.Value.ToLongDateString()); };
        calendar.DateSelected += (_, e) => { picker.Value = e.Start; Say("MonthCalendar: " + e.Start.ToShortDateString()); };
        page.Controls.AddRange(new Control[] { progress, track, hScroll, vScroll, picker, calendar });
        return page;
    }

    static TabPage Containers()
    {
        var page = Page("Containers");
        var group = new GroupBox { Text = "GroupBox", Location = new Point(12, 12), Size = new Size(200, 90) };
        group.Controls.Add(new RadioButton { Text = "Inside a group", Location = new Point(12, 24), AutoSize = true, Checked = true });
        group.Controls.Add(new RadioButton { Text = "Another option", Location = new Point(12, 52), AutoSize = true });
        var panel = new Panel { BorderStyle = BorderStyle.Fixed3D, Location = new Point(12, 112), Size = new Size(200, 60) };
        panel.Controls.Add(new Label { Text = "A Panel with a 3-D border", AutoSize = true, Location = new Point(8, 8) });
        var flow = new FlowLayoutPanel { Location = new Point(12, 184), Size = new Size(200, 70), BorderStyle = BorderStyle.FixedSingle };
        for (int i = 1; i <= 5; i++) flow.Controls.Add(new Button { Text = "Flow " + i, Width = 56 });
        var table = new TableLayoutPanel { Location = new Point(230, 12), Size = new Size(270, 90), ColumnCount = 2, RowCount = 2,
            CellBorderStyle = TableLayoutPanelCellBorderStyle.Single };
        table.Controls.Add(new Label { Text = "Name", AutoSize = true }, 0, 0);
        table.Controls.Add(new TextBox { Text = "Ada", Dock = DockStyle.Fill }, 1, 0);
        table.Controls.Add(new Label { Text = "Role", AutoSize = true }, 0, 1);
        table.Controls.Add(new TextBox { Text = "Engineer", Dock = DockStyle.Fill }, 1, 1);
        var split = new SplitContainer { Location = new Point(230, 112), Size = new Size(270, 142), BorderStyle = BorderStyle.FixedSingle, SplitterDistance = 110 };
        split.Panel1.Controls.Add(new Label { Text = "Drag the splitter", AutoSize = true, Location = new Point(6, 6) });
        var picture = new PictureBox { Dock = DockStyle.Fill, BackColor = Color.SteelBlue };
        picture.Paint += (_, e) => { e.Graphics.FillEllipse(Brushes.Gold, 12, 12, 60, 60); e.Graphics.DrawString("PictureBox", SystemFonts.DefaultFont, Brushes.White, 12, 80); };
        split.Panel2.Controls.Add(picture);
        page.Controls.AddRange(new Control[] { group, panel, flow, table, split });
        return page;
    }

    static TabPage Data()
    {
        var page = Page("Data");
        var grid = new DataGridView { Location = new Point(12, 12), Size = new Size(300, 240), AllowUserToAddRows = false };
        grid.Columns.Add("fruit", "Fruit");
        grid.Columns.Add("qty", "Quantity");
        grid.Columns.Add("price", "Price");
        foreach (var (fruit, qty, price) in new[] { ("Apples", 3, 1.20), ("Pears", 5, 0.80), ("Plums", 12, 0.25), ("Cherries", 40, 0.05) })
            grid.Rows.Add(fruit, qty, price.ToString("0.00"));
        grid.CellValueChanged += (_, e) => { if (e.RowIndex >= 0) Say($"DataGridView: row {e.RowIndex + 1} changed"); };
        var inspected = new Button { Text = "Inspected button", Location = new Point(330, 228), Width = 170 };
        var properties = new PropertyGrid { Location = new Point(330, 12), Size = new Size(170, 206), SelectedObject = inspected };
        properties.PropertyValueChanged += (_, e) => Say("PropertyGrid: " + e.ChangedItem.Label + " changed");
        page.Controls.AddRange(new Control[] { grid, properties, inspected });
        return page;
    }

    static TabPage Windows(Form owner)
    {
        var page = Page("Windows");
        page.Controls.Add(new Label { Text = "Each button opens a test window.", AutoSize = true, Location = new Point(12, 12) });
        int y = 40;
        foreach (var (text, open) in new (string, Action)[] {
            ("Modal dialog (ShowDialog)", () => ModalDialog(owner)),
            ("Modeless window (owned)", () => ModelessWindow(owner)),
            ("Maximized window", () => MaximizedWindow(owner)),
            ("Resizable layout (Dock and Anchor)", () => LayoutWindow(owner)),
            ("Scrolling form (AutoScroll)", () => ScrollingWindow(owner)) })
        {
            var button = new Button { Text = text, Location = new Point(12, y), Width = 260 };
            button.Click += (_, _) => open();
            page.Controls.Add(button);
            y += 34;
        }
        return page;
    }

    // Every control of the gallery (ControlGallery.cs), one at a time, with a PropertyGrid over it: each of its
    // settings can be changed live, and its methods run from the buttons below the grid.
    static TabPage Playground()
    {
        var page = Page("Playground");
        var picker = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Location = new Point(12, 12), Width = 200 };
        picker.Items.AddRange(ControlGallery.Controls.Keys.OrderBy(name => name).Cast<object>().ToArray());
        var stage = new Panel { Location = new Point(12, 44), Size = new Size(300, 230), BorderStyle = BorderStyle.FixedSingle };
        var properties = new PropertyGrid { Location = new Point(324, 12), Size = new Size(180, 228) };
        var methods = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Location = new Point(324, 246), Width = 120 };
        var run = new Button { Text = "Run", Location = new Point(450, 245), Width = 54 };
        Control current = null;
        picker.SelectedIndexChanged += (_, _) =>
        {
            current?.Dispose();
            current = ControlGallery.Controls[(string)picker.SelectedItem]();
            current.Location = new Point(8, 8);
            stage.Controls.Add(current);
            properties.SelectedObject = current;
            methods.Items.Clear();
            methods.Items.AddRange(current.GetType().GetMethods(System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Instance)
                .Where(m => m.GetParameters().Length == 0 && !m.IsSpecialName && m.DeclaringType.IsSubclassOf(typeof(Control)) && m.Name != "Dispose")
                .Select(m => m.Name).Distinct().OrderBy(n => n).Cast<object>().ToArray());
            if (methods.Items.Count > 0) methods.SelectedIndex = 0;
            Say("Playground: " + picker.SelectedItem);
        };
        run.Click += (_, _) =>
        {
            if (current is null || methods.SelectedItem is null) return;
            try
            {
                object result = current.GetType().GetMethod((string)methods.SelectedItem, Type.EmptyTypes).Invoke(current, null);
                Say($"Playground: {methods.SelectedItem}() returned {result ?? "nothing"}");
            }
            catch (System.Reflection.TargetInvocationException e)
            {
                Say($"Playground: {methods.SelectedItem}() threw {e.InnerException?.GetType().Name}: {e.InnerException?.Message}");
            }
            properties.Refresh();
        };
        properties.PropertyValueChanged += (_, e) => Say($"Playground: {e.ChangedItem.Label} = {e.ChangedItem.Value}");
        page.Controls.AddRange(new Control[] { picker, stage, properties, methods, run });
        picker.SelectedIndex = picker.Items.IndexOf("Button");
        return page;
    }

    // ---------------------------------------------------------------- test windows
    static void ModalDialog(Form owner)
    {
        using var dialog = new Form { Text = "A modal dialog", ClientSize = new Size(300, 130), FormBorderStyle = FormBorderStyle.FixedDialog,
            StartPosition = FormStartPosition.CenterParent, MinimizeBox = false, MaximizeBox = false };
        var prompt = new Label { Text = "Your name:", AutoSize = true, Location = new Point(12, 16) };
        var name = new TextBox { Text = "Ada", Location = new Point(90, 12), Width = 190 };
        var ok = new Button { Text = "OK", DialogResult = DialogResult.OK, Location = new Point(124, 88) };
        var cancel = new Button { Text = "Cancel", DialogResult = DialogResult.Cancel, Location = new Point(206, 88) };
        dialog.Controls.AddRange(new Control[] { prompt, name, ok, cancel });
        dialog.AcceptButton = ok;
        dialog.CancelButton = cancel;
        Say("Modal dialog open");
        DialogResult result = dialog.ShowDialog(owner);
        Say(result == DialogResult.OK ? "Dialog: OK, hello " + name.Text : "Dialog: " + result);
    }

    static int modeless;
    static void ModelessWindow(Form owner)
    {
        int number = ++modeless;
        var window = new Form { Text = "Modeless window " + number, ClientSize = new Size(280, 120), Owner = owner, StartPosition = FormStartPosition.Manual,
            Location = new Point(owner.Left + 60 + 24 * number, owner.Top + 80 + 24 * number) };
        var counter = new Label { Text = "Owned by the main window; both stay usable.", AutoSize = true, Location = new Point(12, 12) };
        var close = new Button { Text = "Close", Location = new Point(12, 48) };
        close.Click += (_, _) => window.Close();
        window.Controls.AddRange(new Control[] { counter, close });
        window.FormClosed += (_, _) => Say($"Modeless window {number} closed");
        window.Show();
        Say($"Modeless window {number} open");
    }

    static void MaximizedWindow(Form owner)
    {
        var window = new Form { Text = "A maximized window (restore, drag and minimize it)", WindowState = FormWindowState.Maximized, Owner = owner };
        window.Controls.Add(new Label { Text = "Use the caption buttons, or drag the caption to restore.", AutoSize = true, Location = new Point(12, 12) });
        window.Show();
    }

    static void LayoutWindow(Form owner)
    {
        var window = new Form { Text = "Resize me: docked and anchored controls", ClientSize = new Size(420, 280), Owner = owner, MinimumSize = new Size(300, 200) };
        var top = new Label { Text = "Docked to the top", Dock = DockStyle.Top, Height = 28, TextAlign = ContentAlignment.MiddleCenter, BackColor = Color.LightSteelBlue };
        var left = new ListBox { Dock = DockStyle.Left, Width = 120 };
        left.Items.AddRange(new object[] { "Dock.Left", "follows", "the height" });
        var notes = new TextBox { Multiline = true, ScrollBars = ScrollBars.Vertical, Location = new Point(132, 40), Size = new Size(276, 180),
            Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right | AnchorStyles.Bottom, Text = "Anchored on all four sides: it grows with the window." };
        var close = new Button { Text = "Close", Location = new Point(332, 236), Anchor = AnchorStyles.Bottom | AnchorStyles.Right };
        close.Click += (_, _) => window.Close();
        window.Controls.AddRange(new Control[] { notes, close, left, top });
        window.Show();
    }

    static void ScrollingWindow(Form owner)
    {
        var window = new Form { Text = "AutoScroll: more controls than fit", ClientSize = new Size(300, 220), AutoScroll = true, Owner = owner };
        for (int i = 0; i < 16; i++)
            window.Controls.Add(new Button { Text = "Button " + (i + 1), Location = new Point(12 + (i % 2) * 260, 12 + i * 34), Width = 220 });
        window.Show();
    }
}
