// Replays every draw GdiPlusRecorder recorded on Windows (recorded-highquality.json.gz) through
// win32web/win32-host/src/gdiplus-images.mjs and compares the stored pixels bit for bit.
//
//   node src/mono/sample/wasm/winforms-probe/tools/GdiPlusRecorder/verify-highquality.mjs [recording.json(.gz)]
//
// Each case drew a straight-ARGB pattern, stored through a 32bppARGB write lock (so premultiplied for
// both source formats), into the destination rectangle of a cleared target: SourceCopy into 32bppPARGB,
// or SourceOver into 32bppARGB (WinForms' ScaleHelper path). The replay mirrors drawImage: an unscaled
// draw near whole offsets is the identity copy at highQualityCopyOffsets, anything else is
// highQualityResample; a transparent ARGB target stores the result unpremultiplied (SourceOver onto
// transparent leaves the source, and compositeToStored unpremultiplies it).
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
const images = await import(new URL("../../../../../../../win32web/win32-host/src/gdiplus-images.mjs", import.meta.url));
const { highQualityResample, highQualityCopyOffsets, premultiplyArgb, unpremultiplyArgb } = images;

const file = process.argv[2] ?? fileURLToPath(new URL("recorded-highquality.json.gz", import.meta.url));
const bytes = readFileSync(file);
const recording = JSON.parse((file.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("utf8"));

// GdipSetInterpolationMode(0..7) then GdipGetInterpolationMode: Default and LowQuality read back as
// Bilinear (3), HighQuality as HighQualityBicubic (7); the rest unchanged (gdiplus-host.mjs maps them so).
const readback = [3, 3, 7, 3, 4, 5, 6, 7];
let failures = 0;
if (JSON.stringify(recording.interpolationReadback) !== JSON.stringify(readback)) {
    console.log("interpolation readback differs:", recording.interpolationReadback, "expected", readback);
    failures++;
}

const groups = new Map();
for (const c of recording.cases) {
    const source = Uint32Array.from(c.src, premultiplyArgb);
    const [sx, sy, sw, sh] = c.srcRect;
    let drawn;
    const copy = highQualityCopyOffsets(c.srcRect, c.dstWidth, c.dstHeight)
        ?? (sw === c.dstWidth && sh === c.dstHeight && Number.isInteger(sx) && Number.isInteger(sy) ? [sx, sy] : null);
    if (copy) {
        drawn = new Uint32Array(c.dstWidth * c.dstHeight);
        for (let y = 0; y < c.dstHeight; y++)
            for (let x = 0; x < c.dstWidth; x++) {
                const i = x + copy[0], j = y + copy[1];
                drawn[y * c.dstWidth + x] = i < 0 || j < 0 || i >= c.srcWidth || j >= c.srcHeight ? 0 : source[j * c.srcWidth + i];
            }
    } else drawn = highQualityResample(c.mode, source, c.srcWidth, c.srcHeight, c.srcRect, c.dstWidth, c.dstHeight);
    // Place into the cleared target and store in its format.
    const target = new Uint32Array(c.targetWidth * c.targetHeight);
    for (let y = 0; y < c.dstHeight; y++)
        for (let x = 0; x < c.dstWidth; x++) {
            const p = drawn[y * c.dstWidth + x];
            target[(y + c.dstY) * c.targetWidth + x + c.dstX] = c.dstFormat === "argb" ? unpremultiplyArgb(p) : p;
        }
    let bad = 0;
    for (let i = 0; i < target.length; i++) if (target[i] !== c.out[i] >>> 0) bad++;
    const key = "mode " + c.mode + " " + c.name.split(" ")[0].replace(/\d+$/, "");
    const group = groups.get(key) ?? { cases: 0, matched: 0, first: null };
    group.cases++;
    if (bad === 0) group.matched++;
    else if (!group.first) group.first = c.name + " (" + bad + " pixels differ)";
    groups.set(key, group);
    if (bad) failures++;
}

let cases = 0, matched = 0;
for (const [key, group] of [...groups].sort()) {
    cases += group.cases; matched += group.matched;
    console.log(key.padEnd(28), String(group.matched).padStart(5) + "/" + group.cases + (group.first ? "  first mismatch: " + group.first : ""));
}
console.log(`${matched}/${cases} recorded draws match bit for bit (${recording.process} gdiplus.dll ${recording.gdiplus}, ${recording.os})`);
process.exit(failures ? 1 : 0);
