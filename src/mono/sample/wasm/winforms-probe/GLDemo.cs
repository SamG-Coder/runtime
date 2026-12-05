// Win32Web probe: an OpenTK 4 GLControl in a WinForms form (?demo=opengl). Ordinary OpenTK code, as it
// is written for Windows: nothing here knows it runs in a browser. The GLControl reparents a GLFW
// window into itself (glfw3.dll is glfw-host.mjs, its context WebGL2 through opengl-host.mjs).
//
// It draws, every timer tick:
//   - a textured quad spinning in the middle (a texture uploaded once from managed memory);
//   - the render loop (?loop=): timer (default), a WinForms Timer ticking as fast as it can, or idle, the
//     classic game loop: Application.Idle renders frame after frame while PeekMessage finds no message;
//   - N sprites around it (?sprites=N, default 2000), in one of two ways (?spritemode=):
//       instanced (default): one instanced draw, per-sprite data uploaded once, animated on the GPU;
//       cpu: a sprite batch as MonoGame's SpriteBatch does it, every vertex written by the CPU and the
//            whole vertex buffer re-uploaded each frame (glBufferSubData from a managed array).
// The form's status label shows frames per second as the app measures them (Stopwatch).
using System;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using OpenTK.Graphics.OpenGL4;
using OpenTK.Mathematics;
using OpenTK.Windowing.Common;
using OpenTK.GLControl;

static class GLDemo
{
    const string VertexShader = @"#version 330 core
layout(location = 0) in vec2 aCorner;      // unit quad corner, -1..1
layout(location = 1) in vec4 aSprite;      // instanced: x, y, size, phase (cpu mode: x, y, u, v)
uniform mat4 uTransform;
uniform float uTime;
uniform int uMode;                         // 0: the spinning quad, 1: instanced sprites, 2: cpu-written vertices
out vec2 vUv;
out vec3 vTint;
void main()
{
    if (uMode == 0) {
        vUv = aCorner * 0.5 + 0.5;
        vTint = vec3(1.0);
        gl_Position = uTransform * vec4(aCorner * 0.45, 0.0, 1.0);
    } else if (uMode == 1) {
        float angle = uTime * (0.5 + aSprite.w) + aSprite.w * 6.2831;
        vec2 center = aSprite.xy + 0.05 * vec2(cos(angle), sin(angle));
        vUv = aCorner * 0.5 + 0.5;
        vTint = 0.5 + 0.5 * vec3(sin(aSprite.w * 6.0), sin(aSprite.w * 6.0 + 2.0), sin(aSprite.w * 6.0 + 4.0));
        gl_Position = vec4(center + aCorner * aSprite.z, 0.0, 1.0);
    } else {
        vUv = aSprite.zw;
        vTint = vec3(0.8, 0.9, 1.0);
        gl_Position = vec4(aSprite.xy, 0.0, 1.0);
    }
}";
    const string FragmentShader = @"#version 330 core
in vec2 vUv;
in vec3 vTint;
uniform sampler2D uTexture;
out vec4 fragColor;
void main()
{
    fragColor = texture(uTexture, vUv) * vec4(vTint, 1.0);
}";

    [StructLayout(LayoutKind.Sequential)]
    struct NativeMessage { public IntPtr Window; public uint Message; public IntPtr WParam, LParam; public uint Time; public int X, Y; }

    [DllImport("USER32.dll", EntryPoint = "PeekMessageW", ExactSpelling = true)]
    static extern int PeekMessage(out NativeMessage message, IntPtr window, uint first, uint last, uint remove);

    // True while the thread's message queue is empty (PM_NOREMOVE).
    static bool IsApplicationIdle() => PeekMessage(out _, IntPtr.Zero, 0, 0, 0) == 0;

