// Licensed to the .NET Foundation under one or more agreements.
// The .NET Foundation licenses this file to you under the MIT license.

using System.Collections.Generic;
using System.Diagnostics.CodeAnalysis;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Text;

namespace System.Runtime.InteropServices
{
    // Native entry points for delegates on the browser (FEATURE_PORTABLE_ENTRYPOINTS).
    //
    // Other CoreCLR targets turn a delegate into a native function pointer by allocating an executable
    // UMEntryThunk. WebAssembly code cannot be written into the running module, so here the browser
    // host instantiates a tiny wasm function instead (SystemJS_CreateDelegateEntrypoint, JS). It has
    // the delegate's native wasm signature, so any native caller can call it through call_indirect.
    // It packs its arguments into 8-byte slots and calls SystemJS_ExecuteDelegateEntrypoint below with
    // the delegate's GC handle, which invokes the delegate and writes the result back.
    //
    // Contract, as on other CoreCLR targets:
    // - one entry point per delegate instance, for the delegate's lifetime (the pointer is cached);
    // - the entry point holds the delegate weakly: calling it after the delegate was collected is a
    //   fatal error, as a call on a collected delegate is elsewhere;
    // - GetDelegateForFunctionPointer on such a pointer returns the original delegate.
    //
    // Only blittable signatures are supported: integers, floating point, pointers, function pointers,
    // enums, and structs whose layout is a single such scalar (handles like HWND), and `ref`, `in` and `out`
    // parameters of those (Win32Web: natively a pointer, as the interop marshaler pins one; the pointee is read
    // before the call unless `out`, and written back after it unless `in`; a null pointer reads as the default
    // and is not written). Anything else needs marshaling this path does not perform, and throws
    // NotSupportedException rather than guessing.
    internal static unsafe partial class BrowserDelegateEntrypoints
    {
        private sealed class Entry
        {
            public readonly IntPtr Pointer;
            public readonly GCHandle Handle;
            public Entry(IntPtr pointer, GCHandle handle) { Pointer = pointer; Handle = handle; }
            ~Entry() => Handle.Free();
        }

        // One wasm-level kind per parameter or return value.
        private enum Kind : byte { Void, I32, I64, F32, F64 }

        private sealed class Shape
        {
            public readonly Kind Return;
            public readonly Type ReturnType;
            public readonly Kind[] Parameters;
            public readonly Type[] ParameterTypes;
            public readonly string Signature;  // return kind, then parameter kinds: v, i, l, f, d
            // Per parameter: 0 by value, else a byref's element type with what crosses: ReadsIn, WritesBack.
            public readonly Type?[] ByRefElements;
            public readonly bool[] ReadsIn, WritesBack;
            public Shape(Kind ret, Type returnType, Kind[] parameters, Type[] parameterTypes, string signature, Type?[] byRefElements, bool[] readsIn, bool[] writesBack)
            {
                Return = ret; ReturnType = returnType; Parameters = parameters; ParameterTypes = parameterTypes; Signature = signature;
                ByRefElements = byRefElements; ReadsIn = readsIn; WritesBack = writesBack;
            }
        }

        private static readonly ConditionalWeakTable<Delegate, Entry> s_entries = new();
        private static readonly Dictionary<IntPtr, WeakReference<Delegate>> s_delegatesByPointer = new();
        private static readonly Dictionary<Type, Shape> s_shapes = new();
        private static readonly object s_lock = new();

