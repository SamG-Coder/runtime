// Win32Web: comctl32's list view, the SysListView32 system class (WinForms' ListView), in report (Details) view.
//
// Documented behaviour (Microsoft's list-view reference) with Wine's listview.c for what it leaves open; not yet
// recorded against a Windows oracle (TO RECORD):
//   - Items: LVITEMW { mask, iItem, iSubItem, state, stateMask, pszText, cchTextMax, iImage, lParam, iIndent, ... }
//     with LVIF_TEXT, LVIF_PARAM, LVIF_STATE (LVIS_FOCUSED, LVIS_SELECTED, LVIS_CUT, LVIS_DROPHILITED) and
//     LVIF_INDENT; each item has a text per column (sub-item). Columns: LVCOLUMNW { mask, fmt, cx, pszText,
//     cchTextMax, iSubItem, iImage, iOrder } kept in the list view's header (SysHeader32, header-class.mjs),
//     which the list view creates as its child and places with HDM_LAYOUT.
//   - Rows below the header, the font's height or the small icon's (16) whichever is more, plus 1; the first
//     column's text 2 + 4 pixels in from its left (REPORT_MARGINX plus the label padding), other columns' 6, all
//     ellipsized and aligned by the column's LVCFMT_LEFT / _RIGHT / _CENTER. LVS_EX_GRIDLINES draws COLOR_BTNFACE
//     lines at each column's right edge and each row's bottom.
//   - Selection: selected rows (the whole row with LVS_EX_FULLROWSELECT, else the first column's label) on
//     COLOR_HIGHLIGHT in COLOR_HIGHLIGHTTEXT while focused, on COLOR_BTNFACE in COLOR_BTNTEXT unfocused with
//     LVS_SHOWSELALWAYS; the focused item has a focus rectangle while focus cues show. NM_CUSTOMDRAW
//     (NMLVCUSTOMDRAW; the pre-paint, item and, when asked, sub-item and post-paint stages) sets an unselected
//     item's colours and font or draws it.
//   - State changes send LVN_ITEMCHANGINGW (non-zero cancels) and LVN_ITEMCHANGEDW per item; inserting and
//     deleting send LVN_INSERTITEM, LVN_DELETEITEM and LVN_DELETEALLITEMS (non-zero skips the per-item ones).
//   - Mouse: a press focuses the list and selects the row under it (Ctrl toggles with LVS_SINGLESEL off, Shift
//     extends from the selection mark), then NM_CLICK; a double click sends NM_DBLCLK and LVN_ITEMACTIVATE; a
//     right press NM_RCLICK. A header click is LVN_COLUMNCLICK; a divider double click autosizes the column.
//   - Keys: LVN_KEYDOWN, then Up/Down/Home/End/Page Up/Page Down move the focus and selection (Shift extends),
//     Space selects, Enter sends LVN_ITEMACTIVATE.
//   - Scrolling: the window's scroll bars, by rows vertically and pixels horizontally (the header moving with
//     the columns); the wheel scrolls 3 rows a notch.
// Not implemented, so diagnosed: the icon, small-icon, list and tile views, image lists, check boxes and state
// images, groups, virtual lists (LVS_OWNERDATA), owner draw (LVS_OWNERDRAWFIXED), label editing, text callbacks,
// sorting, insert marks, background images, working areas, hot tracking and drag and drop.

const WM_CREATE = 0x0001, WM_SIZE = 0x0005, WM_SETFOCUS = 0x0007, WM_KILLFOCUS = 0x0008, WM_ENABLE = 0x000a,
    WM_PAINT = 0x000f, WM_ERASEBKGND = 0x0014, WM_SETFONT = 0x0030, WM_GETFONT = 0x0031, WM_NOTIFY = 0x004e,
    WM_NOTIFYFORMAT = 0x0055, WM_CONTEXTMENU = 0x007b, WM_STYLECHANGED = 0x007d, WM_NCDESTROY = 0x0082,
    WM_GETDLGCODE = 0x0087, WM_KEYDOWN = 0x0100, WM_CHAR = 0x0102, WM_HSCROLL = 0x0114, WM_VSCROLL = 0x0115,
    WM_QUERYUISTATE = 0x0129, WM_LBUTTONDOWN = 0x0201, WM_LBUTTONDBLCLK = 0x0203, WM_RBUTTONDOWN = 0x0204,
    WM_MOUSEWHEEL = 0x020a, WM_PRINTCLIENT = 0x0318;
const LVM = { GETBKCOLOR: 0x1000, SETBKCOLOR: 0x1001, GETIMAGELIST: 0x1002, SETIMAGELIST: 0x1003, GETITEMCOUNT: 0x1004,
    DELETEITEM: 0x1008, DELETEALLITEMS: 0x1009, GETCALLBACKMASK: 0x100a, SETCALLBACKMASK: 0x100b, GETNEXTITEM: 0x100c,
    GETITEMRECT: 0x100e, HITTEST: 0x1012, ENSUREVISIBLE: 0x1013, SCROLL: 0x1014, REDRAWITEMS: 0x1015, ARRANGE: 0x1016,
    GETEDITCONTROL: 0x1018, DELETECOLUMN: 0x101c, GETCOLUMNWIDTH: 0x101d, SETCOLUMNWIDTH: 0x101e, GETHEADER: 0x101f,
    GETVIEWRECT: 0x1022, GETTEXTCOLOR: 0x1023, SETTEXTCOLOR: 0x1024, GETTEXTBKCOLOR: 0x1025, SETTEXTBKCOLOR: 0x1026,
    GETTOPINDEX: 0x1027, GETCOUNTPERPAGE: 0x1028, GETORIGIN: 0x1029, UPDATE: 0x102a, SETITEMSTATE: 0x102b,
    GETITEMSTATE: 0x102c, SETITEMCOUNT: 0x102f, GETSELECTEDCOUNT: 0x1032, SETEXTENDEDLISTVIEWSTYLE: 0x1036,
    GETEXTENDEDLISTVIEWSTYLE: 0x1037, GETSUBITEMRECT: 0x1038, SUBITEMHITTEST: 0x1039, SETCOLUMNORDERARRAY: 0x103a,
    GETCOLUMNORDERARRAY: 0x103b, SETHOTITEM: 0x103c, GETHOTITEM: 0x103d, GETSELECTIONMARK: 0x1042, SETSELECTIONMARK: 0x1043,
    SETHOVERTIME: 0x1047, GETHOVERTIME: 0x1048, SETTOOLTIPS: 0x104a, GETITEMW: 0x104b, SETITEMW: 0x104c, INSERTITEMW: 0x104d,
    GETTOOLTIPS: 0x104e, GETSTRINGWIDTHW: 0x1057, GETCOLUMNW: 0x105f, SETCOLUMNW: 0x1060, INSERTCOLUMNW: 0x1061,
    GETITEMTEXTW: 0x1073, SETITEMTEXTW: 0x1074, SETSELECTEDCOLUMN: 0x108c, SETVIEW: 0x108e, GETVIEW: 0x108f,
    ENABLEGROUPVIEW: 0x109d, ISGROUPVIEWENABLED: 0x10af, REMOVEALLGROUPS: 0x10a0, SETOUTLINECOLOR: 0x10b1,
    ISITEMVISIBLE: 0x10b6 };