    public static Form Create(int sprites, bool cpuSprites, bool idleLoop = false)
    {
        var form = new Form { Text = "OpenTK GLControl on Win32Web", ClientSize = new Size(800, 560), StartPosition = FormStartPosition.CenterScreen };
        var glControl = new GLControl(new GLControlSettings
        {
            API = ContextAPI.OpenGL,
            APIVersion = new Version(3, 3),
            Profile = ContextProfile.Core,
            Flags = ContextFlags.ForwardCompatible,
        }) { Dock = DockStyle.Fill };
        var status = new Label { Dock = DockStyle.Bottom, Height = 24, TextAlign = ContentAlignment.MiddleLeft, Text = "Starting..." };
        var spin = new CheckBox { Text = "Spin", Checked = true, Dock = DockStyle.Top, Height = 24 };
        form.Controls.Add(glControl);
        form.Controls.Add(spin);
        form.Controls.Add(status);

        int program = 0, texture = 0, quadVao = 0, spriteVao = 0, spriteBuffer = 0, uTransform = -1, uTime = -1, uMode = -1;
        float[] spriteVertices = cpuSprites ? new float[sprites * 6 * 4] : null;
        float[] spriteData = new float[sprites * 4];
        var random = new Random(7);
        for (int i = 0; i < sprites; i++)
        {
            spriteData[4 * i] = (float)(random.NextDouble() * 2 - 1);
            spriteData[4 * i + 1] = (float)(random.NextDouble() * 2 - 1);
            spriteData[4 * i + 2] = 0.01f + (float)random.NextDouble() * 0.02f;
            spriteData[4 * i + 3] = (float)random.NextDouble();
        }
        var clock = Stopwatch.StartNew();
        double angle = 0, lastTime = 0, fpsWindowStart = 0;
        int framesInWindow = 0;
        double renderSeconds = 0; // time inside Render this window: the frame's own cost, without the loop's waits

        form.Load += (_, _) =>
        {
            glControl.MakeCurrent();
            Console.WriteLine("GLDemo: " + GL.GetString(StringName.Version) + " / " + GL.GetString(StringName.Renderer));
            Step("shaders", () => program = CreateProgram());
            Step("uniforms", () =>
            {
                uTransform = GL.GetUniformLocation(program, "uTransform");
                uTime = GL.GetUniformLocation(program, "uTime");
                uMode = GL.GetUniformLocation(program, "uMode");
                GL.UseProgram(program);
                GL.Uniform1(GL.GetUniformLocation(program, "uTexture"), 0);
            });

            // A 256 x 256 RGBA texture made in managed memory and uploaded once.
            const int size = 256;
            var pixels = new byte[size * size * 4];
            for (int y = 0; y < size; y++)
                for (int x = 0; x < size; x++)
                {
                    int o = 4 * (y * size + x);
                    bool check = ((x / 32) + (y / 32)) % 2 == 0;
                    pixels[o] = (byte)(check ? 255 : x);
                    pixels[o + 1] = (byte)(check ? 200 : y);
                    pixels[o + 2] = (byte)(check ? 64 : 255 - x);
                    pixels[o + 3] = 255;
                }
            Step("texture", () => UploadTexture(pixels, size));
            Step("buffers", () => CreateBuffers());
            GL.Enable(EnableCap.Blend);
            GL.BlendFunc(BlendingFactor.SrcAlpha, BlendingFactor.OneMinusSrcAlpha);
            Console.WriteLine($"GLDemo: ready, {sprites} sprites ({(cpuSprites ? "cpu sprite batch" : "instanced")}), GL error {GL.GetError()}");
        };
        void UploadTexture(byte[] pixels, int size)
        {
            texture = GL.GenTexture();
            GL.ActiveTexture(TextureUnit.Texture0);
            GL.BindTexture(TextureTarget.Texture2D, texture);
            GL.TexImage2D(TextureTarget.Texture2D, 0, PixelInternalFormat.Rgba, size, size, 0, PixelFormat.Rgba, PixelType.UnsignedByte, pixels);
            GL.TexParameter(TextureTarget.Texture2D, TextureParameterName.TextureMinFilter, (int)TextureMinFilter.LinearMipmapLinear);
            GL.TexParameter(TextureTarget.Texture2D, TextureParameterName.TextureMagFilter, (int)TextureMagFilter.Linear);
            GL.GenerateMipmap(GenerateMipmapTarget.Texture2D);
        }
        void CreateBuffers()
        {

            float[] corners = { -1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1 };
            int cornerBuffer = GL.GenBuffer();
            GL.BindBuffer(BufferTarget.ArrayBuffer, cornerBuffer);
            GL.BufferData(BufferTarget.ArrayBuffer, corners.Length * sizeof(float), corners, BufferUsageHint.StaticDraw);
            quadVao = GL.GenVertexArray();
            GL.BindVertexArray(quadVao);
            GL.EnableVertexAttribArray(0);
            GL.VertexAttribPointer(0, 2, VertexAttribPointerType.Float, false, 2 * sizeof(float), 0);

            spriteVao = GL.GenVertexArray();
            GL.BindVertexArray(spriteVao);
            spriteBuffer = GL.GenBuffer();
            if (cpuSprites)
            {
                GL.BindBuffer(BufferTarget.ArrayBuffer, spriteBuffer);
                GL.BufferData(BufferTarget.ArrayBuffer, spriteVertices.Length * sizeof(float), IntPtr.Zero, BufferUsageHint.StreamDraw);
                GL.EnableVertexAttribArray(1);
                GL.VertexAttribPointer(1, 4, VertexAttribPointerType.Float, false, 4 * sizeof(float), 0);
            }
            else
            {
                GL.BindBuffer(BufferTarget.ArrayBuffer, cornerBuffer);
                GL.EnableVertexAttribArray(0);
                GL.VertexAttribPointer(0, 2, VertexAttribPointerType.Float, false, 2 * sizeof(float), 0);
                GL.BindBuffer(BufferTarget.ArrayBuffer, spriteBuffer);
                GL.BufferData(BufferTarget.ArrayBuffer, spriteData.Length * sizeof(float), spriteData, BufferUsageHint.StaticDraw);
                GL.EnableVertexAttribArray(1);
                GL.VertexAttribPointer(1, 4, VertexAttribPointerType.Float, false, 4 * sizeof(float), 0);
                GL.VertexAttribDivisor(1, 1);
            }
        }

        void Render()
        {
            double now = clock.Elapsed.TotalSeconds;
            long renderStart = Stopwatch.GetTimestamp();
            if (spin.Checked) angle += (now - lastTime) * 1.5;
            lastTime = now;
            glControl.MakeCurrent();
            GL.Viewport(0, 0, glControl.ClientSize.Width, glControl.ClientSize.Height);
            GL.ClearColor(0.08f, 0.1f, 0.16f, 1f);
            GL.Clear(ClearBufferMask.ColorBufferBit);
            GL.UseProgram(program);
            GL.Uniform1(uTime, (float)now);

            if (sprites > 0)
            {
                GL.BindVertexArray(spriteVao);
                if (cpuSprites)
                {
                    FillSpriteBatch(spriteVertices, spriteData, (float)now);
                    GL.Uniform1(uMode, 2);
                    GL.BindBuffer(BufferTarget.ArrayBuffer, spriteBuffer);
                    GL.BufferSubData(BufferTarget.ArrayBuffer, IntPtr.Zero, spriteVertices.Length * sizeof(float), spriteVertices);
                    GL.DrawArrays(PrimitiveType.Triangles, 0, sprites * 6);
                }
                else
                {
                    GL.Uniform1(uMode, 1);
                    GL.DrawArraysInstanced(PrimitiveType.Triangles, 0, 6, sprites);
                }
            }

            float aspect = glControl.ClientSize.Height == 0 ? 1 : glControl.ClientSize.Width / (float)glControl.ClientSize.Height;
            Matrix4 transform = Matrix4.CreateRotationZ((float)angle) * Matrix4.CreateScale(1 / aspect, 1, 1);
            GL.Uniform1(uMode, 0);
            GL.UniformMatrix4(uTransform, false, ref transform);
            GL.BindVertexArray(quadVao);
            GL.DrawArrays(PrimitiveType.Triangles, 0, 6);
            // The frame's own cost: its GL calls and CPU work, without the swap (which waits for the display).
            renderSeconds += Stopwatch.GetElapsedTime(renderStart).TotalSeconds;
            glControl.SwapBuffers();

            framesInWindow++;
            if (now - fpsWindowStart >= 1)
            {
                double fps = framesInWindow / (now - fpsWindowStart);
                double renderMs = 1000 * renderSeconds / framesInWindow;
                status.Text = $"{fps:F1} fps, {renderMs:F2} ms/frame rendering (app-measured), {(idleLoop ? "idle loop" : "timer")}  |  {sprites} sprites, {(cpuSprites ? "cpu sprite batch" : "instanced")}  |  {glControl.ClientSize.Width}x{glControl.ClientSize.Height}";
                Console.WriteLine($"GLDemo fps={fps:F1} renderMs={renderMs:F2} loop={(idleLoop ? "idle" : "timer")} sprites={sprites} mode={(cpuSprites ? "cpu" : "instanced")}");
                framesInWindow = 0;
                renderSeconds = 0;
                fpsWindowStart = now;
            }
        }
        glControl.Paint += (_, _) => Render();

        // The render loop: a timer as fast as the message loop allows, drawing one frame per tick. (Not
        // glControl.Invalidate(): GLControl is covered by its GLFW child window, and a WS_CLIPCHILDREN window's
        // update region leaves its visible children out, so it would get no WM_PAINT; as on Windows.)
        if (idleLoop)
        {
            // The game loop: render while no message is waiting, then let the message loop handle what arrived.
            bool shown = false;
            form.Shown += (_, _) => shown = true;
            Application.Idle += (_, _) => { while (shown && !form.IsDisposed && IsApplicationIdle()) Render(); };
        }
        else
        {
            var timer = new Timer { Interval = 1 };
            timer.Tick += (_, _) => Render();
            form.Shown += (_, _) => timer.Start();
            form.FormClosed += (_, _) => timer.Stop();
        }
        return form;
    }

