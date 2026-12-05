// Replays every dashed-pen draw GdiPlusRecorder recorded on Windows (recorded-dashes.json.gz, from
// "GdiPlusRecorder dashes") through win32web/win32-host/src/gdiplus-host.mjs's flat API and compares
// the stored 32bppPARGB pixels bit for bit.
//
//   node src/mono/sample/wasm/winforms-probe/tools/GdiPlusRecorder/verify-dashes.mjs [recording.json(.gz)] [--list]
//
// The replay makes the same calls the recorder made: GdipCreateBitmapFromScan0 (48x48 PARGB),
// GdipGetImageGraphicsContext, GdipSetSmoothingMode, GdipSetPixelOffsetMode, GdipCreatePen1 (UnitWorld),
// GdipSetPenDashStyle or GdipSetPenDashArray, GdipSetPenDashOffset, GdipSetPenDashCap197819, then
// GdipDrawLine, GdipDrawLines(I) or GdipDrawRectangle(I), and reads the bitmap through GdipBitmapLockBits.
// A case the host does not implement throws a named error; those are counted separately from
// mismatches, by reason. Exit status 1 when any implemented dashed case differs.
// The recording also holds the same figures with solid pens (DashStyle 0) as a baseline. They go
// through the host's existing solid-stroke rules, whose known differences (widths between 1 and 2,
// wide diagonal pens, antialiasing, a few fractional thin lines) are reported but do not fail the run.
// With --list, every mismatching case is printed.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
const { createGdiplusHost } = await import(new URL("../../../../../../../win32web/win32-host/src/gdiplus-host.mjs", import.meta.url));

const args = process.argv.slice(2);
const list = args.includes("--list");
const file = args.find(a => !a.startsWith("--")) ?? fileURLToPath(new URL("recorded-dashes.json.gz", import.meta.url));
const bytes = readFileSync(file);
const recording = JSON.parse((file.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("utf8"));

// Guest memory: the first page holds the call arguments; bitmaps grow the memory past it.
const memory = new WebAssembly.Memory({ initial: 1 });
const state = { memory };
const { registry } = createGdiplusHost({ gdi: { drawingTarget() { throw Error("no HDC in this replay"); } }, strictApproximations: false, onApproximation: () => { } });
const call = (name, ...args) => {
    const status = registry["gdiplus!" + name](state, ...args);
    if (status !== 0 && status !== undefined) throw Error("gdiplus!" + name + " returned status " + status);
};
const u32 = () => new Uint32Array(memory.buffer);
const f32 = () => new Float32Array(memory.buffer);
const i32 = () => new Int32Array(memory.buffer);
const Out = 16, Input = 32, Data = 64, Values = 256;
const Pargb = 0x000E200B, size = recording.size;
u32()[Input / 4] = 1;
call("GdiplusStartup", Out, Input, 0);

function replay(c) {
    call("GdipCreateBitmapFromScan0", size, size, 0, Pargb, 0, Out);
    const bitmap = u32()[Out / 4];
    try {
        call("GdipGetImageGraphicsContext", bitmap, Out);
        const graphics = u32()[Out / 4];
        call("GdipSetSmoothingMode", graphics, c.smoothing);
        call("GdipSetPixelOffsetMode", graphics, c.pixelOffset);
        call("GdipCreatePen1", c.color >>> 0, Math.fround(c.width), 0, Out);
        const pen = u32()[Out / 4];
        try {
            if (c.dashArray) {
                f32().set(c.dashArray, Values / 4);
                call("GdipSetPenDashArray", pen, Values, c.dashArray.length);
            } else call("GdipSetPenDashStyle", pen, c.dashStyle);
            if (c.dashOffset !== 0) call("GdipSetPenDashOffset", pen, Math.fround(c.dashOffset));
            if (c.dashCap !== 0) call("GdipSetPenDashCap197819", pen, c.dashCap);
            const k = c.coords.map(Math.fround);
            switch (c.figure) {
                case "line": call("GdipDrawLine", graphics, pen, ...k); break;
                case "lines": f32().set(k, Values / 4); call("GdipDrawLines", graphics, pen, Values, k.length / 2); break;
                case "linesI": i32().set(k, Values / 4); call("GdipDrawLinesI", graphics, pen, Values, k.length / 2); break;
                case "rect": call("GdipDrawRectangle", graphics, pen, ...k); break;
                case "rectI": call("GdipDrawRectangleI", graphics, pen, ...k); break;
            }
        } finally {
            call("GdipDeletePen", pen);
            call("GdipDeleteGraphics", graphics);
        }
        call("GdipBitmapLockBits", bitmap, 0, 1, Pargb, Data);
        const data = new DataView(memory.buffer, Data, 24);
        const stride = data.getInt32(8, true), scan0 = data.getUint32(16, true);
        const pixels = new Uint32Array(size * size);
        const view = new DataView(memory.buffer);
        for (let y = 0; y < size; y++)
            for (let x = 0; x < size; x++) pixels[y * size + x] = view.getUint32(scan0 + y * stride + 4 * x, true);
        call("GdipBitmapUnlockBits", bitmap, Data);
        return pixels;
    } finally {
        call("GdipDisposeImage", bitmap);
    }
}

const groups = new Map(), unimplemented = new Map();
let failures = 0, cases = 0, matched = 0, solidCases = 0, solidMatched = 0;
for (const c of recording.cases) {
    const expected = new Uint32Array(size * size);
    for (let i = 0; i < c.out.length; i += 2) expected[c.out[i]] = c.out[i + 1];
    let drawn;
    try { drawn = replay(c); }
    catch (error) {
        // The reason without the entry and style, so equal limits group together.
        const message = String(error.message).replace(/^StandardWasm gdiplus![A-Za-z]+: /, "").replace(/ \(DashStyle \d\)/, "");
        unimplemented.set(message, (unimplemented.get(message) ?? 0) + 1);
        continue;
    }
    let bad = 0;
    for (let i = 0; i < expected.length; i++) if (drawn[i] !== expected[i]) bad++;
    const style = c.name.split(" ")[0] + (/ off/.test(c.name) ? " offset" : "") + (c.dashCap ? " cap" + c.dashCap : "") + (/translucent/.test(c.name) ? " translucent" : "");
    const key = (c.smoothing === 4 ? "aa" : "aliased") + (c.pixelOffset ? " half" : "") + " " + style;
    const group = groups.get(key) ?? { cases: 0, matched: 0, first: null };
    const solid = c.dashStyle === 0;
    group.cases++;
    if (solid) solidCases++; else cases++;
    if (bad === 0) { group.matched++; if (solid) solidMatched++; else matched++; }
    else {
        if (!solid) failures++;
        group.first ??= c.name + " (" + bad + " pixels differ)";
        if (list) console.log("MISMATCH", key, "|", c.name, "|", bad, "pixels");
    }
    groups.set(key, group);
}
for (const [key, group] of [...groups].sort())
    console.log(key.padEnd(36), String(group.matched).padStart(5) + "/" + group.cases + (group.first ? "  first mismatch: " + group.first : ""));
for (const [message, count] of [...unimplemented].sort((a, b) => b[1] - a[1]))
    console.log("named error x" + count + ": " + message);
console.log(`solid baseline: ${solidMatched}/${solidCases} draws match (the host's existing solid-stroke rules)`);
console.log(`${matched}/${cases} implemented dashed draws match bit for bit; ${recording.cases.length - cases - solidCases} draws are named errors (${recording.process} gdiplus.dll, ${recording.os})`);
process.exit(failures ? 1 : 0);