        // Only native code (the host's thunks) calls ExecuteDelegateEntrypoint; keep it from trimming so
        // the call-helper generator emits its reverse thunk and export.
        [DynamicDependency(nameof(ExecuteDelegateEntrypoint))]
        internal static IntPtr GetFunctionPointer(Delegate d)
        {
            lock (s_lock)
            {
                if (s_entries.TryGetValue(d, out Entry? existing))
                    return existing.Pointer;
                Shape shape = GetShape(d.GetType());
                GCHandle handle = GCHandle.Alloc(d, GCHandleType.Weak);
                IntPtr pointer;
                byte[] signature = Encoding.ASCII.GetBytes(shape.Signature + "\0");
                fixed (byte* s = signature)
                    pointer = SystemJS_CreateDelegateEntrypoint(GCHandle.ToIntPtr(handle), s);
                if (pointer == IntPtr.Zero)
                {
                    handle.Free();
                    throw new NotSupportedException(SR.PlatformNotSupported_DynamicEntrypoint);
                }
                s_entries.Add(d, new Entry(pointer, handle));
                s_delegatesByPointer[pointer] = new WeakReference<Delegate>(d);
                return pointer;
            }
        }

        // The original delegate for an entry point created above, or null for any other pointer.
        internal static Delegate? TryGetDelegate(IntPtr pointer, Type delegateType)
        {
            lock (s_lock)
            {
                if (s_delegatesByPointer.TryGetValue(pointer, out WeakReference<Delegate>? weak) &&
                    weak.TryGetTarget(out Delegate? d) && delegateType.IsInstanceOfType(d))
                    return d;
                return null;
            }
        }

        [UnconditionalSuppressMessage("ReflectionAnalysis", "IL2070", Justification = "A delegate type always has its Invoke method.")]
        private static Shape GetShape(Type delegateType)
        {
            if (s_shapes.TryGetValue(delegateType, out Shape? cached))
                return cached;
            MethodInfo invoke = delegateType.GetMethod("Invoke")!;
            if (invoke.ReturnParameter.GetCustomAttributesData().Count != 0)
                throw NotBlittable(delegateType, "return value");
            ParameterInfo[] parameters = invoke.GetParameters();
            var kinds = new Kind[parameters.Length];
            var types = new Type[parameters.Length];
            var signature = new StringBuilder(parameters.Length + 1);
            var byRefElements = new Type?[parameters.Length];
            var readsIn = new bool[parameters.Length];
            var writesBack = new bool[parameters.Length];
            Kind ret = invoke.ReturnType == typeof(void) ? Kind.Void : KindOf(invoke.ReturnType, delegateType, "return value");
            signature.Append(Letter(ret));
            for (int i = 0; i < parameters.Length; i++)
            {
                ParameterInfo p = parameters[i];
                if (p.ParameterType.IsByRef)
                {
                    // [In] / [Out] are what `in` / `out` mean on a byref; any other attribute needs marshaling.
                    foreach (CustomAttributeData attribute in p.GetCustomAttributesData())
                        if (attribute.AttributeType != typeof(InAttribute) && attribute.AttributeType != typeof(OutAttribute) &&
                            attribute.AttributeType.FullName != "System.Runtime.CompilerServices.IsReadOnlyAttribute")
                            throw NotBlittable(delegateType, "parameter " + p.Name);
                    Type element = p.ParameterType.GetElementType()!;
                    if (element.IsPointer || element.IsFunctionPointer)
                        throw NotBlittable(delegateType, "parameter " + p.Name);
                    KindOf(element, delegateType, "parameter " + p.Name);
                    byRefElements[i] = element;
                    readsIn[i] = !p.IsOut || p.IsIn;
                    writesBack[i] = !p.IsIn || p.IsOut;
                    kinds[i] = Kind.I32;
                    types[i] = typeof(IntPtr);
                    signature.Append(Letter(kinds[i]));
                    continue;
                }
                if (p.GetCustomAttributesData().Count != 0)
                    throw NotBlittable(delegateType, "parameter " + p.Name);
                kinds[i] = KindOf(p.ParameterType, delegateType, "parameter " + p.Name);
                types[i] = p.ParameterType;
                signature.Append(Letter(kinds[i]));
            }
            var shape = new Shape(ret, invoke.ReturnType, kinds, types, signature.ToString(), byRefElements, readsIn, writesBack);
            s_shapes[delegateType] = shape;
            return shape;
        }

        private static char Letter(Kind kind) => kind switch { Kind.Void => 'v', Kind.I64 => 'l', Kind.F32 => 'f', Kind.F64 => 'd', _ => 'i' };

