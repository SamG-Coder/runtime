// Win32Web: comctl32's tab control, the SysTabControl32 system class (WinForms' TabControl).
//
// Documented behaviour (Microsoft's tab control reference) with Wine's tab.c for what the reference leaves
// open; the geometry is not yet recorded against a Windows oracle (TO RECORD):
//   - Items: TCITEMW { mask, dwState, dwStateMask, pszText, cchTextMax, iImage, lParam } with TCIF_TEXT,
//     TCIF_IMAGE, TCIF_PARAM and TCIF_STATE. The first item inserted becomes the selection; deleting the
//     selected item leaves none, deleting one before it moves it down.
//   - Geometry, one row along the top: the padding is (6, 3) (TCM_SETPADDING); a tab is the font's height
//     plus the vertical padding high (TCM_SETITEMSIZE's height when given) and its text's width plus twice
//     the horizontal padding wide (the fixed TCM_SETITEMSIZE width with TCS_FIXEDWIDTH). Tabs start at
//     (2, 2); the selected tab grows 2 pixels left, right and up and 1 down, over the pane's edge. The pane
//     (TABP_PANE) runs from the tabs' bottom to the client's; TCM_ADJUSTRECT's display area is the pane less
//     4 pixels on each side (the {4, 22} display rectangle WinForms reports for Segoe UI 9).
//   - Paint (themed): the parent's background behind the tabs, the pane, the unselected tabs
//     (TABP_TABITEM, TABP_TABITEMLEFTEDGE for the first) normal, hot or disabled, then the selected tab
//     (TABP_TOPTABITEM / TABP_TOPTABITEMLEFTEDGE, TIS_SELECTED), each label centred in COLOR_BTNTEXT.
//   - The user: a press on another tab sends TCN_SELCHANGING (a non-zero answer keeps the selection), selects
//     it and sends TCN_SELCHANGE; a release sends NM_CLICK; Left/Right select the neighbouring tab the same
//     way. All as WM_NOTIFY to the parent. A press focuses the control unless TCS_FOCUSNEVER.
// Not implemented, so diagnosed: TCS_BUTTONS, TCS_VERTICAL, TCS_BOTTOM, TCS_OWNERDRAWFIXED, tooltips,
// item images, several rows (TCS_MULTILINE wrapping) and the scroll arrows of tabs wider than the control.

const WM_SIZE = 0x0005, WM_SETFOCUS = 0x0007, WM_KILLFOCUS = 0x0008, WM_ENABLE = 0x000a, WM_PAINT = 0x000f,
    WM_ERASEBKGND = 0x0014, WM_SETFONT = 0x0030, WM_GETFONT = 0x0031, WM_NOTIFY = 0x004e, WM_NCDESTROY = 0x0082,
    WM_GETDLGCODE = 0x0087, WM_KEYDOWN = 0x0100, WM_MOUSEMOVE = 0x0200, WM_LBUTTONDOWN = 0x0201, WM_LBUTTONUP = 0x0202,
    WM_LBUTTONDBLCLK = 0x0203, WM_MOUSELEAVE = 0x02a3, WM_PRINTCLIENT = 0x0318;
const TCM = { GETIMAGELIST: 0x1302, SETIMAGELIST: 0x1303, GETITEMCOUNT: 0x1304, DELETEITEM: 0x1308, DELETEALLITEMS: 0x1309,
    GETITEMRECT: 0x130a, GETCURSEL: 0x130b, SETCURSEL: 0x130c, HITTEST: 0x130d, SETITEMEXTRA: 0x130e, ADJUSTRECT: 0x1328,
    SETITEMSIZE: 0x1329, SETPADDING: 0x132b, GETROWCOUNT: 0x132c, GETTOOLTIPS: 0x132d, SETTOOLTIPS: 0x132e,
    GETCURFOCUS: 0x132f, SETCURFOCUS: 0x1330, SETMINTABWIDTH: 0x1331, GETEXTENDEDSTYLE: 0x1335, SETEXTENDEDSTYLE: 0x1334,
    GETITEMW: 0x133c, SETITEMW: 0x133d, INSERTITEMW: 0x133e };
