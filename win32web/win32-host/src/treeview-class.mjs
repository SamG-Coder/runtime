// Win32Web: comctl32's tree view, the SysTreeView32 system class (WinForms' TreeView).
//
// Documented behaviour (Microsoft's tree-view reference) with Wine's treeview.c for what the reference leaves
// open; nothing here is yet recorded against a Windows oracle (TO RECORD):
//   - Items: TVINSERTSTRUCTW / TVITEMEXW with TVIF_TEXT, TVIF_IMAGE, TVIF_SELECTEDIMAGE, TVIF_PARAM, TVIF_STATE,
//     TVIF_CHILDREN and TVIF_INTEGRAL; handles are opaque. Inserting after TVI_FIRST, TVI_LAST or a sibling.
//   - Rows: the expanded items in order. The item height is the font's height plus its external leading plus
//     2, at least 16, rounded down to even (TVS_NONEVENHEIGHT keeps it odd); the indent is 19 (at least 19).
//     An item's lines column starts at indent x level (one level less without TVS_LINESATROOT, which with
//     lines or buttons counts the roots as level 1); its text starts one indent further, is the text's width
//     plus 4 wide and is drawn 2 pixels in, centred vertically.
//   - Lines (TVS_HASLINES): dotted, every other pixel, in COLOR_GRAYTEXT (TVM_SETLINECOLOR): from the column's
//     centre to the text, up to the row's top when there is a previous sibling or a parent, down to the
//     bottom when there is a next sibling, and each ancestor's column through the row when that ancestor has
//     a next sibling. The row's centre line is (centre + 2) rounded down to even, so it lands on a dot.
//   - Buttons (TVS_HASBUTTONS): the TreeView theme's TVP_GLYPH (closed, opened) at its drawn size, centred
//     on the column's centre, for items with children.
//   - Selection: the caret item's text on COLOR_HIGHLIGHT in COLOR_HIGHLIGHTTEXT while focused, on
//     COLOR_BTNFACE in COLOR_BTNTEXT unfocused with TVS_SHOWSELALWAYS; otherwise the text and background
//     colours (TVM_SETTEXTCOLOR / TVM_SETBKCOLOR, COLOR_WINDOWTEXT / COLOR_WINDOW by default). NM_CUSTOMDRAW
//     (CDDS_PREPAINT, CDDS_ITEMPREPAINT with those colours, the post-paint stages when asked) lets the parent
//     change each item's colours and font, or draw it.
//   - Expanding: user expansion (the button, a double click, the keyboard) always sends TVN_ITEMEXPANDINGW
//     (non-zero cancels) and TVN_ITEMEXPANDEDW; TVM_EXPAND sends them only until the item has been expanded
//     once (TVIS_EXPANDEDONCE). Collapsing over the caret moves the selection to the collapsed item.
//   - Selecting: TVN_SELCHANGINGW (non-zero cancels) and TVN_SELCHANGEDW, with TVC_BYMOUSE, TVC_BYKEYBOARD or
//     TVC_UNKNOWN; the new caret is made visible (ancestors expanded, scrolled into view). Deleting the caret
//     selects its next sibling, else its parent, else its previous sibling. TVN_DELETEITEMW reports each
//     deleted item, children first.
//   - Mouse: a press on a button toggles it; elsewhere NM_CLICK (non-zero stops), then a press on an item's
//     text or icon (anywhere on the row with TVS_FULLROWSELECT) selects it. A double click sends NM_DBLCLK
//     (non-zero stops) and toggles the item. A right press sends NM_RCLICK and, unanswered, WM_CONTEXTMENU.
//     The wheel scrolls SPI_GETWHEELSCROLLLINES (3) rows a notch.
//   - Keys: Up/Down, Home/End, Page Up/Down; Left collapses or goes to the parent; Right expands or goes to
//     the first child; numeric-pad + and - expand and collapse, * expands the whole branch; Backspace goes
//     to the parent; a character selects the next item starting with it.
//   - Scroll bars: the window's own, shown while the rows (or, without TVS_NOHSCROLL, the widest row)
//     overflow the client area; a page is the whole rows that fit.
// Not implemented, so diagnosed: images (image lists), check boxes and state images, TVS_TRACKSELECT,
// TVS_SINGLEEXPAND, TVS_RTLREADING, label editing, text and child-count callbacks, TVIS_BOLD, sorting,
// insert marks and drag and drop. Without TVS_NOTOOLTIPS Windows shows a truncated item's text in a
// tooltip; that tooltip is not implemented.

const WM_CREATE = 0x0001, WM_SIZE = 0x0005, WM_SETFOCUS = 0x0007, WM_KILLFOCUS = 0x0008, WM_ENABLE = 0x000a,
    WM_PAINT = 0x000f, WM_ERASEBKGND = 0x0014, WM_SETFONT = 0x0030, WM_GETFONT = 0x0031, WM_NOTIFY = 0x004e,
    WM_NOTIFYFORMAT = 0x0055, WM_CONTEXTMENU = 0x007b, WM_STYLECHANGED = 0x007d, WM_NCDESTROY = 0x0082,
    WM_GETDLGCODE = 0x0087, WM_KEYDOWN = 0x0100, WM_CHAR = 0x0102, WM_HSCROLL = 0x0114, WM_VSCROLL = 0x0115,
    WM_QUERYUISTATE = 0x0129, WM_LBUTTONDOWN = 0x0201, WM_LBUTTONDBLCLK = 0x0203, WM_RBUTTONDOWN = 0x0204,
    WM_MOUSEWHEEL = 0x020a, WM_PRINTCLIENT = 0x0318;
const TVM = { INSERTITEMW: 0x1132, DELETEITEM: 0x1101, EXPAND: 0x1102, GETITEMRECT: 0x1104, GETCOUNT: 0x1105,
    GETINDENT: 0x1106, SETINDENT: 0x1107, GETIMAGELIST: 0x1108, SETIMAGELIST: 0x1109, GETNEXTITEM: 0x110a,
    SELECTITEM: 0x110b, GETEDITCONTROL: 0x110f, GETVISIBLECOUNT: 0x1110, HITTEST: 0x1111, ENSUREVISIBLE: 0x1114,
    SETTOOLTIPS: 0x1118, GETTOOLTIPS: 0x1119, SETITEMHEIGHT: 0x111b, GETITEMHEIGHT: 0x111c, SETBKCOLOR: 0x111d,
    SETTEXTCOLOR: 0x111e, GETBKCOLOR: 0x111f, GETTEXTCOLOR: 0x1120, SETSCROLLTIME: 0x1121, GETSCROLLTIME: 0x1122,
    GETITEMSTATE: 0x1127, SETLINECOLOR: 0x1128, GETLINECOLOR: 0x1129, SETEXTENDEDSTYLE: 0x112c,
    GETEXTENDEDSTYLE: 0x112d, GETITEMW: 0x113e, SETITEMW: 0x113f, GETISEARCHSTRINGW: 0x1140 };
