// Win32Web: comctl32's header control, the SysHeader32 system class (a list view's column headers, and
// standalone headers).
//
// Documented behaviour (Microsoft's header control reference) with Wine's header.c for what it leaves open;
// not yet recorded against a Windows oracle (TO RECORD):
//   - Items: HDITEMW { mask, cxy, pszText, hbm, cchTextMax, fmt, lParam, iImage, iOrder, type, pvFilter, state }
//     with HDI_WIDTH, HDI_TEXT, HDI_FORMAT, HDI_LPARAM and HDI_ORDER; items lie left to right in display order.
//   - Height (HDM_LAYOUT): the font's height plus 6, at least the Header theme's HP_HEADERITEM true height;
//     0 with HDS_HIDDEN. HDM_LAYOUT places the header at the rectangle's top and moves the rectangle's top
//     down by that height.
//   - Paint (themed): each item as HP_HEADERITEM (normal, hot, pressed; the sorted states with HDF_SORTUP /
//     HDF_SORTDOWN), its text 6 pixels (3 x SM_CXEDGE) in from either side, centred vertically, aligned by
//     HDF_LEFT / HDF_CENTER / HDF_RIGHT, ellipsized, in COLOR_WINDOWTEXT; a sort arrow (HP_HEADERSORTARROW) at
//     the item's top centre; the space after the last item as a normal HP_HEADERITEM.
//   - The user: the item under the pointer is hot. With HDS_BUTTONS a press and release on the same item
//     sends HDN_ITEMCLICKW. A press within 4 pixels of an item's right edge (the divider) drags its width:
//     HDN_BEGINTRACKW (non-zero refuses), then HDN_ITEMCHANGINGW / HDN_ITEMCHANGEDW for each width (live; the
//     header always drags in full), HDN_ENDTRACKW. A double click on a divider sends HDN_DIVIDERDBLCLICKW.
//     Over a divider the cursor is IDC_SIZEWE (Windows uses comctl32's own divider cursor, not recorded).
// Not implemented, so diagnosed: images and bitmaps (HDF_IMAGE, HDF_BITMAP), owner draw, filters, drop-down
// buttons, check boxes, and reordering by drag (HDS_DRAGDROP).

const WM_SIZE = 0x0005, WM_ENABLE = 0x000a, WM_PAINT = 0x000f, WM_ERASEBKGND = 0x0014, WM_SETCURSOR = 0x0020,
    WM_SETFONT = 0x0030, WM_GETFONT = 0x0031, WM_NOTIFY = 0x004e, WM_NCDESTROY = 0x0082, WM_MOUSEMOVE = 0x0200,
    WM_LBUTTONDOWN = 0x0201, WM_LBUTTONUP = 0x0202, WM_LBUTTONDBLCLK = 0x0203, WM_CAPTURECHANGED = 0x0215,
    WM_MOUSELEAVE = 0x02a3, WM_PRINTCLIENT = 0x0318;
const HDM = { GETITEMCOUNT: 0x1200, DELETEITEM: 0x1202, LAYOUT: 0x1205, HITTEST: 0x1206, GETITEMRECT: 0x1207,
    SETIMAGELIST: 0x1208, GETIMAGELIST: 0x1209, INSERTITEMW: 0x120a, GETITEMW: 0x120b, SETITEMW: 0x120c,
    ORDERTOINDEX: 0x120f, GETORDERARRAY: 0x1211, SETORDERARRAY: 0x1212, SETHOTDIVIDER: 0x1213, GETBITMAPMARGIN: 0x1215,
    SETBITMAPMARGIN: 0x1214, SETFILTERCHANGETIMEOUT: 0x1216 };
const CCM_SETUNICODEFORMAT = 0x2005, CCM_GETUNICODEFORMAT = 0x2006, CCM_SETVERSION = 0x2007, CCM_GETVERSION = 0x2008;
const HDI_WIDTH = 0x1, HDI_TEXT = 0x2, HDI_FORMAT = 0x4, HDI_LPARAM = 0x8, HDI_BITMAP = 0x10, HDI_IMAGE = 0x20, HDI_ORDER = 0x80,
    HDI_FILTER = 0x100, HDI_STATE = 0x200;
