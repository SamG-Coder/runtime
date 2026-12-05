import fontMargins from "./edit-font-margins.json" with { type: "json" };

// The EDIT system class for the browser host (lane C3 of #329, decision 0167, Stage 521): a single-line
// edit as WinForms' TextBox creates it inside the Common Controls 6 context, on lane D2's system-class
// seam (system-classes.mjs registers it beside BUTTON and STATIC).
//
// Measured on Windows 11 x86 (Stage 521: hidden edits under a hidden form, and a shown one on a private
// desktop, subclassed so the edit's own messages are logged):
// - Class: CS_GLOBALCLASS | CS_PARENTDC | CS_DBLCLKS (0x4088), four window-extra bytes, the I-beam
//   cursor, no background brush.
// - Creation with text sends the parent EN_UPDATE then EN_CHANGE (without text, nothing), then (as BUTTON
//   does) WM_NOTIFYFORMAT and WM_QUERYUISTATE. ES_PASSWORD starts with the password character U+25CF.
// - Every text change (WM_SETTEXT, EM_REPLACESEL, EM_UNDO, typing, deletion) sends EN_UPDATE, then, for
//   a visible edit, redraws at once through its own DC (WM_CTLCOLOREDIT), then EN_CHANGE. An insertion
//   past the limit (30000 by default; EM_SETLIMITTEXT 0 means 0x7FFFFFFE) sends EN_MAXTEXT instead.
// - WM_SETTEXT selects nothing at 0, clears the modified flag and the undo buffer. EM_REPLACESEL leaves
//   the caret after the new text; with wParam TRUE it can be undone. EM_UNDO restores the replaced text,
//   selected, and the undo then redoes.
// - EM_SETSEL orders its ends; -1 as the start keeps the caret and drops the selection, -1 as the end
//   means the end of the text.
// - EM_SETREADONLY and EM_SETPASSWORDCHAR change the style through SetWindowLong, so the edit receives
//   WM_STYLECHANGING and WM_STYLECHANGED.
// - Layout: the text line starts 1 pixel in from a WS_EX_CLIENTEDGE edit's client edge horizontally, and
//   1 pixel down when the client is at least the line height plus 2 high, then the left margin. WM_SETFONT
//   sets the font's margins (edit-font-margins.json, recorded per font by tools/EditFontMargins);
//   EM_SETMARGINS sets either margin, EC_USEFONTINFO (0xFFFF) meaning the font's. EM_POSFROMCHAR reports
//   the character's x and y 0, and -1 at or past the end; EM_CHARFROMPOS the nearest character
//   boundary, and -1 outside the client area.
// - WM_SETFOCUS redraws through a buffer (WM_CTLCOLOREDIT), creates and shows the caret at the caret's character, and
//   sends EN_SETFOCUS; WM_KILLFOCUS sends EN_KILLFOCUS, destroys the caret and invalidates a shown edit's client
//   (Stage 632). Both answer 1.
// - Painting fills the client area with the parent's WM_CTLCOLOREDIT brush, or WM_CTLCOLORSTATIC's for a
//   read-only or disabled edit, then draws the text with the DC's colours (COLOR_GRAYTEXT when
//   disabled) and the selection in COLOR_HIGHLIGHT and COLOR_HIGHLIGHTTEXT (COLOR_GRAYTEXT when disabled)
//   when focused or ES_NOHIDESEL. The default COLOR_WINDOW brush is drawn as an opaque theme fill.
//   WM_ERASEBKGND draws nothing and answers 1. A focused edit's WM_PAINT then redraws its line as WM_SETFOCUS
//   does (Stage 631).
// - WM_NCPAINT of the themed WS_EX_CLIENTEDGE border: WM_CTLCOLOREDIT, the parent's background
//   (DrawThemeParentBackground), WM_CTLCOLORSTATIC, then the EDIT theme's EP_EDITBORDER_NOSCROLL part over
//   the window rectangle. It answers 1.
// Multiline edits, horizontal scrolling, the clipboard, the mouse and anything else unrecorded are named
// errors.

const WM_CREATE = 0x0001, WM_SETFOCUS = 0x0007, WM_KILLFOCUS = 0x0008, WM_SETTEXT = 0x000c, WM_GETTEXT = 0x000d,
    WM_GETTEXTLENGTH = 0x000e, WM_PAINT = 0x000f, WM_ERASEBKGND = 0x0014, WM_SETFONT = 0x0030, WM_GETFONT = 0x0031,
    WM_NOTIFYFORMAT = 0x0055, WM_STYLECHANGING = 0x007c, WM_STYLECHANGED = 0x007d, WM_NCDESTROY = 0x0082,
    WM_NCPAINT = 0x0085, WM_GETDLGCODE = 0x0087, WM_KEYDOWN = 0x0100, WM_KEYUP = 0x0101, WM_CHAR = 0x0102,
    WM_COMMAND = 0x0111, WM_QUERYUISTATE = 0x0129, WM_CTLCOLOREDIT = 0x0133, WM_CTLCOLORSTATIC = 0x0138,
    WM_PRINTCLIENT = 0x0318, WM_CUT = 0x0300, WM_COPY = 0x0301, WM_PASTE = 0x0302, WM_CLEAR = 0x0303, WM_UNDO = 0x0304;
