// Win32Web probe: third-party WinForms suites (?demo=<Suite>). Each demo is one representative screen built
// in code (the suite's form, its ribbon or toolbar, a grid, editors and tabs), not the vendor's demo app.
// Compiled only when the suites' assemblies are supplied (-p:SuitePackages=<NuGet packages folder>; see
// win32web/demos/enterprise-suites.md). Steps report as the probe's do, so the first failure is named;
// "DEMO READY <Suite>" means the form is shown and the message loop is about to run.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;

static class SuiteDemos
{
    public static readonly Dictionary<string, Func<Action<string, Func<object>>, Form>> Demos = new(StringComparer.OrdinalIgnoreCase)
    {
#if SUITE_KRYPTON
        ["Krypton"] = KryptonDemo.Build,
#endif
#if SUITE_REALTAIIZOR
        ["ReaLTaiizor"] = ReaLTaiizorDemo.Build,
        ["ReaLTaiizorPoison"] = ReaLTaiizorDemo.BuildPoison,
#endif
    };

    public static int Run(string name, Action<string, Func<object>> step)
    {
        if (!Demos.TryGetValue(name, out var build))
        {
            Console.WriteLine("Unknown demo " + name + "; known: " + string.Join(", ", Demos.Keys));
            return 2;
        }
        Form form = build(step);
        if (form == null) { Console.WriteLine("DEMO FAILED " + name); return 1; }
        if (!form.Visible) step("form.Show()", () => { form.Show(); return form.Visible; });
        step("form.Handle", () => $"0x{form.Handle:x} {form.Bounds}");
        Console.WriteLine("DEMO READY " + name);
        Application.Run(form);
        return 0;
    }

    // A demo step: the probe's step, plus the failure's full exception (DETAIL), or SKIP when a value an
    // earlier step should have made is missing.
    public static void Step(Action<string, Func<object>> step, string name, Func<object> body, object[] needs)
    {
        if (Array.IndexOf(needs, null) >= 0) { Console.WriteLine("SKIP  " + name + ": an earlier step failed"); return; }
        step(name, () => { try { return body(); } catch (Exception e) { Console.WriteLine("DETAIL " + e); throw; } });
        // Once the form is on screen, paint after each step: a later host error ends the runtime, and the
        // screenshot then shows how far the screen got.
        if (shown != null) Application.DoEvents();
    }

    static Form shown;
    // Shows the demo's form before the rest of its content is added (adding controls to a shown form is
    // ordinary WinForms), so a failure later in the demo still leaves a screen to look at.
    public static void ShowEarly(Action<string, Func<object>> step, Form form)
    {
        if (form == null) return;
        step("form.Show() (early)", () => { form.Show(); shown = form; Application.DoEvents(); return form.Visible; });
    }

    // Sample rows shared by the demos' grids.
    public static readonly (string customer, string product, int qty, decimal price, DateTime date)[] Orders =
    {
        ("Contoso", "Widget", 12, 4.50m, new DateTime(2026, 11, 2)),
        ("Fabrikam", "Gadget", 3, 19.99m, new DateTime(2026, 11, 9)),
        ("Northwind", "Sprocket", 40, 0.75m, new DateTime(2026, 11, 17)),
        ("Tailspin", "Gizmo", 7, 12.00m, new DateTime(2026, 11, 23)),
        ("Woodgrove", "Widget", 25, 4.50m, new DateTime(2026, 12, 1)),
    };
}
