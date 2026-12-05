// ReaLTaiizor (MIT; NuGet ReaLTaiizor): its Material theme, a MaterialForm with a tab selector over a tab
// control, an editors page (text box, combo box, switch, check box, buttons) and a list page, plus a Poison
// data grid on a third page. ?demo=ReaLTaiizorPoison: its Poison (Metro-style) theme, which needs no embedded
// fonts: a PoisonForm with tiles, a tab control, editors and a data grid.
using System;
using System.Drawing;
using System.Windows.Forms;
using ReaLTaiizor.Colors;
using ReaLTaiizor.Enum.Poison;
using ReaLTaiizor.Controls;
using ReaLTaiizor.Forms;
using ReaLTaiizor.Manager;
using ReaLTaiizor.Util;

static class ReaLTaiizorDemo
{
    public static Form Build(Action<string, Func<object>> step)
    {
        MaterialForm form = null;
        // Each step runs even after an earlier one failed, so the demo lists every failure and shows
        // what could be built; a step whose inputs an earlier failure left null is reported as skipped.
        void Do(string name, Func<object> body, params object[] needs) => SuiteDemos.Step(step, name, body, needs);

        Do("new MaterialForm", () => { form = new MaterialForm { Text = "ReaLTaiizor on Win32Web", ClientSize = new Size(760, 480) }; return form.GetType().Name; });
        Do("MaterialSkinManager (light, indigo)", () =>
        {
            var skin = MaterialSkinManager.Instance;
            skin.AddFormToManage(form);
            skin.Theme = MaterialSkinManager.Themes.LIGHT;
            skin.ColorScheme = new MaterialColorScheme(MaterialPrimary.Indigo500, MaterialPrimary.Indigo700, MaterialPrimary.Indigo100, MaterialAccent.Pink200, MaterialTextShade.WHITE);
            return skin.Theme;
        }, form);
        SuiteDemos.ShowEarly(step, form);

        MaterialTabControl tabs = null;
        Do("MaterialTabControl + MaterialTabSelector", () =>
        {
            tabs = new MaterialTabControl { Dock = DockStyle.Fill };
            var selector = new MaterialTabSelector { BaseTabControl = tabs, Dock = DockStyle.Top, Height = 48 };
            form.Controls.Add(tabs);
            form.Controls.Add(selector);
            return "added";
        }, form);

        Do("editors page (MaterialTextBox, ComboBox, Switch, CheckBox, Buttons)", () =>
        {
            var page = new System.Windows.Forms.TabPage("Details");
            int y = 16;
            page.Controls.Add(new MaterialTextBoxEdit { Hint = "Customer", Text = "Contoso", Location = new Point(16, y), Width = 260 });
            y += 64;
            var product = new MaterialComboBox { Hint = "Product", Location = new Point(16, y), Width = 260 };
            product.Items.AddRange(new object[] { "Widget", "Gadget", "Sprocket" });
            product.SelectedIndex = 0;
            page.Controls.Add(product);
            y += 64;
            page.Controls.Add(new MaterialSwitch { Text = "Priority", Checked = true, Location = new Point(16, y) });
            page.Controls.Add(new MaterialCheckBox { Text = "Invoice", Checked = true, Location = new Point(160, y) });
            y += 48;
            page.Controls.Add(new MaterialButton { Text = "Save", Location = new Point(16, y) });
            page.Controls.Add(new MaterialButton { Text = "Cancel", Type = MaterialButton.MaterialButtonType.Outlined, Location = new Point(120, y) });
            tabs.TabPages.Add(page);
            return $"{page.Controls.Count} controls";
        }, tabs);

        Do("list page (MaterialListView)", () =>
        {
            var page = new System.Windows.Forms.TabPage("Orders");
            var list = new MaterialListView { Dock = DockStyle.Fill, View = View.Details, FullRowSelect = true };
            list.Columns.Add("Customer", 160); list.Columns.Add("Product", 120); list.Columns.Add("Qty", 60);
            foreach (var o in SuiteDemos.Orders) list.Items.Add(new ListViewItem(new[] { o.customer, o.product, o.qty.ToString() }));
            page.Controls.Add(list);
            tabs.TabPages.Add(page);
            return $"{list.Items.Count} items";
        }, tabs);

        Do("grid page (PoisonDataGridView)", () =>
        {
            var page = new System.Windows.Forms.TabPage("Grid");
            var grid = new PoisonDataGridView { Dock = DockStyle.Fill, AllowUserToAddRows = false, AutoSizeColumnsMode = DataGridViewAutoSizeColumnsMode.Fill };
            grid.Columns.Add("customer", "Customer"); grid.Columns.Add("product", "Product"); grid.Columns.Add("price", "Price");
            foreach (var o in SuiteDemos.Orders) grid.Rows.Add(o.customer, o.product, o.price.ToString("C"));
            page.Controls.Add(grid);
            tabs.TabPages.Add(page);
            return $"{grid.Rows.Count} rows";
        }, tabs);
        return form;
    }

