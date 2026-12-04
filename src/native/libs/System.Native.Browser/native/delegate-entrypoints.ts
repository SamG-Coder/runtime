// Licensed to the .NET Foundation under one or more agreements.
// The .NET Foundation licenses this file to you under the MIT license.

// WinWAM: native entry points for delegates (Marshal.GetFunctionPointerForDelegate) on the browser.
//
// Under portable entry points the runtime cannot write an executable UMEntryThunk, so each delegate
// gets a tiny wasm module instead: one function with the delegate's native wasm signature, added to
// the function table so native code can call it through call_indirect like any C function pointer.
// The function packs its arguments into 8-byte slots on the wasm stack and calls the managed
// SystemJS_ExecuteDelegateEntrypoint (BrowserDelegateEntrypoints.CoreCLR.cs) with the delegate's GC
// handle, then returns the result slot.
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

    const call = (...args: any[]): any => {
        const stackPointer = _ems_.wasmExports.__stack_pointer;
        const saved = stackPointer.value as number;
        // One 8-byte slot per argument plus one for the result, 16-byte aligned like stackAlloc.
        const bytes = (parameterKinds.length + 1) * 8;
        const base = ((saved - bytes) & ~15) >>> 0;
        stackPointer.value = base;
        try {
            const view = new DataView(_ems_.wasmMemory.buffer);
            for (let i = 0; i < parameterKinds.length; i++) {
                const slot = base + i * 8;
                const value = args[i];
                switch (parameterKinds[i]) {
                    case "l": view.setBigInt64(slot, BigInt.asIntN(64, value), true); break;
                    case "f": view.setBigInt64(slot, 0n, true); view.setFloat32(slot, value, true); break;
                    case "d": view.setFloat64(slot, value, true); break;
                    default: view.setBigInt64(slot, BigInt(value | 0), true); break; // i32, sign-extended
                }
            }
            const result = base + parameterKinds.length * 8;
            view.setBigInt64(result, 0n, true);
            _ems_._SystemJS_ExecuteDelegateEntrypoint(delegateHandle, base, parameterKinds.length, result);
            // Memory may have grown during the call: read through a fresh view.
            const after = new DataView(_ems_.wasmMemory.buffer);
            switch (returnKind) {
                case "v": return undefined;
                case "l": return after.getBigInt64(result, true);
                case "f": return after.getFloat32(result, true);
                case "d": return after.getFloat64(result, true);
                default: return after.getInt32(result, true);
            }
        } finally {
            stackPointer.value = saved;
        }
    };

    // (module (type (func (param ...) (result ...))) (import "e" "f" (func (type 0))) (export "f" (func 0)))
    const params = parameterKinds.map(kind => kindTypes[kind]);
    const results = returnKind === "v" ? [] : [kindTypes[returnKind]];
    const type = [0x60, ...leb(params.length), ...params, ...leb(results.length), ...results];
    const section = (id: number, body: number[]): number[] => [id, ...leb(body.length), ...body];
    const bytes = new Uint8Array([
        0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
        ...section(1, [1, ...type]),
        ...section(2, [1, 1, 0x65, 1, 0x66, 0x00, 0x00]),
        ...section(7, [1, 1, 0x66, 0x00, 0x00]),
    ]);
    const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes), { e: { f: call } });
    const table = _ems_.wasmTable;
    const index = table.grow(1);
    table.set(index, instance.exports.f as Function);
    return index;
}
