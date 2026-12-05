// Win32Web: user32's list box, the ListBox system class (WinForms' ListBox and CheckedListBox).
//
// Documented behaviour (Microsoft's list box reference), with the geometry Wine's listbox.c uses; none of
// it is recorded against a Windows oracle yet (TO RECORD):
//   - Items: strings (LBS_HASSTRINGS, or any list box that is not owner-drawn) or, for an owner-drawn list
//     without LBS_HASSTRINGS, the 32-bit value itself; each has item data (LB_SETITEMDATA). LB_ERR is -1.
//   - Selection: single (the caret item is the selection), LBS_MULTIPLESEL (a click toggles) or
//     LBS_EXTENDEDSEL (a click selects only that item; Shift and Ctrl extensions are not implemented).
//   - Notifications (LBS_NOTIFY): WM_COMMAND to the parent with LBN_SELCHANGE after a selection the user
//     makes, LBN_DBLCLK, LBN_SETFOCUS and LBN_KILLFOCUS. Programmatic changes do not notify.
//   - Geometry: the item height is the font's tmHeight (LB_SETITEMHEIGHT changes it; an owner-drawn
//     fixed list asks its parent once with WM_MEASUREITEM); items stack from LB_GETTOPINDEX.
//   - Paint: the parent's WM_CTLCOLORLISTBOX brush (COLOR_WINDOW when it answers none) behind the items;
//     an item is ExtTextOutW at (left + 1, top), opaque, in COLOR_HIGHLIGHT/COLOR_HIGHLIGHTTEXT when
//     selected; an owner-drawn item is WM_DRAWITEM to the parent (ODA_DRAWENTIRE, ODS_SELECTED, ODS_FOCUS).
// Not implemented, so diagnosed: a list taller than its client area (the scroll bar), LBS_SORT,
// LBS_OWNERDRAWVARIABLE, multiple columns, and drag selection.

const WM_NCCREATE = 0x0081, WM_CREATE = 0x0001, WM_SETFOCUS = 0x0007, WM_KILLFOCUS = 0x0008, WM_PAINT = 0x000f, WM_ERASEBKGND = 0x0014,
    WM_SETFONT = 0x0030, WM_GETFONT = 0x0031, WM_GETDLGCODE = 0x0087, WM_KEYDOWN = 0x0100, WM_COMMAND = 0x0111,
    WM_LBUTTONDOWN = 0x0201, WM_LBUTTONDBLCLK = 0x0203, WM_NCDESTROY = 0x0082, WM_PRINTCLIENT = 0x0318,
    WM_CTLCOLORLISTBOX = 0x0134, WM_MEASUREITEM = 0x002c, WM_DRAWITEM = 0x002b, WM_SIZE = 0x0005;
const LB = { ADDSTRING: 0x180, INSERTSTRING: 0x181, DELETESTRING: 0x182, RESETCONTENT: 0x184, SETSEL: 0x185, SETCURSEL: 0x186,
    GETSEL: 0x187, GETCURSEL: 0x188, GETTEXT: 0x189, GETTEXTLEN: 0x18a, GETCOUNT: 0x18b, GETTOPINDEX: 0x18e, FINDSTRING: 0x18f,
    GETSELCOUNT: 0x190, GETSELITEMS: 0x191, SETHORIZONTALEXTENT: 0x194, SETTOPINDEX: 0x197, GETITEMRECT: 0x198,
    GETITEMDATA: 0x199, SETITEMDATA: 0x19a, SETCARETINDEX: 0x19e, GETCARETINDEX: 0x19f, SETITEMHEIGHT: 0x1a0,
    GETITEMHEIGHT: 0x1a1, FINDSTRINGEXACT: 0x1a2, INITSTORAGE: 0x1a8, ITEMFROMPOINT: 0x1a9 };
const LBS_NOTIFY = 0x1, LBS_SORT = 0x2, LBS_MULTIPLESEL = 0x8, LBS_OWNERDRAWFIXED = 0x10, LBS_OWNERDRAWVARIABLE = 0x20,
    LBS_HASSTRINGS = 0x40, LBS_MULTICOLUMN = 0x200, LBS_EXTENDEDSEL = 0x800, WS_VSCROLL = 0x00200000, WS_HSCROLL = 0x00100000;