const CCM_SETUNICODEFORMAT = 0x2005, CCM_GETUNICODEFORMAT = 0x2006, CCM_SETVERSION = 0x2007, CCM_GETVERSION = 0x2008;
const TCIF_TEXT = 0x1, TCIF_IMAGE = 0x2, TCIF_PARAM = 0x8, TCIF_STATE = 0x10;
const TCS_BOTTOM = 0x2, TCS_VERTICAL = 0x80, TCS_BUTTONS = 0x100, TCS_MULTILINE = 0x200, TCS_FIXEDWIDTH = 0x400,
    TCS_OWNERDRAWFIXED = 0x2000, TCS_TOOLTIPS = 0x4000, TCS_FOCUSNEVER = 0x8000;
const TCN_SELCHANGE = -551, TCN_SELCHANGING = -552, NM_CLICK = -2;
const TABP_TABITEM = 1, TABP_TABITEMLEFTEDGE = 2, TABP_TOPTABITEM = 5, TABP_TOPTABITEMLEFTEDGE = 6, TABP_PANE = 9;
const TIS_NORMAL = 1, TIS_HOT = 2, TIS_SELECTED = 3, TIS_DISABLED = 4;
const VK_LEFT = 0x25, VK_RIGHT = 0x27, COLOR_BTNTEXT = 18;
const COLOR_HIGHLIGHT = 13, COLOR_BTNFACE = 15, COLOR_BTNSHADOW = 16, COLOR_BTNHIGHLIGHT = 20, COLOR_3DDKSHADOW = 21, COLOR_3DLIGHT = 22;
const EDGE_RAISED = 0x5, BF_RECT = 0xf, BF_MIDDLE = 0x800, BF_SOFT = 0x1000, TCS_HOTTRACK = 0x40;
const WM_QUERYUISTATE = 0x0129, UISF_HIDEFOCUS = 0x1;
const DT_CENTER = 0x1, DT_VCENTER = 0x4, DT_SINGLELINE = 0x20, DT_NOPREFIX = 0x800, TRANSPARENT = 1;