const EM_GETSEL = 0x00b0, EM_SETSEL = 0x00b1, EM_GETMODIFY = 0x00b8, EM_SETMODIFY = 0x00b9, EM_GETLINECOUNT = 0x00ba,
    EM_LINELENGTH = 0x00c1, EM_REPLACESEL = 0x00c2, EM_LIMITTEXT = 0x00c5, EM_CANUNDO = 0x00c6, EM_UNDO = 0x00c7,
    EM_SETPASSWORDCHAR = 0x00cc, EM_EMPTYUNDOBUFFER = 0x00cd, EM_GETFIRSTVISIBLELINE = 0x00ce, EM_SETREADONLY = 0x00cf,
    EM_GETPASSWORDCHAR = 0x00d2, EM_SETMARGINS = 0x00d3, EM_GETMARGINS = 0x00d4, EM_GETLIMITTEXT = 0x00d5,
    EM_POSFROMCHAR = 0x00d6, EM_CHARFROMPOS = 0x00d7;
const EN_SETFOCUS = 0x0100, EN_KILLFOCUS = 0x0200, EN_CHANGE = 0x0300, EN_UPDATE = 0x0400, EN_MAXTEXT = 0x0501;
const ES_MULTILINE = 0x4, ES_PASSWORD = 0x20, ES_NOHIDESEL = 0x100, ES_READONLY = 0x800, ES_ALIGNMENT = 0x3;
const WS_EX_CLIENTEDGE = 0x200, GWL_STYLE = -16, GWL_EXSTYLE = -20;
const EC_LEFTMARGIN = 1, EC_RIGHTMARGIN = 2, EC_USEFONTINFO = 0xffff;
const DLGC_WANTARROWS = 0x1, DLGC_HASSETSEL = 0x8, DLGC_WANTCHARS = 0x80;
const VK_END = 0x23, VK_HOME = 0x24, VK_LEFT = 0x25, VK_RIGHT = 0x27, VK_DELETE = 0x2e, VK_SHIFT = 0x10, VK_CONTROL = 0x11;
const COLOR_HIGHLIGHT = 13, COLOR_HIGHLIGHTTEXT = 14, COLOR_GRAYTEXT = 17;
const ETO_OPAQUE = 2, ETO_CLIPPED = 4, TRANSPARENT = 1;
const EP_EDITBORDER_NOSCROLL = 6, EPSN_NORMAL = 1, EPSN_FOCUSED = 3, EPSN_DISABLED = 4;
const EP_EDITTEXT = 1, ETS_NORMAL = 1, TMT_FILLCOLOR = 3802, COLOR_WINDOW = 5;
const DT_SINGLELINE = 0x20, DT_CALCRECT = 0x400, DT_NOPREFIX = 0x800;
const defaultLimit = 30000, unlimited = 0x7ffffffe, defaultPasswordChar = 0x25cf;

const marginsByFont = new Map(fontMargins.margins.map(({ face, weight, italic, height, left, right }) =>
    [face + "|" + weight + "|" + italic + "|" + height, [left, right]]));

