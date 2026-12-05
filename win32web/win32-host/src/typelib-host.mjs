// Win32Web: registered type libraries (oleaut32 LoadRegTypeLib) that Windows code loads for its own IDispatch support.
//
// WinForms' AccessibleObject implements IDispatch over IAccessible's type information (AccessibleDispatch), which it loads
// from oleacc.dll's registered type library ({1EA4DBF0-3C3B-11CF-810C-00AA00389B71} 1.1) when the first accessible
// object is created: keyboard navigation in a menu does that. The type information only serves an accessibility client
// calling IDispatch, which no browser page has.
//
// Modelled (documented ITypeLib/ITypeInfo contracts): LoadRegTypeLib of that library answers one host ITypeLib (each
// load AddRef's it, as Windows' type library cache does); ITypeLib::GetTypeInfoOfGuid(IID_IAccessible) answers its
// ITypeInfo; both answer QueryInterface for IUnknown and their own interface and count references.
// Not modelled, so diagnosed by name: every other ITypeLib and ITypeInfo method (the type descriptions themselves: an
// IDispatch call on an accessible object), other types of the library, and other type libraries (left to ole-host.mjs).

const S_OK = 0, E_NOINTERFACE = 0x80004002 | 0, E_INVALIDARG = 0x80070057 | 0, E_POINTER = 0x80004003 | 0;
const iidUnknown = "00000000-0000-0000-c000-000000000046", iidTypeLib = "00020402-0000-0000-c000-000000000046",
    iidTypeInfo = "00020401-0000-0000-c000-000000000046";
const accessibilityLibrary = "1ea4dbf0-3c3b-11cf-810c-00aa00389b71", iidAccessible = "618736e0-3c3d-11cf-810c-00aa00389b71";