export function createTabControlClass(context) {
    const { windows, call, send, withFrame, view, writeString, writeRect, fail, defWindowProc, paintWindow,
        parentOf, idOf, style, clientSize, cursor } = context;
    const tabs = new Map();
    const failTab = problem => fail("SysTabControl32", problem);
    const stateOf = hwnd => {
        let tab = tabs.get(hwnd >>> 0);
        if (!tab) tabs.set(hwnd >>> 0, tab = { items: [], selected: -1, focusItem: -1, font: 0, padding: [6, 3], itemSize: [0, 0],
            imageList: 0, hot: -1, focused: false });
        return tab;
    };
    const changed = hwnd => { if (windows.isWindowVisible(hwnd)) windows.invalidateShownWindow(hwnd); };

    function notify(hwnd, code) {
        const parent = parentOf(hwnd);
        if (!parent) return 0;
        return withFrame(frame => {
            [hwnd, idOf(hwnd), code].forEach((v, i) => view().setInt32(frame + 4 * i, v, true)); // NMHDR
            return send(parent, WM_NOTIFY, idOf(hwnd), frame);
        });
    }

    function readText(at) {
        let text = "";
        if (at) for (; ; at += 2) { const unit = view().getUint16(at, true); if (!unit) break; text += String.fromCharCode(unit); }
        return text;
    }
    // TCITEMW: mask, dwState, dwStateMask, pszText, cchTextMax, iImage, lParam.
    function readItem(at, item) {
        const data = view(), mask = data.getUint32(at, true);
        if (mask & TCIF_TEXT) item.text = readText(data.getUint32(at + 12, true));
        if (mask & TCIF_IMAGE) item.image = data.getInt32(at + 20, true);
        if (mask & TCIF_PARAM) item.param = data.getInt32(at + 24, true);
        if (mask & TCIF_STATE) { const stateMask = data.getUint32(at + 8, true); item.state = (item.state & ~stateMask) | (data.getUint32(at + 4, true) & stateMask); }
        return item;
    }
    function writeItem(at, item) {
        const data = view(), mask = data.getUint32(at, true);
        if (mask & TCIF_TEXT) {
            const buffer = data.getUint32(at + 12, true), capacity = data.getInt32(at + 16, true);
            if (buffer && capacity > 0) writeString(buffer, item.text.slice(0, capacity - 1));
        }
        if (mask & TCIF_IMAGE) data.setInt32(at + 20, item.image, true);
        if (mask & TCIF_PARAM) data.setInt32(at + 24, item.param, true);
        if (mask & TCIF_STATE) data.setUint32(at + 4, item.state & data.getUint32(at + 8, true), true);
    }

    // The tab height and each item's [left, top, right, bottom] before the selected tab's growth.
    function layout(hwnd) {
        const tab = stateOf(hwnd), s = style(hwnd);
        if (s & (TCS_BUTTONS | TCS_VERTICAL | TCS_BOTTOM | TCS_OWNERDRAWFIXED))
            throw failTab("TCS_BUTTONS, TCS_VERTICAL, TCS_BOTTOM and TCS_OWNERDRAWFIXED are not implemented");
        // Win32Web (recorded, Windows 11 comctl32 v6, a tab control on a private desktop): before any WM_SETFONT the
        // control measures as with the stock SYSTEM_FONT (TCM_ADJUSTRECT of one item: 4,25,296,196 for 0,0,300,200,
        // the same as after WM_SETFONT(SYSTEM_FONT); DEFAULT_GUI_FONT gives 4,22,...).
        if (!tab.font) tab.font = call("gdi32!GetStockObject", 13);
        return withFrame(frame => {
            const dc = call("gdi32!CreateCompatibleDC", 0);
            try {
                call("gdi32!SelectObject", dc, tab.font);
                call("gdi32!GetTextMetricsW", dc, frame);
                const height = tab.itemSize[1] || view().getInt32(frame, true) + tab.padding[1];
                let x = 2;
                const rects = tab.items.map(item => {
                    let width = tab.itemSize[0];
                    if (!(s & TCS_FIXEDWIDTH) || !width) {
                        call("gdi32!GetTextExtentPoint32W", dc, writeString(frame + 64, item.text || " "), item.text.length, frame + 32);
                        width = (item.text.length ? view().getInt32(frame + 32, true) : 0) + 2 * tab.padding[0];
                    }
                    const rect = [x, 2, x + width, 2 + height];
                    x += width;
                    return rect;
                });
                return { height, rects, paneTop: 2 + height };
            } finally {
                call("gdi32!DeleteDC", dc);
            }
        });
    }
    const grown = ([l, t, r, b]) => [l - 2, t - 2, r + 2, b + 1];
    const inside = ([l, t, r, b], x, y) => x >= l && x < r && y >= t && y < b;
    function itemAt(hwnd, x, y) {
        const tab = stateOf(hwnd), { rects } = layout(hwnd);
        if (tab.selected >= 0 && rects[tab.selected] && inside(grown(rects[tab.selected]), x, y)) return tab.selected;
        return rects.findIndex(rect => inside(rect, x, y));
    }

    // Visual styles off: comctl32 v5's tabs, the documented classic look with Wine's geometry (tab.c
    // TAB_DrawItem, TAB_DrawBorder; TO RECORD against a Windows oracle). Behind the tabs is the parent's
    // background, as the themed path draws it (TO RECORD: whether v5 erases it in COLOR_BTNFACE). The pane is
    // DrawEdge(EDGE_RAISED, BF_RECT | BF_SOFT | BF_MIDDLE) from the tabs' bottom. Each tab is COLOR_BTNFACE
    // with the soft raised edge on its left, top and right and two-pixel rounded top corners (one corner
    // pixel each, the left in COLOR_BTNHIGHLIGHT, the right in COLOR_3DDKSHADOW); no bottom edge. The
    // selected tab, drawn last, is the same shape grown as the themed one (2 pixels left, right and up, 1
    // down over the pane's top edge, joining it). Labels are centred in COLOR_BTNTEXT (COLOR_HIGHLIGHT for
    // the hot tab under TCS_HOTTRACK); with focus shown, a focus rectangle 3 pixels inside the selected tab.
    function paintClassic(hwnd, hdc, frame, rects, paneTop, width, height) {
        const tab = stateOf(hwnd), s = style(hwnd);
        const saved = call("gdi32!SaveDC", hdc);
        try {
            const sysBrush = index => call("user32!GetSysColorBrush", index);
            const fill = (rect, index) => { if (rect[2] > rect[0] && rect[3] > rect[1]) call("user32!FillRect", hdc, writeRect(frame, rect), sysBrush(index)); };
            call("user32!DrawEdge", hdc, writeRect(frame, [0, paneTop, width, height]), EDGE_RAISED, BF_RECT | BF_SOFT | BF_MIDDLE);
            call("gdi32!SelectObject", hdc, tab.font);
            call("gdi32!SetBkMode", hdc, TRANSPARENT);
            const shape = ([l, t, r, b]) => {
                fill([l + 1, t + 1, r - 1, b], COLOR_BTNFACE);
                fill([l, t + 2, l + 1, b], COLOR_BTNHIGHLIGHT);          // outer left
                fill([l + 1, t + 1, l + 2, t + 2], COLOR_BTNHIGHLIGHT);  // the rounded top-left corner
                fill([l + 2, t, r - 2, t + 1], COLOR_BTNHIGHLIGHT);      // outer top
                fill([l + 1, t + 2, l + 2, b], COLOR_3DLIGHT);           // inner left (soft)
                fill([l + 2, t + 1, r - 2, t + 2], COLOR_3DLIGHT);       // inner top (soft)
                fill([r - 2, t + 2, r - 1, b], COLOR_BTNSHADOW);         // inner right
                fill([r - 1, t + 2, r, b], COLOR_3DDKSHADOW);            // outer right
                fill([r - 2, t + 1, r - 1, t + 2], COLOR_3DDKSHADOW);    // the rounded top-right corner
            };
            const label = (i, rect) => {
                const item = tab.items[i];
                if (!item.text) return;
                const hot = (s & TCS_HOTTRACK) && i === tab.hot;
                call("gdi32!SetTextColor", hdc, call("user32!GetSysColor", hot ? COLOR_HIGHLIGHT : COLOR_BTNTEXT));
                call("user32!DrawTextW", hdc, writeString(frame + 128, item.text), item.text.length, writeRect(frame + 32, rect),
                    DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
            };
            tab.items.forEach((item, i) => {
                if (i === tab.selected) return;
                shape(rects[i]);
                label(i, rects[i]);
            });
            if (tab.selected >= 0 && tab.selected < rects.length) {
                const rect = grown(rects[tab.selected]);
                shape(rect);
                label(tab.selected, [rect[0], rect[1], rect[2], rect[3] - 1]);
                if (tab.focused && !(send(hwnd, WM_QUERYUISTATE, 0, 0) & UISF_HIDEFOCUS))
                    call("user32!DrawFocusRect", hdc, writeRect(frame, [rect[0] + 3, rect[1] + 3, rect[2] - 3, rect[3] - 3]));
            }
        } finally {
            call("gdi32!RestoreDC", hdc, saved);
        }
    }

    function paint(hwnd, hdc) {
        const tab = stateOf(hwnd), s = style(hwnd);
        if (s & TCS_TOOLTIPS) throw failTab("tooltips (TCS_TOOLTIPS) are not implemented");
        const [width, height] = clientSize(hwnd);
        const { rects, paneTop } = layout(hwnd);
        if (rects.length && rects[rects.length - 1][2] + 2 > width)
            throw failTab((s & TCS_MULTILINE ? "several rows of tabs" : "the scroll arrows of tabs wider than the control") + " are not implemented");
        if (tab.imageList && tab.items.some(item => item.image >= 0)) throw failTab("item images are not implemented");
        const enabled = windows.isWindowEnabled(hwnd);
        call("uxtheme!DrawThemeParentBackground", hwnd, hdc, 0);
        withFrame(frame => {
            const theme = call("uxtheme!OpenThemeData", hwnd, writeString(frame + 64, "Tab"));
            if (!theme) { paintClassic(hwnd, hdc, frame, rects, paneTop, width, height); return; }
            const saved = call("gdi32!SaveDC", hdc);
            try {
                const draw = (part, state, rect) => call("uxtheme!DrawThemeBackground", theme, hdc, part, state, writeRect(frame, rect), 0);
                draw(TABP_PANE, 0, [0, paneTop, width, height]);
                call("gdi32!SelectObject", hdc, tab.font);
                call("gdi32!SetBkMode", hdc, TRANSPARENT);
                call("gdi32!SetTextColor", hdc, call("user32!GetSysColor", COLOR_BTNTEXT));
                const label = (item, rect) => {
                    if (!item.text) return;
                    call("user32!DrawTextW", hdc, writeString(frame + 128, item.text), item.text.length, writeRect(frame + 32, rect),
                        DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
                };
                tab.items.forEach((item, i) => {
                    if (i === tab.selected) return;
                    const state = !enabled ? TIS_DISABLED : i === tab.hot ? TIS_HOT : TIS_NORMAL;
                    draw(i === 0 ? TABP_TABITEMLEFTEDGE : TABP_TABITEM, state, rects[i]);
                    label(item, rects[i]);
                });
                if (tab.selected >= 0 && tab.selected < rects.length) {
                    const rect = grown(rects[tab.selected]);
                    draw(tab.selected === 0 ? TABP_TOPTABITEMLEFTEDGE : TABP_TOPTABITEM, enabled ? TIS_SELECTED : TIS_DISABLED, rect);
                    label(tab.items[tab.selected], [rect[0], rect[1], rect[2], rect[3] - 1]);
                }
            } finally {
                call("gdi32!RestoreDC", hdc, saved);
                call("uxtheme!CloseThemeData", theme);
            }
        });
    }

    // A user selection: TCN_SELCHANGING (non-zero cancels), the change, TCN_SELCHANGE.
    function userSelect(hwnd, index) {
        const tab = stateOf(hwnd);
        if (index < 0 || index >= tab.items.length || index === tab.selected) return;
        if (notify(hwnd, TCN_SELCHANGING)) return;
        tab.selected = tab.focusItem = index;
        changed(hwnd);
        notify(hwnd, TCN_SELCHANGE);
    }

    function procedure(hwnd, message, wparam, lparam) {
        hwnd >>>= 0;
        const tab = stateOf(hwnd);
        switch (message) {
            case WM_ERASEBKGND: return 1;
            case WM_PAINT: return paintWindow(hwnd, hdc => paint(hwnd, hdc));
            case WM_PRINTCLIENT: paint(hwnd, wparam); return 0;
            case WM_SIZE: case WM_ENABLE: changed(hwnd); break;
            case WM_SETFONT: tab.font = wparam >>> 0; if (lparam) changed(hwnd); return 0;
            case WM_GETFONT: return tab.font;
            case WM_SETFOCUS: tab.focused = true; changed(hwnd); return 0;
            case WM_KILLFOCUS: tab.focused = false; changed(hwnd); return 0;
            case WM_GETDLGCODE: return 0x0001 | 0x0080; // DLGC_WANTARROWS | DLGC_WANTCHARS
            case WM_NCDESTROY: tabs.delete(hwnd); break;
            case WM_LBUTTONDOWN: case WM_LBUTTONDBLCLK: {
                if (!(style(hwnd) & TCS_FOCUSNEVER) && windows.getFocus?.() !== hwnd) call("user32!SetFocus", hwnd);
                userSelect(hwnd, itemAt(hwnd, lparam << 16 >> 16, lparam >> 16));
                return 0;
            }
            case WM_LBUTTONUP: notify(hwnd, NM_CLICK); return 0;
            case WM_MOUSEMOVE: {
                const hot = itemAt(hwnd, lparam << 16 >> 16, lparam >> 16);
                if (hot !== tab.hot) {
                    tab.hot = hot;
                    changed(hwnd);
                    withFrame(frame => { [16, 0x2, hwnd, 0].forEach((v, i) => view().setInt32(frame + 4 * i, v, true)); call("user32!TrackMouseEvent", frame); });
                }
                return 0;
            }
            case WM_MOUSELEAVE: if (tab.hot !== -1) { tab.hot = -1; changed(hwnd); } return 0;
            case WM_KEYDOWN: {
                const key = wparam & 0xffff;
                if (key === VK_LEFT) userSelect(hwnd, tab.selected - 1);
                else if (key === VK_RIGHT) userSelect(hwnd, tab.selected + 1);
                else break;
                return 0;
            }

            case TCM.GETITEMCOUNT: return tab.items.length;
            case TCM.INSERTITEMW: {
                const index = Math.min(Math.max(wparam | 0, 0), tab.items.length);
                tab.items.splice(index, 0, readItem(lparam >>> 0, { text: "", image: -1, param: 0, state: 0 }));
                if (tab.selected === -1 && tab.items.length === 1) tab.selected = 0;
                else if (tab.selected >= index) tab.selected++;
                changed(hwnd);
                return index;
            }
            case TCM.SETITEMW: {
                const item = tab.items[wparam | 0];
                if (!item) return 0;
                readItem(lparam >>> 0, item);
                changed(hwnd);
                return 1;
            }
            case TCM.GETITEMW: {
                const item = tab.items[wparam | 0];
                if (!item) return 0;
                writeItem(lparam >>> 0, item);
                return 1;
            }
            case TCM.DELETEITEM: {
                const index = wparam | 0;
                if (index < 0 || index >= tab.items.length) return 0;
                tab.items.splice(index, 1);
                if (tab.selected === index) tab.selected = -1;
                else if (tab.selected > index) tab.selected--;
                if (tab.hot >= tab.items.length) tab.hot = -1;
                changed(hwnd);
                return 1;
            }
            case TCM.DELETEALLITEMS: tab.items = []; tab.selected = tab.hot = tab.focusItem = -1; changed(hwnd); return 1;
            case TCM.GETCURSEL: return tab.selected;
            case TCM.SETCURSEL: {
                const index = wparam | 0, previous = tab.selected;
                if (index < -1 || index >= tab.items.length) return -1;
                tab.selected = tab.focusItem = index;
                changed(hwnd);
                return previous;
            }
            case TCM.GETCURFOCUS: return tab.focusItem >= 0 ? tab.focusItem : tab.selected;
            case TCM.SETCURFOCUS: userSelect(hwnd, wparam | 0); return 0;
            case TCM.GETITEMRECT: {
                const rect = layout(hwnd).rects[wparam | 0];
                if (!rect) return 0;
                writeRect(lparam >>> 0, rect);
                return 1;
            }
            case TCM.HITTEST: {
                const at = lparam >>> 0, x = view().getInt32(at, true), y = view().getInt32(at + 4, true);
                const index = itemAt(hwnd, x, y);
                view().setUint32(at + 8, index >= 0 ? 6 : 1, true); // TCHT_ONITEM : TCHT_NOWHERE
                return index;
            }
            case TCM.ADJUSTRECT: {
                const at = lparam >>> 0, { height } = layout(hwnd);
                const [l, t, r, b] = [0, 4, 8, 12].map(o => view().getInt32(at + o, true));
                writeRect(at, wparam ? [l - 4, t - (height + 4), r + 4, b + 4] : [l + 4, t + height + 4, r - 4, b - 4]);
                return 0;
            }
            case TCM.SETITEMSIZE: {
                const previous = layout(hwnd), oldWidth = tab.itemSize[0] || (previous.rects[0] ? previous.rects[0][2] - previous.rects[0][0] : 0);
                tab.itemSize = [lparam & 0xffff, lparam >>> 16];
                changed(hwnd);
                return ((oldWidth & 0xffff) | ((previous.height & 0xffff) << 16)) | 0;
            }
            case TCM.SETPADDING: tab.padding = [lparam & 0xffff, lparam >>> 16]; changed(hwnd); return 0;
            case TCM.GETROWCOUNT: return tab.items.length ? 1 : 0;
            case TCM.SETIMAGELIST: { const previous = tab.imageList; tab.imageList = lparam >>> 0; changed(hwnd); return previous; }
            case TCM.GETIMAGELIST: return tab.imageList;
            case TCM.GETTOOLTIPS: return 0;
            case TCM.SETTOOLTIPS: if (wparam) throw failTab("tooltips (TCM_SETTOOLTIPS) are not implemented"); return 0;
            case TCM.SETMINTABWIDTH: case TCM.SETITEMEXTRA: case TCM.SETEXTENDEDSTYLE:
                throw failTab("TCM message 0x" + message.toString(16) + " is not implemented");
            case TCM.GETEXTENDEDSTYLE: return 0;
            case CCM_SETUNICODEFORMAT: return 1;
            case CCM_GETUNICODEFORMAT: return 1;
            case CCM_SETVERSION: return 6;
            case CCM_GETVERSION: return 6;
        }
        if (message >= 0x1300 && message < 0x1340) throw failTab("TCM message 0x" + message.toString(16) + " is not implemented");
        return defWindowProc(hwnd, message, wparam, lparam);
    }

    // Class fields (Wine's, TO RECORD): CS_GLOBALCLASS | CS_DBLCLKS | CS_HREDRAW | CS_VREDRAW, one pointer of
    // window extra bytes, the arrow cursor.
    return { name: "SysTabControl32", style: 0x4000 | 0x0008 | 0x0002 | 0x0001, extraBytes: 4, cursor, procedure };
}
