// Win32Web probe on the CoreCLR browser runtime (.NET 12, this fork).
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

static class Program
{
    delegate nint WndProcDelegate(nint hwnd, uint msg, nint wparam, nint lparam);
    delegate double MixedDelegate(long a, float b, double c, int d);

    [DllImport("callback")] static extern nint CallWndProc(nint proc, nint hwnd, uint msg, nint wparam, nint lparam);
    [DllImport("callback")] static extern double CallMixed(nint proc);
    static WndProcDelegate keep;
    static int instanceCalls;
    sealed class Holder { public nint Proc(nint h, uint m, nint w, nint l) { instanceCalls++; return h + (nint)m + w + l; } }

    static void Step(string name, Func<object> body)
    {
        try { Console.WriteLine($"OK    {name}: {body()}"); }
        catch (Exception e)
        {
            var inner = e;
            while (inner.InnerException != null) inner = inner.InnerException;
            Console.WriteLine($"FAIL  {name}: {inner.GetType().Name}: {inner.Message}");
        }
    }

    // Every WinForms app's Main is [STAThread]; Win32Web's runtime reports the main thread as an STA for it.
    [STAThread]
    static int Main()
    {
        Console.WriteLine($"Runtime: {RuntimeInformation.FrameworkDescription}");
        // Mono's blocker: an ordinary delegate over an instance method as a native function pointer
        // (how WinForms' NativeWindow makes its WNDPROC), then called back through that pointer.
        Step("GetFunctionPointerForDelegate(instance delegate)", () =>
        {
            keep = new Holder().Proc;
            nint fp = Marshal.GetFunctionPointerForDelegate(keep);
            return $"0x{fp:x}";
        });
        Step("call back through it (GetDelegateForFunctionPointer)", () =>
        {
            nint fp = Marshal.GetFunctionPointerForDelegate(keep);
            var back = Marshal.GetDelegateForFunctionPointer<WndProcDelegate>(fp);
            return $"{back(1, 2, 3, 4)} (expected 10), instance calls={instanceCalls}";
        });
        Step("native C calls the delegate (WNDPROC shape)", () =>
        {
            nint fp = Marshal.GetFunctionPointerForDelegate(keep);
            return $"{CallWndProc(fp, 100, 0x000F, 20, 30)} (expected 165), instance calls={instanceCalls}";
        });
        Step("same delegate, same pointer", () => Marshal.GetFunctionPointerForDelegate(keep) == Marshal.GetFunctionPointerForDelegate(keep));
        Step("native C calls a delegate with i64/f32/f64/i32", () =>
        {
            MixedDelegate mixed = (a, b, c, d) => a / 1000000 + b + c + d;
            GC.KeepAlive(mixed);
            nint fp = Marshal.GetFunctionPointerForDelegate(mixed);
            double r = CallMixed(fp);
            GC.KeepAlive(mixed);
            return $"{r} (expected {5000000000L / 1000000 + 1.5f + 2.25 + -7})";
        });
        Step("non-blittable delegate is refused clearly", () =>
        {
            try { Marshal.GetFunctionPointerForDelegate(new Func<int, string>(n => n.ToString())); }
            catch (NotSupportedException e) { return "refused: " + e.Message; }
            throw new InvalidOperationException("a non-blittable delegate became a function pointer");
        });
        Step("main thread apartment ([STAThread] Main)", () => System.Threading.Thread.CurrentThread.GetApartmentState());
        Step("load System.Windows.Forms", () => typeof(Form).Assembly.FullName);
        Step("Color/Rectangle (managed)", () => Rectangle.Inflate(new Rectangle(0, 0, 10, 10), 2, 2));
        // As the .NET WinForms templates' ApplicationConfiguration.Initialize does, when the page asks for
        // it (?highdpi=SystemAware): the app opts into DPI awareness before creating any window.
        string highDpi = Environment.GetEnvironmentVariable("WIN32WEB_HIGHDPI");
        if (!string.IsNullOrEmpty(highDpi))
            Step("Application.SetHighDpiMode(" + highDpi + ")", () => Application.SetHighDpiMode(Enum.Parse<HighDpiMode>(highDpi)));
        Step("Application.EnableVisualStyles", () => { Application.EnableVisualStyles(); return "done"; });
        Step("Application.SetCompatibleTextRenderingDefault", () => { Application.SetCompatibleTextRenderingDefault(false); return "done"; });
        // An exception in a window procedure goes to Application.ThreadException (WinForms' default would
        // open ThreadExceptionDialog). Report it, so the probe shows the first failure rather than the dialog's.
        Application.ThreadException += (_, e) => Console.WriteLine("ThreadException: " + e.Exception);
        Form form = null;
        // ?control=<Name>: the control gallery (ControlGallery.cs) instead of the probe's own form.
        string galleryControl = Environment.GetEnvironmentVariable("WIN32WEB_CONTROL");
        // ?control=<Name>&sweep=<first step>: the settings sweep (ControlSweep.cs) over that control instead.
        string sweepFrom = Environment.GetEnvironmentVariable("WIN32WEB_SWEEP");
        if (!string.IsNullOrEmpty(galleryControl) && !string.IsNullOrEmpty(sweepFrom))
            return ControlSweep.Run(galleryControl, int.Parse(sweepFrom), Step);
        if (!string.IsNullOrEmpty(galleryControl)) return ControlGallery.Run(galleryControl, Step);
        // ?demo=opengl: an OpenTK GLControl drawing with OpenGL (GLDemo.cs), on WebGL2.
        if (Environment.GetEnvironmentVariable("WIN32WEB_DEMO") == "opengl")
        {
            int.TryParse(Environment.GetEnvironmentVariable("WIN32WEB_SPRITES"), out int sprites);
            bool cpu = Environment.GetEnvironmentVariable("WIN32WEB_SPRITEMODE") == "cpu";
            bool idle = Environment.GetEnvironmentVariable("WIN32WEB_LOOP") == "idle";
            Step("OpenGL demo", () => { form = GLDemo.Create(string.IsNullOrEmpty(Environment.GetEnvironmentVariable("WIN32WEB_SPRITES")) ? 2000 : sprites, cpu, idle); return form.Text; });
            Step("OpenGL demo Show()", () => { form.Show(); return form.Visible; });
            Console.WriteLine("OPENGL DEMO READY");
            Application.Run(form);
            return 0;
        }
        // The default page: the showcase (Showcase.cs), every control Win32Web runs and its test windows.
        // ?demo=basic keeps the probe's original one-form test below.
        if (Environment.GetEnvironmentVariable("WIN32WEB_DEMO") != "basic")
        {
            Step("showcase", () => { form = Showcase.Create(); return form.Text; });
            Step("showcase.Show()", () => { form.Show(); return form.Visible; });
            Console.WriteLine("SHOWCASE READY");
            Application.Run(form);
            return 0;
        }
        Step("new Form()", () => { form = new Form { Text = "Hello from Win32Web", ClientSize = new Size(360, 144) }; return form.Text; });
        Step("add Label and Button", () =>
        {
            var label = new Label { Text = "A real WinForms Label", Location = new Point(12, 12), AutoSize = true };
            var button = new Button { Text = "OK", Location = new Point(12, 48) };
            // Input check: each click counts in the label (and in the probe's log).
            int clicks = 0;
            button.Click += (_, _) =>
            {
                clicks++;
                label.Text = $"Clicked {clicks} time{(clicks == 1 ? "" : "s")}";
                Console.WriteLine("Button.Click " + clicks);
            };
            // A modal dialog from a click handler: ShowDialog runs a nested message loop inside the
            // button's window procedure, which must suspend while it waits (JSPI), like the main loop.
            var dialogButton = new Button { Text = "Dialog...", Location = new Point(100, 48) };
            dialogButton.Click += (_, _) =>
            {
                using var dialog = new Form { Text = "A modal dialog", ClientSize = new Size(240, 96), StartPosition = FormStartPosition.CenterParent };
                var ok = new Button { Text = "OK", Location = new Point(12, 48), DialogResult = DialogResult.OK };
                dialog.Controls.Add(ok);
                dialog.AcceptButton = ok;
                Console.WriteLine("ShowDialog: opening");
                DialogResult result = dialog.ShowDialog(form);
                Console.WriteLine("ShowDialog returned " + result);
                label.Text = "Dialog closed: " + result;
            };
            form.Controls.Add(label);
            form.Controls.Add(button);
            form.Controls.Add(dialogButton);
            return form.Controls.Count;
        });
        Step("form.Handle (CreateWindowEx + WNDPROC)", () => $"0x{form.Handle:x}");
        Step("form.Show()", () => { form.Show(); return form.Visible; });
        // The app's message loop, as every WinForms app runs it. GetMessageW suspends the app (JSPI)
        // while the queue is empty, so the page stays responsive; closing the form ends the loop.
        // ?run=0 instead pumps once (Application.DoEvents) and returns.
        if (Environment.GetEnvironmentVariable("WIN32WEB_RUN") == "0")
        {
            Step("Application.DoEvents (paint)", () => { Application.DoEvents(); return "done"; });
            return 0;
        }
        Console.WriteLine("Application.Run: running the message loop");
        Application.Run(form);
        Console.WriteLine("Application.Run returned");
        return 0;
    }
}
