// Publishes the pieces of the .NET wasm runtime the Win32 host needs, from inside emscripten's JS
// scope (EM_JS bodies see its internals): the function table (managed callbacks such as WNDPROCs are
// table indices), the linear memory (pointers in Win32 calls are addresses in it), a way to set
// errno (which .NET on browser-wasm reads as the "last P/Invoke error" after a SetLastError call),
// and a page allocator.
//
// The StandardWasm hosts reserve memory by appending whole pages (memory.grow). Under emscripten that
// would both detach emscripten's cached heap views and hand the allocator pages it does not know
// about, so the host instead receives page-aligned blocks from the runtime's own allocator.
#include <emscripten.h>
#include <errno.h>
#include <stdlib.h>
#include <string.h>

EMSCRIPTEN_KEEPALIVE void Win32SetErrno(int value) { errno = value; }

// `pages` zeroed 64 KiB pages, 64 KiB aligned (memory.grow gives zeroed pages too). 0 on failure.
EMSCRIPTEN_KEEPALIVE void* Win32AllocPages(int pages)
{
    if (pages <= 0) return NULL;
    size_t bytes = (size_t)pages * 65536u;
    void* block = aligned_alloc(65536, bytes);
    if (block) memset(block, 0, bytes);
    return block;
}

EM_JS(void, publish_runtime, (void), {
    globalThis.win32Runtime = {
        table: wasmTable,
        memory: wasmMemory,
        setLastError: value => _Win32SetErrno(value | 0),
        allocPages: pages => _Win32AllocPages(pages | 0) >>> 0,
    };
});

__attribute__((constructor)) static void win32_runtime_init(void) { publish_runtime(); }
