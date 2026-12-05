// Win32Web probe: the settings sweep (?control=<Name>&sweep=<first step>). It shows one gallery control
// (ControlGallery.cs) and then, one numbered step at a time, sets each of its public bool and enum properties
// to every value (then back), and calls each of its own public parameterless methods, repainting after each
// step. A managed exception is reported and the sweep goes on; a host gap ends the runtime (a JavaScript error
// unwinds wasm), so the runner (win32web/tools/sweep.mjs) reloads from the step after the last one reported.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Drawing;
using System.Linq;
using System.Reflection;
using System.Windows.Forms;

static class ControlSweep
{
    // Control's own settings worth sweeping on every control; the rest of Control's surface is shared plumbing.
    static readonly HashSet<string> ControlSettings = new() { "Enabled", "Visible", "RightToLeft", "Dock", "AllowDrop", "UseWaitCursor" };

    // Methods that end the test (dialogs, disposal) or only answer questions about the type.
    static readonly HashSet<string> SkippedMethods = new() { "Dispose", "ShowDialog", "GetType", "ToString", "GetHashCode", "Equals",
        "CreateObjRef", "GetLifetimeService", "InitializeLifetimeService", "CreateControl", "ResetBindings" };

    static bool Browsable(MemberInfo member) =>
        member.GetCustomAttribute<BrowsableAttribute>()?.Browsable != false &&
        member.GetCustomAttribute<ObsoleteAttribute>() is null &&
        member.GetCustomAttribute<EditorBrowsableAttribute>()?.State != EditorBrowsableState.Never;

    // The numbered steps for a control: (description, action).
    static List<(string, Action)> Steps(Control control)
    {
        var steps = new List<(string, Action)>();
        Type type = control.GetType();
        var properties = type.GetProperties(BindingFlags.Public | BindingFlags.Instance)
            .Where(p => p.CanRead && p.CanWrite && p.GetIndexParameters().Length == 0 && p.SetMethod.IsPublic && Browsable(p))
            .Where(p => p.PropertyType == typeof(bool) || p.PropertyType.IsEnum)
            .Where(p => p.DeclaringType.IsSubclassOf(typeof(Control)) || ControlSettings.Contains(p.Name))
            .OrderBy(p => p.Name, StringComparer.Ordinal);
        foreach (PropertyInfo property in properties)
        {
            object[] values = property.PropertyType == typeof(bool) ? new object[] { true, false }
                : Enum.GetValues(property.PropertyType).Cast<object>().Distinct().ToArray();
            foreach (object value in values)
            {
                PropertyInfo p = property;
                object v = value;
                steps.Add(($"{type.Name}.{p.Name} = {v}", () =>
                {
                    object original = p.GetValue(control);
                    try
                    {
                        p.SetValue(control, v);
                        Repaint(control);
                    }
                    finally
                    {
                        try { p.SetValue(control, original); } catch (Exception) { }
                        Repaint(control);
                    }
                }));
            }
        }
        var methods = type.GetMethods(BindingFlags.Public | BindingFlags.Instance)
            .Where(m => m.GetParameters().Length == 0 && !m.IsSpecialName && !m.ContainsGenericParameters && Browsable(m))
            .Where(m => m.DeclaringType.IsSubclassOf(typeof(Control)) && !SkippedMethods.Contains(m.Name))
            .OrderBy(m => m.Name, StringComparer.Ordinal);
        foreach (MethodInfo method in methods)
        {
            MethodInfo m = method;
            steps.Add(($"{type.Name}.{m.Name}()", () => { m.Invoke(control, null); Repaint(control); }));
        }
        return steps;
    }

    // Paints synchronously and drains the queue, so a failing paint is reported in its own step.
    static void Repaint(Control control)
    {
        Form form = control.FindForm();
        if (form is null || form.IsDisposed) return;
        form.Refresh();
        Application.DoEvents();
    }

    public static int Run(string name, int first, Action<string, Func<object>> step)
    {
        if (!ControlGallery.Controls.TryGetValue(name, out var create))
        {
            Console.WriteLine("Unknown control " + name);
            return 2;
        }
        Control control = create();
        control.Location = new Point(12, 12);
        var form = new Form { Text = "Sweep: " + name, ClientSize = new Size(360, 240) };
        form.Controls.Add(control);
        step("form.Show()", () => { form.Show(); return form.Visible; });
        var steps = Steps(control);
        Console.WriteLine($"SWEEP COUNT {steps.Count}");
        for (int i = first; i < steps.Count; i++)
        {
            var (description, action) = steps[i];
            Console.WriteLine($"SWEEP STEP {i} {description}");
            try
            {
                if (control.IsDisposed) { Console.WriteLine($"SWEEP FAIL {i} {description}: control disposed by an earlier step"); break; }
                action();
            }
            catch (Exception e)
            {
                Exception inner = e is TargetInvocationException { InnerException: not null } ? e.InnerException : e;
                // The whole chain of inner exceptions, each type and message (a TypeInitializationException's
                // cause is in its inner exception).
                var chain = new System.Text.StringBuilder($"{inner.GetType().Name}: {inner.Message}");
                for (Exception cause = inner.InnerException; cause is not null; cause = cause.InnerException)
                    chain.Append($" <- {cause.GetType().Name}: {cause.Message}");
                Console.WriteLine($"SWEEP FAIL {i} {description}: {chain}");
                // Where the innermost exception came from: its first stack frames.
                Exception root = inner;
                while (root.InnerException is not null) root = root.InnerException;
                if (root != inner || root is PlatformNotSupportedException)
                    Console.WriteLine($"SWEEP CAUSE {i} " + string.Join(" | ", (root.StackTrace ?? "").Split('\n').Take(6).Select(line => line.Trim())));
            }
        }
        Console.WriteLine("SWEEP DONE " + name);
        return 0;
    }
}
