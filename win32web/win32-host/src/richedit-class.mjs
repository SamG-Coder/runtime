// Win32Web: the rich edit control, RICHEDIT50W (msftedit.dll), WinForms' RichTextBox: plain text with one default
// character format, on the EDIT engine (edit-class.mjs).
//
// Recorded on Windows 11 (tools/ComctlRecorder: a hidden RICHEDIT50W as WinForms creates it, Segoe UI 9):
//   - WS_EX_CLIENTEDGE stays (the client area is 2 pixels in on each side) and DefWindowProc paints it: the classic
//     sunken edge, not the themed EDIT border.
//   - The format rectangle (EM_GETRECT) is the client area less 1 pixel on the left, top and right; text starts at
//     its corner (no font margins). The background is plain COLOR_WINDOW, with no WM_CTLCOLOR* to the parent.
// Documented (Microsoft's rich edit reference), not yet recorded (TO RECORD): word wrap at the window unless
// EM_SETTARGETDEVICE asks for none (WS_HSCROLL does not stop it, unlike EDIT); scroll bars shown only while needed
// (ES_DISABLENOSCROLL keeps them); paragraph breaks are CR internally (GT_USECRLF / GTL_USECRLF report CR LF);
// EM_POSFROMCHAR and EM_CHARFROMPOS take POINTL pointers; EM_STREAMIN / EM_STREAMOUT move plain text through the
// caller's EDITSTREAM callback (CP_ACP bytes, or UTF-16 with SF_UNICODE).
// Not implemented, so diagnosed: RTF (SF_RTF), formatting a selection differently from the rest, paragraph
// formats other than the default, zoom, automatic URL detection on text that holds a URL, OLE (EM_GETOLEINTERFACE),
// EM_SETTARGETDEVICE with a device, and finding text.
import { createEditClass } from "./edit-class.mjs";

const WM_SETTEXT = 0x000c, WM_PAINT = 0x000f, WM_SETFONT = 0x0030, WM_GETFONT = 0x0031, WM_NCDESTROY = 0x0082,
    WM_CONTEXTMENU = 0x007b, WM_NCCREATE = 0x0081;
const EM_GETSEL = 0x00b0, EM_SETSEL = 0x00b1, EM_LINEFROMCHAR = 0x00c9, EM_REPLACESEL = 0x00c2, EM_LIMITTEXT = 0x00c5,
    EM_POSFROMCHAR = 0x00d6, EM_CHARFROMPOS = 0x00d7;
const EM = { GETCHARFORMAT: 0x43a, EXGETSEL: 0x434, EXLIMITTEXT: 0x435, EXLINEFROMCHAR: 0x436, EXSETSEL: 0x437,
    GETEVENTMASK: 0x43b, GETOLEINTERFACE: 0x43c, GETPARAFORMAT: 0x43d, GETSELTEXT: 0x43e, HIDESELECTION: 0x43f,
    SETBKGNDCOLOR: 0x443, SETCHARFORMAT: 0x444, SETEVENTMASK: 0x445, SETOLECALLBACK: 0x446, SETPARAFORMAT: 0x447,
    SETTARGETDEVICE: 0x448, STREAMIN: 0x449, STREAMOUT: 0x44a, SETOPTIONS: 0x44d, GETOPTIONS: 0x44e, SETUNDOLIMIT: 0x452,
    REDO: 0x454, CANREDO: 0x455, GETUNDONAME: 0x456, GETREDONAME: 0x457, SETTEXTMODE: 0x459, GETTEXTMODE: 0x45a,
    AUTOURLDETECT: 0x45b, GETAUTOURLDETECT: 0x45c, GETTEXTEX: 0x45e, GETTEXTLENGTHEX: 0x45f, SETTEXTEX: 0x461,
    SETLANGOPTIONS: 0x478, GETLANGOPTIONS: 0x479, SETTYPOGRAPHYOPTIONS: 0x4ca, GETTYPOGRAPHYOPTIONS: 0x4cb,
    SETEDITSTYLE: 0x4cc, GETEDITSTYLE: 0x4cd, GETZOOM: 0x4e0, SETZOOM: 0x4e1 };
