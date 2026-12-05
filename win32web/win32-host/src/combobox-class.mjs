// Win32Web: user32's combo box, the ComboBox system class, and its drop-down list, the ComboLBox class
// (WinForms' ComboBox in its DropDown and DropDownList styles).
//
// Documented behaviour (Microsoft's combo box reference) with Wine's layout and notification order
// (combo.c); none of it is recorded against a Windows oracle yet (TO RECORD):
//   - Parts: the selection field (CBS_DROPDOWNLIST draws the selected item's text; CBS_DROPDOWN has a
//     child Edit with ES_AUTOHSCROLL), the drop-down button at the right (SM_CXVSCROLL wide), and the list:
//     a WS_POPUP window of class ComboLBox below the combo, as wide as the combo and tall enough for
//     min(count, CB_SETMINVISIBLE's 30... default 30, WinForms sets MaxDropDownItems) items.
//   - Items are strings with item data; CB_* mirror LB_* (CB_ERR -1). CB_SETCURSEL and CB_SELECTSTRING
//     update the field and do not notify.
//   - The user: a click on the button (anywhere for CBS_DROPDOWNLIST) drops the list (CBN_DROPDOWN) and
//     captures the mouse; moving over the list highlights items; a click on an item selects it and closes
//     the list with CBN_SELENDOK, CBN_SELCHANGE, CBN_CLOSEUP; a click elsewhere closes it with
//     CBN_SELENDCANCEL, CBN_CLOSEUP. Up/Down change the selection (CBN_SELCHANGE) while the list is closed;
//     F4 and Alt+Down drop it.
//   - Paint (themed): CBS_DROPDOWNLIST is the COMBOBOX CP_READONLY background with the selected text in
//     COLOR_WINDOWTEXT and the CP_DROPDOWNBUTTONRIGHT glyph; CBS_DROPDOWN is CP_BORDER around the edit with
//     the same button. The list is the items as ListBox paints them, inside a one-pixel COLOR_WINDOWFRAME
//     border.
//   - Win32Web, owner-drawn combos (CBS_OWNERDRAWFIXED / CBS_OWNERDRAWVARIABLE, documented, TO RECORD): the parent
//     gets WM_MEASUREITEM (CtlType ODT_COMBOBOX) for the list's item height (fixed: once, itemID 0; variable: per
//     item as it is added) and for the selection field (itemID -1); without CBS_HASSTRINGS an item's lParam is its
//     item data. The selection field and each list item are drawn by the parent through WM_DRAWITEM
//     (ODA_DRAWENTIRE; the field with ODS_COMBOBOXEDIT, and ODS_SELECTED | ODS_FOCUS while the combo has focus;
//     a list item with ODS_SELECTED when highlighted).
// Not implemented, so diagnosed: CBS_SIMPLE, CBS_SORT, and a list longer than its visible rows (its scroll bar).

const WM_CREATE = 0x0001, WM_DESTROY = 0x0002, WM_SIZE = 0x0005, WM_SETFOCUS = 0x0007, WM_KILLFOCUS = 0x0008,
    WM_ENABLE = 0x000a, WM_SETTEXT = 0x000c, WM_GETTEXT = 0x000d, WM_GETTEXTLENGTH = 0x000e, WM_PAINT = 0x000f,
    WM_ERASEBKGND = 0x0014, WM_SETFONT = 0x0030, WM_GETFONT = 0x0031, WM_GETDLGCODE = 0x0087, WM_NCDESTROY = 0x0082,
    WM_KEYDOWN = 0x0100, WM_SYSKEYDOWN = 0x0104, WM_COMMAND = 0x0111, WM_MOUSEMOVE = 0x0200, WM_LBUTTONDOWN = 0x0201,
    WM_LBUTTONUP = 0x0202, WM_LBUTTONDBLCLK = 0x0203, WM_CAPTURECHANGED = 0x0215, WM_PRINTCLIENT = 0x0318,
    WM_CTLCOLOREDIT = 0x0133, WM_CTLCOLORLISTBOX = 0x0134, WM_CTLCOLORSTATIC = 0x0138;