    // Runs one setup step, reporting where a failure happened.
    static void Step(string name, Action body)
    {
        try { body(); }
        catch (Exception e) { throw new InvalidOperationException("GLDemo setup step '" + name + "' failed", e); }
    }

    // Six vertices (x, y, u, v) per sprite, written by the CPU every frame (MonoGame SpriteBatch style).
    static void FillSpriteBatch(float[] vertices, float[] sprites, float time)
    {
        int count = sprites.Length / 4, o = 0;
        for (int i = 0; i < count; i++)
        {
            float phase = sprites[4 * i + 3], a = time * (0.5f + phase) + phase * 6.2831f;
            float x = sprites[4 * i] + 0.05f * MathF.Cos(a), y = sprites[4 * i + 1] + 0.05f * MathF.Sin(a), s = sprites[4 * i + 2];
            float x0 = x - s, x1 = x + s, y0 = y - s, y1 = y + s;
            vertices[o++] = x0; vertices[o++] = y0; vertices[o++] = 0; vertices[o++] = 0;
            vertices[o++] = x1; vertices[o++] = y0; vertices[o++] = 1; vertices[o++] = 0;
            vertices[o++] = x0; vertices[o++] = y1; vertices[o++] = 0; vertices[o++] = 1;
            vertices[o++] = x1; vertices[o++] = y0; vertices[o++] = 1; vertices[o++] = 0;
            vertices[o++] = x1; vertices[o++] = y1; vertices[o++] = 1; vertices[o++] = 1;
            vertices[o++] = x0; vertices[o++] = y1; vertices[o++] = 0; vertices[o++] = 1;
        }
    }

    static int CreateProgram()
    {
        int Compile(ShaderType type, string source)
        {
            int shader = GL.CreateShader(type);
            GL.ShaderSource(shader, source);
            GL.CompileShader(shader);
            GL.GetShader(shader, ShaderParameter.CompileStatus, out int ok);
            if (ok == 0) throw new InvalidOperationException(type + ": " + GL.GetShaderInfoLog(shader));
            return shader;
        }
        int vs = Compile(ShaderType.VertexShader, VertexShader), fs = Compile(ShaderType.FragmentShader, FragmentShader);
        int program = GL.CreateProgram();
        GL.AttachShader(program, vs);
        GL.AttachShader(program, fs);
        GL.LinkProgram(program);
        GL.GetProgram(program, GetProgramParameterName.LinkStatus, out int linked);
        if (linked == 0) throw new InvalidOperationException("link: " + GL.GetProgramInfoLog(program));
        GL.DeleteShader(vs);
        GL.DeleteShader(fs);
        return program;
    }
}