const CCM_SETUNICODEFORMAT = 0x2005, CCM_GETUNICODEFORMAT = 0x2006, CCM_SETVERSION = 0x2007, CCM_GETVERSION = 0x2008;
const LVIF_TEXT = 0x1, LVIF_IMAGE = 0x2, LVIF_PARAM = 0x4, LVIF_STATE = 0x8, LVIF_INDENT = 0x10, LVIF_GROUPID = 0x100, LVIF_COLUMNS = 0x200;
const LVIS_FOCUSED = 0x1, LVIS_SELECTED = 0x2, LVIS_STATEIMAGEMASK = 0xf000, LVIS_OVERLAYMASK = 0xf00;
const LVCF_FMT = 0x1, LVCF_WIDTH = 0x2, LVCF_TEXT = 0x4, LVCF_SUBITEM = 0x8, LVCF_IMAGE = 0x10, LVCF_ORDER = 0x20;
const LVCFMT_JUSTIFYMASK = 0x3, LVCFMT_RIGHT = 0x1, LVCFMT_CENTER = 0x2, LVCFMT_IMAGE = 0x800;
const LVS_TYPEMASK = 0x3, LVS_REPORT = 0x1, LVS_SINGLESEL = 0x4, LVS_SHOWSELALWAYS = 0x8, LVS_SORTMASK = 0x30,
    LVS_EDITLABELS = 0x200, LVS_OWNERDATA = 0x1000, LVS_NOCOLUMNHEADER = 0x4000, LVS_NOSORTHEADER = 0x8000, LVS_OWNERDRAWFIXED = 0x400;
const LVS_EX_GRIDLINES = 0x1, LVS_EX_SUBITEMIMAGES = 0x2, LVS_EX_CHECKBOXES = 0x4, LVS_EX_TRACKSELECT = 0x8,
    LVS_EX_HEADERDRAGDROP = 0x10, LVS_EX_FULLROWSELECT = 0x20, LVS_EX_ONECLICKACTIVATE = 0x40, LVS_EX_TWOCLICKACTIVATE = 0x80,
    LVS_EX_INFOTIP = 0x400, LVS_EX_LABELTIP = 0x4000, LVS_EX_DOUBLEBUFFER = 0x10000;
const supportedExtendedStyles = LVS_EX_GRIDLINES | LVS_EX_FULLROWSELECT | LVS_EX_HEADERDRAGDROP | LVS_EX_INFOTIP | LVS_EX_LABELTIP | LVS_EX_DOUBLEBUFFER;
const LVNI_FOCUSED = 0x1, LVNI_SELECTED = 0x2, LVNI_CUT = 0x4, LVNI_DROPHILITED = 0x8, LVNI_ABOVE = 0x100, LVNI_BELOW = 0x200,
    LVNI_TOLEFT = 0x400, LVNI_TORIGHT = 0x800;
const LVIR_BOUNDS = 0, LVIR_ICON = 1, LVIR_LABEL = 2, LVIR_SELECTBOUNDS = 3;
const LVHT = { NOWHERE: 0x1, ONITEMICON: 0x2, ONITEMLABEL: 0x4, ONITEMSTATEICON: 0x8, ABOVE: 0x8, BELOW: 0x10, TORIGHT: 0x20, TOLEFT: 0x40 };
const LVN_ITEMCHANGING = -100, LVN_ITEMCHANGED = -101, LVN_INSERTITEM = -102, LVN_DELETEITEM = -103, LVN_DELETEALLITEMS = -104,
    LVN_COLUMNCLICK = -108, LVN_ITEMACTIVATE = -114, LVN_KEYDOWN = -155;
const HDN_ITEMCHANGINGW = -320, HDN_ITEMCHANGEDW = -321, HDN_ITEMCLICKW = -322, HDN_DIVIDERDBLCLICKW = -325, HDN_BEGINTRACKW = -326,
    HDN_ENDTRACKW = -327, HDN_TRACKW = -328;
const NM_CLICK = -2, NM_DBLCLK = -3, NM_RCLICK = -5, NM_SETFOCUS = -7, NM_KILLFOCUS = -8, NM_CUSTOMDRAW = -12;
const CDDS_PREPAINT = 0x1, CDDS_POSTPAINT = 0x2, CDDS_ITEMPREPAINT = 0x10001, CDDS_ITEMPOSTPAINT = 0x10002, CDDS_SUBITEM = 0x20000;
const CDRF_NEWFONT = 0x2, CDRF_SKIPDEFAULT = 0x4, CDRF_NOTIFYPOSTPAINT = 0x10, CDRF_NOTIFYITEMDRAW = 0x20, CDRF_NOTIFYSUBITEMDRAW = 0x20;
const CDIS_SELECTED = 0x1, CDIS_FOCUS = 0x10;
const HDM_LAYOUT = 0x1205, HDM_GETITEMCOUNT = 0x1200, HDM_INSERTITEMW = 0x120a, HDM_DELETEITEM = 0x1202, HDM_GETITEMW = 0x120b,
    HDM_SETITEMW = 0x120c, HDM_GETITEMRECT = 0x1207, HDM_GETORDERARRAY = 0x1211, HDM_SETORDERARRAY = 0x1212;
const HDI_WIDTH = 0x1, HDI_TEXT = 0x2, HDI_FORMAT = 0x4, HDI_LPARAM = 0x8, HDI_ORDER = 0x80;
const HDS_HORZ = 0, HDS_BUTTONS = 0x2, HDS_HIDDEN = 0x8, HDS_FULLDRAG = 0x80, HDS_DRAGDROP = 0x40;
const WS_CHILD = 0x40000000, WS_VISIBLE = 0x10000000;
const COLOR_WINDOW = 5, COLOR_WINDOWTEXT = 8, COLOR_HIGHLIGHT = 13, COLOR_HIGHLIGHTTEXT = 14, COLOR_BTNFACE = 15,
    COLOR_GRAYTEXT = 17, COLOR_BTNTEXT = 18, CLR_NONE = 0xffffffff, CLR_DEFAULT = 0xff000000;
const VK = { RETURN: 0x0d, SHIFT: 0x10, CONTROL: 0x11, SPACE: 0x20, PRIOR: 0x21, NEXT: 0x22, END: 0x23, HOME: 0x24, UP: 0x26, DOWN: 0x28 };
const DT_CENTER = 0x1, DT_RIGHT = 0x2, DT_VCENTER = 0x4, DT_SINGLELINE = 0x20, DT_NOPREFIX = 0x800, DT_END_ELLIPSIS = 0x8000;
const TRANSPARENT = 1, reportMargin = 2, labelPadding = 4, subItemPadding = 6;