const CCM_SETUNICODEFORMAT = 0x2005, CCM_GETUNICODEFORMAT = 0x2006, CCM_SETVERSION = 0x2007, CCM_GETVERSION = 0x2008;
const TVI_ROOT = 0xffff0000, TVI_FIRST = 0xffff0001, TVI_LAST = 0xffff0002, TVI_SORT = 0xffff0003;
const TVIF_TEXT = 0x1, TVIF_IMAGE = 0x2, TVIF_PARAM = 0x4, TVIF_STATE = 0x8, TVIF_HANDLE = 0x10, TVIF_SELECTEDIMAGE = 0x20,
    TVIF_CHILDREN = 0x40, TVIF_INTEGRAL = 0x80;
const TVIS_SELECTED = 0x2, TVIS_DROPHILITED = 0x8, TVIS_BOLD = 0x10, TVIS_EXPANDED = 0x20, TVIS_EXPANDEDONCE = 0x40,
    TVIS_STATEIMAGEMASK = 0xf000;
const TVS_HASBUTTONS = 0x1, TVS_HASLINES = 0x2, TVS_LINESATROOT = 0x4, TVS_EDITLABELS = 0x8, TVS_SHOWSELALWAYS = 0x20,
    TVS_RTLREADING = 0x40, TVS_CHECKBOXES = 0x100, TVS_TRACKSELECT = 0x200, TVS_SINGLEEXPAND = 0x400,
    TVS_FULLROWSELECT = 0x1000, TVS_NONEVENHEIGHT = 0x4000, TVS_NOHSCROLL = 0x8000;
const TVE_COLLAPSE = 1, TVE_EXPAND = 2, TVE_TOGGLE = 3, TVE_COLLAPSERESET = 0x8000;
const TVC_UNKNOWN = 0, TVC_BYMOUSE = 1, TVC_BYKEYBOARD = 2;
const TVGN = { ROOT: 0, NEXT: 1, PREVIOUS: 2, PARENT: 3, CHILD: 4, FIRSTVISIBLE: 5, NEXTVISIBLE: 6, PREVIOUSVISIBLE: 7,
    DROPHILITE: 8, CARET: 9, LASTVISIBLE: 10 };
const TVHT = { NOWHERE: 0x1, ONITEMICON: 0x2, ONITEMLABEL: 0x4, ONITEMINDENT: 0x8, ONITEMBUTTON: 0x10, ONITEMRIGHT: 0x20,
    ABOVE: 0x100, BELOW: 0x200, TORIGHT: 0x400, TOLEFT: 0x800 };
const TVN_SELCHANGINGW = -450, TVN_SELCHANGEDW = -451, TVN_ITEMEXPANDINGW = -454, TVN_ITEMEXPANDEDW = -455, TVN_DELETEITEMW = -458;
const NM_CLICK = -2, NM_DBLCLK = -3, NM_RCLICK = -5, NM_SETFOCUS = -7, NM_KILLFOCUS = -8, NM_CUSTOMDRAW = -12;
const CDDS_PREPAINT = 0x1, CDDS_POSTPAINT = 0x2, CDDS_ITEMPREPAINT = 0x10001, CDDS_ITEMPOSTPAINT = 0x10002;
const CDRF_NEWFONT = 0x2, CDRF_SKIPDEFAULT = 0x4, CDRF_NOTIFYPOSTPAINT = 0x10, CDRF_NOTIFYITEMDRAW = 0x20;
const CDIS_SELECTED = 0x1, CDIS_FOCUS = 0x10;
const TVP_GLYPH = 2, GLPS_CLOSED = 1, GLPS_OPENED = 2;
const COLOR_WINDOW = 5, COLOR_WINDOWTEXT = 8, COLOR_HIGHLIGHT = 13, COLOR_HIGHLIGHTTEXT = 14, COLOR_BTNFACE = 15,
    COLOR_GRAYTEXT = 17, COLOR_BTNTEXT = 18, CLR_DEFAULT = 0xff000000;
const VK = { BACK: 0x08, PRIOR: 0x21, NEXT: 0x22, END: 0x23, HOME: 0x24, LEFT: 0x25, UP: 0x26, RIGHT: 0x27, DOWN: 0x28,
    MULTIPLY: 0x6a, ADD: 0x6b, SUBTRACT: 0x6d };
const ETO_OPAQUE = 2, ETO_CLIPPED = 4, TRANSPARENT = 1, minimumIndent = 19;

