// Krypton Toolkit (Krypton-Suite, BSD-3-Clause; NuGet Krypton.Toolkit, Krypton.Ribbon, Krypton.Navigator):
// a KryptonForm with a ribbon, a navigator with a grid page and an editors page, and a status strip.
using System;
using System.Drawing;
using System.Windows.Forms;
using Krypton.Navigator;
using Krypton.Ribbon;
using Krypton.Toolkit;

static class KryptonDemo
{
    public static Form Build(Action<string, Func<object>> step)
    {
        Form form = null;
        // Each step runs even after an earlier one failed, so the demo lists every failure and shows
        // what could be built; a step whose inputs an earlier failure left null is reported as skipped.
        void Do(string name, Func<object> body, params object[] needs) => SuiteDemos.Step(step, name, body, needs);

        Do("KryptonManager (Microsoft 365 Blue)", () => new KryptonManager { GlobalPaletteMode = PaletteMode.Microsoft365Blue }.GlobalPaletteMode);
        Do("new KryptonForm", () => { form = new KryptonForm { Text = "Krypton on Win32Web", ClientSize = new Size(760, 480) }; return form.GetType().Name; });
        // Without a KryptonForm, the Krypton controls still go on a standard form, to see how far they get.
        if (form == null)
            Do("fallback host: a standard Form (KryptonForm failed)", () => { form = new Form { Text = "Krypton controls on a standard Form", ClientSize = new Size(760, 480) }; return "created"; });

        SuiteDemos.ShowEarly(step, form);

        KryptonRibbon ribbon = null;
        Do("KryptonRibbon (Home: Clipboard, Orders)", () =>
        {
            ribbon = new KryptonRibbon();
            var home = new KryptonRibbonTab { Text = "Home" };
            ribbon.RibbonTabs.Add(home);
            ribbon.RibbonTabs.Add(new KryptonRibbonTab { Text = "View" });
            var clipboard = new KryptonRibbonGroup { TextLine1 = "Clipboard" };
            var clipboardButtons = new KryptonRibbonGroupTriple();
            clipboardButtons.Items.Add(new KryptonRibbonGroupButton { TextLine1 = "Paste", ButtonType = GroupButtonType.Split });
            clipboardButtons.Items.Add(new KryptonRibbonGroupButton { TextLine1 = "Cut" });
            clipboardButtons.Items.Add(new KryptonRibbonGroupButton { TextLine1 = "Copy" });
            clipboard.Items.Add(clipboardButtons);
            var orders = new KryptonRibbonGroup { TextLine1 = "Orders" };
            var orderButtons = new KryptonRibbonGroupTriple();
            orderButtons.Items.Add(new KryptonRibbonGroupButton { TextLine1 = "New", TextLine2 = "order" });
            orderButtons.Items.Add(new KryptonRibbonGroupButton { TextLine1 = "Approve" });
            orders.Items.Add(orderButtons);
            home.Groups.Add(clipboard);
            home.Groups.Add(orders);
            ribbon.QATButtons.Add(new KryptonRibbonQATButton { Text = "Save" });
            return $"{ribbon.RibbonTabs.Count} tabs";
        });

        KryptonDataGridView grid = null;
        Do("KryptonDataGridView (5 orders)", () =>
        {
            grid = new KryptonDataGridView { Dock = DockStyle.Fill, AllowUserToAddRows = false, AutoSizeColumnsMode = DataGridViewAutoSizeColumnsMode.Fill };
            grid.Columns.Add("customer", "Customer");
            grid.Columns.Add("product", "Product");
            grid.Columns.Add("qty", "Qty");
            grid.Columns.Add("price", "Price");
            grid.Columns.Add("date", "Date");
            foreach (var o in SuiteDemos.Orders) grid.Rows.Add(o.customer, o.product, o.qty, o.price.ToString("C"), o.date.ToShortDateString());
            return $"{grid.Rows.Count} rows";
        });

        // The editors page, one step per control, so a failure names the control.
        KryptonPanel editors = null;
        int y = 16;
        void Row(string label, Func<Control> make) => Do("Krypton editor row: " + label, () =>
        {
            Control editor = make();
            editors.Controls.Add(new KryptonLabel { Text = label, Location = new Point(16, y + 2), AutoSize = true });
            editor.Location = new Point(120, y);
            editor.Width = 200;
            editors.Controls.Add(editor);
            y += 34;
            return editor.GetType().Name;
        }, editors);
        Do("KryptonPanel (editors page)", () => { editors = new KryptonPanel { Dock = DockStyle.Fill }; return "created"; });
        Row("Customer", () => new KryptonTextBox { Text = "Contoso" });
        Row("Product", () =>
        {
            var product = new KryptonComboBox { DropDownStyle = ComboBoxStyle.DropDownList };
            product.Items.AddRange(new object[] { "Widget", "Gadget", "Sprocket" });
            product.SelectedIndex = 0;
            return product;
        });
        Row("Due", () => new KryptonDateTimePicker { Value = new DateTime(2026, 12, 5) });
        Row("Quantity", () => new KryptonNumericUpDown { Value = 12 });
        Row("Priority", () => new KryptonCheckBox { Text = "Priority", Checked = true });
        Do("KryptonButton (Save, Cancel)", () =>
        {
            editors.Controls.Add(new KryptonButton { Text = "Save", Location = new Point(120, y) });
            editors.Controls.Add(new KryptonButton { Text = "Cancel", Location = new Point(220, y) });
            return $"{editors.Controls.Count} controls";
        }, editors);

        KryptonNavigator navigator = null;
        Do("KryptonNavigator (Orders, Details)", () =>
        {
            navigator = new KryptonNavigator { Dock = DockStyle.Fill };
            var ordersPage = new KryptonPage { Text = "Orders", TextTitle = "Orders", UniqueName = "orders" };
            if (grid != null) ordersPage.Controls.Add(grid);
            var detailsPage = new KryptonPage { Text = "Details", TextTitle = "Details", UniqueName = "details" };
            if (editors != null) detailsPage.Controls.Add(editors);
            navigator.Pages.AddRange(new[] { ordersPage, detailsPage });
            return $"{navigator.Pages.Count} pages";
        });

        Do("form layout (navigator, ribbon, status strip)", () =>
        {
            var status = new StatusStrip { RenderMode = ToolStripRenderMode.ManagerRenderMode };
            status.Items.Add(new ToolStripStatusLabel("Ready"));
            if (navigator != null) form.Controls.Add(navigator);
            if (ribbon != null) form.Controls.Add(ribbon);
            form.Controls.Add(status);
            return $"{form.Controls.Count} controls on the form";
        }, form);
        return form;
    }
}