const HDF_JUSTIFYMASK = 0x3, HDF_RIGHT = 0x1, HDF_CENTER = 0x2, HDF_SORTDOWN = 0x200, HDF_SORTUP = 0x400, HDF_IMAGE = 0x800,
    HDF_BITMAP = 0x2000, HDF_OWNERDRAW = 0x8000, HDF_CHECKBOX = 0x40, HDF_SPLITBUTTON = 0x1000000;
const HDS_BUTTONS = 0x2, HDS_HIDDEN = 0x8, HDS_DRAGDROP = 0x40, HDS_FILTERBAR = 0x100, HDS_CHECKBOXES = 0x400;
const HDN_ITEMCHANGINGW = -320, HDN_ITEMCHANGEDW = -321, HDN_ITEMCLICKW = -322, HDN_DIVIDERDBLCLICKW = -325,
    HDN_BEGINTRACKW = -326, HDN_ENDTRACKW = -327, HDN_TRACKW = -328;
const HP_HEADERITEM = 1, HP_HEADERSORTARROW = 4, HSAS_SORTEDUP = 1, HSAS_SORTEDDOWN = 2;
const EDGE_RAISED = 0x5, EDGE_ETCHED = 0x6, BDR_RAISEDOUTER = 0x1, BF_LEFT = 0x1, BF_TOP = 0x2, BF_RIGHT = 0x4, BF_BOTTOM = 0x8,
    BF_RECT = 0xf, BF_MIDDLE = 0x800, BF_SOFT = 0x1000, BF_FLAT = 0x4000;
const HIS_NORMAL = 1, HIS_HOT = 2, HIS_PRESSED = 3, HIS_SORTEDNORMAL = 4;
const HHT = { NOWHERE: 0x1, ONHEADER: 0x2, ONDIVIDER: 0x4, ONDIVOPEN: 0x8, TORIGHT: 0x400 };
const DT_CENTER = 0x1, DT_RIGHT = 0x2, DT_VCENTER = 0x4, DT_SINGLELINE = 0x20, DT_NOPREFIX = 0x800, DT_END_ELLIPSIS = 0x8000;
const COLOR_WINDOWTEXT = 8, COLOR_BTNFACE = 15, COLOR_GRAYTEXT = 17, COLOR_BTNTEXT = 18, TRANSPARENT = 1, textMargin = 6, dividerZone = 4;