// next: the registry entries this one falls back to (ole-host.mjs's LoadRegTypeLib). functionPointer(signature, fn): a
// host function as a guest-callable function pointer. allocate(state, bytes): fixed guest memory for the objects.
export function createTypeLibraryRegistry({ next, functionPointer, allocate }) {
    const failNamed = problem => Error("Win32Web oleaut32: " + problem);
    const view = state => new DataView(state.memory.buffer);
    const guidText = (state, at) => {
        const b = new Uint8Array(state.memory.buffer, at >>> 0, 16), hex = i => b[i].toString(16).padStart(2, "0");
        return [3, 2, 1, 0].map(hex).join("") + "-" + [5, 4].map(hex).join("") + "-" + [7, 6].map(hex).join("") + "-" +
            [8, 9].map(hex).join("") + "-" + [10, 11, 12, 13, 14, 15].map(hex).join("");
    };

    let library = 0, accessibleInfo = 0;
    const objects = new Map(); // address -> { interfaceId, references }
    let vtables = null;

    function buildVtables(state) {
        if (!functionPointer || !allocate) throw failNamed("type library objects need the launch's host function pointers");
        const method = (signature, body) => functionPointer(signature, (...args) => body(state, ...args));
        const notModelled = (signature, name) => method(signature, () => {
            throw failNamed(name + " is not modelled (the type information only serves IDispatch calls from an accessibility client)");
        });
        const unknown = interfaceId => [
            method("stdcall:i32(p32,p32,p32)", (s, object, iid, result) => {
                if ((result >>> 0) === 0) return E_POINTER;
                const asked = guidText(s, iid);
                if (asked !== iidUnknown && asked !== interfaceId) { view(s).setUint32(result >>> 0, 0, true); return E_NOINTERFACE; }
                objects.get(object >>> 0).references++;
                view(s).setUint32(result >>> 0, object >>> 0, true);
                return S_OK;
            }),
            method("stdcall:u32(p32)", (s, object) => ++objects.get(object >>> 0).references),
            // The objects live as long as the launch: Windows keeps a loaded type library cached too.
            method("stdcall:u32(p32)", (s, object) => Math.max(0, --objects.get(object >>> 0).references)),
        ];
        const typeLib = [
            ...unknown(iidTypeLib),
            notModelled("stdcall:u32(p32)", "ITypeLib::GetTypeInfoCount"),
            notModelled("stdcall:i32(p32,u32,p32)", "ITypeLib::GetTypeInfo"),
            notModelled("stdcall:i32(p32,u32,p32)", "ITypeLib::GetTypeInfoType"),
            // GetTypeInfoOfGuid(guid, ppTInfo)
            method("stdcall:i32(p32,p32,p32)", (s, object, guid, result) => {
                if ((result >>> 0) === 0 || (guid >>> 0) === 0) return E_INVALIDARG;
                const asked = guidText(s, guid);
                if (asked !== iidAccessible) throw failNamed("ITypeLib::GetTypeInfoOfGuid of {" + asked + "} in the accessibility type library is not modelled");
                objects.get(accessibleInfo).references++;
                view(s).setUint32(result >>> 0, accessibleInfo, true);
                return S_OK;
            }),
            notModelled("stdcall:i32(p32,p32)", "ITypeLib::GetLibAttr"),
            notModelled("stdcall:i32(p32,p32)", "ITypeLib::GetTypeComp"),
            notModelled("stdcall:i32(p32,i32,p32,p32,p32,p32)", "ITypeLib::GetDocumentation"),
            notModelled("stdcall:i32(p32,p32,u32,p32)", "ITypeLib::IsName"),
            notModelled("stdcall:i32(p32,p32,u32,p32,p32,p32)", "ITypeLib::FindName"),
            notModelled("stdcall:void(p32,p32)", "ITypeLib::ReleaseTLibAttr"),
        ];
        const typeInfo = [
            ...unknown(iidTypeInfo),
            notModelled("stdcall:i32(p32,p32)", "ITypeInfo::GetTypeAttr of IAccessible"),
            notModelled("stdcall:i32(p32,p32)", "ITypeInfo::GetTypeComp of IAccessible"),
            notModelled("stdcall:i32(p32,u32,p32)", "ITypeInfo::GetFuncDesc of IAccessible"),
            notModelled("stdcall:i32(p32,u32,p32)", "ITypeInfo::GetVarDesc of IAccessible"),
            notModelled("stdcall:i32(p32,i32,p32,u32,p32)", "ITypeInfo::GetNames of IAccessible"),
            notModelled("stdcall:i32(p32,u32,p32)", "ITypeInfo::GetRefTypeOfImplType of IAccessible"),
            notModelled("stdcall:i32(p32,u32,p32)", "ITypeInfo::GetImplTypeFlags of IAccessible"),
            notModelled("stdcall:i32(p32,p32,u32,p32)", "ITypeInfo::GetIDsOfNames of IAccessible"),
            notModelled("stdcall:i32(p32,p32,i32,u32,p32,p32,p32,p32)", "ITypeInfo::Invoke of IAccessible"),
            notModelled("stdcall:i32(p32,i32,p32,p32,p32,p32)", "ITypeInfo::GetDocumentation of IAccessible"),
            notModelled("stdcall:i32(p32,i32,i32,p32,p32,p32)", "ITypeInfo::GetDllEntry of IAccessible"),
            notModelled("stdcall:i32(p32,u32,p32)", "ITypeInfo::GetRefTypeInfo of IAccessible"),
            notModelled("stdcall:i32(p32,i32,i32,p32)", "ITypeInfo::AddressOfMember of IAccessible"),
            notModelled("stdcall:i32(p32,p32,p32,p32)", "ITypeInfo::CreateInstance of IAccessible"),
            notModelled("stdcall:i32(p32,i32,p32)", "ITypeInfo::GetMops of IAccessible"),
            notModelled("stdcall:i32(p32,p32,p32)", "ITypeInfo::GetContainingTypeLib of IAccessible"),
            notModelled("stdcall:void(p32,p32)", "ITypeInfo::ReleaseTypeAttr of IAccessible"),
            notModelled("stdcall:void(p32,p32)", "ITypeInfo::ReleaseFuncDesc of IAccessible"),
            notModelled("stdcall:void(p32,p32)", "ITypeInfo::ReleaseVarDesc of IAccessible"),
        ];
        const table = methods => {
            const at = allocate(state, 4 * methods.length);
            methods.forEach((pointer, i) => view(state).setUint32(at + 4 * i, pointer, true));
            return at;
        };
        return { typeLib: table(typeLib), typeInfo: table(typeInfo) };
    }
    function create(state, vtable, interfaceId) {
        const object = allocate(state, 8);
        view(state).setUint32(object, vtable, true);
        objects.set(object, { interfaceId, references: 0 });
        return object;
    }

    const loadRegTypeLib = next["oleaut32!LoadRegTypeLib"];
    return {
        // LoadRegTypeLib(rguid, wVerMajor, wVerMinor, lcid, pptlib): oleacc's library 1.0 or 1.1 (the registered 1.1
        // satisfies any 1.x up to it); anything else as before.
        "oleaut32!LoadRegTypeLib": (state, guid, major, minor, lcid, result) => {
            if ((result >>> 0) === 0 || (guid >>> 0) === 0 || guidText(state, guid) !== accessibilityLibrary || (major & 0xffff) !== 1 || (minor & 0xffff) > 1)
                return loadRegTypeLib(state, guid, major, minor, lcid, result);
            if (!library) {
                vtables ??= buildVtables(state);
                library = create(state, vtables.typeLib, iidTypeLib);
                accessibleInfo = create(state, vtables.typeInfo, iidTypeInfo);
            }
            objects.get(library).references++;
            view(state).setUint32(result >>> 0, library, true);
            return S_OK;
        },
    };
}