        private static NotSupportedException NotBlittable(Type delegateType, string what) =>
            new NotSupportedException($"Delegate type {delegateType} cannot be converted to a native function pointer on the browser: its {what} needs marshaling. Only blittable signatures are supported.");

        // The wasm32 C ABI kind of a blittable type. A struct whose layout is one scalar is passed as
        // that scalar (as clang passes it).
        [UnconditionalSuppressMessage("ReflectionAnalysis", "IL2070", Justification = "Fields of a value type crossing a native boundary are kept by the marshaling analysis.")]
        private static Kind KindOf(Type type, Type delegateType, string what)
        {
            if (type.IsPointer || type.IsFunctionPointer || type == typeof(IntPtr) || type == typeof(UIntPtr))
                return Kind.I32;
            if (type.IsEnum)
                type = Enum.GetUnderlyingType(type);
            if (type == typeof(int) || type == typeof(uint) || type == typeof(short) || type == typeof(ushort) ||
                type == typeof(sbyte) || type == typeof(byte))
                return Kind.I32;
            if (type == typeof(long) || type == typeof(ulong)) return Kind.I64;
            if (type == typeof(float)) return Kind.F32;
            if (type == typeof(double)) return Kind.F64;
            if (type.IsValueType && !type.IsPrimitive)
            {
                FieldInfo[] fields = type.GetFields(BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic);
                if (fields.Length == 1 && fields[0].FieldType != type && !fields[0].FieldType.IsEnum &&
                    (fields[0].FieldType.IsPrimitive || fields[0].FieldType.IsPointer) &&
                    fields[0].FieldType != typeof(bool) && fields[0].FieldType != typeof(char))
                    return KindOf(fields[0].FieldType, delegateType, what);
            }
            // bool, char, strings, arrays, classes, delegates and wider structs all need marshaling.
            throw NotBlittable(delegateType, what);
        }

        // Called by every entry point created above, from the wasm thunk the host instantiated.
        // args: one 8-byte slot per parameter (i32 sign-extended, f32 in the low 4 bytes); ret: one slot.
        [UnmanagedCallersOnly(EntryPoint = "SystemJS_ExecuteDelegateEntrypoint")]
        [UnconditionalSuppressMessage("ReflectionAnalysis", "IL2062", Justification = "The types are a delegate signature's parameter types, which the delegate's Invoke method keeps.")]
        [UnconditionalSuppressMessage("ReflectionAnalysis", "IL2067", Justification = "The types are a delegate signature's parameter types, which the delegate's Invoke method keeps.")]
        private static void ExecuteDelegateEntrypoint(IntPtr handle, long* args, int count, long* ret)
        {
            object? target = GCHandle.FromIntPtr(handle).Target;
            if (target is not Delegate d)
            {
                Environment.FailFast("A callback was made on a garbage collected delegate (browser delegate entry point).");
                return;
            }
            try
            {
                Shape shape = s_shapes[d.GetType()];
                if (count != shape.Parameters.Length)
                    Environment.FailFast($"Delegate entry point called with {count} arguments; {d.GetType()} takes {shape.Parameters.Length}.");
                object?[] values = new object?[count];
                for (int i = 0; i < count; i++)
                {
                    Type? element = shape.ByRefElements[i];
                    if (element is null) { values[i] = Box(shape.ParameterTypes[i], shape.Parameters[i], &args[i]); continue; }
                    // A byref: the slot holds the native pointer (wasm32: its low 32 bits).
                    byte* pointee = (byte*)(nint)(*(int*)&args[i]);
                    values[i] = shape.ReadsIn[i] && pointee != null ? BoxFrom(element, pointee) : RuntimeHelpers.GetUninitializedObject(element);
                }
                object? result = d.DynamicInvoke(values);
                for (int i = 0; i < count; i++)
                {
                    Type? element = shape.ByRefElements[i];
                    byte* pointee = element is null ? null : (byte*)(nint)(*(int*)&args[i]);
                    if (element is not null && shape.WritesBack[i] && pointee != null && values[i] is not null)
                        Unsafe.CopyBlockUnaligned(ref *pointee, ref RuntimeHelpers.GetRawData(values[i]!), (uint)RuntimeHelpers.SizeOf(element.TypeHandle));
                }
                if (shape.Return != Kind.Void)
                    Unbox(shape.ReturnType, shape.Return, result, ret);
            }
            catch (TargetInvocationException tie) when (tie.InnerException is not null)
            {
                // As on other CoreCLR targets, an exception escaping a reverse P/Invoke is fatal.
                Environment.FailFast("Unhandled exception in a delegate called from native code.", tie.InnerException);
            }
            catch (Exception e)
            {
                Environment.FailFast("Unhandled exception in a delegate called from native code.", e);
            }
        }

