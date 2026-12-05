using System.Collections.Immutable;
using System.Reflection;
using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;
using System.Text;

// Reads every native import (DllImport / LibraryImport's generated DllImport) in the given
// assemblies and emits, per native module:
//   <module>.c   C stubs, one per entry point, forwarding to globalThis.win32Host.call(module, entry, args)
//   Imports.g.cs matching [DllImport] declarations so .NET's P/Invoke table gets every entry
//                (the SDK generator can't scan WinForms itself; see BridgeProbe's csproj).
// Wasm32 ABI: pointers, nint, handles, bool, char, enums and int-sized values are i32; long/ulong
// are i64; float/double as is. A struct passed by value (POINT, GUID, VARIANT) travels by reference,
// as CoreCLR-wasm passes it (signature token S<size>) and as clang's wasm32 C ABI does: the stub takes
// a pointer to the caller's copy and forwards the struct's 32-bit words to the host, which takes a
// by-value struct as its words. Its size comes from its metadata layout; --types=<a.dll>;<b.dll> loads
// assemblies only for that (System.Drawing.Primitives for Point, System.Private.CoreLib for Guid).
// A struct returned by value, or one whose size is not whole words, is reported and skipped.
// Entries named with --suspending=USER32!GetMessageW,... wait for the page (an empty message queue):
// their stubs are JSPI suspending imports (EM_ASYNC_JS) calling win32Host.callSuspending, which may
// return a Promise; the app must then link with -sJSPI and run Main through a promising export.
// Entries named with --native=USER32!DispatchMessageW,... get no generated stub: hand-written C defines
// their Win32Web_ symbols (the window-procedure calls that must run from wasm; see win32-direct-calls.c).
// They stay in win32.pinvokes.txt.
// Usage: StubGen <outDir> [--suspending=MODULE!Entry,...] [--native=MODULE!Entry,...] <assembly.dll>...
static class Program
{
    static readonly HashSet<string> Modules = new(StringComparer.OrdinalIgnoreCase);
    // Every exact spelling of each module name (user32.dll vs USER32.dll): .NET's P/Invoke table
    // matches the DllImport module string exactly, so each spelling needs its own native-file entry.
    static readonly HashSet<string> Spellings = new(StringComparer.Ordinal);
    // Every (exact module spelling, entry) WinForms imports; each gets its own DllImport below.
    static readonly HashSet<(string module, string entry)> Pairs = new();
    // Every input assembly's type definitions by full name, so a reference to a struct defined in a
    // sibling assembly (CsWin32 handles live in System.Private.Windows.Core) resolves to its layout.
    public static readonly Dictionary<string, (MetadataReader md, TypeDefinitionHandle h)> Types = new();
    static readonly List<PEReader> Open = new();