const SCF_SELECTION = 0x1, SCF_ALL = 0x4;
const CFM_BOLD = 0x1, CFM_ITALIC = 0x2, CFM_UNDERLINE = 0x4, CFM_STRIKEOUT = 0x8, CFM_COLOR = 0x40000000, CFM_FACE = 0x20000000,
    CFM_SIZE = 0x80000000, CFM_CHARSET = 0x8000000;
const CFE_BOLD = 0x1, CFE_ITALIC = 0x2, CFE_UNDERLINE = 0x4, CFE_STRIKEOUT = 0x8, CFE_AUTOCOLOR = 0x40000000;
const SF_TEXT = 0x1, SF_RTF = 0x2, SF_UNICODE = 0x10, SFF_SELECTION = 0x8000;
const ES_DISABLENOSCROLL = 0x2000, COLOR_WINDOW = 5, COLOR_WINDOWTEXT = 8, COLOR_GRAYTEXT = 17;
const streamCallbackSignature = "stdcall:u32(p32,p32,i32,p32)";

export function createRichEditClass(context) {
    const { windows, call, withFrame, view, writeString, fail, defWindowProc, style, callFunction } = context;
    const rich = new Map();
    const failRich = problem => fail("RICHEDIT50W", problem);
    const stateOf = hwnd => {
        let state = rich.get(hwnd >>> 0);
        if (!state) rich.set(hwnd >>> 0, state = { background: null, textColor: null, ownedFont: 0, eventMask: 0, options: 0,
            langOptions: 0, autoUrl: 0, undoLimit: 100, editStyle: 0, typography: 0, wrap: true, oleCallback: 0 });
        return state;
    };
    const edit = createEditClass({ ...context, className: "RICHEDIT50W", variant: {
        formatRect: (width, height) => [1, 1, Math.max(1, width - 1), height],
        noFontMargins: true,
        plainRedraw: true,
        classicBorder: true,
        wraps: hwnd => stateOf(hwnd).wrap,
        autoScrollBars: hwnd => !(style(hwnd) & ES_DISABLENOSCROLL),
        colors: hwnd => {
            const state = stateOf(hwnd), enabled = windows.isWindowEnabled(hwnd);
            return { background: state.background ?? call("user32!GetSysColor", COLOR_WINDOW),
                text: !enabled ? call("user32!GetSysColor", COLOR_GRAYTEXT) : state.textColor ?? call("user32!GetSysColor", COLOR_WINDOWTEXT) };
        }
    } });
    const send = (hwnd, message, wparam = 0, lparam = 0) => edit.procedure(hwnd, message, wparam, lparam);
    const textOf = hwnd => windows.getWindowTitle(hwnd) ?? "";
    const selectionOf = hwnd => { const packed = send(hwnd, EM_GETSEL); return [packed & 0xffff, packed >>> 16]; };

    // CHARFORMAT2W: cbSize, dwMask, dwEffects, yHeight (twips), yOffset, crTextColor, bCharSet, bPitchAndFamily,
    // szFaceName[32], wWeight, ... The default format becomes the edit's font (a LOGFONT from it) and text colour.
    function setCharFormat(hwnd, flags, at) {
        const state = stateOf(hwnd), data = view(), mask = data.getUint32(at + 4, true), effects = data.getUint32(at + 8, true);
        const [start, end] = selectionOf(hwnd);
        if ((flags & SCF_SELECTION) && !(flags & SCF_ALL) && !(start === 0 && end >= textOf(hwnd).length))
            throw failRich("formatting a selection differently from the rest of the text is not implemented");
        if (mask & CFM_COLOR) state.textColor = effects & CFE_AUTOCOLOR ? null : data.getUint32(at + 20, true);
        if (mask & (CFM_SIZE | CFM_FACE | CFM_BOLD | CFM_ITALIC | CFM_UNDERLINE | CFM_STRIKEOUT | CFM_CHARSET)) withFrame(frame => {
            const current = send(hwnd, WM_GETFONT);
            if (!current) throw failRich("a character format before WM_SETFONT (the system font) is not implemented");
            for (let i = 0; i < 92; i += 4) view().setInt32(frame + i, 0, true);
            call("gdi32!GetObjectW", current, 92, frame);
            const logFont = view();
            if (mask & CFM_SIZE) logFont.setInt32(frame, -Math.round(data.getInt32(at + 12, true) * 96 / 1440), true);
            if (mask & CFM_BOLD) logFont.setInt32(frame + 16, effects & CFE_BOLD ? 700 : 400, true);
            if (mask & CFM_ITALIC) logFont.setUint8(frame + 20, effects & CFE_ITALIC ? 1 : 0);
            if (mask & CFM_UNDERLINE) logFont.setUint8(frame + 21, effects & CFE_UNDERLINE ? 1 : 0);
            if (mask & CFM_STRIKEOUT) logFont.setUint8(frame + 22, effects & CFE_STRIKEOUT ? 1 : 0);
            if (mask & CFM_CHARSET) logFont.setUint8(frame + 23, data.getUint8(at + 24));
            if (mask & CFM_FACE) for (let i = 0; i < 32; i++) logFont.setUint16(frame + 28 + 2 * i, data.getUint16(at + 26 + 2 * i, true), true);
            const font = call("gdi32!CreateFontIndirectW", frame);
            send(hwnd, WM_SETFONT, font, 0);
            if (state.ownedFont) call("gdi32!DeleteObject", state.ownedFont);
            state.ownedFont = font;
        });
        if (windows.isWindowVisible(hwnd)) windows.invalidateShownWindow(hwnd);
        return 1;
    }
    function getCharFormat(hwnd, at) {
        const state = stateOf(hwnd), data = view(), font = send(hwnd, WM_GETFONT);
        withFrame(frame => {
            for (let i = 0; i < 92; i += 4) view().setInt32(frame + i, 0, true);
            if (font) call("gdi32!GetObjectW", font, 92, frame);
            const logFont = view();
            const effects = (logFont.getInt32(frame + 16, true) >= 600 ? CFE_BOLD : 0) | (logFont.getUint8(frame + 20) ? CFE_ITALIC : 0) |
                (logFont.getUint8(frame + 21) ? CFE_UNDERLINE : 0) | (logFont.getUint8(frame + 22) ? CFE_STRIKEOUT : 0) | (state.textColor === null ? CFE_AUTOCOLOR : 0);
            data.setUint32(at + 4, (CFM_BOLD | CFM_ITALIC | CFM_UNDERLINE | CFM_STRIKEOUT | CFM_COLOR | CFM_FACE | CFM_SIZE | CFM_CHARSET) >>> 0, true);
            data.setUint32(at + 8, effects >>> 0, true);
            data.setInt32(at + 12, Math.round(Math.abs(logFont.getInt32(frame, true)) * 1440 / 96), true);
            data.setInt32(at + 16, 0, true);
            data.setUint32(at + 20, state.textColor ?? 0, true);
            data.setUint8(at + 24, logFont.getUint8(frame + 23));
            data.setUint8(at + 25, logFont.getUint8(frame + 27));
            for (let i = 0; i < 32; i++) data.setUint16(at + 26 + 2 * i, logFont.getUint16(frame + 28 + 2 * i, true), true);
            if (data.getUint32(at, true) >= 92) data.setUint16(at + 90, logFont.getInt32(frame + 16, true), true);
        });
        return 0;
    }

    // EDITSTREAM (wasm32): dwCookie, dwError, pfnCallback. The callback fills (or takes) a buffer and reports the
    // bytes moved through *pcb; a non-zero answer or 0 bytes ends the stream.
    function streamIn(hwnd, format, at) {
        if (format & SF_RTF) throw failRich("RTF (EM_STREAMIN with SF_RTF) is not implemented");
        if (!(format & SF_TEXT)) throw failRich("EM_STREAMIN format 0x" + format.toString(16) + " is not implemented");
        if (!callFunction) throw failRich("EM_STREAMIN needs the host's guest calls (callFunction)");
        const data = view(), cookie = data.getUint32(at, true), callback = data.getUint32(at + 8, true);
        const chunks = [];
        withFrame(frame => {
            const buffer = frame + 16, capacity = 4096;
            for (; ;) {
                view().setInt32(frame, 0, true);
                const error = callFunction(callback, streamCallbackSignature, cookie, buffer, capacity, frame) >>> 0;
                const count = view().getInt32(frame, true);
                if (error) { view().setUint32(at + 4, error, true); break; }
                if (count <= 0) break;
                chunks.push(new Uint8Array(view().buffer.slice(buffer, buffer + count)));
            }
        });
        const all = new Uint8Array(chunks.reduce((n, b) => n + b.length, 0));
        let offset = 0;
        for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.length; }
        const text = new TextDecoder(format & SF_UNICODE ? "utf-16le" : "windows-1252").decode(all);
        if (2 * text.length + 2 > 60000) throw failRich("streaming in more than 30000 characters is not implemented");
        withFrame(frame => {
            writeString(frame, text);
            send(hwnd, format & SFF_SELECTION ? EM_REPLACESEL : WM_SETTEXT, 0, frame);
        });
        return text.length;
    }
    function streamOut(hwnd, format, at) {
        if (format & SF_RTF) throw failRich("RTF (EM_STREAMOUT with SF_RTF) is not implemented");
        if (!(format & SF_TEXT)) throw failRich("EM_STREAMOUT format 0x" + format.toString(16) + " is not implemented");
        if (!callFunction) throw failRich("EM_STREAMOUT needs the host's guest calls (callFunction)");
        let text = internal(textOf(hwnd));
        if (format & SFF_SELECTION) { const [start, end] = selectionOf(hwnd); text = internal(textOf(hwnd).slice(start, end)); }
        const bytes = format & SF_UNICODE ? new Uint8Array(Uint16Array.from(text, c => c.charCodeAt(0)).buffer)
            : Uint8Array.from(text, c => { const code = c.charCodeAt(0); if (code > 0xff) throw failRich("streaming out non-Latin-1 text as CP_ACP is not implemented"); return code; });
        const data = view(), cookie = data.getUint32(at, true), callback = data.getUint32(at + 8, true);
        withFrame(frame => {
            for (let offset = 0; offset < bytes.length;) {
                const chunk = bytes.subarray(offset, offset + 4096);
                new Uint8Array(view().buffer).set(chunk, frame + 16);
                view().setInt32(frame, 0, true);
                const error = callFunction(callback, streamCallbackSignature, cookie, frame + 16, chunk.length, frame) >>> 0;
                if (error) { view().setUint32(at + 4, error, true); break; }
                const written = view().getInt32(frame, true);
                if (written <= 0) break;
                offset += written;
            }
        });
        return text.length;
    }

    // Paragraph breaks are CR inside a rich edit; text taken out with GT_USECRLF has CR LF.
    function internal(text) { return text.replace(/\r\n/g, "\r"); }
    const external = (text, crlf) => crlf ? internal(text).replace(/\r/g, "\r\n") : internal(text);

    function procedure(hwnd, message, wparam, lparam) {
        hwnd >>>= 0;
        const state = stateOf(hwnd);
        switch (message) {
            case WM_NCCREATE: {
                // A rich edit's default text limit is 32767 characters (documented).
                const result = edit.procedure(hwnd, message, wparam, lparam);
                send(hwnd, EM_LIMITTEXT, 32767);
                return result;
            }
            case WM_NCDESTROY: if (state.ownedFont) call("gdi32!DeleteObject", state.ownedFont); rich.delete(hwnd); break;
            case WM_PAINT:
                if (state.autoUrl && /:\/\/|www\.|mailto:/i.test(textOf(hwnd))) throw failRich("automatic URL detection on text holding a URL is not implemented");
                break;
            case WM_CONTEXTMENU: return defWindowProc(hwnd, message, wparam, lparam);
            case EM_POSFROMCHAR: {
                const packed = send(hwnd, EM_POSFROMCHAR, lparam >>> 0);
                if (packed === -1) return 0;
                view().setInt32(wparam >>> 0, packed << 16 >> 16, true);
                view().setInt32((wparam >>> 0) + 4, packed >> 16, true);
                return 0;
            }
            case EM_CHARFROMPOS: {
                const x = view().getInt32(lparam >>> 0, true), y = view().getInt32((lparam >>> 0) + 4, true);
                const packed = send(hwnd, EM_CHARFROMPOS, 0, ((x & 0xffff) | ((y & 0xffff) << 16)) | 0);
                return packed === -1 ? textOf(hwnd).length : packed & 0xffff;
            }
            case EM.EXGETSEL: {
                const [start, end] = selectionOf(hwnd);
                view().setInt32(lparam >>> 0, start, true);
                view().setInt32((lparam >>> 0) + 4, end, true);
                return 0;
            }
            case EM.EXSETSEL: {
                send(hwnd, EM_SETSEL, view().getInt32(lparam >>> 0, true), view().getInt32((lparam >>> 0) + 4, true));
                return selectionOf(hwnd)[1];
            }
            case EM.EXLINEFROMCHAR: return send(hwnd, EM_LINEFROMCHAR, lparam);
            case EM.EXLIMITTEXT: return send(hwnd, EM_LIMITTEXT, (lparam >>> 0) || 65536);
            case EM.GETSELTEXT: {
                const [start, end] = selectionOf(hwnd), text = internal(textOf(hwnd).slice(start, end));
                writeString(lparam >>> 0, text);
                return text.length;
            }
            case EM.GETTEXTEX: {
                // GETTEXTEX: cb, flags (GT_USECRLF 1, GT_SELECTION 2), codepage, lpDefaultChar, lpUsedDefChar.
                const at = wparam >>> 0, bytes = view().getUint32(at, true), flags = view().getUint32(at + 4, true), codepage = view().getUint32(at + 8, true);
                if (codepage !== 1200) throw failRich("EM_GETTEXTEX in code page " + codepage + " is not implemented");
                const [start, end] = selectionOf(hwnd);
                const text = external(flags & 2 ? textOf(hwnd).slice(start, end) : textOf(hwnd), flags & 1);
                const count = Math.max(0, Math.min(text.length, Math.floor(bytes / 2) - 1));
                writeString(lparam >>> 0, text.slice(0, count));
                return count;
            }
            case EM.GETTEXTLENGTHEX: return external(textOf(hwnd), view().getUint32(wparam >>> 0, true) & 1).length;
            case EM.SETTEXTEX: {
                const flags = view().getUint32(wparam >>> 0, true), codepage = view().getUint32((wparam >>> 0) + 4, true);
                if (codepage !== 1200 && codepage !== 0xffffffff && lparam) throw failRich("EM_SETTEXTEX in code page " + codepage + " is not implemented");
                send(hwnd, flags & 2 ? EM_REPLACESEL : WM_SETTEXT, 0, lparam);
                return 1;
            }
            case EM.STREAMIN: return streamIn(hwnd, wparam >>> 0, lparam >>> 0);
            case EM.STREAMOUT: return streamOut(hwnd, wparam >>> 0, lparam >>> 0);
            case EM.SETCHARFORMAT: return setCharFormat(hwnd, wparam >>> 0, lparam >>> 0);
            case EM.GETCHARFORMAT: return getCharFormat(hwnd, lparam >>> 0);
            case EM.SETBKGNDCOLOR: {
                const previous = state.background ?? call("user32!GetSysColor", COLOR_WINDOW);
                state.background = wparam ? null : lparam >>> 0;
                if (windows.isWindowVisible(hwnd)) windows.invalidateShownWindow(hwnd);
                return previous;
            }
            case EM.SETEVENTMASK: { const previous = state.eventMask; state.eventMask = lparam >>> 0; return previous; }
            case EM.GETEVENTMASK: return state.eventMask;
            case EM.SETOPTIONS: {
                const operation = wparam & 0xffff, value = lparam >>> 0;
                state.options = (operation === 1 ? value : operation === 2 ? state.options | value : operation === 3 ? state.options & value : operation === 4 ? state.options ^ value : state.options) >>> 0;
                return state.options;
            }
            case EM.GETOPTIONS: return state.options;
            case EM.SETLANGOPTIONS: state.langOptions = lparam >>> 0; return 1;
            case EM.GETLANGOPTIONS: return state.langOptions;
            case EM.AUTOURLDETECT: state.autoUrl = wparam >>> 0; return 0;
            case EM.GETAUTOURLDETECT: return state.autoUrl;
            case EM.SETOLECALLBACK: state.oleCallback = lparam >>> 0; return 1;
            case EM.GETOLEINTERFACE: throw failRich("OLE (EM_GETOLEINTERFACE, IRichEditOle) is not implemented");
            case EM.SETTARGETDEVICE:
                if (wparam) throw failRich("EM_SETTARGETDEVICE with a target device is not implemented");
                if ((lparam | 0) > 1) throw failRich("a fixed line width (EM_SETTARGETDEVICE) is not implemented");
                state.wrap = (lparam | 0) === 0;
                if (windows.isWindowVisible(hwnd)) windows.invalidateShownWindow(hwnd);
                return 1;
            case EM.SETUNDOLIMIT: state.undoLimit = wparam >>> 0; return state.undoLimit;
            case EM.CANREDO: case EM.REDO: case EM.GETUNDONAME: case EM.GETREDONAME: return 0;
            case EM.SETTEXTMODE: if ((wparam >>> 0) !== 0x2) throw failRich("EM_SETTEXTMODE 0x" + (wparam >>> 0).toString(16) + " is not implemented"); return 0;
            case EM.GETTEXTMODE: return 0x2 | 0x8 | 0x20; // TM_RICHTEXT | TM_MULTILEVELUNDO | TM_MULTICODEPAGE
            case EM.SETEDITSTYLE: state.editStyle = ((state.editStyle & ~(lparam >>> 0)) | ((wparam >>> 0) & (lparam >>> 0))) >>> 0; return state.editStyle;
            case EM.GETEDITSTYLE: return state.editStyle;
            case EM.SETTYPOGRAPHYOPTIONS: state.typography = ((state.typography & ~(lparam >>> 0)) | ((wparam >>> 0) & (lparam >>> 0))) >>> 0; return 1;
            case EM.GETTYPOGRAPHYOPTIONS: return state.typography;
            case EM.GETZOOM: view().setInt32(wparam >>> 0, 0, true); view().setInt32(lparam >>> 0, 0, true); return 1;
            case EM.SETZOOM: if ((wparam | 0) !== (lparam | 0)) throw failRich("zoom (EM_SETZOOM) is not implemented"); return 1;
            case EM.HIDESELECTION: return 0;
            case EM.GETPARAFORMAT: {
                // PARAFORMAT2: cbSize, dwMask, wNumbering, wEffects, dxStartIndent, dxRightIndent, dxOffset, wAlignment...
                view().setUint32((lparam >>> 0) + 4, 0x8, true); // PFM_ALIGNMENT
                view().setUint16((lparam >>> 0) + 24, 1, true);  // PFA_LEFT
                return 0;
            }
            case EM.SETPARAFORMAT: {
                const at = lparam >>> 0, mask = view().getUint32(at + 4, true);
                if ((mask & ~0x8) || ((mask & 0x8) && view().getUint16(at + 24, true) !== 1)) throw failRich("paragraph formats other than left alignment are not implemented");
                return 1;
            }
        }
        if (message >= 0x0400 && message < 0x0500) throw failRich("message 0x" + message.toString(16) + " (wParam 0x" + (wparam >>> 0).toString(16) + ") is not implemented");
        return edit.procedure(hwnd, message, wparam, lparam);
    }
    return { ...edit, name: "RICHEDIT50W", procedure };
}