        // A boxed value of `type` from one argument slot.
        [UnconditionalSuppressMessage("ReflectionAnalysis", "IL2067", Justification = "The types are a delegate signature's parameter types, which the delegate's Invoke method keeps.")]
        private static object Box(Type type, Kind kind, long* slot)
        {
            // wasm32: a pointer is the slot's low 32 bits.
            if (type.IsPointer)
                return Pointer.Box((void*)(nint)(*(int*)slot), type);
            object boxed = RuntimeHelpers.GetUninitializedObject(type.IsFunctionPointer ? typeof(IntPtr) : type);
            ref byte data = ref RuntimeHelpers.GetRawData(boxed);
            int size = RuntimeHelpers.SizeOf(boxed.GetType().TypeHandle);
            switch (kind)
            {
                case Kind.I64: Unsafe.WriteUnaligned(ref data, *slot); break;
                case Kind.F32: Unsafe.WriteUnaligned(ref data, *(float*)slot); break;
                case Kind.F64: Unsafe.WriteUnaligned(ref data, *(double*)slot); break;
                default:
                    // i32 and narrower: the low `size` bytes of the slot (little endian).
                    Unsafe.CopyBlockUnaligned(ref data, ref *(byte*)slot, (uint)size);
                    break;
            }
            return boxed;
        }

        // A boxed `type` copied from native memory (a byref parameter's pointee).
        [UnconditionalSuppressMessage("ReflectionAnalysis", "IL2067", Justification = "The types are a delegate signature's parameter types, which the delegate's Invoke method keeps.")]
        private static object BoxFrom(Type type, byte* pointee)
        {
            object boxed = RuntimeHelpers.GetUninitializedObject(type);
            Unsafe.CopyBlockUnaligned(ref RuntimeHelpers.GetRawData(boxed), ref *pointee, (uint)RuntimeHelpers.SizeOf(type.TypeHandle));
            return boxed;
        }

        // Writes `value` (a boxed `type`) into the return slot.
        private static void Unbox(Type type, Kind kind, object? value, long* slot)
        {
            *slot = 0;
            if (value is null) return;
            if (value is Pointer p) { *(IntPtr*)slot = (IntPtr)Pointer.Unbox(p); return; }
            ref byte data = ref RuntimeHelpers.GetRawData(value);
            int size = RuntimeHelpers.SizeOf(value.GetType().TypeHandle);
            switch (kind)
            {
                case Kind.I64: *slot = Unsafe.ReadUnaligned<long>(ref data); break;
                case Kind.F32: *(float*)slot = Unsafe.ReadUnaligned<float>(ref data); break;
                case Kind.F64: *(double*)slot = Unsafe.ReadUnaligned<double>(ref data); break;
                default:
                    Unsafe.CopyBlockUnaligned(ref *(byte*)slot, ref data, (uint)size);
                    break;
            }
        }

        // Implemented in JavaScript (System.Native.Browser native/delegate-entrypoints.ts). Returns the
        // new entry point's table index, or 0 when the host cannot create one.
        [LibraryImport(RuntimeHelpers.QCall)]
        private static partial IntPtr SystemJS_CreateDelegateEntrypoint(IntPtr delegateHandle, byte* signature);
    }
}