    static int Main(string[] args)
    {
        string outDir = args[0];
        Directory.CreateDirectory(outDir);
        const string suspendingOption = "--suspending=";
        var suspending = new HashSet<string>(args.Skip(1).Where(a => a.StartsWith(suspendingOption, StringComparison.Ordinal))
            .SelectMany(a => a.Substring(suspendingOption.Length).Split(',', StringSplitOptions.RemoveEmptyEntries)), StringComparer.OrdinalIgnoreCase);
        const string nativeOption = "--native=";
        var native = new HashSet<string>(args.Skip(1).Where(a => a.StartsWith(nativeOption, StringComparison.Ordinal))
            .SelectMany(a => a.Substring(nativeOption.Length).Split(',', StringSplitOptions.RemoveEmptyEntries)), StringComparer.OrdinalIgnoreCase);
        args = args.Where(a => !a.StartsWith(nativeOption, StringComparison.Ordinal)).ToArray();
        const string typesOption = "--types=";
        var typeOnly = args.Skip(1).Where(a => a.StartsWith(typesOption, StringComparison.Ordinal))
            .SelectMany(a => a.Substring(typesOption.Length).Split(';', StringSplitOptions.RemoveEmptyEntries)).ToList();
        args = args.Where(a => !a.StartsWith(suspendingOption, StringComparison.Ordinal) && !a.StartsWith(typesOption, StringComparison.Ordinal)).ToArray();

        var unmatched = new HashSet<string>(suspending.Concat(native), StringComparer.OrdinalIgnoreCase);
        var entries = new SortedDictionary<string, (string module, string entry, string ret, string[] ps)>(StringComparer.Ordinal);
        var skipped = new List<string>();
        // .NET on Windows binds a DllImport without ExactSpelling by probing: CharSet.Unicode or Auto tries
        // Entry + "W", then Entry; Ansi (or no CharSet, which is Ansi) tries Entry, then Entry + "A". Such an
        // entry's stub passes the host those names in that order (Windows has GetMonitorInfoW and
        // GetMonitorInfoA, not GetMonitorInfo).
        var probes = new Dictionary<string, string[]>(StringComparer.Ordinal);
        var conflicts = new List<string>();
        foreach (string path in args.Skip(1).Concat(typeOnly))
        {
            var each = new PEReader(File.OpenRead(path));
            Open.Add(each);
            var r = each.GetMetadataReader();
            foreach (var th in r.TypeDefinitions)
            {
                var td = r.GetTypeDefinition(th);
                // Nested types too (Outer+Inner): suites declare their Win32 structs inside a class.
                string full = FullName(r, th);
                if (full.StartsWith('.') || full.StartsWith('<')) continue;
                Types.TryAdd(full, (r, th));
            }
        }
        foreach (string path in args.Skip(1))
        {
            using var pe = new PEReader(File.OpenRead(path));
            var md = pe.GetMetadataReader();
            var provider = new WasmTypes(md);
            foreach (var h in md.MethodDefinitions)
            {
                var m = md.GetMethodDefinition(h);
                var import = m.GetImport();
                if (import.Module.IsNil) continue;
                string module = md.GetString(md.GetModuleReference(import.Module).Name);
                string entry = import.Name.IsNil ? md.GetString(m.Name) : md.GetString(import.Name);
                if (module.StartsWith("libSystem", StringComparison.Ordinal) || module == "QCall" || module.Contains("QCall")) continue;
                var sig = m.DecodeSignature(provider, null);
                string where = $"{Path.GetFileName(path)} {module}!{entry}";
                // A by-value struct parameter becomes "struct:<name>:<words>" when its layout is whole words.
                var parameters = sig.ParameterTypes.Select(StructWords).ToArray();
                if (sig.ReturnType.StartsWith("struct") || parameters.Any(p => p.StartsWith("struct") && p.Count(ch => ch == ':') != 2))
                { skipped.Add($"{where}: struct by value ({string.Join(",", parameters)} -> {sig.ReturnType})"); continue; }
                sig = new MethodSignature<string>(sig.Header, sig.ReturnType, sig.RequiredParameterCount, sig.GenericParameterCount, parameters.ToImmutableArray());
                Spellings.Add(module);
                Pairs.Add((module, entry));
                string key = module.ToUpperInvariant() + "!" + entry;
                var value = (module, entry, sig.ReturnType, sig.ParameterTypes.ToArray());
                if (entries.TryGetValue(key, out var old))
                {
                    // Two declarations of one struct (Krypton's PI+POINT and System.Drawing.Point) are the same
                    // to the ABI when their word counts match: compare by shape, not name.
                    static string Shape(string t) => t.StartsWith("struct:", StringComparison.Ordinal) ? "struct:" + t.Split(':').Last() : t;
                    if (old.ret != value.ReturnType || !old.ps.Select(Shape).SequenceEqual(value.Item4.Select(Shape)))
                        conflicts.Add($"{where}: ({string.Join(",", value.Item4)})->{value.ReturnType} vs ({string.Join(",", old.ps)})->{old.ret}");
                    continue;
                }
                entries[key] = value;
                Modules.Add(module);
                var charSet = import.Attributes & MethodImportAttributes.CharSetMask;
                if ((import.Attributes & MethodImportAttributes.ExactSpelling) == 0 && !entry.StartsWith('#'))
                    probes[key] = charSet == MethodImportAttributes.CharSetUnicode || charSet == MethodImportAttributes.CharSetAuto
                        ? new[] { entry + "W", entry } : new[] { entry, entry + "A" };
            }
        }

        var cs = new StringBuilder();
        cs.AppendLine("// <auto-generated> by StubGen: one DllImport per native entry WinForms uses.");
        cs.AppendLine("using System.Runtime.InteropServices;");
        cs.AppendLine("static unsafe class Win32ImportTable {");
        foreach (var byModule in entries.Values.GroupBy(e => e.module, StringComparer.OrdinalIgnoreCase))
        {
            string module = byModule.First().module;
            var c = new StringBuilder();
            c.AppendLine($"// <auto-generated> by StubGen: {module} entry points forwarding to globalThis.win32Host.");
            c.AppendLine("#include <emscripten.h>");
            c.AppendLine("#include <stdint.h>");
            int n = 0;
            foreach (var e in byModule)
            {
                string cret = CType(e.ret);
                var cps = e.ps.Select((p, i) => p.StartsWith("struct") ? $"const int32_t* a{i}" : $"{CType(p)} a{i}").ToArray();
                string plist = cps.Length == 0 ? "void" : string.Join(", ", cps);
                string anames = string.Join(", ", e.ps.Select((_, i) => $"a{i}"));
                // The host's arguments: a by-value struct is spread into its words.
                string jsArgs = string.Join(", ", e.ps.Select((p, i) => p.StartsWith("struct")
                    ? $"...HEAP32.subarray(a{i} >>> 2, (a{i} >>> 2) + {p.Split(':')[2]})" : $"a{i}"));
                string helper = $"h_{Ident(module)}_{n++}";
                string name = Path.GetFileNameWithoutExtension(module) + "!" + e.entry;
                if (native.Contains(name))
                {
                    unmatched.Remove(name);
                    c.AppendLine($"// {e.entry}: hand-written ({Symbol(module, e.entry)}), see --native.");
                    continue;
                }
                bool suspends = suspending.Contains(name);
                if (suspends) unmatched.Remove(name);
                string js = suspends
                    ? $"return await globalThis.win32Host.callSuspending(\"{module}\", \"{e.entry}\", [{jsArgs}]);"
                    : probes.TryGetValue(e.module.ToUpperInvariant() + "!" + e.entry, out string[] probe)
                        ? $"return globalThis.win32Host.call(\"{module}\", \"{e.entry}\", [{jsArgs}], [{string.Join(", ", probe.Select(n => "\"" + n + "\""))}]);"
                        : $"return globalThis.win32Host.call(\"{module}\", \"{e.entry}\", [{jsArgs}]);";
                if (e.ret == "void") js = js.Substring("return ".Length);
                c.AppendLine($"{(suspends ? "EM_ASYNC_JS" : "EM_JS")}({cret}, {helper}, ({plist}), {{ {js} }});");
                // A module-prefixed symbol: the runtime's own PAL already defines some Win32 names
                // (LoadLibraryExW, GetLastError...). win32.pinvokes.txt maps module!entry to it.
                c.AppendLine($"{cret} {Symbol(module, e.entry)}({plist}) {{ {(e.ret == "void" ? "" : "return ")}{helper}({anames}); }}");
                string csret = CsType(e.ret);
                string csps = string.Join(", ", e.ps.Select((p, i) => $"{CsType(p)} a{i}"));
                cs.AppendLine($"    [DllImport(\"{module}\", EntryPoint = \"{e.entry}\", ExactSpelling = true)] public static extern {csret} {Ident(module)}_{Ident(e.entry)}({csps});");
            }
            File.WriteAllText(Path.Combine(outDir, module + ".c"), c.ToString());
        }
        int alias = 0;
        foreach (var (spelling, entry) in Pairs)
        {
            var e = entries[spelling.ToUpperInvariant() + "!" + entry];
            if (e.module == spelling) continue;
            string csps = string.Join(", ", e.ps.Select((p, i) => $"{CsType(p)} a{i}"));
            cs.AppendLine($"    [DllImport(\"{spelling}\", EntryPoint = \"{entry}\", ExactSpelling = true)] public static extern {CsType(e.ret)} Alias{alias++}_{Ident(entry)}({csps});");
        }
        cs.AppendLine("}");
        File.WriteAllText(Path.Combine(outDir, "Imports.g.cs"), cs.ToString());
        File.WriteAllLines(Path.Combine(outDir, "skipped.txt"), skipped);
        File.WriteAllLines(Path.Combine(outDir, "conflicts.txt"), conflicts);
        File.WriteAllLines(Path.Combine(outDir, "modules.txt"), Modules.OrderBy(m => m));
        // Alias spellings: an empty C file named after the spelling, in alias/ (the file system is
        // case-insensitive). The P/Invoke table then maps that spelling to the same C symbols.
        Directory.CreateDirectory(Path.Combine(outDir, "alias"));
        var defined = new HashSet<string>(entries.Values.GroupBy(e => e.module, StringComparer.OrdinalIgnoreCase).Select(g => g.First().module), StringComparer.Ordinal);
        var aliases = new List<string>();
        foreach (string spelling in Spellings.Where(sp => !defined.Contains(sp)))
        {
            File.WriteAllText(Path.Combine(outDir, "alias", spelling + ".c"), $"// Alias spelling of {spelling}: symbols are defined in the canonical stub file.{Environment.NewLine}");
            aliases.Add(spelling);
        }
        File.WriteAllLines(Path.Combine(outDir, "aliases.txt"), aliases);
        // Every generated entry under every spelling WinForms uses, as a crossgen2 --directpinvokelist
        // file (DirectPInvokeList item): the app links exactly these entry points, not whole modules.
        var list = Pairs.Where(p => entries.ContainsKey(p.module.ToUpperInvariant() + "!" + p.entry))
            .Select(p => p.module + "!" + p.entry + "=" + Symbol(p.module, p.entry)).OrderBy(x => x, StringComparer.Ordinal).ToList();
        if (unmatched.Count != 0)
        {
            Console.Error.WriteLine("--suspending names entries no input assembly imports: " + string.Join(", ", unmatched));
            return 1;
        }
        File.WriteAllLines(Path.Combine(outDir, "win32.pinvokes.txt"), list);
        Console.WriteLine($"{list.Count} module!entry lines in win32.pinvokes.txt");
        Console.WriteLine($"{entries.Count} entries in {Modules.Count} modules; {skipped.Count} skipped (struct by value); {conflicts.Count} signature conflicts");
        foreach (var g in entries.Values.GroupBy(e => e.module, StringComparer.OrdinalIgnoreCase).OrderByDescending(g => g.Count()))
            Console.WriteLine($"  {g.Key}: {g.Count()}");
        return 0;
    }

    // "struct:<name>" -> "struct:<name>:<words>" when its layout is known and whole 32-bit words
    // with at most 8-byte alignment (CoreCLR's S<size> token); anything else is returned unchanged.
    static string StructWords(string token)
    {
        if (!token.StartsWith("struct:", StringComparison.Ordinal)) return token;
        string name = token.Substring("struct:".Length);
        var layout = Layout.Of(name);
        if (layout is not { } known || known.size % 4 != 0 || known.align > 8) return token;
        return token + ":" + (known.size / 4);
    }

    // A type definition's or reference's full name; a nested type is Outer+Inner, as reflection spells it.
    public static string FullName(MetadataReader r, TypeDefinitionHandle h)
    {
        var t = r.GetTypeDefinition(h);
        var outer = t.GetDeclaringType();
        if (!outer.IsNil) return FullName(r, outer) + "+" + r.GetString(t.Name);
        string ns = r.GetString(t.Namespace);
        return (ns.Length == 0 ? "" : ns + ".") + r.GetString(t.Name);
    }
    public static string FullName(MetadataReader r, TypeReferenceHandle h)
    {
        var t = r.GetTypeReference(h);
        if (t.ResolutionScope.Kind == HandleKind.TypeReference) return FullName(r, (TypeReferenceHandle)t.ResolutionScope) + "+" + r.GetString(t.Name);
        return r.GetString(t.Namespace) + "." + r.GetString(t.Name);
    }

    static string CType(string t) => t switch { "void" => "void", "i64" => "int64_t", "f32" => "float", "f64" => "double", _ => "int32_t" };
    static string CsType(string t) => t switch { "void" => "void", "i64" => "long", "f32" => "float", "f64" => "double", _ => "int" };
    // An entry imported by ordinal ("#100", uxtheme's unnamed dark-mode entries) becomes "_100".
    static string Symbol(string module, string entry) => "Win32Web_" + Ident(module.ToUpperInvariant()) + "_" + Ident(entry);
    static string Ident(string module) => new(module.Select(ch => char.IsLetterOrDigit(ch) ? ch : '_').ToArray());

    // The wasm32 size and alignment of a value type, from metadata: primitives by their size, pointers
    // and references 4, nested structs recursively; sequential layout aligns each field (and Pack
    // caps it), explicit layout takes the furthest field end, and a declared ClassLayout size is a
    // minimum. null when a type cannot be resolved.
    sealed class Layout : ISignatureTypeProvider<(int size, int align)?, object>
    {
        static readonly Layout Instance = new();
        public static (int size, int align)? Of(string fullName) =>
            Types.TryGetValue(fullName, out var def) ? Of(def.md, def.h) : null;

        // From the definition itself, so nested types (VARIANT's unions) need no name lookup.
        // Types being laid out: one that reaches itself has no finite layout (unknown, so reported).
        static readonly HashSet<(MetadataReader, TypeDefinitionHandle)> Visiting = new();
        static (int size, int align)? Of(MetadataReader md, TypeDefinitionHandle h)
        {
            if (!Visiting.Add((md, h))) return null;
            try { return Measure(md, h); } finally { Visiting.Remove((md, h)); }
        }
        static (int size, int align)? Measure(MetadataReader md, TypeDefinitionHandle h)
        {
            var def = (md, h);
            var t = md.GetTypeDefinition(h);
            var declared = t.GetLayout();
            bool isExplicit = (t.Attributes & TypeAttributes.LayoutMask) == TypeAttributes.ExplicitLayout;
            int size = 0, align = 1;
            foreach (var fh in t.GetFields())
            {
                var f = def.md.GetFieldDefinition(fh);
                if ((f.Attributes & FieldAttributes.Static) != 0) continue;
                if (f.DecodeSignature(Instance, null) is not { } field) return null;
                int fieldAlign = declared.PackingSize > 0 ? Math.Min(field.align, declared.PackingSize) : field.align;
                align = Math.Max(align, fieldAlign);
                if (isExplicit) size = Math.Max(size, f.GetOffset() + field.size);
                else size = (size + fieldAlign - 1) / fieldAlign * fieldAlign + field.size;
            }
            size = Math.Max((size + align - 1) / align * align, declared.Size);
            return (size, align);
        }
        public (int, int)? GetPrimitiveType(PrimitiveTypeCode code) => code switch
        {
            PrimitiveTypeCode.Boolean or PrimitiveTypeCode.Byte or PrimitiveTypeCode.SByte => (1, 1),
            PrimitiveTypeCode.Char or PrimitiveTypeCode.Int16 or PrimitiveTypeCode.UInt16 => (2, 2),
            PrimitiveTypeCode.Int64 or PrimitiveTypeCode.UInt64 or PrimitiveTypeCode.Double => (8, 8),
            _ => (4, 4), // int32, uint32, float, nint/nuint, string/object references
        };
        public (int, int)? GetPointerType((int, int)? e) => (4, 4);
        public (int, int)? GetByReferenceType((int, int)? e) => (4, 4);
        public (int, int)? GetFunctionPointerType(MethodSignature<(int, int)?> s) => (4, 4);
        public (int, int)? GetSZArrayType((int, int)? e) => (4, 4);
        public (int, int)? GetArrayType((int, int)? e, ArrayShape s) => (4, 4);
        public (int, int)? GetPinnedType((int, int)? e) => e;
        public (int, int)? GetModifiedType((int, int)? m, (int, int)? u, bool r) => u;
        public (int, int)? GetGenericInstantiation((int, int)? g, ImmutableArray<(int, int)?> a) => null;
        public (int, int)? GetGenericMethodParameter(object c, int i) => null;
        public (int, int)? GetGenericTypeParameter(object c, int i) => null;
        public (int, int)? GetTypeFromSpecification(MetadataReader r, object c, TypeSpecificationHandle h, byte k) => null;
        public (int, int)? GetTypeFromDefinition(MetadataReader r, TypeDefinitionHandle h, byte kind)
        {
            if (kind != (byte)SignatureTypeKind.ValueType) return (4, 4);
            var t = r.GetTypeDefinition(h);
            return Enum(r, t) ?? Of(r, h);
        }
        public (int, int)? GetTypeFromReference(MetadataReader r, TypeReferenceHandle h, byte kind)
        {
            if (kind != (byte)SignatureTypeKind.ValueType) return (4, 4);
            string name = FullName(r, h);
            return name switch
            {
                "System.Runtime.InteropServices.HandleRef" => (4, 4),
                "System.Boolean" or "System.Byte" or "System.SByte" => (1, 1),
                "System.Char" or "System.Int16" or "System.UInt16" => (2, 2),
                "System.Int64" or "System.UInt64" or "System.Double" => (8, 8),
                "System.Int32" or "System.UInt32" or "System.Single" or "System.IntPtr" or "System.UIntPtr" => (4, 4),
                _ => Types.TryGetValue(name, out var def) ? GetTypeFromDefinition(def.md, def.h, kind) : null,
            };
        }
        // An enum's size is its underlying field's.
        static (int, int)? Enum(MetadataReader r, TypeDefinition t)
        {
            if (t.BaseType.IsNil || t.BaseType.Kind != HandleKind.TypeReference) return null;
            var b = r.GetTypeReference((TypeReferenceHandle)t.BaseType);
            if (r.GetString(b.Namespace) + "." + r.GetString(b.Name) != "System.Enum") return null;
            foreach (var fh in t.GetFields())
            {
                var f = r.GetFieldDefinition(fh);
                if ((f.Attributes & FieldAttributes.Static) == 0) return f.DecodeSignature(Instance, null);
            }
            return null;
        }
    }

    // Maps metadata types to wasm32 value kinds: i32, i64, f32, f64, void, or "struct:<name>".
    sealed class WasmTypes : ISignatureTypeProvider<string, object>
    {
        readonly MetadataReader md;
        public WasmTypes(MetadataReader md) { this.md = md; }
        public string GetPrimitiveType(PrimitiveTypeCode code) => code switch
        {
            PrimitiveTypeCode.Void => "void",
            PrimitiveTypeCode.Int64 or PrimitiveTypeCode.UInt64 => "i64",
            PrimitiveTypeCode.Single => "f32",
            PrimitiveTypeCode.Double => "f64",
            PrimitiveTypeCode.String or PrimitiveTypeCode.Object or PrimitiveTypeCode.TypedReference => "i32",
            _ => "i32",
        };
        public string GetPointerType(string e) => "i32";
        public string GetByReferenceType(string e) => "i32";
        public string GetFunctionPointerType(MethodSignature<string> s) => "i32";
        public string GetSZArrayType(string e) => "i32";
        public string GetArrayType(string e, ArrayShape s) => "i32";
        public string GetPinnedType(string e) => e;
        public string GetModifiedType(string m, string u, bool r) => u;
        public string GetGenericInstantiation(string g, ImmutableArray<string> a) => g;
        public string GetGenericMethodParameter(object c, int i) => "i32";
        public string GetGenericTypeParameter(object c, int i) => "i32";
        public string GetTypeFromSpecification(MetadataReader r, object c, TypeSpecificationHandle h, byte k) => "i32";
        public string GetTypeFromDefinition(MetadataReader r, TypeDefinitionHandle h, byte kind)
        {
            var t = r.GetTypeDefinition(h);
            if (kind != (byte)SignatureTypeKind.ValueType) return "i32";
            // Enums: their underlying field's type.
            if (!t.BaseType.IsNil && BaseName(r, t.BaseType) == "System.Enum")
                foreach (var f in t.GetFields())
                {
                    var fd = r.GetFieldDefinition(f);
                    if ((fd.Attributes & FieldAttributes.Static) == 0) return fd.DecodeSignature(this, null);
                }
            // A struct wrapping exactly one scalar field (CsWin32 handles like HWND, BOOL, HRESULT).
            var inst = t.GetFields().Select(r.GetFieldDefinition).Where(fd => (fd.Attributes & FieldAttributes.Static) == 0).ToList();
            if (inst.Count == 1)
            {
                string inner = inst[0].DecodeSignature(this, null);
                if (!inner.StartsWith("struct")) return inner;
            }
            return "struct:" + FullName(r, h);
        }
        public string GetTypeFromReference(MetadataReader r, TypeReferenceHandle h, byte kind)
        {
            if (kind != (byte)SignatureTypeKind.ValueType) return "i32";
            string name = FullName(r, h);
            return name switch
            {
                // The marshaller passes a HandleRef as its Handle (and keeps the wrapper alive).
                "System.Runtime.InteropServices.HandleRef" => "i32",
                "System.IntPtr" or "System.UIntPtr" or "System.Boolean" or "System.Char" or "System.Int32" or "System.UInt32"
                    or "System.Int16" or "System.UInt16" or "System.Byte" or "System.SByte" => "i32",
                "System.Int64" or "System.UInt64" => "i64",
                "System.Single" => "f32",
                "System.Double" => "f64",
                _ => Types.TryGetValue(name, out var def)
                    ? new WasmTypes(def.md).GetTypeFromDefinition(def.md, def.h, kind)
                    : "struct:" + name,
            };
        }
        static string BaseName(MetadataReader r, EntityHandle h) => h.Kind == HandleKind.TypeReference
            ? r.GetString(r.GetTypeReference((TypeReferenceHandle)h).Namespace) + "." + r.GetString(r.GetTypeReference((TypeReferenceHandle)h).Name)
            : "";
    }
}