// context: system-classes.mjs's helpers: windows, call(name, ...args) into the launch's native registry,
// send, withFrame, view, writeString, writeRect, fail, defWindowProc, paintWindow, parentOf, idOf,
// style, clientSize, windowDC() (display-context.mjs: getWindowDC and releaseDC for WM_NCPAINT), cursor.
export function createEditClass(context) {
    const { windows, call, send, withFrame, view, writeString, writeRect, fail, defWindowProc, paintWindow,
        parentOf, idOf, style, clientSize } = context;
    const edits = new Map();
    const exStyle = hwnd => windows.getWindowLong(hwnd, GWL_EXSTYLE, () => {}) >>> 0;
    const textOf = hwnd => windows.getWindowTitle(hwnd) ?? "";
    const pack = (low, high) => ((low & 0xffff) | ((high & 0xffff) << 16)) | 0;
    const failEdit = problem => fail("EDIT", problem);

    function stateOf(hwnd) {
        const state = edits.get(hwnd >>> 0);
        if (!state) throw failEdit("a message before WM_NCCREATE");
        return state;
    }

    function notify(hwnd, code) {
        const parent = parentOf(hwnd);
        if (parent) send(parent, WM_COMMAND, (code << 16) | (idOf(hwnd) & 0xffff), hwnd);
    }

    // ------------------------------------------------------------------ fonts and layout
    // The font's measurements through a memory DC: the line height, and a function giving the width of
    // a run of the displayed text.
    function measure(hwnd) {
        const state = stateOf(hwnd);
        if (!state.font) throw failEdit("measuring text in the system font (no WM_SETFONT) is not implemented");
        return withFrame(frame => {
            const dc = call("gdi32!CreateCompatibleDC", 0);
            try {
                call("gdi32!SelectObject", dc, state.font);
                call("gdi32!GetTextMetricsW", dc, frame);
                const lineHeight = view().getInt32(frame, true);
                // Character boundaries with the font's kerning pairs, as comctl32 (Uniscribe) places them
                // (recorded: "Te" is a pixel tighter). A pair shortens its first character's advance, so
                // character i starts at the kerned width of the first i + 1 characters less character i's
                // own advance; the end is the kerned width of the whole text. DrawTextW kerns;
                // GetTextExtentPoint32W measures one character's plain advance.
                const shown = displayed(hwnd);
                const kernedWidth = count => {
                    writeRect(frame + 32, [0, 0, 0, 0]);
                    call("user32!DrawTextW", dc, writeString(frame + 64, shown.slice(0, count)), count, frame + 32,
                        DT_CALCRECT | DT_SINGLELINE | DT_NOPREFIX);
                    return view().getInt32(frame + 40, true);
                };
                const advance = index => {
                    call("gdi32!GetTextExtentPoint32W", dc, writeString(frame + 64, shown[index]), 1, frame + 48);
                    return view().getInt32(frame + 48, true);
                };
                const positions = [0];
                for (let i = 1; i < shown.length; i++) positions.push(kernedWidth(i + 1) - advance(i));
                if (shown.length) positions.push(kernedWidth(shown.length));
                return { lineHeight, positions };
            } finally {
                call("gdi32!DeleteDC", dc);
            }
        });
    }

    // The text as displayed: the password character for each character under ES_PASSWORD.
    function displayed(hwnd) {
        const state = stateOf(hwnd), text = textOf(hwnd);
        return state.passwordChar ? String.fromCharCode(state.passwordChar).repeat(text.length) : text;
    }

    // The format rectangle: [left, top, right, bottom] in client coordinates, before the margins.
    function formatRect(hwnd, lineHeight) {
        const [width, height] = clientSize(hwnd);
        if ((exStyle(hwnd) & WS_EX_CLIENTEDGE) === 0) {
            // Win32Web, TO RECORD: Wine's EDIT_SetRectNP, which agrees with the client-edge case Stage 521
            // records below. With WS_BORDER (drawn by the edit) the rectangle comes in SM_CXBORDER + 1
            // on each side, and vertically by SM_CYBORDER + 1 when a line still fits; with no border it is
            // the whole client area (NumericUpDown's inner edit).
            if ((style(hwnd) & 0x00800000) === 0) return [0, 0, width, height];
            const inset = 2, vertical = height >= lineHeight + 2 * inset ? inset : 0;
            return [inset, vertical, width - inset, height - vertical];
        }
        const vertical = height >= lineHeight + 2 ? 1 : 0;
        return [1, vertical, width - 1, height - vertical];
    }

    // The layout: format rectangle, the x of each character boundary, and the line's top.
    function layout(hwnd) {
        const state = stateOf(hwnd);
        const { lineHeight, positions } = measure(hwnd);
        const format = formatRect(hwnd, lineHeight);
        const left = format[0] + state.margins[0], right = format[2] - state.margins[1];
        if (left + positions[positions.length - 1] > right)
            throw failEdit("text wider than the edit (horizontal scrolling) is not implemented");
        return { format, lineHeight, top: format[1], xs: positions.map(x => left + x) };
    }

    // The font's margins, recorded per font; the system font has none.
    function fontMarginsOf(hwnd) {
        const state = stateOf(hwnd);
        if (!state.font) return [0, 0];
        return withFrame(frame => {
            if (!call("gdi32!GetObjectW", state.font, 92, frame)) throw failEdit("WM_SETFONT with a handle that is not a font");
            const data = view();
            let face = "";
            for (let at = frame + 28; face.length < 32; at += 2) {
                const unit = data.getUint16(at, true);
                if (!unit) break;
                face += String.fromCharCode(unit);
            }
            const key = face + "|" + data.getInt32(frame + 16, true) + "|" + data.getUint8(frame + 20) + "|" + data.getInt32(frame, true);
            const margins = marginsByFont.get(key);
            if (!margins) throw failEdit("the margins of font " + key.replaceAll("|", " ") + " are not recorded (edit-font-margins.json)");
            return [...margins];
        });
    }

    // ------------------------------------------------------------------ editing
    const selection = state => [Math.min(state.anchor, state.caret), Math.max(state.anchor, state.caret)];

    // Replaces [start, end) with `inserted`, leaving the caret after it. undo: "replace" (EM_REPLACESEL
    // with wParam TRUE, EM_UNDO), "typing", or null for none. Returns false, after EN_MAXTEXT, when the
    // result would pass the limit.
    function replace(hwnd, start, end, inserted, undo) {
        const state = stateOf(hwnd), text = textOf(hwnd);
        if (text.length - (end - start) + inserted.length > state.limit) {
            if (inserted.length > 1) throw failEdit("truncating a replacement at the text limit is not implemented");
            notify(hwnd, EN_MAXTEXT);
            return false;
        }
        const removed = text.slice(start, end);
        windows.setWindowTitle(hwnd, text.slice(0, start) + inserted + text.slice(end));
        state.anchor = state.caret = start + inserted.length;
        state.modified = true;
        state.undo = undo === null ? null : { kind: undo, start, length: inserted.length, text: removed };
        changed(hwnd);
        return true;
    }

    // EN_UPDATE, the immediate redraw of a visible edit, EN_CHANGE.
    function changed(hwnd) {
        notify(hwnd, EN_UPDATE);
        if (windows.isWindowVisible(hwnd)) redraw(hwnd);
        notify(hwnd, EN_CHANGE);
    }

    // Draws the client area at once through the edit's own DC. Recorded (Stage 521, a shown TextBox):
    //   * after a change, unfocused, straight onto the window: its text blends as on a window surface and
    //     keeps the opaque default fill's alpha (decision 0209); focused, as the focus redraw below (Stage 632);
    //   * on WM_SETFOCUS, through a buffer, as WM_PAINT is: its text blends as on a memory DC, and every
    //     pixel it leaves has alpha 0, the default background included, so that background is the
    //     brush's plain fill rather than the opaque theme fill. Only the line's rectangle (the format
    //     rectangle's width, the line's height) is copied; the client's edges keep what they had.
    // For a hidden edit the DC shows nothing and only the parent's colours are asked for.
    function redraw(hwnd, buffered = false) {
        const contexts = context.windowDC();
        const hdc = contexts.getDC(hwnd);
        try {
            // A focused edit redraws a change as its focus redraw does (Stage 632: typing into ReferenceForm's
            // focused TextBox leaves its line at alpha 0); an unfocused one draws straight on the window.
            // The caret is hidden while a focused edit draws, so moving it afterwards restores the new pixels.
            const focused = stateOf(hwnd).focused;
            if (focused) call("user32!HideCaret", hwnd);
            try {
                if (buffered || focused) drawFocusedLine(hwnd, hdc);
                else draw(hwnd, hdc);
            } finally {
                if (focused) call("user32!ShowCaret", hwnd);
            }
        } finally {
            contexts.releaseDC(hwnd, hdc);
        }
    }

    // The focus redraw's pass: the client drawn through a buffer with the brush's plain fill, of which only
    // the line's rectangle (the format rectangle's width, the line's height) is copied onto hdc.
    function drawFocusedLine(hwnd, hdc) {
        const { format, top, lineHeight } = stateOf(hwnd).font ? layout(hwnd) : { format: [0, 0, 0, 0], top: 0, lineHeight: 0 };
        context.drawBuffered(hwnd, hdc, buffer => draw(hwnd, buffer, { themedFill: false }), [format[0], top, format[2], top + lineHeight]);
    }

    // Applies a style change as SetWindowLong(GWL_STYLE) does, which EM_SETREADONLY and EM_SETPASSWORDCHAR
    // use: WM_STYLECHANGING with a STYLESTRUCT (old, new), the change, then WM_STYLECHANGED (recorded).
    function setStyle(hwnd, value) {
        if (windows.isWindowVisible(hwnd)) throw failEdit("restyling a shown edit (its repaint) is not recorded yet");
        withFrame(frame => {
            const old = style(hwnd);
            view().setUint32(frame, old, true);
            view().setUint32(frame + 4, value >>> 0, true);
            send(hwnd, WM_STYLECHANGING, GWL_STYLE, frame);
            windows.setWindowStyle(hwnd, view().getUint32(frame + 4, true) | 0);
            view().setUint32(frame, old, true);
            send(hwnd, WM_STYLECHANGED, GWL_STYLE, frame);
        });
    }

    function keyDown(hwnd, key) {
        const state = stateOf(hwnd), text = textOf(hwnd);
        if (call("user32!GetKeyState", VK_SHIFT) < 0 || call("user32!GetKeyState", VK_CONTROL) < 0)
            throw failEdit("keys with Shift or Ctrl held (extending the selection, word moves) are not implemented");
        const [start, end] = selection(state);
        switch (key) {
            case VK_LEFT: case VK_RIGHT:
                if (start !== end) throw failEdit("an arrow key with a selection is not recorded yet");
                state.anchor = state.caret = key === VK_LEFT ? Math.max(0, state.caret - 1) : Math.min(text.length, state.caret + 1);
                break;
            case VK_HOME: state.anchor = state.caret = 0; break;
            case VK_END: state.anchor = state.caret = text.length; break;
            case VK_DELETE:
                if (style(hwnd) & ES_READONLY) break;
                if (start !== end) replace(hwnd, start, end, "", "typing");
                else if (start < text.length) replace(hwnd, start, start + 1, "", "typing");
                break;
            default:
                throw failEdit("WM_KEYDOWN of virtual key 0x" + key.toString(16) + " is not recorded yet");
        }
        moveCaret(hwnd);
        return 1;
    }

    function character(hwnd, code) {
        const state = stateOf(hwnd), [start, end] = selection(state);
        if (style(hwnd) & ES_READONLY) return 1;
        if (code === 8) {
            if (start !== end) replace(hwnd, start, end, "", "typing");
            else if (start > 0) replace(hwnd, start - 1, start, "", "typing");
        } else if (code >= 0x20) replace(hwnd, start, end, String.fromCharCode(code), "typing");
        else throw failEdit("WM_CHAR of control character 0x" + code.toString(16) + " is not recorded yet");
        moveCaret(hwnd);
        return 1;
    }

    // ------------------------------------------------------------------ caret
    function caretPoint(hwnd) {
        const { xs, top } = layout(hwnd);
        return [xs[stateOf(hwnd).caret], top];
    }
    function moveCaret(hwnd) {
        const state = stateOf(hwnd);
        if (!state.focused) return;
        const [x, y] = caretPoint(hwnd);
        call("user32!SetCaretPos", x, y);
    }

    // ------------------------------------------------------------------ painting
    function draw(hwnd, hdc, { themedFill: themed = true } = {}) {
        const state = stateOf(hwnd), parent = parentOf(hwnd);
        const enabled = windows.isWindowEnabled(hwnd);
        const readOnly = (style(hwnd) & ES_READONLY) !== 0;
        const [width, height] = clientSize(hwnd);
        withFrame(frame => {
            const colorMessage = readOnly || !enabled ? WM_CTLCOLORSTATIC : WM_CTLCOLOREDIT;
            const brush = parent ? send(parent, colorMessage, hdc, hwnd) : 0;
            if (themed && colorMessage === WM_CTLCOLOREDIT && brush !== 0 && brush === call("user32!GetSysColorBrush", COLOR_WINDOW))
                themedFill(hwnd, hdc, width, height, frame);
            else if (brush) call("user32!FillRect", hdc, writeRect(frame, [0, 0, width, height]), brush);
            const shown = displayed(hwnd);
            if (!shown) return;
            const { format, lineHeight, top, xs } = layout(hwnd);
            const saved = call("gdi32!SaveDC", hdc);
            try {
                call("gdi32!IntersectClipRect", hdc, ...format);
                call("gdi32!SelectObject", hdc, state.font);
                // The parent's WM_CTLCOLOR* answer set the DC's text colour; a disabled edit draws in
                // COLOR_GRAYTEXT.
                const textColor = enabled ? call("gdi32!GetTextColor", hdc) : call("user32!GetSysColor", COLOR_GRAYTEXT);
                const [start, end] = selection(state);
                const showSelection = start !== end && (state.focused || (style(hwnd) & ES_NOHIDESEL) !== 0);
                const text = writeString(frame + 32, shown);
                // The kerned advances, so the glyphs land on the character boundaries.
                const dx = frame + 32 + 2 * shown.length + 2 + ((2 * shown.length + 2) % 4 ? 2 : 0);
                for (let i = 0; i < shown.length; i++) view().setInt32(dx + 4 * i, xs[i + 1] - xs[i], true);
                call("gdi32!SetBkMode", hdc, TRANSPARENT);
                // The line in the text colour, then, with a shown selection, the whole line again in
                // COLOR_HIGHLIGHTTEXT on COLOR_HIGHLIGHT clipped to the highlight (ETO_OPAQUE | ETO_CLIPPED),
                // after the unselected spans clipped to themselves. The highlight runs the line's height from
                // the selection's first character boundary to one pixel past its last; a neighbouring glyph's
                // edge inside it takes the highlight's colours (recorded for six ranges).
                call("gdi32!SetTextColor", hdc, textColor);
                if (!showSelection) call("gdi32!ExtTextOutW", hdc, xs[0], top, 0, 0, text, shown.length, dx);
                else {
                    const highlight = [xs[start], top, xs[end] + 1, top + lineHeight];
                    for (const span of [[format[0], highlight[0]], [highlight[2], format[2]]])
                        if (span[0] < span[1]) call("gdi32!ExtTextOutW", hdc, xs[0], top, ETO_CLIPPED,
                            writeRect(frame + 16, [span[0], top, span[1], top + lineHeight]), text, shown.length, dx);
                    call("gdi32!SetBkColor", hdc, call("user32!GetSysColor", COLOR_HIGHLIGHT));
                    // A disabled edit keeps COLOR_GRAYTEXT on the highlight (recorded).
                    call("gdi32!SetTextColor", hdc, enabled ? call("user32!GetSysColor", COLOR_HIGHLIGHTTEXT) : textColor);
                    call("gdi32!ExtTextOutW", hdc, xs[0], top, ETO_OPAQUE | ETO_CLIPPED, writeRect(frame + 16, highlight), text, shown.length, dx);
                }
            } finally {
                call("gdi32!RestoreDC", hdc, saved);
            }
        });
    }

    // Recorded (Stage 521): with the default WM_CTLCOLOREDIT brush (COLOR_WINDOW's), comctl32 fills the
    // client area opaquely, alpha 0xFF, in the Edit theme's EP_EDITTEXT fill colour; any other brush,
    // including the default read-only and disabled COLOR_3DFACE one, is FillRect, alpha 0. EP_EDITTEXT is a
    // border-fill part, whose border does not show; the recorded result is drawn: the part's TMT_FILLCOLOR
    // composited at full opacity over the client area.
    function themedFill(hwnd, hdc, width, height, frame) {
        const theme = call("uxtheme!OpenThemeData", hwnd, writeString(frame + 64, "Edit"));
        if (!theme) throw failEdit("the default background needs the Edit theme class");
        try {
            if (call("uxtheme!GetThemeColor", theme, EP_EDITTEXT, ETS_NORMAL, TMT_FILLCOLOR, frame + 48) !== 0)
                throw failEdit("the Edit theme has no EP_EDITTEXT fill colour");
        } finally {
            call("uxtheme!CloseThemeData", theme);
        }
        const color = view().getUint32(frame + 48, true);
        const argb = (0xff000000 | ((color & 0xff) << 16) | (color & 0xff00) | ((color >>> 16) & 0xff)) >>> 0;
        const gdi = windows.gdi?.();
        if (!gdi || !gdi.composite(hdc, "EDIT background", [0, 0, width, height], null, () => argb))
            throw failEdit("the default background needs the launch's GDI host");
    }

    // The themed client edge in the window's non-client area.
    function paintBorder(hwnd) {
        if ((exStyle(hwnd) & WS_EX_CLIENTEDGE) === 0) return defWindowProc(hwnd, WM_NCPAINT, 1, 0);
        const parent = parentOf(hwnd);
        const contexts = context.windowDC();
        const hdc = contexts.getWindowDC(hwnd);
        if (!hdc) return 1;
        try {
            withFrame(frame => {
                if (parent) send(parent, WM_CTLCOLOREDIT, hdc, hwnd);
                // uxtheme's DrawThemeParentBackground offsets the DC by the child's client origin; this DC's
                // origin is the window rectangle's, so the viewport moves by the edge first.
                const geometry = windows.getWindowGeometry(hwnd);
                const dx = geometry.client[0] - geometry.outer[0], dy = geometry.client[1] - geometry.outer[1];
                call("gdi32!OffsetViewportOrgEx", hdc, dx, dy, 0);
                call("uxtheme!DrawThemeParentBackground", hwnd, hdc, 0);
                call("gdi32!OffsetViewportOrgEx", hdc, -dx, -dy, 0);
                if (parent) send(parent, WM_CTLCOLORSTATIC, hdc, hwnd);
                const outerWidth = geometry.outer[2] - geometry.outer[0], outerHeight = geometry.outer[3] - geometry.outer[1];
                const theme = call("uxtheme!OpenThemeData", hwnd, writeString(frame + 32, "Edit"));
                if (!theme) throw failEdit("the themed border needs the Edit theme class");
                try {
                    // The border part's sizing margins are 2 on each side; uxtheme draws smaller rectangles
                    // differently from the model (decision 0167), so they are an error here.
                    if (outerWidth < 4 || outerHeight < 4) throw failEdit("a themed border smaller than its margins is not implemented");
                    const partState = !windows.isWindowEnabled(hwnd) ? EPSN_DISABLED : stateOf(hwnd).focused ? EPSN_FOCUSED : EPSN_NORMAL;
                    call("uxtheme!DrawThemeBackground", theme, hdc, EP_EDITBORDER_NOSCROLL, partState,
                        writeRect(frame, [0, 0, outerWidth, outerHeight]), 0);
                } finally {
                    call("uxtheme!CloseThemeData", theme);
                }
            });
        } finally {
            contexts.releaseDC(hwnd, hdc);
        }
        return 1;
    }

    // ------------------------------------------------------------------ the window procedure
    function readText(lparam) {
        let text = "";
        if ((lparam >>> 0) !== 0) for (let at = lparam >>> 0; ; at += 2) {
            const unit = view().getUint16(at, true);
            if (unit === 0) break;
            text += String.fromCharCode(unit);
        }
        return text;
    }

    function editProcedure(hwnd, message, wparam, lparam) {
        hwnd >>>= 0;
        switch (message) {
            case 0x0081: { // WM_NCCREATE: the default stores the CREATESTRUCT text as the window text.
                if (style(hwnd) & ES_MULTILINE) throw failEdit("multiline edits (ES_MULTILINE) are not implemented");
                if (style(hwnd) & ES_ALIGNMENT) throw failEdit("centred and right-aligned edits are not implemented");
                edits.set(hwnd, { anchor: 0, caret: 0, limit: defaultLimit, modified: false, undo: null, margins: [0, 0],
                    font: 0, focused: false, passwordChar: style(hwnd) & ES_PASSWORD ? defaultPasswordChar : 0 });
                return defWindowProc(hwnd, message, wparam, lparam);
            }
            case WM_CREATE: {
                // The creation text counts as a change; an edit created without text sends nothing (recorded).
                if (textOf(hwnd)) changed(hwnd);
                const parent = parentOf(hwnd);
                if (parent) {
                    send(parent, WM_NOTIFYFORMAT, hwnd, 3);
                    send(parent, WM_QUERYUISTATE, 0, 0);
                }
                return 0;
            }
            case 0x0002: defWindowProc(hwnd, message, wparam, lparam); return 1; // WM_DESTROY, recorded
            case WM_NCDESTROY: edits.delete(hwnd); return defWindowProc(hwnd, message, wparam, lparam);
            case WM_SETTEXT: {
                const state = stateOf(hwnd);
                windows.setWindowTitle(hwnd, readText(lparam));
                state.anchor = state.caret = 0;
                state.modified = false;
                state.undo = null;
                changed(hwnd);
                moveCaret(hwnd);
                return 1;
            }
            case WM_GETTEXT: {
                const text = textOf(hwnd), capacity = wparam >>> 0, at = lparam >>> 0;
                if (capacity === 0 || at === 0) return 0;
                const count = Math.min(text.length, capacity - 1);
                writeString(at, text.slice(0, count));
                return count;
            }
            case WM_GETTEXTLENGTH: return textOf(hwnd).length;
            case WM_SETFONT: {
                if (lparam !== 0 && windows.isWindowVisible(hwnd)) throw failEdit("WM_SETFONT with a redraw on a shown edit is not recorded yet");
                const state = stateOf(hwnd);
                state.font = wparam >>> 0;
                state.margins = fontMarginsOf(hwnd);
                return 1; // recorded
            }
            case WM_GETFONT: return stateOf(hwnd).font;
            case WM_GETDLGCODE: return DLGC_WANTCHARS | DLGC_HASSETSEL | DLGC_WANTARROWS;
            case WM_STYLECHANGING: return 0;
            case WM_STYLECHANGED: return 1;
            case WM_SETFOCUS: {
                const state = stateOf(hwnd);
                state.focused = true;
                redraw(hwnd, true);
                const { lineHeight } = measure(hwnd);
                call("user32!CreateCaret", hwnd, 0, 1, lineHeight);
                moveCaret(hwnd);
                call("user32!ShowCaret", hwnd);
                notify(hwnd, EN_SETFOCUS);
                return 1;
            }
            case WM_KILLFOCUS: {
                const state = stateOf(hwnd), [start, end] = selection(state);
                if (start !== end && !(style(hwnd) & ES_NOHIDESEL)) throw failEdit("losing focus with a hidden selection (its repaint) is not recorded yet");
                state.focused = false;
                notify(hwnd, EN_KILLFOCUS);
                call("user32!DestroyCaret");
                // Stage 632: a shown edit that loses the focus repaints its client unfocused (a WM_PAINT
                // follows, so its line takes the opaque theme fill again); its border is not redrawn.
                if (windows.isWindowVisible(hwnd)) windows.invalidateShownWindow(hwnd);
                return 1;
            }
            case WM_ERASEBKGND: return 1;
            case WM_NCPAINT: return paintBorder(hwnd);
            // A focused edit's WM_PAINT ends with the focus redraw's line pass, so its line keeps alpha 0
            // over the plain fill (Stage 631: ReferenceForm's TextBox is focused before its first paint).
            case WM_PAINT: paintWindow(hwnd, hdc => draw(hwnd, hdc), stateOf(hwnd).focused ? hdc => drawFocusedLine(hwnd, hdc) : undefined); return 1; // recorded
            case WM_PRINTCLIENT: draw(hwnd, wparam >>> 0); return 1; // recorded
            case WM_CHAR: return character(hwnd, wparam & 0xffff);
            case WM_KEYDOWN: return keyDown(hwnd, wparam & 0xffff);
            // DefWindowProc does nothing with WM_KEYUP (only WM_SYSKEYUP reaches the menu); recorded 0.
            case WM_KEYUP: return 0;
            case EM_GETSEL: {
                const [start, end] = selection(stateOf(hwnd));
                if ((wparam >>> 0) !== 0) view().setUint32(wparam >>> 0, start, true);
                if ((lparam >>> 0) !== 0) view().setUint32(lparam >>> 0, end, true);
                return pack(start, end);
            }
            case EM_SETSEL: {
                const state = stateOf(hwnd), length = textOf(hwnd).length;
                let start = wparam | 0, end = lparam | 0;
                if (start === -1) state.anchor = state.caret;
                else {
                    if (end === -1) end = length;
                    start = Math.min(Math.max(start, 0), length);
                    end = Math.min(Math.max(end, 0), length);
                    state.anchor = Math.min(start, end);
                    state.caret = Math.max(start, end);
                }
                // A shown selection is repainted: Windows invalidates the changed range and paints it with
                // the next WM_PAINT; the host invalidates the whole edit, a superset (decision 0134).
                if (windows.isWindowVisible(hwnd) && (state.focused || style(hwnd) & ES_NOHIDESEL))
                    windows.invalidateShownWindow(hwnd);
                moveCaret(hwnd);
                return 1;
            }
            case EM_REPLACESEL: {
                const state = stateOf(hwnd), [start, end] = selection(state);
                if (style(hwnd) & ES_READONLY) throw failEdit("EM_REPLACESEL on a read-only edit is not recorded yet");
                replace(hwnd, start, end, readText(lparam), wparam ? "replace" : null);
                moveCaret(hwnd);
                return 1;
            }
            case EM_UNDO: case WM_UNDO: {
                const state = stateOf(hwnd), undo = state.undo;
                if (!undo) return 0;
                if (undo.kind !== "replace") throw failEdit("undoing typing (how Windows groups keystrokes) is not recorded yet");
                const text = textOf(hwnd), restored = undo.text;
                const removed = text.slice(undo.start, undo.start + undo.length);
                windows.setWindowTitle(hwnd, text.slice(0, undo.start) + restored + text.slice(undo.start + undo.length));
                state.anchor = undo.start;
                state.caret = undo.start + restored.length;
                state.modified = true;
                state.undo = { kind: "replace", start: undo.start, length: restored.length, text: removed };
                changed(hwnd);
                moveCaret(hwnd);
                return 1;
            }
            case EM_CANUNDO: return stateOf(hwnd).undo ? 1 : 0;
            case EM_EMPTYUNDOBUFFER: stateOf(hwnd).undo = null; return 0;
            case EM_GETMODIFY: return stateOf(hwnd).modified ? 1 : 0;
            case EM_SETMODIFY: stateOf(hwnd).modified = wparam !== 0; return 1;
            case EM_LIMITTEXT: stateOf(hwnd).limit = (wparam >>> 0) === 0 ? unlimited : wparam >>> 0; return 1;
            case EM_GETLIMITTEXT: return stateOf(hwnd).limit;
            case EM_SETREADONLY: {
                setStyle(hwnd, wparam ? style(hwnd) | ES_READONLY : style(hwnd) & ~ES_READONLY);
                return 1;
            }
            case EM_SETPASSWORDCHAR: {
                const state = stateOf(hwnd);
                state.passwordChar = wparam & 0xffff;
                setStyle(hwnd, state.passwordChar ? style(hwnd) | ES_PASSWORD : style(hwnd) & ~ES_PASSWORD);
                return 1;
            }
            case EM_GETPASSWORDCHAR: return stateOf(hwnd).passwordChar;
            case EM_SETMARGINS: {
                const state = stateOf(hwnd);
                if (windows.isWindowVisible(hwnd)) throw failEdit("EM_SETMARGINS on a shown edit (its repaint) is not recorded yet");
                const font = (wparam & (EC_LEFTMARGIN | EC_RIGHTMARGIN)) && ((lparam & 0xffff) === EC_USEFONTINFO || (lparam >>> 16) === EC_USEFONTINFO)
                    ? fontMarginsOf(hwnd) : null;
                if (wparam & EC_LEFTMARGIN) state.margins[0] = (lparam & 0xffff) === EC_USEFONTINFO ? font[0] : lparam & 0xffff;
                if (wparam & EC_RIGHTMARGIN) state.margins[1] = (lparam >>> 16) === EC_USEFONTINFO ? font[1] : lparam >>> 16;
                return 0;
            }
            case EM_GETMARGINS: { const [left, right] = stateOf(hwnd).margins; return pack(left, right); }
            case EM_GETLINECOUNT: return 1;
            case EM_LINELENGTH:
                if ((wparam | 0) === -1) throw failEdit("EM_LINELENGTH(-1) is not recorded yet");
                return textOf(hwnd).length;
            case EM_GETFIRSTVISIBLELINE: return 0;
            case EM_POSFROMCHAR: {
                const index = wparam >>> 0;
                if (index >= textOf(hwnd).length) return -1;
                return pack(layout(hwnd).xs[index], 0);
            }
            case EM_CHARFROMPOS: {
                const x = (lparam << 16) >> 16, y = lparam >> 16, [width, height] = clientSize(hwnd);
                if (x < 0 || y < 0 || x >= width || y >= height) return -1;
                const { xs } = layout(hwnd);
                let index = 0;
                while (index + 1 < xs.length && x - xs[index] >= xs[index + 1] - x) index++;
                return pack(index, 0);
            }
            case WM_CUT: case WM_COPY: case WM_PASTE: case WM_CLEAR:
                throw failEdit("the clipboard (WM_CUT, WM_COPY, WM_PASTE, WM_CLEAR) is not implemented");
        }
        if (message >= 0x0200 && message <= 0x020e) throw failEdit("mouse input (message 0x" + message.toString(16) + ") is not implemented");
        return defWindowProc(hwnd, message, wparam, lparam);
    }

    return { name: "Edit", style: 0x4000 | 0x0080 | 0x0008, extraBytes: 4, cursor: context.cursor, procedure: editProcedure };
}
