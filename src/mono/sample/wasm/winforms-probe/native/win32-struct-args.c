// WinWAM probe: the six Win32 imports WinForms declares with a struct passed by value (POINT, GUID,
// VARIANT). StubGen does not forward those yet; wasm32 C passes such structs indirectly, so each takes
// a pointer here. Each fails loudly if WinForms ever calls it, naming the entry point.
#include <emscripten.h>
#include <stdint.h>

EM_JS(void, struct_arg_missing, (const char* name), {
    throw new Error("win32Host: " + UTF8ToString(name) + " (struct passed by value) is not bridged yet");
});

int32_t UiaRaiseAutomationPropertyChangedEvent(int32_t a, int32_t b, const void* oldValue, const void* newValue) { struct_arg_missing("UIAutomationCore!UiaRaiseAutomationPropertyChangedEvent"); return 0; }
int32_t ChildWindowFromPointEx(int32_t hwnd, const void* point, int32_t flags) { struct_arg_missing("USER32!ChildWindowFromPointEx"); return 0; }
int32_t WindowFromPoint(const void* point) { struct_arg_missing("USER32!WindowFromPoint"); return 0; }
int32_t HitTestThemeBackground(int32_t a, int32_t b, int32_t c, int32_t d, int32_t e, int32_t f, int32_t g, const void* point, int32_t h) { struct_arg_missing("UXTHEME!HitTestThemeBackground"); return 0; }
int32_t MonitorFromPoint(const void* point, int32_t flags) { struct_arg_missing("USER32!MonitorFromPoint"); return 0; }
int32_t GdipCreateEffect(const void* guid, int32_t effect) { struct_arg_missing("gdiplus!GdipCreateEffect"); return 0; }
