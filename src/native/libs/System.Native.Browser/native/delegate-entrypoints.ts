// Licensed to the .NET Foundation under one or more agreements.
// The .NET Foundation licenses this file to you under the MIT license.

// Win32Web: native entry points for delegates (Marshal.GetFunctionPointerForDelegate) on the browser.
//
// Under portable entry points the runtime cannot write an executable UMEntryThunk, so each delegate
// gets a tiny wasm module instead: one function with the delegate's native wasm signature, added to
// the function table so native code can call it through call_indirect like any C function pointer.
// The function packs its arguments into 8-byte slots on the wasm stack and calls the managed
// SystemJS_ExecuteDelegateEntrypoint (BrowserDelegateEntrypoints.CoreCLR.cs) with the delegate's GC
// handle, then returns the result slot, all in wasm (see the thunk's comment below).
//
// signature: an ASCII string, the return kind then each parameter kind: v (void), i (i32), l (i64),
// f (f32), d (f64). Returns the table index, or 0 when this host cannot create one.
//
// Emscripten copies library functions by their source text (see libSystem.Native.Browser.footer.js),
// so everything this function uses besides _ems_ is declared inside it.

import { _ems_ } from "../../Common/JavaScript/ems-ambient";

export function SystemJS_CreateDelegateEntrypoint(delegateHandle: number, signaturePtr: number): number {
    const kindTypes: { [kind: string]: number } = { i: 0x7f, l: 0x7e, f: 0x7d, d: 0x7c };
    const leb = (value: number): number[] => {
        const out: number[] = [];
        do {
            let byte = value & 0x7f;
            value >>>= 7;
            if (value !== 0) byte |= 0x80;
            out.push(byte);
        } while (value !== 0);
        return out;
    };

    const heap = _ems_.HEAPU8;
    let signature = "";
    for (let i = signaturePtr >>> 0; heap[i] !== 0 && signature.length < 256; i++) signature += String.fromCharCode(heap[i]);
    if (signature.length === 0 || /[^vilfd]/.test(signature) || signature.slice(1).includes("v")) return 0;
    const returnKind = signature[0];
    const parameterKinds = signature.slice(1).split("");

    const sleb = (value: number): number[] => {
        const out: number[] = [];
        value |= 0;
        for (;;) {
            const byte = value & 0x7f;
            value >>= 7;
            if ((value === 0 && (byte & 0x40) === 0) || (value === -1 && (byte & 0x40) !== 0)) { out.push(byte); return out; }
            out.push(byte | 0x80);
        }
    };

    // The thunk is pure wasm, with no JavaScript frame between native code and the managed delegate:
    // JSPI cannot suspend through JavaScript frames, and a window procedure (a delegate) may run a nested
    // message loop that suspends. It imports the runtime's linear memory, its __stack_pointer global and
    // the exported SystemJS_ExecuteDelegateEntrypoint, and does what a C caller would:
    //   saved = sp; base = (sp - 8 * (n + 1)) & ~15; sp = base
    //   store each argument in its 8-byte slot (i32 sign-extended; f32 in a zeroed slot); zero the result
    //   SystemJS_ExecuteDelegateEntrypoint(handle, base, n, base + 8n)
    //   result = load(base + 8n); sp = saved; return result
    const count = parameterKinds.length;
    const params = parameterKinds.map(kind => kindTypes[kind]);
    const results = returnKind === "v" ? [] : [kindTypes[returnKind]];
    const saved = count, base = count + 1, result = count + 2;
    const body: number[] = [];
    body.push(0x23, 0x00, 0x22, ...leb(saved));                               // global.get sp; local.tee saved
    body.push(0x41, ...sleb((count + 1) * 8), 0x6b, 0x41, ...sleb(-16), 0x71); // i32.const bytes; i32.sub; & ~15
    body.push(0x22, ...leb(base), 0x24, 0x00);                                // local.tee base; global.set sp
    for (let i = 0; i < count; i++) {
        const offset = leb(i * 8);
        switch (parameterKinds[i]) {
            case "l": body.push(0x20, ...leb(base), 0x20, ...leb(i), 0x37, 0x03, ...offset); break;         // i64.store
            case "d": body.push(0x20, ...leb(base), 0x20, ...leb(i), 0x39, 0x03, ...offset); break;         // f64.store
            case "f": body.push(0x20, ...leb(base), 0x42, 0x00, 0x37, 0x03, ...offset,                     // zero the slot
                0x20, ...leb(base), 0x20, ...leb(i), 0x38, 0x02, ...offset); break;                         // f32.store
            default: body.push(0x20, ...leb(base), 0x20, ...leb(i), 0xac, 0x37, 0x03, ...offset); break;   // i64.extend_i32_s; i64.store
        }
    }
    body.push(0x20, ...leb(base), 0x42, 0x00, 0x37, 0x03, ...leb(count * 8));   // the result slot starts zeroed
    body.push(0x41, ...sleb(delegateHandle), 0x20, ...leb(base), 0x41, ...sleb(count),
        0x20, ...leb(base), 0x41, ...sleb(count * 8), 0x6a, 0x10, 0x00);        // call ExecuteDelegateEntrypoint
    const loads: { [kind: string]: number[] } = { i: [0x28, 0x02], l: [0x29, 0x03], f: [0x2a, 0x02], d: [0x2b, 0x03] };
    if (returnKind !== "v") body.push(0x20, ...leb(base), ...loads[returnKind], ...leb(count * 8), 0x21, ...leb(result));
    body.push(0x20, ...leb(saved), 0x24, 0x00);                               // restore sp
    if (returnKind !== "v") body.push(0x20, ...leb(result));
    body.push(0x0b);
    const locals = returnKind === "v" ? [1, 2, 0x7f] : [2, 2, 0x7f, 1, kindTypes[returnKind]];
    const functionBody = [...locals, ...body];

    const type = [0x60, ...leb(params.length), ...params, ...leb(results.length), ...results];
    const executeType = [0x60, 4, 0x7f, 0x7f, 0x7f, 0x7f, 0];
    const section = (id: number, content: number[]): number[] => [id, ...leb(content.length), ...content];
    const name = (text: string): number[] => [...leb(text.length), ...Array.from(text, ch => ch.charCodeAt(0))];
    const bytes = new Uint8Array([
        0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
        ...section(1, [2, ...type, ...executeType]),
        ...section(2, [3,
            ...name("e"), ...name("x"), 0x00, 0x01,          // func ExecuteDelegateEntrypoint : type 1
            ...name("e"), ...name("m"), 0x02, 0x00, 0x00,    // memory, at least 0 pages
            ...name("e"), ...name("s"), 0x03, 0x7f, 0x01]),  // global __stack_pointer : mut i32
        ...section(3, [1, 0]),
        ...section(7, [1, ...name("f"), 0x00, 0x01]),
        ...section(10, [1, ...leb(functionBody.length), ...functionBody]),
    ]);
    // _ems_._SystemJS_ExecuteDelegateEntrypoint is the raw wasm export (emscripten binds and keeps an
    // export only when library code names it this way); a wasm function import keeps the call in wasm.
    const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes), {
        e: { x: _ems_._SystemJS_ExecuteDelegateEntrypoint, m: _ems_.wasmMemory, s: _ems_.wasmExports.__stack_pointer },
    });
    const table = _ems_.wasmTable;
    const index = table.grow(1);
    table.set(index, instance.exports.f as Function);
    return index;
}