export function createTreeViewClass(context) {
    const { windows, call, send, withFrame, view, writeString, writeRect, fail, defWindowProc, paintWindow,
        parentOf, idOf, style, clientSize, cursor } = context;
    const trees = new Map();
    let nextHandle = 0x10000;
    const failTree = problem => fail("SysTreeView32", problem);
    const treeOf = hwnd => {
        let tree = trees.get(hwnd >>> 0);
        if (!tree) trees.set(hwnd >>> 0, tree = { root: { handle: TVI_ROOT, parent: null, children: [], state: TVIS_EXPANDED },
            items: new Map(), caret: null, dropHilite: null, font: 0, metrics: null, itemHeight: 0, customHeight: false,
            indent: minimumIndent, firstRow: 0, scrollX: 0, focused: false, bkColor: CLR_DEFAULT, textColor: CLR_DEFAULT,
            lineColor: CLR_DEFAULT, imageLists: [0, 0, 0], extendedStyle: 0, scrollTime: 50, search: "" });
        return tree;
    };
    const invalidate = hwnd => { if (windows.isWindowVisible(hwnd)) windows.invalidateShownWindow(hwnd); };
    const colorOf = (value, fallback) => (value >>> 0) === CLR_DEFAULT ? call("user32!GetSysColor", fallback) : value >>> 0;
    const argbOf = color => (0xff000000 | ((color & 0xff) << 16) | (color & 0xff00) | ((color >>> 16) & 0xff)) >>> 0;

    // ------------------------------------------------------------------ the item tree
    const itemOf = (tree, handle) => (handle >>> 0) === TVI_ROOT ? tree.root : tree.items.get(handle >>> 0) ?? null;
    const levelOf = item => { let level = -1; for (let at = item; at.parent; at = at.parent) level++; return level; };
    const hasChildren = item => item.childCount !== null ? item.childCount > 0 : item.children.length > 0;
    const expanded = item => (item.state & TVIS_EXPANDED) !== 0;
    const siblings = item => item.parent.children;
    const isDescendant = (item, ancestor) => { for (let at = item?.parent; at; at = at.parent) if (at === ancestor) return true; return false; };
    function rows(tree) {
        const result = [];
        const walk = item => { for (const child of item.children) { result.push(child); if (expanded(child)) walk(child); } };
        walk(tree.root);
        return result;
    }
    const shownAncestry = item => { for (let at = item.parent; at && at.parent; at = at.parent) if (!expanded(at)) return false; return true; };

    function readText(at) {
        let text = "";
        for (; ; at += 2) { const unit = view().getUint16(at, true); if (!unit) break; text += String.fromCharCode(unit); }
        return text;
    }
    // TVITEMEXW: mask, hItem, state, stateMask, pszText, cchTextMax, iImage, iSelectedImage, cChildren, lParam, iIntegral.
    function readItem(at, item) {
        const data = view(), mask = data.getUint32(at, true);
        if (mask & TVIF_TEXT) {
            const text = data.getUint32(at + 16, true);
            if (text === 0xffffffff) throw failTree("text callbacks (LPSTR_TEXTCALLBACK, TVN_GETDISPINFO) are not implemented");
            item.text = text ? readText(text) : "";
        }
        if (mask & TVIF_IMAGE) item.image = data.getInt32(at + 24, true);
        if (mask & TVIF_SELECTEDIMAGE) item.selectedImage = data.getInt32(at + 28, true);
        if (mask & TVIF_CHILDREN) {
            const count = data.getInt32(at + 32, true);
            if (count === -1 || count === -2) throw failTree("child-count callbacks (I_CHILDRENCALLBACK) are not implemented");
            item.childCount = count;
        }
        if (mask & TVIF_PARAM) item.param = data.getInt32(at + 36, true);
        if (mask & TVIF_STATE) {
            const stateMask = data.getUint32(at + 12, true), value = data.getUint32(at + 8, true);
            if (stateMask & value & (TVIS_BOLD | TVIS_STATEIMAGEMASK)) throw failTree("bold items and state images are not implemented");
            item.state = (item.state & ~stateMask & ~TVIS_SELECTED) | (value & stateMask & ~TVIS_SELECTED) | (item.state & TVIS_SELECTED);
        }
        if (mask & TVIF_INTEGRAL) { const integral = data.getInt32(at + 40, true); if (integral > 1) throw failTree("items several rows high (iIntegral) are not implemented"); }
        return item;
    }
    function writeItem(at, item) {
        const data = view(), mask = data.getUint32(at, true);
        if (mask & TVIF_TEXT) {
            const buffer = data.getUint32(at + 16, true), capacity = data.getInt32(at + 20, true);
            if (buffer && capacity > 0) writeString(buffer, item.text.slice(0, capacity - 1));
        }
        if (mask & TVIF_IMAGE) data.setInt32(at + 24, item.image, true);
        if (mask & TVIF_SELECTEDIMAGE) data.setInt32(at + 28, item.selectedImage, true);
        if (mask & TVIF_CHILDREN) data.setInt32(at + 32, hasChildren(item) ? 1 : 0, true);
        if (mask & TVIF_PARAM) data.setInt32(at + 36, item.param, true);
        if (mask & TVIF_STATE) data.setUint32(at + 8, item.state & data.getUint32(at + 12, true), true);
        if (mask & TVIF_INTEGRAL) data.setInt32(at + 40, 1, true);
    }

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
    // NMTREEVIEWW: NMHDR, action, itemOld and itemNew (TVITEMW: TVIF_HANDLE | TVIF_STATE | TVIF_PARAM), ptDrag.
    function notifyTree(hwnd, code, action, oldItem, newItem) {
        const writeTvItem = (at, item) => {
            if (!item) return;
            [TVIF_HANDLE | TVIF_STATE | TVIF_PARAM, item.handle, item.state, 0xffff].forEach((v, i) => view().setInt32(at + 4 * i, v, true));
            view().setInt32(at + 36, item.param, true);
        };
        return notify(hwnd, code, frame => {
            view().setInt32(frame + 12, action, true);
            writeTvItem(frame + 16, oldItem);
            writeTvItem(frame + 56, newItem);
        }, 104);
    }

    // ------------------------------------------------------------------ metrics and layout
    function metrics(hwnd) {
        const tree = treeOf(hwnd);
        if (!tree.font) throw failTree("measuring items in the system font (no WM_SETFONT) is not implemented");
        if (tree.metrics?.font !== tree.font) tree.metrics = withFrame(frame => {
            const dc = call("gdi32!CreateCompatibleDC", 0);
            try {
                call("gdi32!SelectObject", dc, tree.font);
                call("gdi32!GetTextMetricsW", dc, frame);
                return { font: tree.font, textHeight: view().getInt32(frame, true), externalLeading: view().getInt32(frame + 16, true), widths: new Map() };
            } finally {
                call("gdi32!DeleteDC", dc);
            }
        });
        return tree.metrics;
    }
    function naturalHeight(hwnd) {
        const { textHeight, externalLeading } = metrics(hwnd);
        const height = Math.max(16, textHeight + externalLeading + 2);
        return style(hwnd) & TVS_NONEVENHEIGHT ? height : height & ~1;
    }
    const itemHeight = hwnd => { const tree = treeOf(hwnd); return tree.customHeight ? tree.itemHeight : naturalHeight(hwnd); };
    function textWidth(hwnd, text) {
        const m = metrics(hwnd);
        let width = m.widths.get(text);
        if (width === undefined) {
            width = withFrame(frame => {
                if (!text) return 0;
                const dc = call("gdi32!CreateCompatibleDC", 0);
                try {
                    call("gdi32!SelectObject", dc, treeOf(hwnd).font);
                    call("gdi32!GetTextExtentPoint32W", dc, writeString(frame + 64, text), text.length, frame);
                    return view().getInt32(frame, true);
                } finally {
                    call("gdi32!DeleteDC", dc);
                }
            });
            if (m.widths.size > 4096) m.widths.clear();
            m.widths.set(text, width);
        }
        return width + 4;
    }
    // An item's horizontal metrics (client x): the lines column, the text's start and width.
    function columns(hwnd, item) {
        const tree = treeOf(hwnd), s = style(hwnd);
        const linesAtRoot = (s & (TVS_LINESATROOT | TVS_HASLINES | TVS_HASBUTTONS)) > TVS_LINESATROOT;
        const lines = tree.indent * (linesAtRoot ? levelOf(item) : levelOf(item) - 1) - tree.scrollX;
        const text = lines + tree.indent;
        return { lines, center: Math.trunc((lines + text) / 2), text, width: textWidth(hwnd, item.text) };
    }
    const visibleRowCount = hwnd => Math.max(0, Math.floor(clientSize(hwnd)[1] / itemHeight(hwnd)));

    function checkStyle(hwnd) {
        const s = style(hwnd), tree = treeOf(hwnd);
        if (s & (TVS_CHECKBOXES | TVS_TRACKSELECT | TVS_SINGLEEXPAND | TVS_RTLREADING))
            throw failTree("TVS_CHECKBOXES, TVS_TRACKSELECT, TVS_SINGLEEXPAND and TVS_RTLREADING are not implemented");
        if (tree.imageLists.some(list => list)) throw failTree("image lists (item images) are not implemented");
    }

    // ------------------------------------------------------------------ scrolling
    function updateScrollBars(hwnd) {
        const tree = treeOf(hwnd);
        if (!tree.font || clientSize(hwnd)[1] <= 0) return;
        const all = rows(tree), visible = visibleRowCount(hwnd), [width] = clientSize(hwnd);
        tree.firstRow = Math.max(0, Math.min(tree.firstRow, all.length - visible));
        const widest = all.reduce((most, item) => { const c = columns(hwnd, item); return Math.max(most, c.text + c.width + tree.scrollX); }, 0);
        const horizontal = !(style(hwnd) & TVS_NOHSCROLL);
        if (horizontal) tree.scrollX = Math.max(0, Math.min(tree.scrollX, widest - width));
        withFrame(frame => {
            const set = (bar, max, page, pos) => {
                [28, 0x1 | 0x2 | 0x4, 0, max, page, pos, 0].forEach((v, i) => view().setInt32(frame + 4 * i, v, true));
                call("user32!SetScrollInfo", hwnd, bar, frame, 1);
            };
            const vOverflow = all.length > visible;
            set(1, vOverflow ? all.length - 1 : 0, vOverflow ? visible : 0, tree.firstRow);
            if (horizontal) { const hOverflow = widest > width; set(0, hOverflow ? widest - 1 : 0, hOverflow ? width : 0, tree.scrollX); }
        });
    }
    function scrollTo(hwnd, firstRow, scrollX = treeOf(hwnd).scrollX) {
        const tree = treeOf(hwnd);
        if (firstRow === tree.firstRow && scrollX === tree.scrollX) return;
        tree.firstRow = Math.max(0, firstRow);
        tree.scrollX = Math.max(0, scrollX);
        updateScrollBars(hwnd);
        invalidate(hwnd);
    }
    function relayout(hwnd) { updateScrollBars(hwnd); invalidate(hwnd); }

    // ------------------------------------------------------------------ expanding and selecting
    // Expands, collapses or toggles; `user` expansion always notifies, TVM_EXPAND only until TVIS_EXPANDEDONCE.
    function expand(hwnd, item, action, user) {
        const tree = treeOf(hwnd);
        if (!item || item === tree.root) return false;
        if (action === TVE_TOGGLE) action = expanded(item) ? TVE_COLLAPSE : TVE_EXPAND;
        if (action === TVE_EXPAND && (expanded(item) || !hasChildren(item))) return action === TVE_EXPAND && expanded(item);
        if (action === TVE_COLLAPSE && !expanded(item)) return false;
        const notifies = user || !(item.state & TVIS_EXPANDEDONCE);
        if (notifies && notifyTree(hwnd, TVN_ITEMEXPANDINGW, action, null, item)) return false;
        if (action === TVE_EXPAND) item.state |= TVIS_EXPANDED | TVIS_EXPANDEDONCE;
        else {
            item.state &= ~TVIS_EXPANDED;
            if (tree.caret && isDescendant(tree.caret, item)) select(hwnd, item, TVC_UNKNOWN);
        }
        if (notifies) notifyTree(hwnd, TVN_ITEMEXPANDEDW, action, null, item);
        relayout(hwnd);
        return true;
    }
    function ensureVisible(hwnd, item) {
        const tree = treeOf(hwnd);
        for (let at = item.parent; at && at !== tree.root; at = at.parent) if (!expanded(at)) expand(hwnd, at, TVE_EXPAND, true);
        const row = rows(tree).indexOf(item), visible = Math.max(1, visibleRowCount(hwnd));
        if (row < 0) return;
        if (row < tree.firstRow) scrollTo(hwnd, row);
        else if (row >= tree.firstRow + visible) scrollTo(hwnd, row - visible + 1);
    }
    // Moves the caret: TVN_SELCHANGINGW (non-zero cancels), the change, TVN_SELCHANGEDW; the caret is made visible.
    function select(hwnd, item, cause) {
        const tree = treeOf(hwnd), previous = tree.caret;
        if (item === previous) { if (item) ensureVisible(hwnd, item); return true; }
        if (notifyTree(hwnd, TVN_SELCHANGINGW, cause, previous, item)) return false;
        if (previous) previous.state &= ~TVIS_SELECTED;
        tree.caret = item;
        if (item) item.state |= TVIS_SELECTED;
        if (item) ensureVisible(hwnd, item);
        invalidate(hwnd);
        notifyTree(hwnd, TVN_SELCHANGEDW, cause, previous, item);
        return true;
    }

    function insert(hwnd, at) {
        const tree = treeOf(hwnd), data = view();
        const parentHandle = data.getUint32(at, true), after = data.getUint32(at + 4, true);
        const parent = parentHandle === 0 ? tree.root : itemOf(tree, parentHandle);
        if (!parent) return 0;
        const item = readItem(at + 8, { handle: nextHandle++, parent, children: [], text: "", image: 0, selectedImage: 0,
            param: 0, state: 0, childCount: null });
        const list = parent.children;
        if (after === TVI_SORT) throw failTree("inserting sorted (TVI_SORT) is not implemented");
        if (after === TVI_FIRST) list.unshift(item);
        else if (after === TVI_LAST || after === TVI_ROOT || after === 0) list.push(item);
        else {
            const index = list.findIndex(sibling => sibling.handle === after);
            list.splice(index < 0 ? list.length : index + 1, 0, item);
        }
        tree.items.set(item.handle, item);
        relayout(hwnd);
        return item.handle;
    }
    function remove(hwnd, item) {
        const tree = treeOf(hwnd);
        const removeTree = node => {
            for (const child of [...node.children]) removeTree(child);
            node.children = [];
            if (node === tree.root) return;
            notifyTree(hwnd, TVN_DELETEITEMW, TVC_UNKNOWN, node, null);
            tree.items.delete(node.handle);
            if (tree.dropHilite === node) tree.dropHilite = null;
        };
        let successor = null;
        if (tree.caret && (tree.caret === item || isDescendant(tree.caret, item)) && item !== tree.root) {
            const list = siblings(item), index = list.indexOf(item);
            successor = list[index + 1] ?? (item.parent !== tree.root ? item.parent : list[index - 1] ?? null);
        }
        if (item === tree.root || (tree.caret && (tree.caret === item || isDescendant(tree.caret, item)))) tree.caret = null;
        removeTree(item);
        if (item !== tree.root) siblings(item).splice(siblings(item).indexOf(item), 1);
        if (successor) select(hwnd, successor, TVC_UNKNOWN);
        relayout(hwnd);
        return 1;
    }

    // ------------------------------------------------------------------ hit testing
    function hitTest(hwnd, x, y) {
        const tree = treeOf(hwnd), [width, height] = clientSize(hwnd);
        let flags = 0;
        if (y < 0) flags |= TVHT.ABOVE; else if (y >= height) flags |= TVHT.BELOW;
        if (x < 0) flags |= TVHT.TOLEFT; else if (x >= width) flags |= TVHT.TORIGHT;
        if (flags) return { item: null, flags };
        const all = rows(tree), row = tree.firstRow + Math.floor(y / itemHeight(hwnd)), item = all[row];
        if (!item) return { item: null, flags: TVHT.NOWHERE };
        const c = columns(hwnd, item), s = style(hwnd);
        if (x < c.lines) return { item, flags: TVHT.ONITEMINDENT };
        if (x < c.text) {
            const buttons = (s & TVS_HASBUTTONS) && hasChildren(item) && (levelOf(item) > 0 || (s & TVS_LINESATROOT));
            return { item, flags: buttons ? TVHT.ONITEMBUTTON : TVHT.ONITEMINDENT };
        }
        if (x < c.text + c.width) return { item, flags: TVHT.ONITEMLABEL };
        return { item, flags: TVHT.ONITEMRIGHT };
    }

    // ------------------------------------------------------------------ painting
    function paint(hwnd, hdc) {
        checkStyle(hwnd);
        const tree = treeOf(hwnd), s = style(hwnd), [width, height] = clientSize(hwnd);
        const rowHeight = itemHeight(hwnd), all = rows(tree);
        const background = colorOf(tree.bkColor, COLOR_WINDOW), foreground = colorOf(tree.textColor, COLOR_WINDOWTEXT);
        const enabled = windows.isWindowEnabled(hwnd);
        const gdi = windows.gdi?.();
        if (!gdi) throw failTree("painting needs the launch's GDI host");
        withFrame(frame => {
            const brush = call("gdi32!CreateSolidBrush", background);
            call("user32!FillRect", hdc, writeRect(frame, [0, 0, width, height]), brush);
            call("gdi32!DeleteObject", brush);
            const customDraw = (stage, item, rect, colors) => notify(hwnd, NM_CUSTOMDRAW, at => {
                const data = view();
                data.setUint32(at + 12, stage, true);
                data.setUint32(at + 16, hdc, true);
                rect.forEach((v, i) => data.setInt32(at + 20 + 4 * i, v, true));
                if (item) {
                    data.setUint32(at + 36, item.handle, true);
                    data.setUint32(at + 40, (item === tree.caret ? CDIS_SELECTED : 0) | (item === tree.caret && tree.focused ? CDIS_FOCUS : 0), true);
                    data.setInt32(at + 44, item.param, true);
                    data.setUint32(at + 48, colors.text, true);
                    data.setUint32(at + 52, colors.back, true);
                    data.setInt32(at + 56, levelOf(item), true);
                    colors.read = () => ({ text: view().getUint32(at + 48, true), back: view().getUint32(at + 52, true) });
                }
            }, 60);
            const pre = customDraw(CDDS_PREPAINT, null, [0, 0, width, height], {});
            const theme = call("uxtheme!OpenThemeData", hwnd, writeString(frame + 160, "TreeView"));
            const saved = call("gdi32!SaveDC", hdc);
            try {
                call("gdi32!SelectObject", hdc, tree.font);
                call("gdi32!SetBkMode", hdc, TRANSPARENT);
                const lineArgb = argbOf(colorOf(tree.lineColor, COLOR_GRAYTEXT));
                const dotted = rect => { if (rect[2] > rect[0] && rect[3] > rect[1]) gdi.composite(hdc, "SysTreeView32 lines", rect, null,
                    (x, y) => ((rect[0] + x + rect[1] + y) & 1) === 0 ? lineArgb : null); };
                let glyph = null;
                if (theme && (s & TVS_HASBUTTONS)) {
                    call("uxtheme!GetThemePartSize", theme, hdc, TVP_GLYPH, GLPS_CLOSED, 0, 2, frame + 96); // TS_DRAW
                    glyph = [view().getInt32(frame + 96, true), view().getInt32(frame + 100, true)];
                }
                const linesAtRoot = (s & TVS_LINESATROOT) !== 0;
                for (let row = tree.firstRow; row < all.length && (row - tree.firstRow) * rowHeight < height; row++) {
                    const item = all[row], top = (row - tree.firstRow) * rowHeight, bottom = top + rowHeight;
                    const c = columns(hwnd, item), level = levelOf(item);
                    const selected = item === tree.caret || item === tree.dropHilite;
                    const colors = { text: foreground, back: background };
                    if (selected && enabled && (tree.focused || item === tree.dropHilite)) colors.text = call("user32!GetSysColor", COLOR_HIGHLIGHTTEXT), colors.back = call("user32!GetSysColor", COLOR_HIGHLIGHT);
                    else if (selected && enabled && (s & TVS_SHOWSELALWAYS)) colors.text = call("user32!GetSysColor", COLOR_BTNTEXT), colors.back = call("user32!GetSysColor", COLOR_BTNFACE);
                    if (!enabled) colors.text = call("user32!GetSysColor", COLOR_GRAYTEXT);
                    let itemResult = 0;
                    const rowRect = [0, top, width, bottom];
                    if (pre & CDRF_NOTIFYITEMDRAW) {
                        const save = call("gdi32!SaveDC", hdc);
                        itemResult = customDraw(CDDS_ITEMPREPAINT, item, rowRect, colors);
                        Object.assign(colors, colors.read());
                        if (!(itemResult & CDRF_NEWFONT)) { call("gdi32!RestoreDC", hdc, save); call("gdi32!SelectObject", hdc, tree.font); }
                        if (itemResult & CDRF_SKIPDEFAULT) continue;
                    }
                    const centerY = Math.trunc((top + bottom) / 2);
                    if ((s & TVS_HASLINES) && (level > 0 || linesAtRoot)) {
                        const lineY = (centerY + 2) & ~1;
                        dotted([c.center, lineY, c.text, lineY + 1]);
                        const list = siblings(item), index = list.indexOf(item);
                        if (index > 0 || item.parent !== tree.root) dotted([c.center, top, c.center + 1, lineY]);
                        if (index < list.length - 1) dotted([c.center, lineY, c.center + 1, bottom + 1]);
                        for (let ancestor = item.parent; ancestor && ancestor !== tree.root && (levelOf(ancestor) > 0 || linesAtRoot); ancestor = ancestor.parent) {
                            const ancestorList = siblings(ancestor);
                            if (ancestorList.indexOf(ancestor) < ancestorList.length - 1) {
                                const x = columns(hwnd, ancestor).center;
                                dotted([x, top, x + 1, bottom + 1]);
                            }
                        }
                    }
                    if (!theme && (s & TVS_HASBUTTONS) && hasChildren(item) && (level > 0 || linesAtRoot)) {
                        // Visual styles off: comctl32 v5's expand box, the documented classic look with Wine's
                        // drawing (treeview.c TREEVIEW_DrawItemLines; TO RECORD against a Windows oracle): a 9 x 9
                        // box centred on the item's line, framed in the line colour (TVM_SETLINECOLOR, COLOR_GRAYTEXT
                        // by default) and filled with the background; inside, a 5-pixel minus in the text colour, and
                        // for a collapsed item the 5-pixel vertical stroke that makes it a plus.
                        const centerLine = (s & TVS_HASLINES) ? (centerY + 2) & ~1 : centerY;
                        const box = [c.center - 4, centerLine - 4, c.center + 5, centerLine + 5];
                        const solid = (rect, color) => { const b = call("gdi32!CreateSolidBrush", color); call("user32!FillRect", hdc, writeRect(frame, rect), b); call("gdi32!DeleteObject", b); };
                        solid(box, colorOf(tree.lineColor, COLOR_GRAYTEXT));
                        solid([box[0] + 1, box[1] + 1, box[2] - 1, box[3] - 1], background);
                        solid([box[0] + 2, centerLine, box[2] - 2, centerLine + 1], foreground);
                        if (!expanded(item)) solid([c.center, box[1] + 2, c.center + 1, box[3] - 2], foreground);
                    }
                    if (glyph && hasChildren(item) && (level > 0 || linesAtRoot)) {
                        const centerLine = (s & TVS_HASLINES) ? (centerY + 2) & ~1 : centerY;
                        const left = c.center - Math.trunc(glyph[0] / 2), glyphTop = centerLine - Math.trunc(glyph[1] / 2);
                        call("uxtheme!DrawThemeBackground", theme, hdc, TVP_GLYPH, expanded(item) ? GLPS_OPENED : GLPS_CLOSED,
                            writeRect(frame, [left, glyphTop, left + glyph[0], glyphTop + glyph[1]]), 0);
                    }
                    const textRect = (s & TVS_FULLROWSELECT) && !(s & TVS_HASLINES) ? [0, top, width, bottom] : [c.text, top, c.text + c.width, bottom];
                    call("gdi32!SetTextColor", hdc, colors.text);
                    const opaque = colors.back !== background || selected;
                    if (opaque) call("gdi32!SetBkColor", hdc, colors.back);
                    view().setInt32(frame + 120, 0, true);
                    call("gdi32!GetTextMetricsW", hdc, frame + 200);
                    const textTop = top + Math.trunc((rowHeight - view().getInt32(frame + 200, true)) / 2);
                    call("gdi32!ExtTextOutW", hdc, c.text + 2, textTop, ETO_CLIPPED | (opaque ? ETO_OPAQUE : 0), writeRect(frame + 16, textRect),
                        writeString(frame + 260, item.text), item.text.length, 0);
                    // The caret's focus rectangle, unless the window's UI state hides focus cues.
                    if (item === tree.caret && tree.focused && !(send(hwnd, WM_QUERYUISTATE, 0, 0) & 0x1))
                        call("user32!DrawFocusRect", hdc, writeRect(frame + 16, textRect));
                    if (itemResult & CDRF_NOTIFYPOSTPAINT) customDraw(CDDS_ITEMPOSTPAINT, item, rowRect, colors);
                }
            } finally {
                call("gdi32!RestoreDC", hdc, saved);
                if (theme) call("uxtheme!CloseThemeData", theme);
            }
            if (pre & CDRF_NOTIFYPOSTPAINT) customDraw(CDDS_POSTPAINT, null, [0, 0, width, height], {});
        });
    }

    // ------------------------------------------------------------------ input
    function keyDown(hwnd, key) {
        const tree = treeOf(hwnd), all = rows(tree), caret = tree.caret, row = caret ? all.indexOf(caret) : -1;
        const page = Math.max(1, visibleRowCount(hwnd));
        const go = item => { if (item) select(hwnd, item, TVC_BYKEYBOARD); };
        switch (key) {
            case VK.UP: go(row > 0 ? all[row - 1] : all[0]); break;
            case VK.DOWN: go(all[Math.min(row + 1, all.length - 1)]); break;
            case VK.HOME: go(all[0]); break;
            case VK.END: go(all[all.length - 1]); break;
            case VK.PRIOR: go(all[Math.max(0, row - page + 1)]); break;
            case VK.NEXT: go(all[Math.min(all.length - 1, row + page - 1)]); break;
            case VK.LEFT:
                if (caret && expanded(caret) && hasChildren(caret)) expand(hwnd, caret, TVE_COLLAPSE, true);
                else if (caret && caret.parent !== tree.root) go(caret.parent);
                break;
            case VK.BACK: if (caret && caret.parent !== tree.root) go(caret.parent); break;
            case VK.RIGHT:
                if (caret && hasChildren(caret)) { if (!expanded(caret)) expand(hwnd, caret, TVE_EXPAND, true); else go(caret.children[0]); }
                break;
            case VK.ADD: if (caret) expand(hwnd, caret, TVE_EXPAND, true); break;
            case VK.SUBTRACT: if (caret) expand(hwnd, caret, TVE_COLLAPSE, true); break;
            case VK.MULTIPLY: {
                const all = item => { expand(hwnd, item, TVE_EXPAND, true); item.children.forEach(all); };
                if (caret) all(caret);
                break;
            }
            default: return false;
        }
        return true;
    }
    // A typed character selects the next row (after the caret, wrapping) whose text starts with it.
    function character(hwnd, code) {
        if (code < 0x20) return;
        const tree = treeOf(hwnd), all = rows(tree), start = tree.caret ? all.indexOf(tree.caret) : -1;
        const letter = String.fromCharCode(code).toLowerCase();
        for (let i = 1; i <= all.length; i++) {
            const item = all[(start + i) % all.length];
            if (item.text.toLowerCase().startsWith(letter)) { select(hwnd, item, TVC_BYKEYBOARD); return; }
        }
    }

    function procedure(hwnd, message, wparam, lparam) {
        hwnd >>>= 0;
        const tree = treeOf(hwnd);
        switch (message) {
            case WM_CREATE: {
                const parent = parentOf(hwnd);
                if (parent) send(parent, WM_NOTIFYFORMAT, hwnd, 3); // NF_QUERY
                return 0;
            }
            case WM_ERASEBKGND: return 1;
            case WM_PAINT: return paintWindow(hwnd, hdc => paint(hwnd, hdc));
            case WM_PRINTCLIENT: paint(hwnd, wparam); return 0;
            case WM_SIZE: if (tree.font) relayout(hwnd); break;
            case WM_ENABLE: case WM_STYLECHANGED: invalidate(hwnd); break;
            case WM_SETFONT: tree.font = wparam >>> 0; tree.metrics = null; if (tree.font) updateScrollBars(hwnd); if (lparam) invalidate(hwnd); return 0;
            case WM_GETFONT: return tree.font;
            case WM_SETFOCUS: tree.focused = true; invalidate(hwnd); notify(hwnd, NM_SETFOCUS); return 0;
            case WM_KILLFOCUS: tree.focused = false; invalidate(hwnd); notify(hwnd, NM_KILLFOCUS); return 0;
            case WM_GETDLGCODE: return 0x0001 | 0x0080; // DLGC_WANTARROWS | DLGC_WANTCHARS
            case WM_NCDESTROY: {
                if (tree.root.children.length) remove(hwnd, tree.root);
                trees.delete(hwnd);
                break;
            }
            case WM_LBUTTONDOWN: case WM_LBUTTONDBLCLK: {
                if (windows.getFocus?.() !== hwnd) call("user32!SetFocus", hwnd);
                const { item, flags } = hitTest(hwnd, lparam << 16 >> 16, lparam >> 16);
                if (message === WM_LBUTTONDBLCLK) {
                    if (notify(hwnd, NM_DBLCLK)) return 0;
                    if (item && (flags & (TVHT.ONITEMLABEL | TVHT.ONITEMICON | TVHT.ONITEMBUTTON))) expand(hwnd, item, TVE_TOGGLE, true);
                    return 0;
                }
                if (item && (flags & TVHT.ONITEMBUTTON)) { expand(hwnd, item, TVE_TOGGLE, true); return 0; }
                if (notify(hwnd, NM_CLICK)) return 0;
                const onRow = (style(hwnd) & TVS_FULLROWSELECT) && (flags & (TVHT.ONITEMINDENT | TVHT.ONITEMRIGHT));
                if (item && ((flags & (TVHT.ONITEMLABEL | TVHT.ONITEMICON)) || onRow)) {
                    if (item === tree.caret && (style(hwnd) & TVS_EDITLABELS)) throw failTree("label editing (TVS_EDITLABELS) is not implemented");
                    select(hwnd, item, TVC_BYMOUSE);
                }
                return 0;
            }
            case WM_RBUTTONDOWN: {
                if (windows.getFocus?.() !== hwnd) call("user32!SetFocus", hwnd);
                if (!notify(hwnd, NM_RCLICK)) send(hwnd, WM_CONTEXTMENU, hwnd, call("user32!GetMessagePos"));
                return 0;
            }
            case WM_MOUSEWHEEL: scrollTo(hwnd, tree.firstRow - Math.trunc(((wparam >> 16) / 120) * 3)); return 0;
            case WM_VSCROLL: {
                const code = wparam & 0xffff, page = Math.max(1, visibleRowCount(hwnd));
                const target = { 0: tree.firstRow - 1, 1: tree.firstRow + 1, 2: tree.firstRow - page, 3: tree.firstRow + page,
                    4: wparam >>> 16, 5: wparam >>> 16, 6: 0, 7: rows(tree).length }[code];
                if (target !== undefined) scrollTo(hwnd, target);
                return 0;
            }
            case WM_HSCROLL: {
                const code = wparam & 0xffff, width = clientSize(hwnd)[0], step = 5; // Wine's TV_HSCROLL step
                const target = { 0: tree.scrollX - step, 1: tree.scrollX + step, 2: tree.scrollX - width, 3: tree.scrollX + width,
                    4: wparam >>> 16, 5: wparam >>> 16, 6: 0, 7: 0x7fff }[code];
                if (target !== undefined) scrollTo(hwnd, tree.firstRow, target);
                return 0;
            }
            case WM_KEYDOWN: if (keyDown(hwnd, wparam & 0xffff)) return 0; break;
            case WM_CHAR: character(hwnd, wparam & 0xffff); return 0;

            case TVM.INSERTITEMW: return insert(hwnd, lparam >>> 0);
            case TVM.DELETEITEM: {
                const item = (lparam >>> 0) === 0 ? tree.root : itemOf(tree, lparam);
                return item ? remove(hwnd, item) : 0;
            }
            case TVM.EXPAND: {
                const action = wparam & 0xffff;
                if (wparam & TVE_COLLAPSERESET) throw failTree("TVE_COLLAPSERESET is not implemented");
                if (action < TVE_COLLAPSE || action > TVE_TOGGLE) return 0;
                return expand(hwnd, itemOf(tree, lparam), action, false) ? 1 : 0;
            }
            case TVM.GETITEMRECT: {
                const at = lparam >>> 0, item = itemOf(tree, view().getUint32(at, true));
                if (!item || item === tree.root || !shownAncestry(item)) return 0;
                const row = rows(tree).indexOf(item), top = (row - tree.firstRow) * itemHeight(hwnd);
                const c = columns(hwnd, item);
                writeRect(at, wparam ? [c.text, top, c.text + c.width, top + itemHeight(hwnd)] : [0, top, clientSize(hwnd)[0], top + itemHeight(hwnd)]);
                return 1;
            }
            case TVM.GETCOUNT: return tree.items.size;
            case TVM.GETVISIBLECOUNT: return visibleRowCount(hwnd);
            case TVM.GETINDENT: return tree.indent;
            case TVM.SETINDENT: tree.indent = Math.max(minimumIndent, wparam | 0); relayout(hwnd); return 0;
            case TVM.GETIMAGELIST: return tree.imageLists[wparam & 3] ?? 0;
            case TVM.SETIMAGELIST: { const kind = wparam & 3, previous = tree.imageLists[kind]; tree.imageLists[kind] = lparam >>> 0; invalidate(hwnd); return previous; }
            case TVM.GETNEXTITEM: {
                const flag = wparam & 0xff, item = itemOf(tree, lparam), all = rows(tree);
                const handleOf = found => found ? found.handle : 0;
                switch (flag) {
                    case TVGN.ROOT: return handleOf(tree.root.children[0]);
                    case TVGN.CARET: return handleOf(tree.caret);
                    case TVGN.DROPHILITE: return handleOf(tree.dropHilite);
                    case TVGN.FIRSTVISIBLE: return handleOf(all[tree.firstRow]);
                    case TVGN.LASTVISIBLE: return handleOf(all[all.length - 1]);
                }
                if (!item) return 0;
                switch (flag) {
                    case TVGN.NEXT: { const list = siblings(item); return handleOf(list[list.indexOf(item) + 1]); }
                    case TVGN.PREVIOUS: { const list = siblings(item); return handleOf(list[list.indexOf(item) - 1]); }
                    case TVGN.PARENT: return item.parent === tree.root ? 0 : handleOf(item.parent);
                    case TVGN.CHILD: return handleOf(item.children[0]);
                    case TVGN.NEXTVISIBLE: { const row = all.indexOf(item); return row < 0 ? 0 : handleOf(all[row + 1]); }
                    case TVGN.PREVIOUSVISIBLE: { const row = all.indexOf(item); return row <= 0 ? 0 : handleOf(all[row - 1]); }
                }
                throw failTree("TVM_GETNEXTITEM flag 0x" + flag.toString(16) + " is not implemented");
            }
            case TVM.SELECTITEM: {
                const flag = wparam & 0xff, item = (lparam >>> 0) ? itemOf(tree, lparam) : null;
                if ((lparam >>> 0) && !item) return 0;
                if (flag === TVGN.CARET) return select(hwnd, item, TVC_UNKNOWN) ? 1 : 0;
                if (flag === TVGN.DROPHILITE) { tree.dropHilite = item; invalidate(hwnd); return 1; }
                if (flag === TVGN.FIRSTVISIBLE) {
                    if (!item) return 0;
                    ensureVisible(hwnd, item);
                    scrollTo(hwnd, rows(tree).indexOf(item));
                    return 1;
                }
                return 0;
            }
            case TVM.GETEDITCONTROL: return 0;
            case TVM.HITTEST: {
                const at = lparam >>> 0, { item, flags } = hitTest(hwnd, view().getInt32(at, true), view().getInt32(at + 4, true));
                view().setUint32(at + 8, flags, true);
                view().setUint32(at + 12, item ? item.handle : 0, true);
                return item ? item.handle : 0;
            }
            case TVM.ENSUREVISIBLE: { const item = itemOf(tree, lparam); if (!item || item === tree.root) return 0; ensureVisible(hwnd, item); return 1; }
            case TVM.SETTOOLTIPS: case TVM.GETTOOLTIPS: return 0;
            case TVM.SETITEMHEIGHT: {
                const previous = itemHeight(hwnd), value = wparam | 0;
                if (value === -1) tree.customHeight = false;
                else { tree.customHeight = true; tree.itemHeight = Math.max(1, style(hwnd) & TVS_NONEVENHEIGHT ? value : value & ~1 || 2); }
                relayout(hwnd);
                return previous;
            }
            case TVM.GETITEMHEIGHT: return itemHeight(hwnd);
            case TVM.SETBKCOLOR: { const previous = tree.bkColor; tree.bkColor = lparam >>> 0; invalidate(hwnd); return previous === CLR_DEFAULT ? -1 : previous; }
            case TVM.GETBKCOLOR: return tree.bkColor === CLR_DEFAULT ? -1 : tree.bkColor;
            case TVM.SETTEXTCOLOR: { const previous = tree.textColor; tree.textColor = lparam >>> 0; invalidate(hwnd); return previous === CLR_DEFAULT ? -1 : previous; }
            case TVM.GETTEXTCOLOR: return tree.textColor === CLR_DEFAULT ? -1 : tree.textColor;
            case TVM.SETLINECOLOR: { const previous = colorOf(tree.lineColor, COLOR_GRAYTEXT); tree.lineColor = lparam >>> 0; invalidate(hwnd); return previous; }
            case TVM.GETLINECOLOR: return colorOf(tree.lineColor, COLOR_GRAYTEXT);
            case TVM.SETSCROLLTIME: { const previous = tree.scrollTime; tree.scrollTime = wparam >>> 0; return previous; }
            case TVM.GETSCROLLTIME: return tree.scrollTime;
            case TVM.GETITEMSTATE: { const item = itemOf(tree, wparam); return item ? item.state & lparam : 0; }
            case TVM.SETEXTENDEDSTYLE: {
                const mask = wparam >>> 0 || 0xffffffff, value = (tree.extendedStyle & ~mask) | (lparam & mask);
                // TVS_EX_DOUBLEBUFFER (4) changes nothing here: painting always goes through a buffer.
                if (value & ~0x4) throw failTree("extended styles 0x" + (value & ~0x4).toString(16) + " are not implemented");
                tree.extendedStyle = value;
                return 0; // S_OK
            }
            case TVM.GETEXTENDEDSTYLE: return tree.extendedStyle;
            case TVM.GETITEMW: {
                const at = lparam >>> 0, item = itemOf(tree, view().getUint32(at + 4, true));
                if (!item || item === tree.root) return 0;
                writeItem(at, item);
                return 1;
            }
            case TVM.SETITEMW: {
                const at = lparam >>> 0, item = itemOf(tree, view().getUint32(at + 4, true));
                if (!item || item === tree.root) return 0;
                readItem(at, item);
                relayout(hwnd);
                return 1;
            }
            case TVM.GETISEARCHSTRINGW: return 0;
            case CCM_SETUNICODEFORMAT: case CCM_GETUNICODEFORMAT: return 1;
            case CCM_SETVERSION: case CCM_GETVERSION: return 6;
        }
        if (message >= 0x1100 && message < 0x1150) throw failTree("TVM message 0x" + message.toString(16) + " is not implemented");
        return defWindowProc(hwnd, message, wparam, lparam);
    }

    // Class fields (Wine's, TO RECORD): CS_GLOBALCLASS | CS_DBLCLKS | CS_HREDRAW | CS_VREDRAW, one pointer of window
    // extra bytes, the arrow cursor.
    return { name: "SysTreeView32", style: 0x4000 | 0x0008 | 0x0002 | 0x0001, extraBytes: 4, cursor, procedure };
}