const EDGE_SUNKEN = 0xa, BF_RECT = 0xf, DFC_SCROLL = 3, DFCS_SCROLLCOMBOBOX = 0x5, DFCS_INACTIVE = 0x100, DFCS_PUSHED = 0x200;
const COLOR_BTNFACE = 15, COLOR_GRAYTEXT = 17;
const CB = { GETEDITSEL: 0x140, LIMITTEXT: 0x141, SETEDITSEL: 0x142, ADDSTRING: 0x143, DELETESTRING: 0x144, GETCOUNT: 0x146,
    GETCURSEL: 0x147, GETLBTEXT: 0x148, GETLBTEXTLEN: 0x149, INSERTSTRING: 0x14a, RESETCONTENT: 0x14b, FINDSTRING: 0x14c,
    SELECTSTRING: 0x14d, SETCURSEL: 0x14e, SHOWDROPDOWN: 0x14f, GETITEMDATA: 0x150, SETITEMDATA: 0x151,
    GETDROPPEDCONTROLRECT: 0x152, SETITEMHEIGHT: 0x153, GETITEMHEIGHT: 0x154, SETEXTENDEDUI: 0x155, GETEXTENDEDUI: 0x156,
    GETDROPPEDSTATE: 0x157, FINDSTRINGEXACT: 0x158, SETLOCALE: 0x159, GETLOCALE: 0x15a, GETTOPINDEX: 0x15b, SETTOPINDEX: 0x15c,
    GETHORIZONTALEXTENT: 0x15d, SETHORIZONTALEXTENT: 0x15e, GETDROPPEDWIDTH: 0x15f, SETDROPPEDWIDTH: 0x160, INITSTORAGE: 0x161,
    GETCOMBOBOXINFO: 0x164, SETMINVISIBLE: 0x1701, GETMINVISIBLE: 0x1702, SETCUEBANNER: 0x1703, GETCUEBANNER: 0x1704 };
const CBN = { SELCHANGE: 1, DBLCLK: 2, SETFOCUS: 3, KILLFOCUS: 4, EDITCHANGE: 5, EDITUPDATE: 6, DROPDOWN: 7, CLOSEUP: 8, SELENDOK: 9, SELENDCANCEL: 10 };
const CBS_SIMPLE = 1, CBS_DROPDOWN = 2, CBS_DROPDOWNLIST = 3, CBS_OWNERDRAWFIXED = 0x10, CBS_OWNERDRAWVARIABLE = 0x20,
    CBS_AUTOHSCROLL = 0x40, CBS_SORT = 0x100, CBS_HASSTRINGS = 0x200;
const EN_CHANGE = 0x300, EN_UPDATE = 0x400;
const CB_ERR = -1;
const CP_BORDER = 4, CP_READONLY = 5, CP_DROPDOWNBUTTONRIGHT = 6;
const WM_DRAWITEM = 0x002b, WM_MEASUREITEM = 0x002c, ODT_COMBOBOX = 3, ODA_DRAWENTIRE = 1,
    ODS_SELECTED = 0x1, ODS_DISABLED = 0x4, ODS_FOCUS = 0x10, ODS_COMBOBOXEDIT = 0x1000;
const COLOR_WINDOW = 5, COLOR_WINDOWTEXT = 8, COLOR_HIGHLIGHT = 13, COLOR_HIGHLIGHTTEXT = 14, COLOR_WINDOWFRAME = 6;
const ETO_OPAQUE = 2, ETO_CLIPPED = 4, TRANSPARENT = 1, DT_SINGLELINE = 0x20, DT_VCENTER = 0x4, DT_NOPREFIX = 0x800, DT_LEFT = 0;
const WS_CHILD = 0x40000000, WS_VISIBLE = 0x10000000, WS_POPUP = 0x80000000 | 0, WS_BORDER = 0x00800000, ES_AUTOHSCROLL = 0x80;
const VK = { UP: 0x26, DOWN: 0x28, F4: 0x73, RETURN: 0x0d, ESCAPE: 0x1b };