    public static Form BuildPoison(Action<string, Func<object>> step)
    {
        PoisonForm form = null;
        // Each step runs even after an earlier one failed, so the demo lists every failure and shows
        // what could be built; a step whose inputs an earlier failure left null is reported as skipped.
        void Do(string name, Func<object> body, params object[] needs) => SuiteDemos.Step(step, name, body, needs);

        Do("new PoisonForm (blue, light)", () => { form = new PoisonForm { Text = "ReaLTaiizor Poison", ClientSize = new Size(760, 480), Style = ColorStyle.Blue, Theme = ThemeStyle.Light }; return form.GetType().Name; });
        Do("PoisonTile row and PoisonProgressBar", () =>
        {
            int x = 20;
            foreach (var (text, style) in new[] { ("Orders", ColorStyle.Blue), ("Customers", ColorStyle.Green), ("Reports", ColorStyle.Orange) })
            {
                form.Controls.Add(new PoisonTile { Text = text, Style = style, Location = new Point(x, 64), Size = new Size(140, 72) });
                x += 150;
            }
            form.Controls.Add(new PoisonProgressBar { Value = 60, Location = new Point(490, 100), Size = new Size(240, 12) });
            return "added";
        }, form);
        SuiteDemos.ShowEarly(step, form);
        PoisonTabControl tabs = null;
        PoisonTabPage details = null;
        Do("PoisonTabControl with a Details page", () =>
        {
            tabs = new PoisonTabControl { Location = new Point(20, 150), Size = new Size(720, 310) };
            details = new PoisonTabPage { Text = "Details" };
            tabs.TabPages.Add(details);
            form.Controls.Add(tabs);
            return "added";
        }, form);
        // The editors, one step per control, so a failure names the control.
        int y = 16;
        void Row(string label, Func<Control> make) => Do("Poison editor row: " + label, () =>
        {
            Control editor = make();
            details.Controls.Add(new PoisonLabel { Text = label, Location = new Point(12, y + 2), AutoSize = true });
            editor.Location = new Point(110, y); editor.Width = 220; details.Controls.Add(editor);
            y += 40;
            return editor.GetType().Name;
        }, details);
        Row("Customer", () => new PoisonTextBox { Text = "Contoso" });
        Row("Product", () =>
        {
            var product = new PoisonComboBox();
            product.Items.AddRange(new object[] { "Widget", "Gadget", "Sprocket" });
            product.SelectedIndex = 0;
            return product;
        });
        Row("Due", () => new PoisonDateTime { Value = new DateTime(2026, 12, 5) });
        Row("Priority", () => new PoisonToggle { Checked = true });
        Row("Invoice", () => new PoisonCheckBox { Text = "Invoice", Checked = true });
        Do("PoisonButton (Save, Cancel)", () =>
        {
            details.Controls.Add(new PoisonButton { Text = "Save", Location = new Point(110, y) });
            details.Controls.Add(new PoisonButton { Text = "Cancel", Location = new Point(200, y) });
            return "added";
        }, details);
        Do("grid page (PoisonDataGridView)", () =>
        {
            var page = new PoisonTabPage { Text = "Orders" };
            var grid = new PoisonDataGridView { Dock = DockStyle.Fill, AllowUserToAddRows = false, AutoSizeColumnsMode = DataGridViewAutoSizeColumnsMode.Fill };
            grid.Columns.Add("customer", "Customer"); grid.Columns.Add("product", "Product"); grid.Columns.Add("qty", "Qty"); grid.Columns.Add("price", "Price");
            foreach (var o in SuiteDemos.Orders) grid.Rows.Add(o.customer, o.product, o.qty, o.price.ToString("C"));
            page.Controls.Add(grid);
            tabs.TabPages.Add(page);
            tabs.SelectedIndex = 0;
            return $"{grid.Rows.Count} rows";
        }, tabs);
        return form;
    }
}