export function createListViewClass(context) {
    const { windows, call, send, withFrame, view, writeString, writeRect, fail, defWindowProc, paintWindow,
        parentOf, idOf, style, clientSize, createWindow, cursor } = context;
    const lists = new Map();
    const failList = problem => fail("SysListView32", problem);
    const listOf = hwnd => {
        let list = lists.get(hwnd >>> 0);
        if (!list) lists.set(hwnd >>> 0, list = { items: [], columns: [], header: 0, font: 0, metrics: null, focused: false,
            topIndex: 0, scrollX: 0, selectionMark: -1, extended: 0, bkColor: call("user32!GetSysColor", COLOR_WINDOW),
            textColor: call("user32!GetSysColor", COLOR_WINDOWTEXT), textBkColor: CLR_DEFAULT, imageLists: [0, 0, 0],
            callbackMask: 0, hoverTime: -1, selectedColumn: -1 });
        return list;
    };
    const invalidate = hwnd => { if (windows.isWindowVisible(hwnd)) windows.invalidateShownWindow(hwnd); };
    const pack = (low, high) => ((low & 0xffff) | ((high & 0xffff) << 16)) | 0;

    function readText(at) {
        let text = "";
        for (; ; at += 2) { const unit = view().getUint16(at, true); if (!unit) break; text += String.fromCharCode(unit); }
        return text;
    }
    const textAt = pointer => {
        if ((pointer >>> 0) === 0xffffffff) throw failList("text callbacks (LPSTR_TEXTCALLBACK, LVN_GETDISPINFO) are not implemented");
        return pointer ? readText(pointer >>> 0) : "";
    };

    // ------------------------------------------------------------------ notifications
    function notify(hwnd, code, fill, bytes = 12) {
        const parent = parentOf(hwnd);
        if (!parent) return 0;
        return withFrame(frame => {
            for (let i = 0; i < bytes; i += 4) view().setInt32(frame + i, 0, true);
            [hwnd, idOf(hwnd), code].forEach((v, i) => view().setInt32(frame + 4 * i, v, true));
            fill?.(frame);
            return send(parent, WM_NOTIFY, idOf(hwnd), frame);
        });
    }
    // NMLISTVIEW: NMHDR, iItem, iSubItem, uNewState, uOldState, uChanged, ptAction, lParam.
    const notifyItem = (hwnd, code, index, subItem = 0, newState = 0, oldState = 0, changed = 0, param = 0, point = [0, 0]) =>
        notify(hwnd, code, at => [index, subItem, newState, oldState, changed, point[0], point[1], param]
            .forEach((v, i) => view().setInt32(at + 12 + 4 * i, v, true)), 48);

    // ------------------------------------------------------------------ the header and columns
    const header = (hwnd, message, wparam, lparam) => send(listOf(hwnd).header, message, wparam, lparam);
    function columnSpans(hwnd) {
        const list = listOf(hwnd);
        return list.columns.map((_, i) => withFrame(frame => header(hwnd, HDM_GETITEMRECT, i, frame) ? [view().getInt32(frame, true), view().getInt32(frame + 8, true)] : [0, 0]));
    }
    const columnWidth = (hwnd, i) => { const span = columnSpans(hwnd)[i]; return span ? span[1] - span[0] : 0; };
    function layoutHeader(hwnd) {
        const list = listOf(hwnd);
        if (!list.header) return;
        const [width] = clientSize(hwnd), hidden = (style(hwnd) & LVS_NOCOLUMNHEADER) !== 0;
        withFrame(frame => {
            writeRect(frame, [-list.scrollX, 0, width, 0x7fff]);
            view().setUint32(frame + 16, frame, true);
            view().setUint32(frame + 20, frame + 32, true);
            send(list.header, HDM_LAYOUT, 0, frame + 16);
            const [x, y, cx, cy] = [8, 12, 16, 20].map(o => view().getInt32(frame + 32 + o, true));
            call("user32!SetWindowPos", list.header, 0, x, y, cx + list.scrollX, hidden ? 0 : cy, 0x4 | 0x10); // SWP_NOZORDER | SWP_NOACTIVATE
            const shown = (style(list.header) & WS_VISIBLE) !== 0, wanted = !hidden && (style(hwnd) & LVS_TYPEMASK) === LVS_REPORT;
            if (shown !== wanted) call("user32!ShowWindow", list.header, wanted ? 8 : 0); // SW_SHOWNA : SW_HIDE
            list.headerHeight = hidden ? 0 : cy;
        });
    }
    // HDITEMW from an LVCOLUMNW.
    function columnToHeader(hwnd, at, frame) {
        const data = view(), mask = data.getUint32(at, true);
        if (mask & LVCF_IMAGE || (mask & LVCF_FMT && data.getInt32(at + 4, true) & LVCFMT_IMAGE)) throw failList("column images are not implemented");
        let headerMask = 0;
        for (let i = 0; i < 12; i++) data.setInt32(frame + 4 * i, 0, true);
        if (mask & LVCF_WIDTH) { headerMask |= HDI_WIDTH; data.setInt32(frame + 4, data.getInt32(at + 8, true), true); }
        if (mask & LVCF_TEXT) { headerMask |= HDI_TEXT; data.setUint32(frame + 8, data.getUint32(at + 12, true), true); }
        if (mask & LVCF_FMT) { headerMask |= HDI_FORMAT; data.setInt32(frame + 20, 0x4000 | (data.getInt32(at + 4, true) & LVCFMT_JUSTIFYMASK), true); } // HDF_STRING
        if (mask & LVCF_ORDER) { headerMask |= HDI_ORDER; data.setInt32(frame + 32, data.getInt32(at + 28, true), true); }
        data.setUint32(frame, headerMask, true);
        return frame;
    }

    // ------------------------------------------------------------------ metrics
    function metrics(hwnd) {
        const list = listOf(hwnd);
        if (!list.font) throw failList("measuring items in the system font (no WM_SETFONT) is not implemented");
        if (list.metrics?.font !== list.font) list.metrics = withFrame(frame => {
            const dc = call("gdi32!CreateCompatibleDC", 0);
            try {
                call("gdi32!SelectObject", dc, list.font);
                call("gdi32!GetTextMetricsW", dc, frame);
                return { font: list.font, textHeight: view().getInt32(frame, true) };
            } finally { call("gdi32!DeleteDC", dc); }
        });
        return list.metrics;
    }
    const rowHeight = hwnd => Math.max(metrics(hwnd).textHeight, 16) + 1;
    const pageRows = hwnd => Math.max(1, Math.floor((clientSize(hwnd)[1] - (listOf(hwnd).headerHeight ?? 0)) / rowHeight(hwnd)));
    function textWidth(hwnd, text) {
        return withFrame(frame => {
            if (!text) return 0;
            const dc = call("gdi32!CreateCompatibleDC", 0);
            try {
                call("gdi32!SelectObject", dc, listOf(hwnd).font);
                call("gdi32!GetTextExtentPoint32W", dc, writeString(frame + 64, text), text.length, frame);
                return view().getInt32(frame, true);
            } finally { call("gdi32!DeleteDC", dc); }
        });
    }
    const rowTop = (hwnd, index) => (listOf(hwnd).headerHeight ?? 0) + (index - listOf(hwnd).topIndex) * rowHeight(hwnd);
    const totalWidth = hwnd => columnSpans(hwnd).reduce((most, [, right]) => Math.max(most, right), 0);
    // An item's rectangles (client coordinates) for LVIR_BOUNDS, LVIR_ICON, LVIR_LABEL and LVIR_SELECTBOUNDS.
    function itemRect(hwnd, index, kind) {
        const list = listOf(hwnd), top = rowTop(hwnd, index), bottom = top + rowHeight(hwnd), spans = columnSpans(hwnd);
        const first = spans[0] ?? [0, 0], x = -list.scrollX;
        switch (kind) {
            case LVIR_BOUNDS: return [x, top, x + totalWidth(hwnd), bottom];
            case LVIR_ICON: return [x + first[0] + reportMargin, top, x + first[0] + reportMargin, bottom];
            case LVIR_LABEL: return [x + first[0] + reportMargin, top, x + first[1], bottom];
            case LVIR_SELECTBOUNDS: return list.extended & LVS_EX_FULLROWSELECT ? [x, top, x + totalWidth(hwnd), bottom] : [x + first[0] + reportMargin, top, x + first[1], bottom];
        }
        return null;
    }
    function hitTest(hwnd, px, py) {
        const list = listOf(hwnd), [width, height] = clientSize(hwnd);
        let flags = 0;
        if (py < (list.headerHeight ?? 0)) flags |= LVHT.ABOVE; else if (py >= height) flags |= LVHT.BELOW;
        if (px < 0) flags |= LVHT.TOLEFT; else if (px >= width) flags |= LVHT.TORIGHT;
        if (flags) return { index: -1, subItem: -1, flags };
        const index = list.topIndex + Math.floor((py - (list.headerHeight ?? 0)) / rowHeight(hwnd));
        if (index < 0 || index >= list.items.length) return { index: -1, subItem: -1, flags: LVHT.NOWHERE };
        const x = px + list.scrollX, spans = columnSpans(hwnd);
        const subItem = spans.findIndex(([l, r]) => x >= l && x < r);
        const label = itemRect(hwnd, index, list.extended & LVS_EX_FULLROWSELECT ? LVIR_BOUNDS : LVIR_LABEL);
        if (px >= label[0] && px < label[2]) return { index, subItem, flags: LVHT.ONITEMLABEL };
        return { index: -1, subItem, flags: LVHT.NOWHERE };
    }

    // ------------------------------------------------------------------ state
    // Sets the masked state bits of item `index` with LVN_ITEMCHANGING / LVN_ITEMCHANGED; returns false when refused.
    function setState(hwnd, index, state, mask) {
        const list = listOf(hwnd), item = list.items[index];
        if (!item) return false;
        if (mask & state & LVIS_STATEIMAGEMASK) throw failList("state images (check boxes) are not implemented");
        const next = (item.state & ~mask) | (state & mask);
        if (next === item.state) return true;
        if (notifyItem(hwnd, LVN_ITEMCHANGING, index, 0, next, item.state, LVIF_STATE, item.param)) return false;
        const old = item.state;
        if (next & LVIS_FOCUSED) list.items.forEach((other, i) => { if (i !== index && other.state & LVIS_FOCUSED) setState(hwnd, i, 0, LVIS_FOCUSED); });
        if ((next & LVIS_SELECTED) && (style(hwnd) & LVS_SINGLESEL))
            list.items.forEach((other, i) => { if (i !== index && other.state & LVIS_SELECTED) setState(hwnd, i, 0, LVIS_SELECTED); });
        item.state = next;
        invalidate(hwnd);
        notifyItem(hwnd, LVN_ITEMCHANGED, index, 0, next, old, LVIF_STATE, item.param);
        return true;
    }
    const focusedIndex = hwnd => listOf(hwnd).items.findIndex(item => item.state & LVIS_FOCUSED);
    // A user's choice of `index`: alone, toggled (Ctrl) or a range from the selection mark (Shift).
    function choose(hwnd, index, { toggle = false, extend = false } = {}) {
        const list = listOf(hwnd), single = (style(hwnd) & LVS_SINGLESEL) !== 0;
        if (extend && !single && list.selectionMark >= 0) {
            const [low, high] = [Math.min(list.selectionMark, index), Math.max(list.selectionMark, index)];
            list.items.forEach((_, i) => setState(hwnd, i, i >= low && i <= high ? LVIS_SELECTED : 0, LVIS_SELECTED));
        } else if (toggle && !single) {
            setState(hwnd, index, list.items[index].state ^ LVIS_SELECTED, LVIS_SELECTED);
            list.selectionMark = index;
        } else {
            list.items.forEach((_, i) => { if (i !== index) setState(hwnd, i, 0, LVIS_SELECTED); });
            setState(hwnd, index, LVIS_SELECTED, LVIS_SELECTED);
            list.selectionMark = index;
        }
        setState(hwnd, index, LVIS_FOCUSED, LVIS_FOCUSED);
        ensureVisible(hwnd, index);
    }

    // ------------------------------------------------------------------ scrolling
    function updateScrollBars(hwnd) {
        const list = listOf(hwnd);
        if (!list.font || clientSize(hwnd)[1] <= 0) return;
        const page = pageRows(hwnd), [width] = clientSize(hwnd), total = totalWidth(hwnd);
        list.topIndex = Math.max(0, Math.min(list.topIndex, list.items.length - page));
        list.scrollX = Math.max(0, Math.min(list.scrollX, total - width));
        withFrame(frame => {
            const set = (bar, max, pageSize, pos) => {
                [28, 0x1 | 0x2 | 0x4, 0, max, pageSize, pos, 0].forEach((v, i) => view().setInt32(frame + 4 * i, v, true));
                call("user32!SetScrollInfo", hwnd, bar, frame, 1);
            };
            const vertical = list.items.length > page, horizontal = total > width;
            set(1, vertical ? list.items.length - 1 : 0, vertical ? page : 0, list.topIndex);
            set(0, horizontal ? total - 1 : 0, horizontal ? width : 0, list.scrollX);
        });
        layoutHeader(hwnd);
    }
    function scrollTo(hwnd, topIndex, scrollX = listOf(hwnd).scrollX) {
        const list = listOf(hwnd);
        if (topIndex === list.topIndex && scrollX === list.scrollX) return;
        list.topIndex = Math.max(0, topIndex);
        list.scrollX = Math.max(0, scrollX);
        updateScrollBars(hwnd);
        invalidate(hwnd);
    }
    function ensureVisible(hwnd, index) {
        const list = listOf(hwnd), page = pageRows(hwnd);
        if (index < list.topIndex) scrollTo(hwnd, index);
        else if (index >= list.topIndex + page) scrollTo(hwnd, index - page + 1);
    }
    const relayout = hwnd => { updateScrollBars(hwnd); invalidate(hwnd); };

    // ------------------------------------------------------------------ painting
    function checkView(hwnd) {
        const s = style(hwnd), list = listOf(hwnd);
        if ((s & LVS_TYPEMASK) !== LVS_REPORT) throw failList("only the report (Details) view is implemented");
        if (s & (LVS_OWNERDATA | LVS_OWNERDRAWFIXED | LVS_SORTMASK)) throw failList("LVS_OWNERDATA, LVS_OWNERDRAWFIXED and sorting styles are not implemented");
        if (list.imageLists.some(image => image)) throw failList("image lists (item images) are not implemented");
    }
    function paint(hwnd, hdc) {
        checkView(hwnd);
        const list = listOf(hwnd), s = style(hwnd), [width, height] = clientSize(hwnd);
        const enabled = windows.isWindowEnabled(hwnd), spans = columnSpans(hwnd), h = rowHeight(hwnd);
        const background = (list.bkColor >>> 0) === CLR_NONE ? call("user32!GetSysColor", COLOR_WINDOW) : list.bkColor >>> 0;
        withFrame(frame => {
            const fill = (rect, color) => { const brush = call("gdi32!CreateSolidBrush", color); call("user32!FillRect", hdc, writeRect(frame, rect), brush); call("gdi32!DeleteObject", brush); };
            fill([0, 0, width, height], background);
            // NMLVCUSTOMDRAW: NMCUSTOMDRAW (48 bytes), clrText, clrTextBk, iSubItem, dwItemType, clrFace, ..., rcText, uAlign.
            const customDraw = (stage, index, subItem, rect, colors) => notify(hwnd, NM_CUSTOMDRAW, at => {
                const data = view();
                data.setUint32(at + 12, stage, true);
                data.setUint32(at + 16, hdc, true);
                rect.forEach((v, i) => data.setInt32(at + 20 + 4 * i, v, true));
                if (index >= 0) {
                    const item = list.items[index];
                    data.setUint32(at + 36, index, true);
                    data.setUint32(at + 40, (item.state & LVIS_SELECTED ? CDIS_SELECTED : 0) | (item.state & LVIS_FOCUSED && list.focused ? CDIS_FOCUS : 0), true);
                    data.setInt32(at + 44, item.param, true);
                    data.setUint32(at + 48, colors.text, true);
                    data.setUint32(at + 52, colors.back, true);
                    data.setInt32(at + 56, subItem, true);
                    colors.read = () => ({ text: view().getUint32(at + 48, true), back: view().getUint32(at + 52, true) });
                }
            }, 104);
            const pre = customDraw(CDDS_PREPAINT, -1, 0, [0, 0, width, height], {});
            const saved = call("gdi32!SaveDC", hdc);
            try {
                call("gdi32!IntersectClipRect", hdc, 0, list.headerHeight ?? 0, width, height);
                call("gdi32!SelectObject", hdc, list.font);
                call("gdi32!SetBkMode", hdc, TRANSPARENT);
                const showCues = list.focused && !(send(hwnd, WM_QUERYUISTATE, 0, 0) & 0x1);
                for (let index = list.topIndex; index < list.items.length && rowTop(hwnd, index) < height; index++) {
                    const item = list.items[index], top = rowTop(hwnd, index), bottom = top + h;
                    const selected = (item.state & LVIS_SELECTED) !== 0 && enabled && (list.focused || (s & LVS_SHOWSELALWAYS));
                    const defaults = { text: enabled ? list.textColor : call("user32!GetSysColor", COLOR_GRAYTEXT),
                        back: (list.textBkColor >>> 0) === CLR_DEFAULT ? background : list.textBkColor >>> 0 };
                    let itemResult = 0;
                    const rowRect = [-list.scrollX, top, totalWidth(hwnd) - list.scrollX, bottom];
                    let itemColors = { ...defaults };
                    if (pre & CDRF_NOTIFYITEMDRAW) {
                        const save = call("gdi32!SaveDC", hdc);
                        itemResult = customDraw(CDDS_ITEMPREPAINT, index, 0, rowRect, itemColors);
                        Object.assign(itemColors, itemColors.read());
                        if (!(itemResult & CDRF_NEWFONT)) { call("gdi32!RestoreDC", hdc, save); call("gdi32!SelectObject", hdc, list.font); }
                        if (itemResult & CDRF_SKIPDEFAULT) continue;
                    }
                    const selection = selected ? itemRect(hwnd, index, LVIR_SELECTBOUNDS) : null;
                    const highlight = list.focused ? [call("user32!GetSysColor", COLOR_HIGHLIGHTTEXT), call("user32!GetSysColor", COLOR_HIGHLIGHT)]
                        : [call("user32!GetSysColor", COLOR_BTNTEXT), call("user32!GetSysColor", COLOR_BTNFACE)];
                    if (selection) fill(selection, highlight[1]);
                    list.columns.forEach((column, subItem) => {
                        const [left, right] = spans[subItem] ?? [0, 0];
                        if (right <= left) return;
                        let colors = itemColors;
                        if (itemResult & CDRF_NOTIFYSUBITEMDRAW) {
                            colors = { ...defaults };
                            const subResult = customDraw(CDDS_ITEMPREPAINT | CDDS_SUBITEM, index, subItem, [left - list.scrollX, top, right - list.scrollX, bottom], colors);
                            Object.assign(colors, colors.read());
                            if (subResult & CDRF_SKIPDEFAULT) return;
                        }
                        const inSelection = selection && (list.extended & LVS_EX_FULLROWSELECT || subItem === 0);
                        const back = (colors.back >>> 0) === CLR_DEFAULT ? defaults.back : colors.back >>> 0;
                        const textColor = inSelection ? highlight[0] : (colors.text >>> 0) === CLR_DEFAULT ? defaults.text : colors.text >>> 0;
                        if (!inSelection && back !== background && (back >>> 0) !== CLR_NONE) fill([left - list.scrollX, top, right - list.scrollX, bottom], back);
                        const text = (subItem === 0 ? item.text : item.subItems[subItem]) ?? "";
                        if (!text) return;
                        const inset = subItem === 0 ? reportMargin + labelPadding + 4 * (item.indent ?? 0) : subItemPadding;
                        const align = (column.format & LVCFMT_JUSTIFYMASK) === LVCFMT_RIGHT ? DT_RIGHT : (column.format & LVCFMT_JUSTIFYMASK) === LVCFMT_CENTER ? DT_CENTER : 0;
                        call("gdi32!SetTextColor", hdc, textColor);
                        call("user32!DrawTextW", hdc, writeString(frame + 200, text), text.length,
                            writeRect(frame + 32, [left - list.scrollX + inset, top, right - list.scrollX - subItemPadding, bottom]),
                            align | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS);
                    });
                    if (list.extended & LVS_EX_GRIDLINES) {
                        const grid = call("user32!GetSysColor", COLOR_BTNFACE);
                        fill([-list.scrollX, bottom - 1, totalWidth(hwnd) - list.scrollX, bottom], grid);
                    }
                    if ((item.state & LVIS_FOCUSED) && showCues) call("user32!DrawFocusRect", hdc, writeRect(frame + 16, itemRect(hwnd, index, LVIR_SELECTBOUNDS)));
                    if (itemResult & CDRF_NOTIFYPOSTPAINT) customDraw(CDDS_ITEMPOSTPAINT, index, 0, rowRect, itemColors);
                }
                if (list.extended & LVS_EX_GRIDLINES) {
                    const grid = call("user32!GetSysColor", COLOR_BTNFACE);
                    for (const [, right] of spans) fill([right - 1 - list.scrollX, list.headerHeight ?? 0, right - list.scrollX, height], grid);
                }
            } finally {
                call("gdi32!RestoreDC", hdc, saved);
            }
            if (pre & CDRF_NOTIFYPOSTPAINT) customDraw(CDDS_POSTPAINT, -1, 0, [0, 0, width, height], {});
        });
    }

    // ------------------------------------------------------------------ items
    // LVITEMW: mask, iItem, iSubItem, state, stateMask, pszText, cchTextMax, iImage, lParam, iIndent, iGroupId, ...
    function readItem(at) {
        const data = view(), mask = data.getUint32(at, true);
        // A group id of I_GROUPIDNONE (-2) and no tile columns are what a list without groups or tiles passes.
        if ((mask & LVIF_GROUPID) && data.getInt32(at + 40, true) !== -2) throw failList("groups (iGroupId " + data.getInt32(at + 40, true) + ") are not implemented");
        // LVIF_COLUMNS (cColumns, puColumns) chooses the sub-items Tile view shows; WinForms always sends it. Only
        // Tile view reads it, and that view is a named error here.
        return { mask, index: data.getInt32(at + 4, true), subItem: data.getInt32(at + 8, true), state: data.getUint32(at + 12, true),
            stateMask: data.getUint32(at + 16, true), text: mask & LVIF_TEXT ? textAt(data.getUint32(at + 20, true)) : undefined,
            param: data.getInt32(at + 32, true), indent: data.getInt32(at + 36, true) };
    }
    function insertItem(hwnd, at) {
        const list = listOf(hwnd), source = readItem(at);
        if (source.subItem !== 0) return -1;
        const index = Math.min(Math.max(source.index, 0), list.items.length);
        const item = { text: source.text ?? "", subItems: [], param: source.mask & LVIF_PARAM ? source.param : 0,
            state: 0, indent: source.mask & LVIF_INDENT ? source.indent : 0 };
        if (source.mask & LVIF_STATE && source.stateMask & source.state & LVIS_STATEIMAGEMASK) throw failList("state images (check boxes) are not implemented");
        list.items.splice(index, 0, item);
        if (list.selectionMark >= index) list.selectionMark++;
        notifyItem(hwnd, LVN_INSERTITEM, index, 0, 0, 0, 0, item.param);
        if (source.mask & LVIF_STATE) setState(hwnd, index, source.state, source.stateMask & (LVIS_FOCUSED | LVIS_SELECTED | 0x4 | 0x8));
        relayout(hwnd);
        return index;
    }
    function setItem(hwnd, at) {
        const list = listOf(hwnd), source = readItem(at), item = list.items[source.index];
        if (!item || source.subItem < 0 || source.subItem >= Math.max(1, list.columns.length)) return 0;
        if (source.text !== undefined) { if (source.subItem === 0) item.text = source.text; else item.subItems[source.subItem] = source.text; }
        if (source.subItem === 0) {
            if (source.mask & LVIF_PARAM) item.param = source.param;
            if (source.mask & LVIF_INDENT) item.indent = source.indent;
            if (source.mask & LVIF_STATE) setState(hwnd, source.index, source.state, source.stateMask);
        }
        invalidate(hwnd);
        return 1;
    }
    function getItem(hwnd, at) {
        const list = listOf(hwnd), data = view(), mask = data.getUint32(at, true), index = data.getInt32(at + 4, true), subItem = data.getInt32(at + 8, true);
        const item = list.items[index];
        if (!item) return 0;
        if (mask & LVIF_TEXT) {
            const buffer = data.getUint32(at + 20, true), capacity = data.getInt32(at + 24, true);
            if (buffer && capacity > 0) writeString(buffer, ((subItem === 0 ? item.text : item.subItems[subItem]) ?? "").slice(0, capacity - 1));
        }
        if (mask & LVIF_STATE) data.setUint32(at + 12, item.state & data.getUint32(at + 16, true), true);
        if (mask & LVIF_PARAM) data.setInt32(at + 32, item.param, true);
        if (mask & LVIF_IMAGE) data.setInt32(at + 28, -1, true);
        if (mask & LVIF_INDENT) data.setInt32(at + 36, item.indent, true);
        return 1;
    }
    function deleteItem(hwnd, index) {
        const list = listOf(hwnd), item = list.items[index];
        if (!item) return 0;
        notifyItem(hwnd, LVN_DELETEITEM, index, 0, 0, 0, 0, item.param);
        list.items.splice(index, 1);
        if (list.selectionMark === index) list.selectionMark = -1; else if (list.selectionMark > index) list.selectionMark--;
        relayout(hwnd);
        return 1;
    }

    // ------------------------------------------------------------------ the window procedure
    function headerNotification(hwnd, at) {
        const list = listOf(hwnd), data = view(), code = data.getInt32(at + 8, true), index = data.getInt32(at + 12, true);
        switch (code) {
            case HDN_ITEMCLICKW: notifyItem(hwnd, LVN_COLUMNCLICK, -1, index); return 0;
            case HDN_ITEMCHANGEDW: case HDN_ENDTRACKW: case HDN_TRACKW: relayout(hwnd); return 0;
            case HDN_DIVIDERDBLCLICKW: autosize(hwnd, index, false); return 0;
            case HDN_ITEMCHANGINGW: case HDN_BEGINTRACKW: return 0;
        }
        return 0;
    }
    function setColumnWidth(hwnd, index, width) {
        withFrame(frame => {
            for (let i = 0; i < 12; i++) view().setInt32(frame + 4 * i, 0, true);
            view().setUint32(frame, HDI_WIDTH, true);
            view().setInt32(frame + 4, width, true);
            header(hwnd, HDM_SETITEMW, index, frame);
        });
        relayout(hwnd);
    }
    // LVSCW_AUTOSIZE: the widest text in the column plus its padding; LVSCW_AUTOSIZE_USEHEADER also the header's
    // text, and the last column fills the client width.
    function autosize(hwnd, index, useHeader) {
        const list = listOf(hwnd), column = list.columns[index];
        if (!column) return 0;
        const inset = index === 0 ? reportMargin + labelPadding + subItemPadding : 2 * subItemPadding;
        let width = list.items.reduce((most, item) => Math.max(most, textWidth(hwnd, (index === 0 ? item.text : item.subItems[index]) ?? "")), 0) + inset;
        if (useHeader) {
            width = Math.max(width, textWidth(hwnd, column.text) + 2 * 6 + 6);
            if (index === list.columns.length - 1) width = Math.max(width, clientSize(hwnd)[0] - columnSpans(hwnd)[index][0] + list.scrollX);
        }
        setColumnWidth(hwnd, index, width);
        return 1;
    }

    function keyDown(hwnd, key) {
        const list = listOf(hwnd), count = list.items.length;
        notify(hwnd, LVN_KEYDOWN, at => { view().setUint16(at + 12, key, true); view().setUint32(at + 14, 0, true); }, 20);
        if (!count) return;
        const shift = call("user32!GetKeyState", VK.SHIFT) < 0, control = call("user32!GetKeyState", VK.CONTROL) < 0;
        const focus = Math.max(0, focusedIndex(hwnd)), page = pageRows(hwnd);
        const target = { [VK.UP]: focus - 1, [VK.DOWN]: focus + 1, [VK.HOME]: 0, [VK.END]: count - 1,
            [VK.PRIOR]: focus - page + 1, [VK.NEXT]: focus + page - 1 }[key];
        if (target !== undefined) {
            const index = Math.max(0, Math.min(count - 1, target));
            if (control && !shift) { setState(hwnd, index, LVIS_FOCUSED, LVIS_FOCUSED); ensureVisible(hwnd, index); }
            else choose(hwnd, index, { extend: shift });
        } else if (key === VK.SPACE) choose(hwnd, focus, { toggle: control });
        else if (key === VK.RETURN) notify(hwnd, LVN_ITEMACTIVATE, at => view().setInt32(at + 12, focus, true), 48);
    }

    function procedure(hwnd, message, wparam, lparam) {
        hwnd >>>= 0;
        const list = listOf(hwnd);
        switch (message) {
            case WM_CREATE: {
                const parent = parentOf(hwnd);
                if (parent) send(parent, WM_NOTIFYFORMAT, hwnd, 3);
                const report = (style(hwnd) & LVS_TYPEMASK) === LVS_REPORT;
                list.header = withFrame(frame => createWindow(0, writeString(frame, "SysHeader32"), 0,
                    WS_CHILD | HDS_HORZ | HDS_FULLDRAG | (style(hwnd) & LVS_NOSORTHEADER ? 0 : HDS_BUTTONS) |
                    (report && !(style(hwnd) & LVS_NOCOLUMNHEADER) ? WS_VISIBLE : 0), 0, 0, 0, 0, hwnd, 0, 0, 0)) >>> 0;
                if (!list.header) throw failList("creating the column header failed");
                return 0;
            }
            case WM_ERASEBKGND: return 1;
            case WM_PAINT: return paintWindow(hwnd, hdc => paint(hwnd, hdc));
            case WM_PRINTCLIENT: paint(hwnd, wparam); return 0;
            case WM_SIZE: if (list.font) relayout(hwnd); else layoutHeader(hwnd); break;
            case WM_ENABLE: case WM_STYLECHANGED: layoutHeader(hwnd); invalidate(hwnd); break;
            case WM_SETFONT: {
                list.font = wparam >>> 0; list.metrics = null;
                if (list.header) send(list.header, WM_SETFONT, wparam, 0);
                if (list.font) relayout(hwnd);
                return 0;
            }
            case WM_GETFONT: return list.font;
            case WM_SETFOCUS: list.focused = true; invalidate(hwnd); notify(hwnd, NM_SETFOCUS); return 0;
            case WM_KILLFOCUS: list.focused = false; invalidate(hwnd); notify(hwnd, NM_KILLFOCUS); return 0;
            case WM_GETDLGCODE: return 0x0001 | 0x0080;
            case WM_NOTIFY: {
                const from = view().getUint32(lparam >>> 0, true);
                if (from === list.header) return headerNotification(hwnd, lparam >>> 0);
                break;
            }
            case WM_NCDESTROY: lists.delete(hwnd); break;
            case WM_LBUTTONDOWN: case WM_LBUTTONDBLCLK: case WM_RBUTTONDOWN: {
                if (windows.getFocus?.() !== hwnd) call("user32!SetFocus", hwnd);
                const x = lparam << 16 >> 16, y = lparam >> 16, { index, subItem } = hitTest(hwnd, x, y);
                const activate = at => [index, subItem, 0, 0, 0, x, y, index >= 0 ? list.items[index].param : 0].forEach((v, i) => view().setInt32(at + 12 + 4 * i, v, true));
                if (message === WM_RBUTTONDOWN) {
                    if (index >= 0 && !(list.items[index].state & LVIS_SELECTED)) choose(hwnd, index);
                    if (!notify(hwnd, NM_RCLICK, activate, 56)) send(hwnd, WM_CONTEXTMENU, hwnd, call("user32!GetMessagePos"));
                    return 0;
                }
                if (message === WM_LBUTTONDBLCLK) {
                    notify(hwnd, NM_DBLCLK, activate, 56);
                    if (index >= 0) notify(hwnd, LVN_ITEMACTIVATE, activate, 56);
                    return 0;
                }
                if (index >= 0) {
                    if (style(hwnd) & LVS_EDITLABELS && list.items[index].state & LVIS_SELECTED && focusedIndex(hwnd) === index)
                        throw failList("label editing (LVS_EDITLABELS) is not implemented");
                    choose(hwnd, index, { toggle: (wparam & 0x8) !== 0, extend: (wparam & 0x4) !== 0 });
                } else if (!(wparam & 0xc)) list.items.forEach((_, i) => setState(hwnd, i, 0, LVIS_SELECTED));
                notify(hwnd, NM_CLICK, activate, 56);
                return 0;
            }
            case WM_MOUSEWHEEL: scrollTo(hwnd, list.topIndex - Math.trunc(((wparam >> 16) / 120) * 3)); return 0;
            case WM_VSCROLL: {
                const code = wparam & 0xffff, page = pageRows(hwnd);
                const target = { 0: list.topIndex - 1, 1: list.topIndex + 1, 2: list.topIndex - page, 3: list.topIndex + page,
                    4: wparam >>> 16, 5: wparam >>> 16, 6: 0, 7: list.items.length }[code];
                if (target !== undefined) scrollTo(hwnd, target);
                return 0;
            }
            case WM_HSCROLL: {
                const code = wparam & 0xffff, width = clientSize(hwnd)[0], step = 10;
                const target = { 0: list.scrollX - step, 1: list.scrollX + step, 2: list.scrollX - width, 3: list.scrollX + width,
                    4: wparam >>> 16, 5: wparam >>> 16, 6: 0, 7: 0x7fff }[code];
                if (target !== undefined) scrollTo(hwnd, list.topIndex, target);
                return 0;
            }
            case WM_KEYDOWN: keyDown(hwnd, wparam & 0xffff); return 0;
            case WM_CHAR: return 0;

            case LVM.GETHEADER: return list.header;
            case LVM.GETITEMCOUNT: return list.items.length;
            case LVM.INSERTITEMW: return insertItem(hwnd, lparam >>> 0);
            case LVM.SETITEMW: return setItem(hwnd, lparam >>> 0);
            case LVM.GETITEMW: return getItem(hwnd, lparam >>> 0);
            case LVM.SETITEMTEXTW: {
                // Only the LVITEMW's iSubItem and pszText count (the caller's structure is left as it is).
                const at = lparam >>> 0, item = list.items[wparam | 0], subItem = view().getInt32(at + 8, true);
                if (!item || subItem < 0 || subItem >= Math.max(1, list.columns.length)) return 0;
                const text = textAt(view().getUint32(at + 20, true));
                if (subItem === 0) item.text = text; else item.subItems[subItem] = text;
                invalidate(hwnd);
                return 1;
            }
            case LVM.GETITEMTEXTW: {
                const at = lparam >>> 0, item = list.items[wparam | 0];
                if (!item) return 0;
                const text = ((view().getInt32(at + 8, true) === 0 ? item.text : item.subItems[view().getInt32(at + 8, true)]) ?? "");
                const buffer = view().getUint32(at + 20, true), capacity = view().getInt32(at + 24, true);
                if (!buffer || capacity <= 0) return 0;
                writeString(buffer, text.slice(0, capacity - 1));
                return Math.min(text.length, capacity - 1);
            }
            case LVM.DELETEITEM: return deleteItem(hwnd, wparam | 0);
            case LVM.DELETEALLITEMS: {
                if (!notifyItem(hwnd, LVN_DELETEALLITEMS, -1)) for (let i = list.items.length - 1; i >= 0; i--) notifyItem(hwnd, LVN_DELETEITEM, i, 0, 0, 0, 0, list.items[i].param);
                list.items = []; list.selectionMark = -1; list.topIndex = 0;
                relayout(hwnd);
                return 1;
            }
            case LVM.SETITEMSTATE: {
                const at = lparam >>> 0, state = view().getUint32(at + 12, true), mask = view().getUint32(at + 16, true);
                if ((wparam | 0) === -1) { list.items.forEach((_, i) => setState(hwnd, i, state, mask)); return 1; }
                return setState(hwnd, wparam | 0, state, mask) ? 1 : 0;
            }
            case LVM.GETITEMSTATE: { const item = list.items[wparam | 0]; return item ? item.state & lparam : 0; }
            case LVM.GETSELECTEDCOUNT: return list.items.filter(item => item.state & LVIS_SELECTED).length;
            case LVM.GETNEXTITEM: {
                const flags = lparam & 0xffff;
                if (flags & (LVNI_ABOVE | LVNI_BELOW | LVNI_TOLEFT | LVNI_TORIGHT)) {
                    const start = wparam | 0, step = flags & LVNI_ABOVE ? -1 : flags & LVNI_BELOW ? 1 : 0;
                    if (!step) return -1;
                    for (let i = start + step; i >= 0 && i < list.items.length; i += step) if (matches(list.items[i], flags)) return i;
                    return -1;
                }
                for (let i = (wparam | 0) + 1; i < list.items.length; i++) if (matches(list.items[i], flags)) return i;
                return -1;
            }
            case 0x1053: { // LVM_FINDITEMW: LVFINDINFOW { flags, psz, lParam, pt, vkDirection }, after item wParam
                const at = lparam >>> 0, flags = view().getUint32(at, true);
                if (flags & 0x40) throw failList("LVFI_NEARESTXY is not implemented");
                const text = flags & (0x2 | 0x8) ? textAt(view().getUint32(at + 4, true)).toLowerCase() : null, param = view().getInt32(at + 8, true);
                const found = item => flags & 0x1 ? item.param === param
                    : flags & 0x8 ? item.text.toLowerCase().startsWith(text) : flags & 0x2 ? item.text.toLowerCase() === text : false;
                const start = (wparam | 0) + 1, count = list.items.length;
                for (let k = 0; k < count; k++) {
                    const i = start + k;
                    if (i >= count && !(flags & 0x20)) break; // LVFI_WRAP
                    if (found(list.items[i % count])) return i % count;
                }
                return -1;
            }
            case LVM.SETSELECTIONMARK: { const previous = list.selectionMark; list.selectionMark = lparam | 0; return previous; }
            case LVM.GETSELECTIONMARK: return list.selectionMark;
            case LVM.INSERTCOLUMNW: {
                const index = Math.min(Math.max(wparam | 0, 0), list.columns.length), at = lparam >>> 0;
                const mask = view().getUint32(at, true);
                list.columns.splice(index, 0, { text: mask & LVCF_TEXT ? textAt(view().getUint32(at + 12, true)) : "", format: mask & LVCF_FMT ? view().getInt32(at + 4, true) : 0 });
                list.items.forEach(item => { if (index > 0) item.subItems.splice(index, 0, undefined); });
                withFrame(frame => header(hwnd, HDM_INSERTITEMW, index, columnToHeader(hwnd, at, frame)));
                relayout(hwnd);
                return index;
            }
            case LVM.SETCOLUMNW: {
                const index = wparam | 0, at = lparam >>> 0, column = list.columns[index];
                if (!column) return 0;
                const mask = view().getUint32(at, true);
                if (mask & LVCF_TEXT) column.text = textAt(view().getUint32(at + 12, true));
                if (mask & LVCF_FMT) column.format = view().getInt32(at + 4, true);
                withFrame(frame => header(hwnd, HDM_SETITEMW, index, columnToHeader(hwnd, at, frame)));
                relayout(hwnd);
                return 1;
            }
            case LVM.GETCOLUMNW: {
                const index = wparam | 0, at = lparam >>> 0, column = list.columns[index];
                if (!column) return 0;
                const mask = view().getUint32(at, true);
                if (mask & LVCF_FMT) view().setInt32(at + 4, column.format, true);
                if (mask & LVCF_WIDTH) view().setInt32(at + 8, columnWidth(hwnd, index), true);
                if (mask & LVCF_TEXT) { const buffer = view().getUint32(at + 12, true), capacity = view().getInt32(at + 16, true); if (buffer && capacity > 0) writeString(buffer, column.text.slice(0, capacity - 1)); }
                if (mask & LVCF_SUBITEM) view().setInt32(at + 20, index, true);
                if (mask & LVCF_ORDER) view().setInt32(at + 28, withFrame(frame => { header(hwnd, HDM_GETORDERARRAY, list.columns.length, frame); return Array.from({ length: list.columns.length }, (_, i) => view().getInt32(frame + 4 * i, true)).indexOf(index); }), true);
                return 1;
            }
            case LVM.DELETECOLUMN: {
                const index = wparam | 0;
                if (!list.columns[index]) return 0;
                list.columns.splice(index, 1);
                list.items.forEach(item => { if (index === 0) { item.text = item.subItems[1] ?? ""; item.subItems.splice(1, 1); } else item.subItems.splice(index, 1); });
                header(hwnd, HDM_DELETEITEM, index, 0);
                relayout(hwnd);
                return 1;
            }
            case LVM.GETCOLUMNWIDTH: return columnWidth(hwnd, wparam | 0);
            case LVM.SETCOLUMNWIDTH: {
                const index = wparam | 0, width = lparam << 16 >> 16;
                if (!list.columns[index]) return 0;
                if (width === -1 || width === -2) return autosize(hwnd, index, width === -2);
                setColumnWidth(hwnd, index, width);
                return 1;
            }
            case LVM.GETCOLUMNORDERARRAY: return header(hwnd, HDM_GETORDERARRAY, wparam, lparam);
            case LVM.SETCOLUMNORDERARRAY: { const result = header(hwnd, HDM_SETORDERARRAY, wparam, lparam); relayout(hwnd); return result; }
            case LVM.GETITEMRECT: {
                const at = lparam >>> 0, kind = view().getInt32(at, true), rect = itemRect(hwnd, wparam | 0, kind);
                if (!list.items[wparam | 0] || !rect) return 0;
                writeRect(at, rect);
                return 1;
            }
            case LVM.GETSUBITEMRECT: {
                const at = lparam >>> 0, subItem = view().getInt32(at + 4, true), kind = view().getInt32(at, true), index = wparam | 0;
                if (!list.items[index] || subItem < 0 || subItem >= Math.max(1, list.columns.length)) return 0;
                if (subItem === 0) { writeRect(at, itemRect(hwnd, index, kind === LVIR_LABEL ? LVIR_LABEL : LVIR_BOUNDS)); return 1; }
                const [left, right] = columnSpans(hwnd)[subItem], top = rowTop(hwnd, index);
                writeRect(at, [left - list.scrollX, top, right - list.scrollX, top + rowHeight(hwnd)]);
                return 1;
            }
            case LVM.HITTEST: case LVM.SUBITEMHITTEST: {
                const at = lparam >>> 0, { index, subItem, flags } = hitTest(hwnd, view().getInt32(at, true), view().getInt32(at + 4, true));
                view().setUint32(at + 8, flags, true);
                view().setInt32(at + 12, index, true);
                if (message === LVM.SUBITEMHITTEST) view().setInt32(at + 16, index >= 0 ? subItem : -1, true);
                return index;
            }
            case LVM.ENSUREVISIBLE: if (!list.items[wparam | 0]) return 0; ensureVisible(hwnd, wparam | 0); return 1;
            case LVM.SCROLL: scrollTo(hwnd, list.topIndex + Math.trunc((lparam | 0) / rowHeight(hwnd)), list.scrollX + (wparam | 0)); return 1;
            case LVM.REDRAWITEMS: case LVM.UPDATE: invalidate(hwnd); return 1;
            case LVM.ARRANGE: return 1;
            case LVM.GETTOPINDEX: return list.topIndex;
            case LVM.GETCOUNTPERPAGE: return pageRows(hwnd);
            case LVM.GETORIGIN: return 0;
            case LVM.GETVIEWRECT: writeRect(lparam >>> 0, [-list.scrollX, 0, totalWidth(hwnd) - list.scrollX, list.items.length * rowHeight(hwnd)]); return 1;
            case LVM.GETEDITCONTROL: return 0;
            case LVM.SETBKCOLOR: list.bkColor = lparam >>> 0; invalidate(hwnd); return 1;
            case LVM.GETBKCOLOR: return list.bkColor;
            case LVM.SETTEXTCOLOR: list.textColor = lparam >>> 0; invalidate(hwnd); return 1;
            case LVM.GETTEXTCOLOR: return list.textColor;
            case LVM.SETTEXTBKCOLOR: list.textBkColor = lparam >>> 0; invalidate(hwnd); return 1;
            case LVM.GETTEXTBKCOLOR: return list.textBkColor;
            case LVM.SETIMAGELIST: { const kind = wparam & 3, previous = list.imageLists[kind]; list.imageLists[kind] = lparam >>> 0; invalidate(hwnd); return previous; }
            case LVM.GETIMAGELIST: return list.imageLists[wparam & 3] ?? 0;
            case LVM.SETCALLBACKMASK: if (lparam) throw failList("callback item states (LVM_SETCALLBACKMASK) are not implemented"); list.callbackMask = 0; return 1;
            case LVM.GETCALLBACKMASK: return list.callbackMask;
            case LVM.SETITEMCOUNT: return 1; // a capacity hint without LVS_OWNERDATA
            case LVM.SETEXTENDEDLISTVIEWSTYLE: {
                const mask = (wparam >>> 0) || 0xffffffff, previous = list.extended;
                const value = (previous & ~mask) | (lparam & mask);
                if (value & ~supportedExtendedStyles) throw failList("extended styles 0x" + (value & ~supportedExtendedStyles).toString(16) + " are not implemented");
                if (value & LVS_EX_HEADERDRAGDROP) throw failList("reordering columns by drag (LVS_EX_HEADERDRAGDROP) is not implemented");
                list.extended = value;
                invalidate(hwnd);
                return previous;
            }
            case LVM.GETEXTENDEDLISTVIEWSTYLE: return list.extended;
            case LVM.GETSTRINGWIDTHW: return list.font ? textWidth(hwnd, textAt(lparam >>> 0)) : 0;
            case LVM.SETHOTITEM: return -1;
            case LVM.GETHOTITEM: return -1;
            case LVM.SETHOVERTIME: { const previous = list.hoverTime; list.hoverTime = lparam | 0; return previous; }
            case LVM.GETHOVERTIME: return list.hoverTime;
            case LVM.SETTOOLTIPS: case LVM.GETTOOLTIPS: return 0;
            case LVM.SETSELECTEDCOLUMN: list.selectedColumn = wparam | 0; invalidate(hwnd); return 0;
            case LVM.SETVIEW: if ((wparam | 0) !== 1) throw failList("views other than Details (LV_VIEW_DETAILS) are not implemented"); return 1;
            case LVM.GETVIEW: return (style(hwnd) & LVS_TYPEMASK) === LVS_REPORT ? 1 : style(hwnd) & LVS_TYPEMASK;
            case LVM.ENABLEGROUPVIEW: if (wparam) throw failList("group view is not implemented"); return 0;
            case LVM.ISGROUPVIEWENABLED: return 0;
            case LVM.REMOVEALLGROUPS: return 0;
            case LVM.SETOUTLINECOLOR: return 0;
            case LVM.ISITEMVISIBLE: { const index = wparam | 0; return index >= list.topIndex && index < list.topIndex + pageRows(hwnd) ? 1 : 0; }
            case CCM_SETUNICODEFORMAT: case CCM_GETUNICODEFORMAT: return 1;
            case CCM_SETVERSION: case CCM_GETVERSION: return 6;
        }
        if (message >= 0x1000 && message < 0x1100) throw failList("LVM message 0x" + message.toString(16) + " is not implemented");
        return defWindowProc(hwnd, message, wparam, lparam);
    }
    function matches(item, flags) {
        if ((flags & LVNI_SELECTED) && !(item.state & LVIS_SELECTED)) return false;
        if ((flags & LVNI_FOCUSED) && !(item.state & LVIS_FOCUSED)) return false;
        if ((flags & LVNI_CUT) && !(item.state & 0x4)) return false;
        if ((flags & LVNI_DROPHILITED) && !(item.state & 0x8)) return false;
        return true;
    }

    // Class fields (Wine's, TO RECORD): CS_GLOBALCLASS | CS_DBLCLKS, one pointer of window extra bytes, the arrow cursor.
    return { name: "SysListView32", style: 0x4000 | 0x0008, extraBytes: 4, cursor, procedure };
}