export function createComboBoxClasses(context) {
    const { windows, call, send, withFrame, view, writeString, writeRect, fail, defWindowProc, paintWindow,
        parentOf, idOf, style, clientSize, systemMetric, createWindow, cursor } = context;
    const combos = new Map();
    const lists = new Map(); // ComboLBox hwnd -> combo hwnd
    const failCombo = problem => fail("ComboBox", problem);
    const kind = hwnd => style(hwnd) & 3;
    const stateOf = hwnd => {
        let combo = combos.get(hwnd >>> 0);
        if (!combo) combos.set(hwnd >>> 0, combo = { items: [], cursel: -1, font: 0, itemHeight: 0, edit: 0, list: 0, hot: -1,
            minVisible: 30, droppedWidth: 0, focused: false, pressed: false, extendedUI: false, locale: 0x0409 });
        return combo;
    };
    const changed = hwnd => { if (windows.isWindowVisible(hwnd)) windows.invalidateShownWindow(hwnd); };
    const notify = (hwnd, code) => {
        const parent = parentOf(hwnd);
        if (parent) send(parent, WM_COMMAND, ((idOf(hwnd) & 0xffff) | (code << 16)) >>> 0, hwnd);
    };
    function readString(address) {
        const data = view();
        let text = "";
        for (let at = address >>> 0; ; at += 2) { const unit = data.getUint16(at, true); if (!unit) return text; text += String.fromCharCode(unit); }
    }
    function itemHeight(hwnd) {
        const combo = stateOf(hwnd);
        if (combo.itemHeight) return combo.itemHeight;
        return combo.itemHeight = withFrame(frame => {
            const dc = call("gdi32!CreateCompatibleDC", 0);
            try {
                if (combo.font) call("gdi32!SelectObject", dc, combo.font);
                call("gdi32!GetTextMetricsW", dc, frame);
                return view().getInt32(frame, true);
            } finally { call("gdi32!DeleteDC", dc); }
        });
    }
    const buttonWidth = () => systemMetric(2); // SM_CXVSCROLL
    const selectedText = combo => combo.cursel >= 0 ? combo.items[combo.cursel].text : "";
    const ownerDrawn = hwnd => (style(hwnd) & (CBS_OWNERDRAWFIXED | CBS_OWNERDRAWVARIABLE)) !== 0;
    const variable = hwnd => (style(hwnd) & CBS_OWNERDRAWVARIABLE) !== 0;
    const hasStrings = hwnd => !ownerDrawn(hwnd) || (style(hwnd) & CBS_HASSTRINGS) !== 0;
    // WM_MEASUREITEM to the parent: MEASUREITEMSTRUCT { CtlType, CtlID, itemID, itemWidth, itemHeight, itemData }.
    function measureItem(hwnd, itemID, itemData, height) {
        const parent = parentOf(hwnd);
        return withFrame(frame => {
            [ODT_COMBOBOX, idOf(hwnd), itemID, clientSize(hwnd)[0], height, itemData].forEach((v, i) => view().setInt32(frame + 4 * i, v, true));
            if (parent) send(parent, WM_MEASUREITEM, idOf(hwnd), frame);
            return view().getInt32(frame + 16, true);
        });
    }
    // WM_DRAWITEM to the parent: DRAWITEMSTRUCT { CtlType, CtlID, itemID, itemAction, itemState, hwndItem, hDC,
    // rcItem, itemData }.
    function drawItem(hwnd, hwndItem, hdc, itemID, state, rect) {
        const combo = stateOf(hwnd), parent = parentOf(hwnd);
        if (!parent) return;
        withFrame(frame => {
            const data = itemID >= 0 && itemID < combo.items.length ? combo.items[itemID].data : 0;
            [ODT_COMBOBOX, idOf(hwnd), itemID, ODA_DRAWENTIRE, state, hwndItem, hdc].forEach((v, i) => view().setInt32(frame + 4 * i, v, true));
            writeRect(frame + 28, rect);
            view().setInt32(frame + 44, data, true);
            send(parent, WM_DRAWITEM, idOf(hwnd), frame);
        });
    }
    // A list item's height: its own for CBS_OWNERDRAWVARIABLE, else the list's.
    const rowHeight_ = (hwnd, index) => variable(hwnd) ? (stateOf(hwnd).items[index]?.height ?? itemHeight(hwnd)) : itemHeight(hwnd);
    const rowTop = (hwnd, index) => { let top = 0; for (let i = 0; i < index; i++) top += rowHeight_(hwnd, i); return top; };
    const listHeight = (hwnd, rows) => { let total = 0; for (let i = 0; i < rows; i++) total += rowHeight_(hwnd, i); return total; };
    const rowAt = (hwnd, y) => { let top = 0; const items = stateOf(hwnd).items; for (let i = 0; i < items.length; i++) { top += rowHeight_(hwnd, i); if (y < top) return i; } return items.length - 1; };

    // The edit of a CBS_DROPDOWN combo shows the selection's text.
    function syncEdit(hwnd) {
        const combo = stateOf(hwnd);
        if (!combo.edit) return;
        withFrame(frame => send(combo.edit, WM_SETTEXT, 0, writeString(frame + 64, selectedText(combo))));
    }
    function setSelection(hwnd, index) {
        const combo = stateOf(hwnd);
        combo.cursel = index >= 0 && index < combo.items.length ? index : -1;
        syncEdit(hwnd);
        changed(hwnd);
    }

    // Visual styles off: comctl32 v5's combo box, the documented classic look with Wine's geometry (combo.c
    // CBPaintBorder, CBPaintButton, CBPaintText; TO RECORD against a Windows oracle):
    //   - a sunken client edge, DrawEdge(EDGE_SUNKEN, BF_RECT), over the client area (the combo moved
    //     WS_EX_CLIENTEDGE off its extended style at WM_NCCREATE and paints the edge itself);
    //   - the background inside it in the parent's WM_CTLCOLOREDIT (CBS_DROPDOWN), WM_CTLCOLORLISTBOX
    //     (CBS_DROPDOWNLIST) or, disabled, WM_CTLCOLORSTATIC brush;
    //   - the button, SM_CXVSCROLL wide inside the edge at the right: DrawFrameControl(DFC_SCROLL,
    //     DFCS_SCROLLCOMBOBOX), DFCS_PUSHED while dropped or pressed, DFCS_INACTIVE when disabled;
    //   - CBS_DROPDOWNLIST's text field, the area left of the button inset by one pixel: focused and closed,
    //     COLOR_HIGHLIGHT with COLOR_HIGHLIGHTTEXT and a focus rectangle; otherwise the text in the DC colour
    //     (COLOR_GRAYTEXT when disabled). CBS_DROPDOWN's edit child paints its own field.
    function paintClassicCombo(hwnd, hdc, frame, width, height, enabled) {
        const combo = stateOf(hwnd), parent = parentOf(hwnd);
        call("user32!DrawEdge", hdc, writeRect(frame, [0, 0, width, height]), EDGE_SUNKEN, BF_RECT);
        const inner = [2, 2, width - 2, height - 2];
        const button = [Math.max(inner[0], inner[2] - buttonWidth()), inner[1], inner[2], inner[3]];
        const field = [inner[0], inner[1], button[0], inner[3]];
        const colorMessage = !enabled ? WM_CTLCOLORSTATIC : combo.edit ? WM_CTLCOLOREDIT : WM_CTLCOLORLISTBOX;
        const brush = (parent ? send(parent, colorMessage, hdc, hwnd) : 0) || call("user32!GetSysColorBrush", enabled ? COLOR_WINDOW : COLOR_BTNFACE);
        call("user32!FillRect", hdc, writeRect(frame, field), brush);
        const pushed = combo.list || combo.pressed;
        call("user32!DrawFrameControl", hdc, writeRect(frame, button), DFC_SCROLL,
            DFCS_SCROLLCOMBOBOX | (pushed ? DFCS_PUSHED : 0) | (enabled ? 0 : DFCS_INACTIVE));
        if (kind(hwnd) !== CBS_DROPDOWNLIST) return;
        const text = selectedText(combo), area = [field[0] + 1, field[1] + 1, field[2] - 1, field[3] - 1];
        const highlighted = enabled && combo.focused && !combo.list;
        if (combo.font) call("gdi32!SelectObject", hdc, combo.font);
        call("gdi32!SetBkMode", hdc, TRANSPARENT);
        if (highlighted) call("user32!FillRect", hdc, writeRect(frame, area), call("user32!GetSysColorBrush", COLOR_HIGHLIGHT));
        if (!enabled) call("gdi32!SetTextColor", hdc, call("user32!GetSysColor", COLOR_GRAYTEXT));
        else if (highlighted) call("gdi32!SetTextColor", hdc, call("user32!GetSysColor", COLOR_HIGHLIGHTTEXT));
        // The text one pixel in from the field, vertically centred (Win32Web: Wine draws it at the field's top,
        // which is centred when the combo has its default height).
        writeRect(frame + 32, [area[0] + 1, area[1], area[2], area[3]]);
        call("user32!DrawTextW", hdc, writeString(frame + 64, text), text.length, frame + 32, DT_LEFT | DT_SINGLELINE | DT_VCENTER | DT_NOPREFIX);
        if (highlighted) call("user32!DrawFocusRect", hdc, writeRect(frame, area));
    }

    function paintCombo(hwnd, hdc) {
        const combo = stateOf(hwnd);
        const [width, height] = clientSize(hwnd);
        const enabled = windows.isWindowEnabled(hwnd);
        withFrame(frame => {
            const theme = call("uxtheme!OpenThemeData", hwnd, writeString(frame + 160, "ComboBox"));
            if (!theme) { paintClassicCombo(hwnd, hdc, frame, width, height, enabled); return; }
            try {
                const state = !enabled ? 4 : combo.list || combo.pressed ? 3 : combo.hotSelf ? 2 : 1;
                call("uxtheme!DrawThemeParentBackground", hwnd, hdc, 0);
                const whole = writeRect(frame, [0, 0, width, height]);
                call("uxtheme!DrawThemeBackground", theme, hdc, kind(hwnd) === CBS_DROPDOWNLIST ? CP_READONLY : CP_BORDER, state, whole, 0);
                // The button over the full client height at the right (TO RECORD: comctl32's exact inset); its glyph
                // needs the height (10 x 19 plus a 1-pixel content margin).
                const button = [width - buttonWidth(), 0, width, height];
                call("uxtheme!DrawThemeBackground", theme, hdc, CP_DROPDOWNBUTTONRIGHT, state, writeRect(frame + 16, button), 0);
                if (kind(hwnd) === CBS_DROPDOWNLIST && ownerDrawn(hwnd)) {
                    const state = ODS_COMBOBOXEDIT | (enabled ? 0 : ODS_DISABLED) | (combo.focused && !combo.list ? ODS_SELECTED | ODS_FOCUS : 0);
                    if (combo.font) call("gdi32!SelectObject", hdc, combo.font);
                    drawItem(hwnd, hwnd, hdc, combo.cursel, state, [3, 3, button[0] - 3, height - 3]); // COMBOBOXINFO's rcItem
                } else if (kind(hwnd) === CBS_DROPDOWNLIST) {
                    if (combo.font) call("gdi32!SelectObject", hdc, combo.font);
                    call("gdi32!SetBkMode", hdc, TRANSPARENT);
                    call("gdi32!SetTextColor", hdc, call("user32!GetSysColor", enabled ? COLOR_WINDOWTEXT : 17));
                    const text = selectedText(combo);
                    writeRect(frame + 32, [4, 0, button[0], height]);
                    call("user32!DrawTextW", hdc, writeString(frame + 64, text), text.length, frame + 32, DT_LEFT | DT_SINGLELINE | DT_VCENTER | DT_NOPREFIX);
                }
            } finally {
                call("uxtheme!CloseThemeData", theme);
            }
        });
    }

    // The drop-down list: a WS_POPUP ComboLBox window below the combo.
    function dropDown(hwnd) {
        const combo = stateOf(hwnd);
        if (combo.list) return;
        notify(hwnd, CBN.DROPDOWN);
        const [left, , right, bottom] = windows.getWindowGeometry(hwnd).outer;
        const rows = Math.max(1, Math.min(combo.items.length, combo.minVisible));
        if (combo.items.length > rows) throw failCombo("a drop-down list longer than its visible rows (its scroll bar) is not implemented");
        const width = Math.max(combo.droppedWidth, right - left);
        const height = listHeight(hwnd, rows) + 2;
        combo.hot = combo.cursel;
        // A borderless WS_POPUP (the host's window manager supports those); the list draws its one-pixel
        // COLOR_WINDOWFRAME border itself, the pixels WS_BORDER would give it.
        combo.list = withFrame(frame => createWindow(0, writeString(frame, "ComboLBox"), 0,
            WS_POPUP, left, bottom, width, height, hwnd, 0, 0, 0));
        if (!combo.list) throw failCombo("creating the drop-down list window failed");
        lists.set(combo.list, hwnd >>> 0);
        call("user32!ShowWindow", combo.list, 4); // SW_SHOWNOACTIVATE
        call("user32!SetCapture", combo.list);
        changed(hwnd);
    }
    function closeUp(hwnd, accept) {
        const combo = stateOf(hwnd);
        if (!combo.list) return;
        const list = combo.list;
        combo.list = 0;
        lists.delete(list);
        if (accept && combo.hot >= 0) {
            notify(hwnd, CBN.SELENDOK);
            const before = combo.cursel;
            setSelection(hwnd, combo.hot);
            if (combo.cursel !== before) notify(hwnd, CBN.SELCHANGE);
        } else notify(hwnd, CBN.SELENDCANCEL);
        call("user32!ReleaseCapture");
        call("user32!DestroyWindow", list);
        notify(hwnd, CBN.CLOSEUP);
        changed(hwnd);
    }

    function comboProcedure(hwnd, message, wparam, lparam) {
        const combo = stateOf(hwnd);
        const count = combo.items.length;
        const valid = index => index >= 0 && index < count;
        switch (message) {
            case 0x0081: // WM_NCCREATE
                // The combo draws its own border and its list has the scroll bar: WS_BORDER, WS_VSCROLL and
                // WS_HSCROLL come off the style and WS_EX_CLIENTEDGE off the extended style before the
                // non-client area is calculated (Wine's COMBO_NCCreate; TO RECORD).
                windows.setWindowStyle(hwnd, style(hwnd) & ~(WS_BORDER | 0x00200000 | 0x00100000));
                if (windows.setWindowLongValue) windows.setWindowLongValue(hwnd, -20, windows.getWindowLong(hwnd, -20, () => {}) & ~0x200, () => {});
                break;
            case WM_CREATE: {
                if (kind(hwnd) === CBS_SIMPLE) throw failCombo("CBS_SIMPLE is not implemented");
                if (ownerDrawn(hwnd)) {
                    // The selection field's height (itemID -1), then the list's item height (fixed: itemID 0).
                    combo.fieldHeight = measureItem(hwnd, -1, 0, itemHeight(hwnd));
                    if (!variable(hwnd)) combo.itemHeight = measureItem(hwnd, 0, 0, itemHeight(hwnd)) || itemHeight(hwnd);
                }
                if (style(hwnd) & CBS_SORT) throw failCombo("CBS_SORT is not implemented");
                if (kind(hwnd) === CBS_DROPDOWN) {
                    const [width, height] = clientSize(hwnd);
                    combo.edit = withFrame(frame => createWindow(0, writeString(frame, "Edit"), 0,
                        WS_CHILD | WS_VISIBLE | ES_AUTOHSCROLL | ((style(hwnd) & CBS_AUTOHSCROLL) ? 0 : 0), 3, 3,
                        Math.max(0, width - buttonWidth() - 6), Math.max(0, height - 6), hwnd, 1001, 0, 0));
                    if (!combo.edit) throw failCombo("creating the combo box's edit failed");
                }
                break;
            }
            case WM_SIZE:
                if (combo.edit) {
                    const [width, height] = clientSize(hwnd);
                    call("user32!SetWindowPos", combo.edit, 0, 3, 3, Math.max(0, width - buttonWidth() - 6), Math.max(0, height - 6), 0x4 | 0x10);
                }
                return 0;
            case WM_ERASEBKGND: return 1;
            case WM_PAINT: return paintWindow(hwnd, hdc => paintCombo(hwnd, hdc));
            case WM_PRINTCLIENT: paintCombo(hwnd, wparam); return 0;
            case WM_ENABLE: changed(hwnd); if (combo.edit) call("user32!EnableWindow", combo.edit, wparam); return 0;
            case WM_SETFONT:
                combo.font = wparam >>> 0; combo.itemHeight = 0;
                if (combo.edit) send(combo.edit, WM_SETFONT, wparam, lparam);
                if (lparam) changed(hwnd);
                return 0;
            case WM_GETFONT: return combo.font;
            case WM_GETDLGCODE: return 0x0001 | 0x0080; // DLGC_WANTARROWS | DLGC_WANTCHARS
            case WM_SETFOCUS:
                if (combo.edit) call("user32!SetFocus", combo.edit);
                combo.focused = true; changed(hwnd); notify(hwnd, CBN.SETFOCUS);
                return 0;
            case WM_KILLFOCUS: combo.focused = false; closeUp(hwnd, false); changed(hwnd); notify(hwnd, CBN.KILLFOCUS); return 0;
            case WM_SETTEXT:
                if (combo.edit) return send(combo.edit, WM_SETTEXT, wparam, lparam);
                { const index = combo.items.findIndex(item => item.text === readString(lparam)); if (index >= 0) setSelection(hwnd, index); return index >= 0 ? 1 : CB_ERR; }
            case WM_GETTEXT: {
                if (combo.edit) return send(combo.edit, WM_GETTEXT, wparam, lparam);
                const text = selectedText(combo).slice(0, Math.max(0, (wparam >>> 0) - 1));
                if (wparam >>> 0) writeString(lparam >>> 0, text);
                return text.length;
            }
            case WM_GETTEXTLENGTH: return combo.edit ? send(combo.edit, WM_GETTEXTLENGTH, 0, 0) : selectedText(combo).length;
            case WM_COMMAND:
                // The edit's EN_CHANGE / EN_UPDATE become CBN_EDITCHANGE / CBN_EDITUPDATE.
                if ((lparam >>> 0) === combo.edit && combo.edit) {
                    const code = wparam >>> 16;
                    if (code === EN_CHANGE) notify(hwnd, CBN.EDITCHANGE);
                    else if (code === EN_UPDATE) notify(hwnd, CBN.EDITUPDATE);
                    return 0;
                }
                break;
            case WM_LBUTTONDOWN: case WM_LBUTTONDBLCLK: {
                if (!windows.isWindowEnabled(hwnd)) return 0;
                const x = lparam << 16 >> 16;
                const onButton = x >= clientSize(hwnd)[0] - buttonWidth() - 1;
                if (windows.getFocus?.() !== hwnd && !combo.edit) call("user32!SetFocus", hwnd);
                if (combo.list) { closeUp(hwnd, false); return 0; }
                if (kind(hwnd) === CBS_DROPDOWNLIST || onButton) dropDown(hwnd);
                return 0;
            }
            case WM_KEYDOWN: case WM_SYSKEYDOWN: {
                const key = wparam & 0xffff;
                if (key === VK.F4 || (message === WM_SYSKEYDOWN && (key === VK.DOWN || key === VK.UP))) {
                    if (combo.list) closeUp(hwnd, true); else dropDown(hwnd);
                    return 0;
                }
                if (combo.list) {
                    if (key === VK.RETURN) closeUp(hwnd, true);
                    else if (key === VK.ESCAPE) closeUp(hwnd, false);
                    else if (key === VK.UP || key === VK.DOWN) { combo.hot = Math.max(0, Math.min(count - 1, combo.hot + (key === VK.UP ? -1 : 1))); windows.invalidateShownWindow(combo.list); }
                    return 0;
                }
                if (key === VK.UP || key === VK.DOWN) {
                    const target = Math.max(0, Math.min(count - 1, (combo.cursel < 0 ? -1 : combo.cursel) + (key === VK.UP ? -1 : 1)));
                    if (valid(target) && target !== combo.cursel) { setSelection(hwnd, target); notify(hwnd, CBN.SELCHANGE); }
                    return 0;
                }
                break;
            }
            case WM_NCDESTROY: if (combo.list) call("user32!DestroyWindow", combo.list); combos.delete(hwnd >>> 0); break;

            case CB.ADDSTRING: case CB.INSERTSTRING: {
                const item = hasStrings(hwnd) ? { text: readString(lparam), data: 0 } : { text: "", data: lparam | 0 };
                const at = message === CB.ADDSTRING || (wparam | 0) < 0 || (wparam | 0) > count ? count : wparam | 0;
                if (variable(hwnd)) item.height = measureItem(hwnd, at, item.data, itemHeight(hwnd));
                combo.items.splice(at, 0, item);
                if (combo.cursel >= at) combo.cursel++;
                return at;
            }
            case CB.DELETESTRING: {
                if (!valid(wparam | 0)) return CB_ERR;
                combo.items.splice(wparam | 0, 1);
                if (combo.cursel === (wparam | 0)) setSelection(hwnd, -1); else if (combo.cursel > (wparam | 0)) combo.cursel--;
                return combo.items.length;
            }
            case CB.RESETCONTENT: combo.items = []; setSelection(hwnd, -1); return 0;
            case CB.INITSTORAGE: return count;
            case CB.GETCOUNT: return count;
            case CB.GETCURSEL: return combo.cursel;
            case CB.SETCURSEL: setSelection(hwnd, wparam | 0); return valid(wparam | 0) ? wparam | 0 : CB_ERR;
            case CB.GETLBTEXTLEN: return valid(wparam | 0) ? combo.items[wparam | 0].text.length : CB_ERR;
            case CB.GETLBTEXT: if (!valid(wparam | 0)) return CB_ERR; writeString(lparam >>> 0, combo.items[wparam | 0].text); return combo.items[wparam | 0].text.length;
            case CB.GETITEMDATA: return valid(wparam | 0) ? combo.items[wparam | 0].data : CB_ERR;
            case CB.SETITEMDATA: if (!valid(wparam | 0)) return CB_ERR; combo.items[wparam | 0].data = lparam | 0; return 0;
            case CB.FINDSTRING: case CB.FINDSTRINGEXACT: case CB.SELECTSTRING: {
                if (!count) return CB_ERR;
                const wanted = readString(lparam).toLowerCase(), start = wparam | 0;
                for (let step = 1; step <= count; step++) {
                    const index = (start + step + count) % count, text = combo.items[index].text.toLowerCase();
                    if (message === CB.FINDSTRINGEXACT ? text === wanted : text.startsWith(wanted)) {
                        if (message === CB.SELECTSTRING) setSelection(hwnd, index);
                        return index;
                    }
                }
                return CB_ERR;
            }
            case CB.SHOWDROPDOWN: if (wparam) dropDown(hwnd); else closeUp(hwnd, false); return 1;
            case CB.GETDROPPEDSTATE: return combo.list ? 1 : 0;
            case CB.GETDROPPEDCONTROLRECT: {
                const [left, , right, bottom] = windows.getWindowGeometry(hwnd).outer;
                const rows = Math.max(1, Math.min(count, combo.minVisible));
                writeRect(lparam >>> 0, [left, bottom, left + Math.max(combo.droppedWidth, right - left), bottom + listHeight(hwnd, rows) + 2]);
                return 1;
            }
            case CB.SETITEMHEIGHT:
                if ((wparam | 0) === -1) combo.fieldHeight = lparam & 0xffff;
                else if (variable(hwnd) && combo.items[wparam | 0]) combo.items[wparam | 0].height = lparam & 0xffff;
                else combo.itemHeight = lparam & 0xffff;
                changed(hwnd); return 0;
            case CB.GETITEMHEIGHT:
                if ((wparam | 0) === -1) return combo.fieldHeight ?? clientSize(hwnd)[1] - 6;
                return variable(hwnd) ? rowHeight_(hwnd, wparam | 0) : itemHeight(hwnd);
            case CB.SETEXTENDEDUI: combo.extendedUI = wparam !== 0; return 0;
            case CB.GETEXTENDEDUI: return combo.extendedUI ? 1 : 0;
            case CB.SETLOCALE: { const previous = combo.locale; combo.locale = wparam >>> 0; return previous; }
            case CB.GETLOCALE: return combo.locale;
            case CB.SETDROPPEDWIDTH: combo.droppedWidth = wparam | 0; return combo.droppedWidth;
            case CB.GETDROPPEDWIDTH: return Math.max(combo.droppedWidth, clientSize(hwnd)[0]);
            case CB.SETMINVISIBLE: if ((wparam | 0) < 1) return 0; combo.minVisible = wparam | 0; return 1;
            case CB.GETMINVISIBLE: return combo.minVisible;
            case CB.SETHORIZONTALEXTENT: case CB.GETHORIZONTALEXTENT: return 0;
            case CB.LIMITTEXT: if (combo.edit) send(combo.edit, 0x00c5, wparam, 0); return 1; // EM_LIMITTEXT
            case CB.GETEDITSEL: return combo.edit ? send(combo.edit, 0x00b0, wparam, lparam) : CB_ERR; // EM_GETSEL
            case CB.SETEDITSEL: return combo.edit ? (send(combo.edit, 0x00b1, lparam & 0xffff, (lparam >> 16)), 1) : CB_ERR; // EM_SETSEL
            case CB.GETCOMBOBOXINFO: {
                // COMBOBOXINFO { cbSize, rcItem, rcButton, stateButton, hwndCombo, hwndItem, hwndList } (52 bytes).
                const at = lparam >>> 0;
                if (!at || view().getUint32(at, true) !== 52) return 0;
                const [width, height] = clientSize(hwnd);
                writeRect(at + 4, [3, 3, width - buttonWidth() - 3, height - 3]);
                writeRect(at + 20, [width - buttonWidth() - 1, 1, width - 1, height - 1]);
                [combo.list ? 0x8 : 0, hwnd, combo.edit || hwnd, combo.list].forEach((v, i) => view().setInt32(at + 36 + 4 * i, v, true));
                return 1;
            }
            case CB.SETCUEBANNER: case CB.GETCUEBANNER: return 0;
        }
        if (message >= 0x140 && message <= 0x170) throw failCombo("combo box message 0x" + message.toString(16) + " is not implemented");
        return defWindowProc(hwnd, message, wparam, lparam);
    }

    // The drop-down list window (ComboLBox): paints the combo's items, tracks the hovered one, and passes
    // clicks back to its combo (it holds the capture while dropped).
    function listProcedure(hwnd, message, wparam, lparam) {
        const comboHwnd = lists.get(hwnd >>> 0);
        const combo = comboHwnd && stateOf(comboHwnd);
        switch (message) {
            case WM_ERASEBKGND: return 1;
            case WM_PAINT:
                return paintWindow(hwnd, hdc => {
                    if (!combo) return;
                    const [width, height] = clientSize(hwnd);
                    withFrame(frame => {
                        call("user32!FillRect", hdc, writeRect(frame, [0, 0, width, height]), call("user32!GetSysColorBrush", COLOR_WINDOWFRAME));
                        call("user32!FillRect", hdc, writeRect(frame, [1, 1, width - 1, height - 1]), call("user32!GetSysColorBrush", COLOR_WINDOW));
                        if (combo.font) call("gdi32!SelectObject", hdc, combo.font);
                        combo.items.forEach((item, index) => {
                            const top = 1 + rowTop(comboHwnd, index), hot = index === combo.hot, rowHeight = rowHeight_(comboHwnd, index);
                            if (ownerDrawn(comboHwnd)) {
                                drawItem(comboHwnd, hwnd, hdc, index, hot ? ODS_SELECTED : 0, [1, top, width - 1, top + rowHeight]);
                                return;
                            }
                            call("gdi32!SetBkColor", hdc, call("user32!GetSysColor", hot ? COLOR_HIGHLIGHT : COLOR_WINDOW));
                            call("gdi32!SetTextColor", hdc, call("user32!GetSysColor", hot ? COLOR_HIGHLIGHTTEXT : COLOR_WINDOWTEXT));
                            call("gdi32!ExtTextOutW", hdc, 2, top, ETO_OPAQUE | ETO_CLIPPED, writeRect(frame + 16, [1, top, width - 1, top + rowHeight]),
                                writeString(frame + 64, item.text), item.text.length, 0);
                        });
                    });
                });
            case WM_MOUSEMOVE: {
                if (!combo) return 0;
                const [width, height] = clientSize(hwnd), x = lparam << 16 >> 16, y = lparam >> 16;
                if (x < 0 || y < 0 || x >= width || y >= height) return 0;
                const index = rowAt(comboHwnd, y - 1);
                if (index !== combo.hot && index >= 0 && index < combo.items.length) { combo.hot = index; windows.invalidateShownWindow(hwnd); }
                return 0;
            }
            case WM_LBUTTONUP: case WM_LBUTTONDOWN: {
                if (!combo) return 0;
                const [width, height] = clientSize(hwnd), x = lparam << 16 >> 16, y = lparam >> 16;
                const inside = x >= 0 && y >= 0 && x < width && y < height;
                if (message === WM_LBUTTONDOWN && inside) return 0; // selection happens on release
                if (!inside) {
                    // A press outside the list (on the combo's button included) closes it unchanged.
                    if (message === WM_LBUTTONDOWN) closeUp(comboHwnd, false);
                    return 0;
                }
                combo.hot = Math.max(0, Math.min(rowAt(comboHwnd, y - 1), combo.items.length - 1));
                closeUp(comboHwnd, true);
                return 0;
            }
            case WM_CAPTURECHANGED: return 0;
            case 0x0021: return 3; // WM_MOUSEACTIVATE: MA_NOACTIVATE, the list never takes activation
        }
        return defWindowProc(hwnd, message, wparam, lparam);
    }

    // Class fields, TO RECORD: Wine's (ComboBox: CS_PARENTDC | CS_DBLCLKS | CS_VREDRAW | CS_HREDRAW | CS_GLOBALCLASS;
    // ComboLBox: CS_SAVEBITS | CS_DBLCLKS | CS_DROPSHADOW | CS_GLOBALCLASS), the arrow cursor.
    return [
        { name: "ComboBox", style: 0x4000 | 0x0080 | 0x0008 | 0x0001 | 0x0002, extraBytes: 4, cursor, procedure: comboProcedure },
        { name: "ComboLBox", style: 0x4000 | 0x0800 | 0x0008, extraBytes: 4, cursor, procedure: listProcedure },
    ];
}