export function createHeaderClass(context) {
    const { windows, call, send, withFrame, view, writeString, writeRect, fail, defWindowProc, paintWindow,
        parentOf, idOf, style, clientSize, cursor, sizeCursor } = context;
    const headers = new Map();
    const failHeader = problem => fail("SysHeader32", problem);
    const headerOf = hwnd => {
        let header = headers.get(hwnd >>> 0);
        if (!header) headers.set(hwnd >>> 0, header = { items: [], order: [], font: 0, imageList: 0, hot: -1, pressed: -1, track: null });
        return header;
    };
    const invalidate = hwnd => { if (windows.isWindowVisible(hwnd)) windows.invalidateShownWindow(hwnd); };

    function readText(at) {
        let text = "";
        for (; ; at += 2) { const unit = view().getUint16(at, true); if (!unit) break; text += String.fromCharCode(unit); }
        return text;
    }
    // HDITEMW: mask, cxy, pszText, hbm, cchTextMax, fmt, lParam, iImage, iOrder, type, pvFilter, state.
    function readItem(at, item) {
        const data = view(), mask = data.getUint32(at, true);
        if (mask & (HDI_BITMAP | HDI_IMAGE | HDI_FILTER)) throw failHeader("item images, bitmaps and filters are not implemented");
        if (mask & HDI_WIDTH) item.width = data.getInt32(at + 4, true);
        if (mask & HDI_TEXT) {
            const text = data.getUint32(at + 8, true);
            if (text === 0xffffffff) throw failHeader("text callbacks (LPSTR_TEXTCALLBACK) are not implemented");
            item.text = text ? readText(text) : "";
        }
        if (mask & HDI_FORMAT) {
            item.format = data.getInt32(at + 20, true);
            if (item.format & (HDF_IMAGE | HDF_BITMAP | HDF_OWNERDRAW | HDF_CHECKBOX | HDF_SPLITBUTTON))
                throw failHeader("images, bitmaps, owner draw, check boxes and drop-down buttons (fmt 0x" + item.format.toString(16) + ") are not implemented");
        }
        if (mask & HDI_LPARAM) item.param = data.getInt32(at + 24, true);
        if (mask & HDI_STATE) item.state = data.getUint32(at + 44, true);
        return { item, order: mask & HDI_ORDER ? data.getInt32(at + 32, true) : undefined };
    }
    function writeItem(hwnd, at, index) {
        const header = headerOf(hwnd), item = header.items[index], data = view(), mask = data.getUint32(at, true);
        if (mask & HDI_WIDTH) data.setInt32(at + 4, item.width, true);
        if (mask & HDI_TEXT) {
            const buffer = data.getUint32(at + 8, true), capacity = data.getInt32(at + 16, true);
            if (buffer && capacity > 0) writeString(buffer, item.text.slice(0, capacity - 1));
        }
        if (mask & HDI_FORMAT) data.setInt32(at + 20, item.format, true);
        if (mask & HDI_LPARAM) data.setInt32(at + 24, item.param, true);
        if (mask & HDI_ORDER) data.setInt32(at + 32, header.order.indexOf(index), true);
        if (mask & HDI_STATE) data.setUint32(at + 44, item.state, true);
    }

    // NMHEADERW: NMHDR, iItem, iButton, pitem (an HDITEMW with HDI_WIDTH when given).
    function notify(hwnd, code, index, width) {
        const parent = parentOf(hwnd);
        if (!parent) return 0;
        return withFrame(frame => {
            for (let i = 0; i < 96; i += 4) view().setInt32(frame + i, 0, true);
            [hwnd, idOf(hwnd), code, index, 0].forEach((v, i) => view().setInt32(frame + 4 * i, v, true));
            if (width !== undefined) {
                view().setUint32(frame + 20, frame + 32, true);
                view().setUint32(frame + 32, HDI_WIDTH, true);
                view().setInt32(frame + 36, width, true);
            }
            return send(parent, WM_NOTIFY, idOf(hwnd), frame);
        });
    }

    // Each item's [left, right] in display order, by item index.
    function spans(hwnd) {
        const header = headerOf(hwnd), result = new Array(header.items.length);
        let x = 0;
        for (const index of header.order) { result[index] = [x, x + Math.max(0, header.items[index].width)]; x = result[index][1]; }
        return result;
    }
    function height(hwnd) {
        const header = headerOf(hwnd);
        if (style(hwnd) & HDS_HIDDEN) return 0;
        return withFrame(frame => {
            let textHeight = 16;
            if (header.font) {
                const dc = call("gdi32!CreateCompatibleDC", 0);
                try { call("gdi32!SelectObject", dc, header.font); call("gdi32!GetTextMetricsW", dc, frame); textHeight = view().getInt32(frame, true); }
                finally { call("gdi32!DeleteDC", dc); }
            }
            let themed = 0;
            const theme = call("uxtheme!OpenThemeData", hwnd, writeString(frame + 64, "Header"));
            if (theme) {
                try { if (call("uxtheme!GetThemePartSize", theme, 0, HP_HEADERITEM, HIS_NORMAL, 0, 1, frame + 32) === 0) themed = view().getInt32(frame + 36, true); }
                finally { call("uxtheme!CloseThemeData", theme); }
            }
            return Math.max(textHeight + 6, themed);
        });
    }
    function hitTest(hwnd, x, y) {
        const header = headerOf(hwnd), [width, h] = clientSize(hwnd), all = spans(hwnd);
        if (y < 0 || y >= h || x < 0) return { index: -1, flags: HHT.NOWHERE };
        // Dividers first, the last item's right edge included, from the right so that a zero-width item's
        // divider is the one dragged.
        for (let k = header.order.length - 1; k >= 0; k--) {
            const index = header.order[k], right = all[index][1];
            if (Math.abs(x - right) <= dividerZone && (x >= right - dividerZone)) return { index, flags: HHT.ONDIVIDER };
        }
        const index = all.findIndex(span => span && x >= span[0] && x < span[1]);
        if (index >= 0) return { index, flags: HHT.ONHEADER };
        return { index: -1, flags: x >= width ? HHT.TORIGHT : HHT.NOWHERE };
    }

    // Visual styles off: comctl32 v5's header, the documented classic look with Wine's geometry (header.c
    // HEADER_DrawItem, HEADER_Refresh; TO RECORD against a Windows oracle):
    //   - HDS_BUTTONS: each item a raised button, DrawEdge(EDGE_RAISED, BF_RECT | BF_SOFT | BF_MIDDLE);
    //     pressed, a flat one, DrawEdge(BDR_RAISEDOUTER, BF_RECT | BF_FLAT | BF_MIDDLE), its text one pixel
    //     down and right. The space after the last item is the same raised edge without its right side.
    //   - Without HDS_BUTTONS: COLOR_BTNFACE with an etched edge, DrawEdge(EDGE_ETCHED, BF_BOTTOM | BF_RIGHT);
    //     the space after the last item has the etched bottom only.
    //   - Text as the themed path places it, in COLOR_BTNTEXT (COLOR_GRAYTEXT disabled). No hot look.
    // Not implemented, so diagnosed: the classic sort arrows (HDF_SORTUP / HDF_SORTDOWN).
    function paintClassic(hwnd, hdc, frame) {
        const header = headerOf(hwnd), [width, h] = clientSize(hwnd), all = spans(hwnd);
        const enabled = windows.isWindowEnabled(hwnd), buttons = (style(hwnd) & HDS_BUTTONS) !== 0;
        const saved = call("gdi32!SaveDC", hdc);
        try {
            if (header.font) call("gdi32!SelectObject", hdc, header.font);
            call("gdi32!SetBkMode", hdc, TRANSPARENT);
            call("gdi32!SetTextColor", hdc, call("user32!GetSysColor", enabled ? COLOR_BTNTEXT : COLOR_GRAYTEXT));
            const face = call("user32!GetSysColorBrush", COLOR_BTNFACE);
            let end = 0;
            for (const index of header.order) {
                const item = header.items[index], [left, right] = all[index];
                end = right;
                if (right <= left) continue;
                if (item.format & (HDF_SORTUP | HDF_SORTDOWN)) throw failHeader("the classic (visual styles off) sort arrows are not implemented");
                const pressed = buttons && index === header.pressed;
                if (!buttons) {
                    call("user32!FillRect", hdc, writeRect(frame, [left, 0, right, h]), face);
                    call("user32!DrawEdge", hdc, writeRect(frame, [left, 0, right, h]), EDGE_ETCHED, BF_BOTTOM | BF_RIGHT);
                } else if (pressed) call("user32!DrawEdge", hdc, writeRect(frame, [left, 0, right, h]), BDR_RAISEDOUTER, BF_RECT | BF_FLAT | BF_MIDDLE);
                else call("user32!DrawEdge", hdc, writeRect(frame, [left, 0, right, h]), EDGE_RAISED, BF_RECT | BF_SOFT | BF_MIDDLE);
                if (item.text) {
                    const shift = pressed ? 1 : 0;
                    const align = (item.format & HDF_JUSTIFYMASK) === HDF_RIGHT ? DT_RIGHT : (item.format & HDF_JUSTIFYMASK) === HDF_CENTER ? DT_CENTER : 0;
                    call("user32!DrawTextW", hdc, writeString(frame + 200, item.text), item.text.length,
                        writeRect(frame + 32, [left + textMargin + shift, shift, right - textMargin + shift, h + shift]), align | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS);
                }
            }
            if (end < width) {
                const rest = [end, 0, width, h];
                if (buttons) call("user32!DrawEdge", hdc, writeRect(frame, rest), EDGE_RAISED, BF_LEFT | BF_TOP | BF_BOTTOM | BF_SOFT | BF_MIDDLE);
                else {
                    call("user32!FillRect", hdc, writeRect(frame, rest), face);
                    call("user32!DrawEdge", hdc, writeRect(frame, rest), EDGE_ETCHED, BF_BOTTOM);
                }
            }
        } finally {
            call("gdi32!RestoreDC", hdc, saved);
        }
    }

    function paint(hwnd, hdc) {
        const header = headerOf(hwnd), [width, h] = clientSize(hwnd), all = spans(hwnd);
        const enabled = windows.isWindowEnabled(hwnd);
        withFrame(frame => {
            const theme = call("uxtheme!OpenThemeData", hwnd, writeString(frame + 160, "Header"));
            if (!theme) { paintClassic(hwnd, hdc, frame); return; }
            const saved = call("gdi32!SaveDC", hdc);
            try {
                if (header.font) call("gdi32!SelectObject", hdc, header.font);
                call("gdi32!SetBkMode", hdc, TRANSPARENT);
                call("gdi32!SetTextColor", hdc, call("user32!GetSysColor", enabled ? COLOR_WINDOWTEXT : COLOR_GRAYTEXT));
                let end = 0;
                for (const index of header.order) {
                    const item = header.items[index], [left, right] = all[index];
                    end = right;
                    if (right <= left) continue;
                    const sorted = (item.format & (HDF_SORTUP | HDF_SORTDOWN)) !== 0;
                    const stateId = index === header.pressed ? HIS_PRESSED : index === header.hot ? HIS_HOT : HIS_NORMAL;
                    call("uxtheme!DrawThemeBackground", theme, hdc, HP_HEADERITEM, sorted ? stateId + HIS_SORTEDNORMAL - 1 : stateId,
                        writeRect(frame, [left, 0, right, h]), 0);
                    if (sorted) {
                        call("uxtheme!GetThemePartSize", theme, hdc, HP_HEADERSORTARROW, HSAS_SORTEDUP, 0, 1, frame + 96);
                        const [aw, ah] = [view().getInt32(frame + 96, true), view().getInt32(frame + 100, true)];
                        const ax = left + Math.trunc((right - left - aw) / 2);
                        call("uxtheme!DrawThemeBackground", theme, hdc, HP_HEADERSORTARROW, item.format & HDF_SORTUP ? HSAS_SORTEDUP : HSAS_SORTEDDOWN,
                            writeRect(frame, [ax, 0, ax + aw, ah]), 0);
                    }
                    if (item.text) {
                        const align = (item.format & HDF_JUSTIFYMASK) === HDF_RIGHT ? DT_RIGHT : (item.format & HDF_JUSTIFYMASK) === HDF_CENTER ? DT_CENTER : 0;
                        call("user32!DrawTextW", hdc, writeString(frame + 200, item.text), item.text.length,
                            writeRect(frame + 32, [left + textMargin, 0, right - textMargin, h]), align | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS);
                    }
                }
                if (end < width) call("uxtheme!DrawThemeBackground", theme, hdc, HP_HEADERITEM, HIS_NORMAL, writeRect(frame, [end, 0, width, h]), 0);
            } finally {
                call("gdi32!RestoreDC", hdc, saved);
                call("uxtheme!CloseThemeData", theme);
            }
        });
    }

    function setWidth(hwnd, index, width) {
        const header = headerOf(hwnd), item = header.items[index];
        width = Math.max(0, width);
        if (item.width === width) return;
        if (notify(hwnd, HDN_ITEMCHANGINGW, index, width)) return;
        item.width = width;
        invalidate(hwnd);
        notify(hwnd, HDN_ITEMCHANGEDW, index, width);
    }

    function procedure(hwnd, message, wparam, lparam) {
        hwnd >>>= 0;
        const header = headerOf(hwnd);
        switch (message) {
            case WM_ERASEBKGND: return 1;
            case WM_PAINT: return paintWindow(hwnd, hdc => paint(hwnd, hdc));
            case WM_PRINTCLIENT: paint(hwnd, wparam); return 0;
            case WM_SIZE: case WM_ENABLE: invalidate(hwnd); break;
            case WM_SETFONT: header.font = wparam >>> 0; if (lparam) invalidate(hwnd); return 0;
            case WM_GETFONT: return header.font;
            case WM_NCDESTROY: headers.delete(hwnd); break;
            case WM_SETCURSOR: {
                const point = withFrame(frame => { call("user32!GetCursorPos", frame); call("user32!ScreenToClient", hwnd, frame); return [view().getInt32(frame, true), view().getInt32(frame + 4, true)]; });
                if (header.track || hitTest(hwnd, point[0], point[1]).flags & HHT.ONDIVIDER) { call("user32!SetCursor", sizeCursor); return 1; }
                break;
            }
            case WM_MOUSEMOVE: {
                const x = lparam << 16 >> 16, y = lparam >> 16;
                if (header.track) {
                    const { index, start, width } = header.track;
                    notify(hwnd, HDN_TRACKW, index, Math.max(0, width + x - start));
                    setWidth(hwnd, index, width + x - start);
                    return 0;
                }
                const { index, flags } = hitTest(hwnd, x, y);
                const hot = flags & HHT.ONHEADER ? index : -1;
                if (hot !== header.hot) {
                    header.hot = hot;
                    invalidate(hwnd);
                    withFrame(frame => { [16, 0x2, hwnd, 0].forEach((v, i) => view().setInt32(frame + 4 * i, v, true)); call("user32!TrackMouseEvent", frame); });
                }
                return 0;
            }
            case WM_MOUSELEAVE: if (header.hot !== -1) { header.hot = -1; invalidate(hwnd); } return 0;
            case WM_LBUTTONDOWN: case WM_LBUTTONDBLCLK: {
                const x = lparam << 16 >> 16, { index, flags } = hitTest(hwnd, x, lparam >> 16);
                if (flags & HHT.ONDIVIDER) {
                    if (message === WM_LBUTTONDBLCLK) { notify(hwnd, HDN_DIVIDERDBLCLICKW, index); return 0; }
                    if (notify(hwnd, HDN_BEGINTRACKW, index, header.items[index].width)) return 0;
                    header.track = { index, start: x, width: header.items[index].width };
                    call("user32!SetCapture", hwnd);
                    return 0;
                }
                if ((flags & HHT.ONHEADER) && (style(hwnd) & HDS_BUTTONS)) {
                    header.pressed = index;
                    call("user32!SetCapture", hwnd);
                    invalidate(hwnd);
                }
                return 0;
            }
            case WM_LBUTTONUP: {
                const x = lparam << 16 >> 16;
                if (header.track) {
                    const { index } = header.track;
                    header.track = null;
                    call("user32!ReleaseCapture");
                    notify(hwnd, HDN_ENDTRACKW, index, header.items[index].width);
                    return 0;
                }
                if (header.pressed >= 0) {
                    const pressed = header.pressed, { index, flags } = hitTest(hwnd, x, lparam >> 16);
                    header.pressed = -1;
                    call("user32!ReleaseCapture");
                    invalidate(hwnd);
                    if ((flags & HHT.ONHEADER) && index === pressed) notify(hwnd, HDN_ITEMCLICKW, index);
                }
                return 0;
            }
            case WM_CAPTURECHANGED:
                if (header.track || header.pressed >= 0) { header.track = null; header.pressed = -1; invalidate(hwnd); }
                return 0;

            case HDM.GETITEMCOUNT: return header.items.length;
            case HDM.INSERTITEMW: {
                const index = Math.min(Math.max(wparam | 0, 0), header.items.length);
                const { item, order } = readItem(lparam >>> 0, { width: 0, text: "", format: 0, param: 0, state: 0 });
                header.items.splice(index, 0, item);
                header.order = header.order.map(i => i >= index ? i + 1 : i);
                header.order.splice(order === undefined ? header.order.length : Math.min(Math.max(order, 0), header.order.length), 0, index);
                invalidate(hwnd);
                return index;
            }
            case HDM.DELETEITEM: {
                const index = wparam | 0;
                if (index < 0 || index >= header.items.length) return 0;
                header.items.splice(index, 1);
                header.order = header.order.filter(i => i !== index).map(i => i > index ? i - 1 : i);
                if (header.hot >= header.items.length) header.hot = -1;
                invalidate(hwnd);
                return 1;
            }
            case HDM.GETITEMW: { const index = wparam | 0; if (!header.items[index]) return 0; writeItem(hwnd, lparam >>> 0, index); return 1; }
            case HDM.SETITEMW: {
                const index = wparam | 0, item = header.items[index];
                if (!item) return 0;
                const before = item.width;
                const { order } = readItem(lparam >>> 0, item);
                if (order !== undefined) { header.order = header.order.filter(i => i !== index); header.order.splice(Math.min(Math.max(order, 0), header.order.length), 0, index); }
                invalidate(hwnd);
                if (item.width !== before) { const width = item.width; item.width = before; setWidthQuiet(index, width); }
                return 1;
            }
            case HDM.LAYOUT: {
                // HDLAYOUT: prc (RECT*), pwpos (WINDOWPOS*).
                const rect = view().getUint32(lparam >>> 0, true), position = view().getUint32((lparam >>> 0) + 4, true);
                const [l, t, r] = [0, 4, 8].map(o => view().getInt32(rect + o, true)), h = height(hwnd);
                [hwnd, 0, l, t, r - l, h, 0].forEach((v, i) => view().setInt32(position + 4 * i, v, true));
                view().setInt32(rect + 4, t + h, true);
                return 1;
            }
            case HDM.HITTEST: {
                const at = lparam >>> 0, { index, flags } = hitTest(hwnd, view().getInt32(at, true), view().getInt32(at + 4, true));
                view().setUint32(at + 8, flags, true);
                view().setInt32(at + 12, index, true);
                return index;
            }
            case HDM.GETITEMRECT: {
                const span = spans(hwnd)[wparam | 0];
                if (!span) return 0;
                writeRect(lparam >>> 0, [span[0], 0, span[1], clientSize(hwnd)[1]]);
                return 1;
            }
            case HDM.SETIMAGELIST: { const previous = header.imageList; header.imageList = lparam >>> 0; return previous; }
            case HDM.GETIMAGELIST: return header.imageList;
            case HDM.ORDERTOINDEX: return header.order[wparam | 0] ?? (wparam | 0);
            case HDM.GETORDERARRAY: {
                if ((wparam | 0) < header.items.length) return 0;
                header.order.forEach((index, i) => view().setInt32((lparam >>> 0) + 4 * i, index, true));
                return 1;
            }
            case HDM.SETORDERARRAY: {
                if ((wparam | 0) !== header.items.length) return 0;
                header.order = Array.from({ length: wparam | 0 }, (_, i) => view().getInt32((lparam >>> 0) + 4 * i, true));
                invalidate(hwnd);
                return 1;
            }
            case HDM.SETHOTDIVIDER: return -1;
            case HDM.GETBITMAPMARGIN: return textMargin;
            case CCM_SETUNICODEFORMAT: case CCM_GETUNICODEFORMAT: return 1;
            case CCM_SETVERSION: case CCM_GETVERSION: return 6;
        }
        if (message >= 0x1200 && message < 0x1220) throw failHeader("HDM message 0x" + message.toString(16) + " is not implemented");
        return defWindowProc(hwnd, message, wparam, lparam);

        // HDM_SETITEM's width change notifies as a drag does (HDN_ITEMCHANGING / HDN_ITEMCHANGED).
        function setWidthQuiet(index, width) { setWidth(hwnd, index, width); }
    }

    function checkStyle(hwnd) {
        if (style(hwnd) & (HDS_DRAGDROP | HDS_FILTERBAR | HDS_CHECKBOXES)) throw failHeader("HDS_DRAGDROP, HDS_FILTERBAR and HDS_CHECKBOXES are not implemented");
    }

    // Class fields (Wine's, TO RECORD): CS_GLOBALCLASS | CS_DBLCLKS, one pointer of window extra bytes, the arrow cursor.
    return { name: "SysHeader32", style: 0x4000 | 0x0008, extraBytes: 4, cursor,
        procedure: (hwnd, message, wparam, lparam) => { if (message === 0x0001) checkStyle(hwnd); return procedure(hwnd, message, wparam, lparam); } };
}