const LBN_SELCHANGE = 1, LBN_DBLCLK = 2, LBN_SETFOCUS = 4, LBN_KILLFOCUS = 5;
const LB_ERR = -1;
const COLOR_WINDOW = 5, COLOR_WINDOWTEXT = 8, COLOR_HIGHLIGHT = 13, COLOR_HIGHLIGHTTEXT = 14;
const ETO_OPAQUE = 2, ETO_CLIPPED = 4, TRANSPARENT = 1;
const VK = { UP: 0x26, DOWN: 0x28, HOME: 0x24, END: 0x23, PRIOR: 0x21, NEXT: 0x22, SPACE: 0x20 };

export function createListBoxClass(context) {
    const { windows, call, send, withFrame, view, writeString, writeRect, fail, defWindowProc, paintWindow,
        parentOf, idOf, style, clientSize, cursor } = context;
    const lists = new Map();
    const failList = problem => fail("ListBox", problem);
    const stateOf = hwnd => {
        let list = lists.get(hwnd >>> 0);
        if (!list) lists.set(hwnd >>> 0, list = { items: [], top: 0, caret: -1, anchor: -1, font: 0, itemHeight: 0, focused: false, measured: false });
        return list;
    };
    const ownerDrawn = hwnd => (style(hwnd) & (LBS_OWNERDRAWFIXED | LBS_OWNERDRAWVARIABLE)) !== 0;
    const hasStrings = hwnd => !ownerDrawn(hwnd) || (style(hwnd) & LBS_HASSTRINGS) !== 0;
    const multiple = hwnd => (style(hwnd) & (LBS_MULTIPLESEL | LBS_EXTENDEDSEL)) !== 0;
    const changed = hwnd => { if (windows.isWindowVisible(hwnd)) windows.invalidateShownWindow(hwnd); };
    const notify = (hwnd, code) => {
        if (!(style(hwnd) & LBS_NOTIFY)) return;
        const parent = parentOf(hwnd);
        if (parent) send(parent, WM_COMMAND, ((idOf(hwnd) & 0xffff) | (code << 16)) >>> 0, hwnd);
    };
    function readString(address) {
        const data = view();
        let text = "";
        for (let at = address >>> 0; ; at += 2) { const unit = data.getUint16(at, true); if (!unit) return text; text += String.fromCharCode(unit); }
    }

    // The item height: the font's tmHeight, or the parent's WM_MEASUREITEM answer for an owner-drawn list.
    function itemHeight(hwnd) {
        const list = stateOf(hwnd);
        if (list.itemHeight) return list.itemHeight;
        if (style(hwnd) & LBS_OWNERDRAWVARIABLE) throw failList("LBS_OWNERDRAWVARIABLE is not implemented");
        list.itemHeight = withFrame(frame => {
            const dc = call("gdi32!CreateCompatibleDC", 0);
            try {
                if (list.font) call("gdi32!SelectObject", dc, list.font);
                call("gdi32!GetTextMetricsW", dc, frame);
                return view().getInt32(frame, true);
            } finally { call("gdi32!DeleteDC", dc); }
        });
        if (ownerDrawn(hwnd)) {
            // MEASUREITEMSTRUCT { CtlType ODT_LISTBOX, CtlID, itemID, itemWidth, itemHeight, itemData }.
            const parent = parentOf(hwnd);
            list.itemHeight = withFrame(frame => {
                [2, idOf(hwnd), 0, clientSize(hwnd)[0], list.itemHeight, 0].forEach((v, i) => view().setInt32(frame + 4 * i, v, true));
                send(parent, WM_MEASUREITEM, idOf(hwnd), frame);
                return view().getInt32(frame + 16, true);
            });
        }
        return list.itemHeight;
    }

    // The vertical scroll bar: shown (through SetScrollInfo, which shows or hides a window's bar) when the
    // items outgrow the client area, with the range the items, the page the whole rows that fit and the
    // position the top item; the top item is kept within range.
    const visibleRows = hwnd => Math.max(1, Math.floor(clientSize(hwnd)[1] / itemHeight(hwnd)));
    function requireFits(hwnd) {
        const list = stateOf(hwnd);
        if (clientSize(hwnd)[1] <= 0) return;
        const rows = visibleRows(hwnd);
        list.top = Math.max(0, Math.min(list.top, list.items.length - rows));
        withFrame(frame => {
            const overflow = list.items.length > rows;
            [28, 0x1 | 0x2 | 0x4, 0, overflow ? list.items.length - 1 : 0, overflow ? rows : 0, list.top, 0]
                .forEach((v, i) => view().setInt32(frame + 4 * i, v, true)); // SCROLLINFO: SIF_RANGE | SIF_PAGE | SIF_POS
            call("user32!SetScrollInfo", hwnd, 1, frame, 1); // SB_VERT, redraw
        });
    }
    function scrollTo(hwnd, top) {
        const list = stateOf(hwnd), rows = visibleRows(hwnd);
        const clamped = Math.max(0, Math.min(top, list.items.length - rows));
        if (clamped === list.top) return;
        list.top = clamped;
        requireFits(hwnd);
        changed(hwnd);
    }
    // Keeps an item in view (keyboard selection).
    function ensureVisible(hwnd, index) {
        const list = stateOf(hwnd), rows = visibleRows(hwnd);
        if (index < list.top) scrollTo(hwnd, index);
        else if (index >= list.top + rows) scrollTo(hwnd, index - rows + 1);
    }

    function paint(hwnd, hdc) {
        const list = stateOf(hwnd);
        const [width, height] = clientSize(hwnd);
        const parent = parentOf(hwnd);
        withFrame(frame => {
            const brush = (parent && send(parent, WM_CTLCOLORLISTBOX, hdc, hwnd)) || call("user32!GetSysColorBrush", COLOR_WINDOW);
            call("user32!FillRect", hdc, writeRect(frame, [0, 0, width, height]), brush);
            const textColor = call("gdi32!GetTextColor", hdc), backColor = call("gdi32!GetBkColor", hdc);
            const rowHeight = itemHeight(hwnd);
            if (list.font) call("gdi32!SelectObject", hdc, list.font);
            for (let index = list.top, y = 0; index < list.items.length && y < height; index++, y += rowHeight) {
                const item = list.items[index];
                const rect = [0, y, width, y + rowHeight];
                if (ownerDrawn(hwnd)) {
                    // DRAWITEMSTRUCT { CtlType, CtlID, itemID, itemAction, itemState, hwndItem, hDC, rcItem, itemData }.
                    const itemState = (item.selected ? 0x1 : 0) | (list.focused && index === list.caret ? 0x10 : 0);
                    [2, idOf(hwnd), index, 1, itemState, hwnd, hdc, ...rect, item.data].forEach((v, i) => view().setInt32(frame + 16 + 4 * i, v, true));
                    send(parent, WM_DRAWITEM, idOf(hwnd), frame + 16);
                    continue;
                }
                call("gdi32!SetBkColor", hdc, item.selected ? call("user32!GetSysColor", COLOR_HIGHLIGHT) : backColor);
                call("gdi32!SetTextColor", hdc, item.selected ? call("user32!GetSysColor", COLOR_HIGHLIGHTTEXT) : textColor);
                const text = writeString(frame + 64, item.text);
                call("gdi32!ExtTextOutW", hdc, 1, y, ETO_OPAQUE | ETO_CLIPPED, writeRect(frame + 16, rect), text, item.text.length, 0);
            }
            call("gdi32!SetTextColor", hdc, textColor);
            call("gdi32!SetBkColor", hdc, backColor);
        });
    }

    function select(hwnd, index, byUser) {
        const list = stateOf(hwnd);
        if (index < 0 || index >= list.items.length) return;
        if (style(hwnd) & LBS_MULTIPLESEL) list.items[index].selected = !list.items[index].selected;
        else for (let i = 0; i < list.items.length; i++) list.items[i].selected = i === index;
        list.caret = index;
        list.anchor = index;
        changed(hwnd);
        if (byUser) notify(hwnd, LBN_SELCHANGE);
    }
    const selectedIndex = list => list.items.findIndex(item => item.selected);

    function insert(hwnd, index, value) {
        const list = stateOf(hwnd);
        if (style(hwnd) & LBS_SORT) throw failList("LBS_SORT (sorted insertion) is not implemented");
        const item = hasStrings(hwnd) ? { text: readString(value), data: 0, selected: false } : { text: "", data: value | 0, selected: false };
        const at = index < 0 || index > list.items.length ? list.items.length : index;
        list.items.splice(at, 0, item);
        if (list.caret >= at) list.caret++;
        changed(hwnd);
        requireFits(hwnd);
        return at;
    }

    function find(hwnd, start, text, exact) {
        const list = stateOf(hwnd), wanted = text.toLowerCase();
        for (let step = 1; step <= list.items.length; step++) {
            const index = (start + step + list.items.length) % list.items.length;
            const candidate = list.items[index].text.toLowerCase();
            if (exact ? candidate === wanted : candidate.startsWith(wanted)) return index;
        }
        return LB_ERR;
    }

    function procedure(hwnd, message, wparam, lparam) {
        const list = stateOf(hwnd);
        const count = list.items.length;
        const valid = index => index >= 0 && index < count;
        switch (message) {
            case WM_NCCREATE:
                // The scroll bar shows only when needed. A new list has no items, so WS_VSCROLL is cleared
                // before the non-client area is calculated, as ShowScrollBar(SB_VERT, FALSE) would clear it;
                // a list that outgrows its client area is diagnosed (requireFits). WS_HSCROLL is not implemented.
                if (style(hwnd) & WS_HSCROLL) throw failList("WS_HSCROLL is not implemented");
                if (style(hwnd) & LBS_MULTICOLUMN) throw failList("LBS_MULTICOLUMN is not implemented");
                if (style(hwnd) & WS_VSCROLL) windows.setWindowStyle(hwnd, style(hwnd) & ~WS_VSCROLL);
                break;
            case WM_SIZE: requireFits(hwnd); break;
            case WM_ERASEBKGND: return 1;
            case WM_PAINT: return paintWindow(hwnd, hdc => paint(hwnd, hdc));
            case WM_PRINTCLIENT: paint(hwnd, wparam); return 0;
            case WM_SETFONT: list.font = wparam >>> 0; list.itemHeight = 0; if (lparam) changed(hwnd); return 0;
            case WM_GETFONT: return list.font;
            case WM_GETDLGCODE: return 0x0001 | 0x0080; // DLGC_WANTARROWS | DLGC_WANTCHARS
            case WM_SETFOCUS: list.focused = true; changed(hwnd); notify(hwnd, LBN_SETFOCUS); return 0;
            case WM_KILLFOCUS: list.focused = false; changed(hwnd); notify(hwnd, LBN_KILLFOCUS); return 0;
            case WM_LBUTTONDOWN: case WM_LBUTTONDBLCLK: {
                const y = (lparam >> 16);
                const index = list.top + Math.floor(y / itemHeight(hwnd));
                if (windows.getFocus?.() !== hwnd) call("user32!SetFocus", hwnd);
                if (message === WM_LBUTTONDBLCLK) { if (valid(index)) notify(hwnd, LBN_DBLCLK); return 0; }
                if (valid(index)) select(hwnd, index, true);
                return 0;
            }
            case WM_KEYDOWN: {
                const key = wparam & 0xffff;
                const target = { [VK.UP]: list.caret - 1, [VK.DOWN]: list.caret + 1, [VK.HOME]: 0, [VK.END]: count - 1 }[key];
                if (target === undefined) return 0;
                if (valid(target)) { if (multiple(hwnd)) { list.caret = target; changed(hwnd); } else select(hwnd, target, true); ensureVisible(hwnd, target); }
                return 0;
            }
            case WM_NCDESTROY: lists.delete(hwnd >>> 0); break;
            case 0x0115: { // WM_VSCROLL from the list's own bar: SB_LINEUP/DOWN, SB_PAGEUP/DOWN, SB_THUMBTRACK/POSITION, SB_TOP/BOTTOM
                const code = wparam & 0xffff, rows = visibleRows(hwnd);
                const target = { 0: list.top - 1, 1: list.top + 1, 2: list.top - rows, 3: list.top + rows, 4: wparam >>> 16, 5: wparam >>> 16, 6: 0, 7: count }[code];
                if (target !== undefined) scrollTo(hwnd, target);
                return 0;
            }
            case 0x020a: { // WM_MOUSEWHEEL: SPI_GETWHEELSCROLLLINES (3, recorded) rows per notch
                const notches = (wparam >> 16) / 120;
                scrollTo(hwnd, list.top - Math.trunc(notches * 3));
                return 0;
            }

            case LB.ADDSTRING: return insert(hwnd, -1, lparam);
            case LB.INSERTSTRING: return insert(hwnd, wparam | 0, lparam);
            case LB.DELETESTRING: {
                const index = wparam | 0;
                if (!valid(index)) return LB_ERR;
                list.items.splice(index, 1);
                if (list.caret >= list.items.length) list.caret = list.items.length - 1;
                requireFits(hwnd);
                changed(hwnd);
                return list.items.length;
            }
            case LB.RESETCONTENT: list.items = []; list.top = 0; list.caret = -1; requireFits(hwnd); changed(hwnd); return 0;
            case LB.INITSTORAGE: return count;
            case LB.GETCOUNT: return count;
            case LB.GETTEXTLEN: return valid(wparam | 0) ? list.items[wparam | 0].text.length : LB_ERR;
            case LB.GETTEXT: {
                const index = wparam | 0;
                if (!valid(index)) return LB_ERR;
                if (!hasStrings(hwnd)) { view().setInt32(lparam >>> 0, list.items[index].data, true); return 4; }
                writeString(lparam >>> 0, list.items[index].text);
                return list.items[index].text.length;
            }
            case LB.GETITEMDATA: return valid(wparam | 0) ? list.items[wparam | 0].data : LB_ERR;
            case LB.SETITEMDATA: {
                if ((wparam | 0) === -1) { for (const item of list.items) item.data = lparam | 0; return 0; }
                if (!valid(wparam | 0)) return LB_ERR;
                list.items[wparam | 0].data = lparam | 0;
                return 0;
            }
            case LB.SETCURSEL: {
                if (multiple(hwnd)) return LB_ERR;
                const index = wparam | 0;
                for (const item of list.items) item.selected = false;
                if (valid(index)) { list.items[index].selected = true; list.caret = index; }
                changed(hwnd);
                return valid(index) ? index : LB_ERR;
            }
            case LB.GETCURSEL: return multiple(hwnd) ? list.caret : selectedIndex(list);
            case LB.SETSEL: {
                if (!multiple(hwnd)) return LB_ERR;
                const index = lparam | 0;
                if (index === -1) for (const item of list.items) item.selected = wparam !== 0;
                else if (valid(index)) list.items[index].selected = wparam !== 0;
                else return LB_ERR;
                changed(hwnd);
                return 0;
            }
            case LB.GETSEL: return valid(wparam | 0) ? (list.items[wparam | 0].selected ? 1 : 0) : LB_ERR;
            case LB.GETSELCOUNT: return multiple(hwnd) ? list.items.filter(item => item.selected).length : LB_ERR;
            case LB.GETSELITEMS: {
                if (!multiple(hwnd)) return LB_ERR;
                const selected = list.items.map((item, index) => item.selected ? index : -1).filter(index => index >= 0).slice(0, wparam | 0);
                selected.forEach((index, i) => view().setInt32((lparam >>> 0) + 4 * i, index, true));
                return selected.length;
            }
            case LB.GETTOPINDEX: return list.top;
            case LB.SETTOPINDEX: if (!valid(wparam | 0) && count) return LB_ERR; list.top = wparam | 0; changed(hwnd); requireFits(hwnd); return 0;
            case LB.SETCARETINDEX: if (!valid(wparam | 0)) return LB_ERR; list.caret = wparam | 0; changed(hwnd); return 0;
            case LB.GETCARETINDEX: return list.caret;
            case LB.SETITEMHEIGHT: list.itemHeight = lparam & 0xffff; changed(hwnd); return 0;
            case LB.GETITEMHEIGHT: return itemHeight(hwnd);
            case LB.GETITEMRECT: {
                const index = wparam | 0;
                if (!valid(index) && !(index === 0 && count === 0)) return LB_ERR;
                const top = (index - list.top) * itemHeight(hwnd);
                writeRect(lparam >>> 0, [0, top, clientSize(hwnd)[0], top + itemHeight(hwnd)]);
                return 1;
            }
            case LB.ITEMFROMPOINT: {
                const y = (lparam >> 16), index = list.top + Math.floor(y / itemHeight(hwnd));
                const outside = !valid(index) || y < 0 || y >= clientSize(hwnd)[1];
                return ((Math.max(0, Math.min(index, count - 1)) & 0xffff) | ((outside ? 1 : 0) << 16)) >>> 0;
            }
            case LB.FINDSTRING: case LB.FINDSTRINGEXACT:
                if (!count) return LB_ERR;
                return find(hwnd, wparam | 0, readString(lparam), message === LB.FINDSTRINGEXACT);
            case LB.SETHORIZONTALEXTENT: return 0;
            // LB_SETLOCALE / LB_GETLOCALE: the locale used for sorting (LBS_SORT is not implemented); it
            // starts as the thread locale (en-US, as the hosts model it), and setting returns the previous.
            case 0x1a5: { const previous = list.locale ?? 0x0409; list.locale = wparam >>> 0; return previous; }
            case 0x1a6: return list.locale ?? 0x0409;
        }
        if (message >= 0x180 && message <= 0x1b0) throw failList("list box message 0x" + message.toString(16) + " is not implemented");
        return defWindowProc(hwnd, message, wparam, lparam);
    }

    // Class fields, TO RECORD: CS_GLOBALCLASS | CS_PARENTDC | CS_DBLCLKS, one pointer of window extra
    // bytes, the arrow cursor, no background brush (Wine's).
    return { name: "ListBox", style: 0x4000 | 0x0080 | 0x0008, extraBytes: 4, cursor, procedure };
}
