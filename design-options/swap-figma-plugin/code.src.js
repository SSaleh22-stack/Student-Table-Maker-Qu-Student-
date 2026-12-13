// QU Student — «تبديل الشعب» (section swap) screens, drawn as editable Figma layers in Arabic (RTL).
// Run: Plugins › Development › QU Swap Screens. Each run clears the page "Swap sections" and draws it again.
// code.js is built from code.src.js by build.js (it embeds the app icon and QU's logo).

var ICON_B64 = '__ICON__';
var QU_B64 = '__QU__';

// ---------- the app's colours (mobile-app/src/lib/theme.ts) ----------
var C = {
  bg: '#EEF3F8', surface: '#FFFFFF', surfaceMuted: '#F3F6F9', inputBg: '#F7F9FB', border: '#E3E9F0', divider: '#EEF2F6',
  text: '#1B2533', muted: '#4A5668', faint: '#5B6676', placeholder: '#6B7686',
  accent: '#0E7490', accentDark: '#155E75', accentSoft: '#DDF0F4', accentTint: '#E9F6F9', accentBorder: '#9ED3DF',
  success: '#166534', successSoft: '#E3F5EA', successBar: '#22A06B',
  warning: '#92400E', warningSoft: '#FEF3C7',
  danger: '#B42318', dangerSoft: '#FDECEA', dangerBorder: '#F3C2BE',
  whatsapp: '#1FA855', overlay: '#1B2533',
};

function hex(h) {
  var n = parseInt(h.slice(1), 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}
function solid(h, opacity) { return [{ type: 'SOLID', color: hex(h), opacity: opacity === undefined ? 1 : opacity }]; }

var AR = null, LA = null, ICON_HASH = null, QU_HASH = null;

async function pickFonts() {
  var avail = await figma.listAvailableFontsAsync();
  function styles(fam) {
    return avail.filter(function (f) { return f.fontName.family === fam; }).map(function (f) { return f.fontName.style; });
  }
  var want = { r: ['Regular'], m: ['Medium', 'Regular'], s: ['SemiBold', 'Semi Bold', 'Bold', 'Medium'], b: ['Bold', 'SemiBold', 'Semi Bold'] };
  function resolve(fams) {
    for (var i = 0; i < fams.length; i++) {
      var s = styles(fams[i]);
      if (!s.length) continue;
      var out = {};
      Object.keys(want).forEach(function (w) {
        var st = want[w].find(function (p) { return s.indexOf(p) >= 0; }) || (s.indexOf('Regular') >= 0 ? 'Regular' : s[0]);
        out[w] = { family: fams[i], style: st };
      });
      return out;
    }
    return null;
  }
  LA = resolve(['Inter', 'Roboto', 'Arial']);
  AR = resolve(['IBM Plex Sans Arabic', 'Noto Sans Arabic', 'Cairo', 'Tajawal', 'Almarai']) || LA;
  var all = Object.keys(AR).map(function (k) { return AR[k]; }).concat(Object.keys(LA).map(function (k) { return LA[k]; }));
  for (var i = 0; i < all.length; i++) await figma.loadFontAsync(all[i]);
}

// ---------- layout helpers ----------
// Nodes marked with grow() fill their parent along its main axis (rows) or across it (columns).
var GROW = {};
function grow(n) { GROW[n.id] = true; return n; }

// Auto-layout frame. o: dir, gap, pad [t,r,b,l], main, cross, fill, op, radius, stroke, sw, w, h, clip
function box(name, o) {
  o = o || {};
  var f = figma.createFrame();
  f.name = name;
  f.layoutMode = o.dir || 'VERTICAL';
  f.itemSpacing = o.gap || 0;
  var p = o.pad || [0, 0, 0, 0];
  f.paddingTop = p[0]; f.paddingRight = p[1]; f.paddingBottom = p[2]; f.paddingLeft = p[3];
  f.primaryAxisAlignItems = o.main || 'MIN';
  f.counterAxisAlignItems = o.cross || 'MIN';
  f.fills = o.fill ? solid(o.fill, o.op) : [];
  if (o.radius) f.cornerRadius = o.radius;
  if (o.stroke) { f.strokes = solid(o.stroke); f.strokeWeight = o.sw || 1; f.strokeAlign = 'INSIDE'; }
  f.clipsContent = !!o.clip;
  f.layoutSizingHorizontal = 'HUG';
  f.layoutSizingVertical = 'HUG';
  if (o.w) { f.layoutSizingHorizontal = 'FIXED'; f.resize(o.w, f.height); }
  if (o.h) { f.layoutSizingVertical = 'FIXED'; f.resize(f.width, o.h); }
  if (o.opacity !== undefined) f.opacity = o.opacity;
  return f;
}

function add(parent, child) {
  parent.appendChild(child);
  if (GROW[child.id]) {
    if (parent.layoutMode === 'HORIZONTAL') child.layoutSizingHorizontal = 'FILL';
    else child.layoutSizingHorizontal = 'FILL';
    if (child.type === 'TEXT') child.textAutoResize = 'HEIGHT';
  }
  return child;
}

// A right-to-left row: the first child is drawn rightmost.
function R(name, o, kids) {
  o = o || {};
  o.dir = 'HORIZONTAL';
  o.main = o.main || 'MAX';
  o.cross = o.cross || 'CENTER';
  var b = box(name, o);
  for (var i = kids.length - 1; i >= 0; i--) if (kids[i]) add(b, kids[i]);
  return b;
}
// A column, right-aligned by default.
function V(name, o, kids) {
  o = o || {};
  o.dir = 'VERTICAL';
  o.cross = o.cross || 'MAX';
  var b = box(name, o);
  kids.forEach(function (k) { if (k) add(b, k); });
  return b;
}

// Text. o: latin, w (r|m|s|b), size, color, op, align, lh
function txt(s, o) {
  o = o || {};
  var t = figma.createText();
  t.fontName = (o.latin ? LA : AR)[o.w || 'r'];
  t.characters = s;
  var size = o.size || 14;
  t.fontSize = size;
  t.lineHeight = { value: o.lh || Math.round(size * 1.5), unit: 'PIXELS' };
  t.fills = solid(o.color || C.text, o.op);
  t.textAlignHorizontal = o.align || 'RIGHT';
  t.textAutoResize = 'WIDTH_AND_HEIGHT';
  t.name = s.length > 40 ? s.slice(0, 40) + '…' : s;
  return t;
}
function wtxt(s, o) { return grow(txt(s, o)); }

// ---------- icons (Material, 24×24) ----------
var P = {
  back: 'M12 4l-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z',
  add: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z',
  search: 'M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
  swap: 'M6.99 11L3 15l3.99 4v-3H14v-2H6.99v-3zM21 9l-3.99-4v3H10v2h7.01v3L21 9z',
  chevron: 'M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z',
  down: 'M16.59 8.59L12 13.17 7.41 8.59 6 10l6 6 6-6z',
  place: 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z',
  school: 'M5 13.18v4L12 21l7-3.82v-4L12 17l-7-3.82zM12 3L1 9l11 6 9-4.91V17h2V9L12 3z',
  book: 'M18 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM6 4h5v8l-2.5-1.5L6 12V4z',
  clock: 'M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z',
  phone: 'M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z',
  chat: 'M20 2H4c-1.1 0-1.99.9-1.99 2L2 22l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM6 9h12v2H6V9zm8 5H6v-2h8v2zm4-6H6V6h12v2z',
  check: 'M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z',
  delete: 'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
  list: 'M3 13h2v-2H3v2zm0 4h2v-2H3v2zm0-8h2V7H3v2zm4 4h14v-2H7v2zm0 4h14v-2H7v2zM7 7v2h14V7H7z',
  info: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z',
  keyboard: 'M20 5H4c-1.1 0-1.99.9-1.99 2L2 17c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm-9 3h2v2h-2V8zm0 3h2v2h-2v-2zM8 8h2v2H8V8zm0 3h2v2H8v-2zm-1 2H5v-2h2v2zm0-3H5V8h2v2zm9 7H8v-2h8v2zm0-4h-2v-2h2v2zm0-3h-2V8h2v2zm3 3h-2v-2h2v2zm0-3h-2V8h2v2z',
  tune: 'M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z',
  layers: 'M11.99 18.54l-7.37-5.73L3 14.07l9 7 9-7-1.63-1.27-7.38 5.74zM12 16l7.36-5.73L21 9l-9-7-9 7 1.63 1.27L12 16z',
  bell: 'M12 22c1.1 0 2-.9 2-2h-4c0 1.1.89 2 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z',
  close: 'M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
  lock: 'M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z',
  person: 'M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z',
  calc: 'M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-5.97 4.06L14.09 6l1.41 1.41L16.91 6l1.06 1.06-1.41 1.41 1.41 1.41-1.06 1.06-1.41-1.4-1.41 1.41-1.06-1.06 1.41-1.41-1.41-1.42zm-6.78.66h5v1.5h-5v-1.5zM11.5 16h-2v2H8v-2H6v-1.5h2v-2h1.5v2h2V16zm6.5 1.25h-5v-1.5h5v1.5zm0-2.5h-5v-1.5h5v1.5z',
};
function icon(name, size, color) {
  var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + size + '" height="' + size + '" viewBox="0 0 24 24"><path d="' + P[name] + '" fill="' + color + '"/></svg>';
  var n = figma.createNodeFromSvg(svg);
  n.name = 'icon/' + name;
  n.fills = [];
  return n;
}
function iconBtn(name, tone) {
  var bg = tone === 'soft' ? C.accentTint : null;
  var fg = tone === 'soft' ? C.accent : C.muted;
  var f = box('IconButton/' + name, { dir: 'HORIZONTAL', main: 'CENTER', cross: 'CENTER', fill: bg, radius: 20, w: 40, h: 40 });
  add(f, icon(name, 22, fg));
  return f;
}
function circleIcon(name, d, s, bg, fg) {
  var f = box('icon circle/' + name, { dir: 'HORIZONTAL', main: 'CENTER', cross: 'CENTER', fill: bg, radius: d / 2, w: d, h: d });
  add(f, icon(name, s, fg));
  return f;
}
function image(hash, w, h, name, radius) {
  var r = figma.createRectangle();
  r.name = name;
  r.resize(w, h);
  if (radius) r.cornerRadius = radius;
  r.fills = [{ type: 'IMAGE', imageHash: hash, scaleMode: 'FIT' }];
  return r;
}

// ---------- components (the app's look: components/ui.tsx, GuestImport fields) ----------
function tag(label, tone) {
  var t = {
    ok: [C.successSoft, C.success], danger: [C.dangerSoft, C.danger], accent: [C.accentSoft, C.accentDark],
    muted: [C.surfaceMuted, C.muted], warn: [C.warningSoft, C.warning], solid: [C.accent, '#FFFFFF'],
  }[tone || 'muted'];
  return R('Tag', { pad: [2, 10, 2, 10], radius: 999, fill: t[0] }, [txt(label, { size: 11.5, w: 's', color: t[1], lh: 18 })]);
}

// variant: primary | outline | whatsapp | success | danger | ghost; small: 36 high
function button(label, ic, variant, small) {
  var v = {
    primary: { fill: C.accent, fg: '#FFFFFF' },
    outline: { fill: C.surface, fg: C.accent, stroke: C.accentBorder },
    whatsapp: { fill: C.whatsapp, fg: '#FFFFFF' },
    success: { fill: C.successSoft, fg: C.success },
    danger: { fill: C.surface, fg: C.danger, stroke: C.dangerBorder },
    ghost: { fill: null, fg: C.muted },
  }[variant || 'primary'];
  var h = small ? 36 : 48;
  return R('Button/' + label, { gap: 6, pad: [0, small ? 14 : 18, 0, small ? 14 : 18], main: 'CENTER', fill: v.fill, stroke: v.stroke, radius: small ? 12 : 14, h: h }, [
    ic ? icon(ic, small ? 17 : 20, v.fg) : null,
    txt(label, { size: small ? 13 : 15, w: 'b', color: v.fg }),
  ]);
}
function wide(n) { return grow(n); }

function card(name, kids, o) {
  o = o || {};
  return grow(V(name, { gap: o.gap || 8, pad: o.pad || [12, 14, 12, 14], fill: o.fill || C.surface, radius: 16, stroke: o.stroke || C.border, sw: o.sw, opacity: o.opacity }, kids));
}

function sectionLabel(s, extra) {
  return grow(R('Section label', { main: 'SPACE_BETWEEN', pad: [6, 6, 0, 6] }, [txt(s, { size: 12.5, w: 's', color: C.faint }), extra || null]));
}

// GuestImport's Field: icon, label above value, chevron.
function field(ic, label, value, placeholder, o) {
  o = o || {};
  return grow(R('Field/' + label, { gap: 12, pad: [12, 14, 12, 14], fill: o.fill }, [
    circleIcon(ic, 36, 19, C.accentTint, C.accent),
    wtxtCol(label, value, placeholder, o),
    icon('chevron', 20, C.faint),
  ]));
}
function wtxtCol(label, value, placeholder, o) {
  var kids = [txt(label, { size: 12, color: C.faint })];
  if (Array.isArray(value)) value.forEach(function (n) { kids.push(n); });
  else kids.push(txt(value, { size: 14.5, w: placeholder ? 'r' : 's', color: placeholder ? C.placeholder : C.text }));
  if (o && o.hint) kids.push(txt(o.hint, { size: 11.5, color: C.faint }));
  return grow(V('Field text', { gap: 1 }, kids));
}
function group(name, rows) {
  var g = grow(V(name, { fill: C.surface, radius: 18, stroke: C.border, clip: true, cross: 'MIN' }, []));
  rows.forEach(function (r, i) {
    if (i) { var d = grow(box('divider', { fill: C.border, h: 1 })); add(g, d); }
    add(g, grow(r));
  });
  return g;
}
function note(ic, s, tone) {
  var t = { info: [C.accentTint, C.accentDark], warn: [C.warningSoft, C.warning], ok: [C.successSoft, C.success] }[tone || 'info'];
  return grow(R('Note', { gap: 8, pad: [10, 12, 10, 12], radius: 12, fill: t[0], cross: 'MIN' }, [icon(ic, 18, t[1]), wtxt(s, { size: 12.5, color: t[1], lh: 20 })]));
}
function input(label, value, placeholder, o) {
  o = o || {};
  return grow(V('Input/' + label, { gap: 6 }, [
    txt(label, { size: 12.5, w: 's', color: C.muted }),
    grow(R('box', { h: 48, pad: [0, 14, 0, 14], radius: 12, fill: C.inputBg, stroke: o.focus ? C.accent : C.border, sw: o.focus ? 1.5 : 1, gap: 8 }, [
      wtxt(value || placeholder, { size: 15, latin: o.latin, w: value ? 'm' : 'r', color: value ? C.text : C.placeholder, align: 'RIGHT' }),
      o.icon ? icon(o.icon, 18, C.faint) : null,
    ])),
    o.hint ? wtxt(o.hint, { size: 11.5, color: C.faint, lh: 18 }) : null,
  ]));
}
function radio(on) {
  var f = box('Radio', { dir: 'HORIZONTAL', main: 'CENTER', cross: 'CENTER', w: 22, h: 22, radius: 11, stroke: on ? C.accent : C.placeholder, sw: 2 });
  if (on) add(f, box('dot', { fill: C.accent, radius: 6, w: 12, h: 12 }));
  return f;
}
function chip(label, on, count) {
  return R('Chip/' + label, { gap: 6, pad: [0, 14, 0, 14], h: 34, radius: 999, fill: on ? C.accent : C.surface, stroke: on ? null : C.border }, [
    txt(label, { size: 13, w: 's', color: on ? '#FFFFFF' : C.text }),
    count !== undefined ? R('count', { pad: [0, 7, 0, 7], radius: 999, fill: on ? '#FFFFFF' : C.accentSoft, h: 20, main: 'CENTER' }, [txt(String(count), { latin: true, size: 11.5, w: 'b', color: on ? C.accent : C.accentDark, lh: 16 })]) : null,
  ]);
}
function searchBox(value) {
  return grow(R('Search', { gap: 8, pad: [0, 14, 0, 14], h: 44, radius: 12, fill: C.surface, stroke: value ? C.accent : C.border }, [
    icon('search', 20, C.faint),
    wtxt(value || 'ابحث برمز المقرر أو رقم الشعبة', { size: 14, latin: !!value, color: value ? C.text : C.placeholder }),
    value ? icon('close', 18, C.faint) : null,
  ]));
}

// "أحد · ثلاثاء  8:00–9:15": the time is its own left-to-right text (Figma reverses ranges inside Arabic).
function when(days, time, o) {
  o = o || {};
  return R('When', { gap: 5 }, [txt(days, { size: o.size || 11.5, color: o.color || C.faint }), txt(time, { latin: true, size: o.size || 11.5, color: o.color || C.faint })]);
}

// ---------- phone frame ----------
var W = 390, H = 844;
function statusBar(dark) {
  var fg = dark ? '#FFFFFF' : C.text;
  return grow(R('Status bar', { h: 44, pad: [0, 26, 0, 26], main: 'SPACE_BETWEEN' }, [
    txt('100%', { latin: true, size: 13, w: 's', color: fg }),
    txt('9:41', { latin: true, size: 15, w: 's', color: fg }),
  ]));
}
function header(title, left, o) {
  o = o || {};
  var t = txt(title, { size: 15, w: 'b', align: 'CENTER' });
  var mid = grow(R('title', { main: 'CENTER' }, [t]));
  return grow(R('Header', { gap: 8, pad: [8, 12, 8, 12], fill: C.surface, main: 'SPACE_BETWEEN' }, [
    o.close ? iconBtn('close', 'muted') : iconBtn('back', 'muted'),
    mid,
    left || box('spacer', { w: 40, h: 40 }),
  ]));
}
function bottomBar(kids) {
  var b = grow(V('Bottom bar', { gap: 8, pad: [12, 16, 28, 16], fill: C.surface, cross: 'MIN' }, []));
  b.strokes = solid(C.border); b.strokeTopWeight = 1; b.strokeBottomWeight = 0; b.strokeLeftWeight = 0; b.strokeRightWeight = 0;
  kids.forEach(function (k) { add(b, grow(k)); });
  return b;
}
function phone(name, o) {
  o = o || {};
  var root = box(name, { w: W, h: H, fill: o.bg || C.bg, clip: true, radius: 28, stroke: '#CBD5E1', cross: 'MIN' });
  add(root, statusBar(o.dark));
  if (o.header) {
    var h = add(root, o.header);
    h.strokes = solid(C.border); h.strokeBottomWeight = 1; h.strokeTopWeight = 0; h.strokeLeftWeight = 0; h.strokeRightWeight = 0;
  }
  var body = box('Body', { gap: o.gap || 10, pad: o.pad || [16, 16, 16, 16], cross: 'MAX', clip: true });
  add(root, body);
  body.layoutSizingHorizontal = 'FILL';
  body.layoutSizingVertical = 'FILL';
  (o.body || []).forEach(function (k) { add(body, k); });
  if (o.bottom) add(root, o.bottom);
  return root;
}

// A sheet over a dimmed screen: the board is the overlay, the sheet sits at the bottom.
function sheetBoard(name, title, kids, bottom) {
  var root = box(name, { w: W, h: H, fill: '#8C96A3', clip: true, radius: 28, stroke: '#CBD5E1', cross: 'MIN', main: 'MAX' });
  var sheet = box('Sheet', { gap: 12, pad: [10, 16, 16, 16], fill: C.surface, cross: 'MAX' });
  sheet.topLeftRadius = 22; sheet.topRightRadius = 22;
  add(root, sheet);
  sheet.layoutSizingHorizontal = 'FILL';
  var handle = R('handle row', { main: 'CENTER' }, [box('handle', { fill: '#CBD5E1', radius: 3, w: 40, h: 5 })]);
  add(sheet, grow(handle));
  add(sheet, grow(R('Sheet title', { main: 'SPACE_BETWEEN' }, [txt(title, { size: 16, w: 'b' }), iconBtn('close', 'muted')])));
  kids.forEach(function (k) { add(sheet, k); });
  if (bottom) add(sheet, grow(bottom));
  add(sheet, box('home indicator space', { h: 14, w: 10 }));
  return root;
}

// ---------- sample data (QU, main campus, male; sections as the portal numbers them) ----------
// The student "me": CS 222, offers 5990, wants 5989.
var S = {
  cs5989: { num: '5989', days: 'أحد · ثلاثاء', time: '8:00–9:15' },
  cs5990: { num: '5990', days: 'اثنين · أربعاء', time: '10:00–11:15' },
  cs5991: { num: '5991', days: 'أحد · ثلاثاء', time: '1:00–2:15' },
  m1642: { num: '1642', days: 'أحد · ثلاثاء · خميس', time: '9:00–9:50' },
  m1643: { num: '1643', days: 'اثنين · أربعاء', time: '11:00–12:15' },
  p1888: { num: '1888', days: 'اثنين · أربعاء', time: '8:00–9:15' },
  ic2269: { num: '2269', days: 'خميس', time: '10:00–11:40' },
  ic2270: { num: '2270', days: 'ثلاثاء', time: '4:00–5:40' },
};

// One side of a swap: «يعرض» (has) or «يريد» (wants).
function side(label, s, hi) {
  var kids = [txt(label, { size: 11.5, w: 's', color: hi ? C.accentDark : C.faint })];
  if (s) {
    kids.push(R('num', { gap: 4 }, [txt('الشعبة', { size: 12, color: C.muted }), txt(s.num, { latin: true, size: 18, w: 'b', color: hi ? C.accentDark : C.text, lh: 24 })]));
    kids.push(when(s.days, s.time));
  } else {
    kids.push(txt('لا شعبة', { size: 15, w: 's', color: C.muted, lh: 24 }));
    kids.push(txt('غير مسجّل في المقرر', { size: 11.5, color: C.faint }));
  }
  return grow(V('Side/' + label, { gap: 2, pad: [8, 10, 8, 10], radius: 12, fill: hi ? C.accentTint : C.surfaceMuted, stroke: hi ? C.accentBorder : null }, kids));
}
function swapArrows() { return circleIcon('swap', 28, 16, C.surface, C.faint); }

function courseTitle(code, name) {
  return grow(V('Course', { gap: 0 }, [txt(code, { latin: true, size: 15, w: 'b', lh: 20 }), txt(name, { size: 12.5, color: C.muted })]));
}

// A posted request as other students see it. match: 'direct' | 'has' | null
function requestCard(r) {
  var topTag = r.match === 'direct' ? tag('تبديل مباشر', 'ok') : r.match === 'has' ? tag('يعرض الشعبة التي تريدها', 'accent') : null;
  return card('Request/' + r.code, [
    grow(R('top', { main: 'SPACE_BETWEEN', cross: 'MIN', gap: 8 }, [courseTitle(r.code, r.name), topTag])),
    grow(R('sides', { gap: 6 }, [side('يعرض', r.has, r.match), swapArrows(), side('يريد', r.want, r.match === 'direct')])),
    grow(R('bottom', { main: 'SPACE_BETWEEN' }, [
      R('ago', { gap: 4 }, [icon('clock', 14, C.faint), txt(r.ago, { size: 12, color: C.faint })]),
      button('واتساب', 'chat', 'whatsapp', true),
    ])),
  ], { stroke: r.match === 'direct' ? C.successBar : C.border, sw: r.match === 'direct' ? 1.5 : 1 });
}

function campusCard() {
  return grow(R('Campus card', { gap: 10, pad: [10, 14, 10, 12], radius: 16, fill: C.surface, stroke: C.border }, [
    image(QU_HASH, 64, 20, 'QU logo'),
    grow(V('where', { gap: 0 }, [txt('جامعة القصيم', { size: 14, w: 's' }), txt('مقر الجامعة الرئيس طلاب', { size: 12, color: C.muted })])),
    txt('تغيير', { size: 13, w: 's', color: C.accent }),
  ]));
}

function myRequestsBtn(n) {
  return R('Button/طلباتي', { gap: 6, pad: [0, 12, 0, 10], h: 36, radius: 999, fill: C.accentTint }, [
    icon('list', 18, C.accent),
    txt('طلباتي', { size: 13, w: 's', color: C.accent }),
    R('count', { pad: [0, 6, 0, 6], radius: 999, fill: C.accent, h: 18, main: 'CENTER' }, [txt(String(n), { latin: true, size: 11, w: 'b', color: '#FFFFFF', lh: 14 })]),
  ]);
}

// ---------- screens ----------
function sHomeTile() {
  function tile(ic, label, badge, on) {
    return grow(V('Tile/' + label, { gap: 10, pad: [14, 14, 14, 14], radius: 18, fill: C.surface, stroke: on ? C.accent : C.border, sw: on ? 2 : 1 }, [
      grow(R('top', { main: 'SPACE_BETWEEN', cross: 'MIN' }, [circleIcon(ic, 42, 22, C.accentTint, C.accent), badge ? tag(badge, 'solid') : null])),
      txt(label, { size: 14.5, w: 'b' }),
    ]));
  }
  return phone('1 · Home: the new tile', {
    body: [
      txt('الرئيسية', { size: 20, w: 'b' }),
      grow(R('row 1', { gap: 10 }, [tile('bell', 'مراقبة الشعب', null), tile('swap', 'تبديل الشعب', 'جديد', true)])),
      grow(R('row 2', { gap: 10 }, [tile('calc', 'حساب المعدل', null), tile('book', 'دليل الطالب', null)])),
    ],
  });
}

function sUniversity(title, name) {
  var qu = grow(V('University/QU', { gap: 10, pad: [18, 14, 14, 14], radius: 18, fill: C.surface, stroke: C.accent, sw: 2, cross: 'CENTER' }, [
    image(QU_HASH, 150, 45, 'QU logo'),
    txt('جامعة القصيم', { size: 14.5, w: 'b', align: 'CENTER' }),
  ]));
  var soon = grow(V('More soon', { gap: 8, pad: [18, 14, 14, 14], radius: 18, fill: C.surfaceMuted, stroke: C.border, cross: 'CENTER', main: 'CENTER' }, [
    circleIcon('school', 44, 22, C.surface, C.faint),
    txt('جامعات أخرى قريبًا', { size: 13, color: C.muted, align: 'CENTER' }),
  ]));
  return phone(name || '2 · Choose the university', {
    header: header(title || 'تبديل الشعب'),
    gap: 14,
    body: [
      V('intro', { gap: 4 }, [txt('اختر جامعتك', { size: 18, w: 'b' }), txt('ثم المقر، لترى طلبات التبديل فيه وتضيف طلبك.', { size: 13, color: C.muted })]),
      grow(R('grid', { gap: 10, cross: 'MIN' }, [qu, soon])),
    ],
  });
}

function sCampus() {
  var names = [
    'مقر الجامعة الرئيس طلاب', 'مقر الجامعة الرئيس طالبات', 'كليتي الشريعة واللغة العربية', 'مقر الجامعة في مدينة بريدة طالبات',
    'مقر الجامعة في محافظة عنيزة طلاب', 'مقر الجامعة في محافظة عنيزة طالبات', 'مقر الجامعة في محافظة الرس طلاب', 'مقر الجامعة في محافظة الرس طالبات',
    'مقر الجامعة في محافظة المذنب طلاب', 'مقر الجامعة في محافظة البكيرية طلاب',
  ];
  var rows = names.map(function (n, i) {
    return R('Campus/' + n, { gap: 12, pad: [13, 14, 13, 14] }, [radio(i === 0), wtxt(n, { size: 14, w: i === 0 ? 's' : 'r' })]);
  });
  return phone('3 · Choose the campus (مقر)', {
    header: header('اختر المقر'),
    body: [
      grow(R('uni', { gap: 8 }, [image(QU_HASH, 64, 20, 'QU logo'), wtxt('جامعة القصيم', { size: 14, w: 's' })])),
      searchBox(null),
      group('Campuses', rows),
    ],
    bottom: bottomBar([button('متابعة', null, 'primary')]),
  });
}

var CS = { code: 'CS 222', name: 'هياكل البيانات' };
function sList() {
  return phone('4 · Swap list (the campus)', {
    header: header('تبديل الشعب', R('actions', { gap: 6 }, [myRequestsBtn(2), iconBtn('add', 'soft')])),
    body: [
      campusCard(),
      searchBox(null),
      R('filters', { gap: 8 }, [chip('الكل', true, 24), chip('تناسبني', false, 2)]),
      sectionLabel('تناسب طلبك في CS 222'),
      requestCard({ code: CS.code, name: CS.name, has: S.cs5989, want: S.cs5990, ago: 'قبل 25 د', match: 'direct' }),
      requestCard({ code: CS.code, name: CS.name, has: S.cs5989, want: S.cs5991, ago: 'قبل 3 س', match: 'has' }),
      sectionLabel('كل الطلبات'),
      requestCard({ code: 'MATH 204', name: 'المعادلات التفاضلية', has: S.m1642, want: S.m1643, ago: 'قبل ساعة' }),
      requestCard({ code: 'PHYS 101', name: 'فيزياء عامة 1', has: null, want: S.p1888, ago: 'أمس' }),
    ],
  });
}

function sSearch() {
  return phone('5 · Search, no request for it', {
    header: header('تبديل الشعب', R('actions', { gap: 6 }, [myRequestsBtn(2), iconBtn('add', 'soft')])),
    body: [
      campusCard(),
      searchBox('IC 103'),
      R('filters', { gap: 8 }, [chip('الكل', true, 0), chip('تناسبني', false, 0)]),
      grow(V('Empty', { gap: 10, pad: [36, 16, 16, 16], cross: 'CENTER' }, [
        circleIcon('swap', 56, 26, C.accentTint, C.accent),
        txt('لا توجد طلبات لـ IC 103 في مقرك', { size: 15, w: 'b', align: 'CENTER' }),
        wtxt('أضف طلبك، ونخبرك عندما يعرض أحد الشعبة التي تريدها.', { size: 13, color: C.muted, align: 'CENTER' }),
        button('أضف طلبًا', 'add', 'primary'),
      ])),
    ],
  });
}

function formBody(filled) {
  var wantVal = filled
    ? [R('v', { gap: 6 }, [txt('CS 222', { latin: true, size: 14.5, w: 's' }), txt('· الشعبة', { size: 14.5, w: 's' }), txt('5989', { latin: true, size: 14.5, w: 's' })]), when(S.cs5989.days, S.cs5989.time)]
    : 'اختر المقرر والشعبة';
  var haveVal = filled
    ? [R('v', { gap: 6 }, [txt('الشعبة', { size: 14.5, w: 's' }), txt('5990', { latin: true, size: 14.5, w: 's' })]), when(S.cs5990.days, S.cs5990.time)]
    : 'اختياري';
  return [
    sectionLabel('أين'),
    group('Where', [
      field('place', 'المقر', 'جامعة القصيم · مقر الجامعة الرئيس طلاب', false),
      field('book', 'التخصص', 'الحاسب · علوم الحاسب', false, { hint: 'لعرض شعب مقررات تخصصك' }),
    ]),
    sectionLabel('الشعب'),
    group('Sections', [
      field('swap', 'الشعبة التي تريدها', wantVal, !filled),
      field('person', 'شعبتك الحالية', haveVal, !filled, { hint: filled ? null : 'اتركها فارغة إن لم تكن مسجّلًا في المقرر' }),
    ]),
    sectionLabel('للتواصل'),
    grow(V('Contact', { gap: 0, pad: [14, 14, 14, 14], fill: C.surface, radius: 18, stroke: C.border }, [
      input('رقم واتساب', filled ? '05X XXX XXXX' : null, '05XXXXXXXX', { latin: !!filled, icon: 'phone', hint: 'يظهر عند الضغط على «واتساب» في طلبك فقط. نحفظه لطلباتك القادمة.' }),
    ])),
    note('info', 'يختفي طلبك من القائمة عند «تم التبديل» أو الحذف من «طلباتي».', 'info'),
  ];
}
function sAddEmpty() {
  return phone('6 · New request (empty)', {
    header: header('طلب تبديل جديد', null, { close: true }),
    body: formBody(false),
    bottom: bottomBar([button('نشر الطلب', null, 'primary')]),
  });
}
function sAddFilled() {
  return phone('9 · New request (filled)', {
    header: header('طلب تبديل جديد', null, { close: true }),
    body: formBody(true),
    bottom: bottomBar([button('نشر الطلب', 'check', 'primary')]),
  });
}

function sectionRow(s, on, status, who) {
  return grow(R('Section/' + s.num, { gap: 12, pad: [10, 12, 10, 12], radius: 12, fill: on ? C.accentTint : null, stroke: on ? C.accentBorder : null }, [
    radio(on),
    grow(V('info', { gap: 1 }, [
      R('n', { gap: 6 }, [txt('الشعبة', { size: 13.5, w: 's' }), txt(s.num, { latin: true, size: 14, w: 'b' })]),
      when(s.days, s.time),
      txt(who, { size: 11.5, color: C.faint }),
    ])),
    status === 'open' ? tag('مفتوحة', 'ok') : tag('مغلقة', 'danger'),
  ]));
}
function courseRow(code, name, count, open) {
  return grow(R('Course/' + code, { gap: 10, pad: [12, 12, 12, 12], radius: 12, fill: open ? C.surfaceMuted : null }, [
    grow(V('t', { gap: 0 }, [txt(code, { latin: true, size: 14, w: 'b' }), txt(name + ' · ' + count + ' شعب', { size: 12, color: C.muted })])),
    icon(open ? 'down' : 'chevron', 20, C.faint),
  ]));
}
function sPicker() {
  return sheetBoard('7 · Pick the section you want', 'الشعبة التي تريدها', [
    searchBox(null),
    courseRow('IC 103', 'الثقافة الإسلامية 3', 6, false),
    courseRow('CS 222', 'هياكل البيانات', 3, true),
    grow(V('CS 222 sections', { gap: 4, pad: [0, 8, 0, 0] }, [
      sectionRow(S.cs5989, true, 'closed', 'د. أحمد السالم'),
      sectionRow(S.cs5990, false, 'open', 'د. خالد العتيبي'),
      sectionRow(S.cs5991, false, 'open', 'د. فهد الحربي'),
    ])),
    courseRow('MATH 204', 'المعادلات التفاضلية', 4, false),
    grow(R('manual', { gap: 6, main: 'CENTER', pad: [8, 0, 4, 0] }, [icon('keyboard', 18, C.accent), txt('لم تجد الشعبة؟ أدخلها يدويًا', { size: 13.5, w: 's', color: C.accent })])),
  ], button('اختيار الشعبة 5989', null, 'primary'));
}
function sManual() {
  return sheetBoard('8 · Type the section by hand', 'إدخال يدوي', [
    wtxt('للمقررات التي ليست في صفحة تخصصك. لن نعرض وقت الشعبة لأنها ليست في القائمة.', { size: 13, color: C.muted, lh: 20 }),
    input('رمز المقرر', 'ENG 102', 'مثال: CS 222', { latin: true, focus: true }),
    input('رقم الشعبة', '3317', 'مثال: 5989', { latin: true }),
  ], button('تم', null, 'primary'));
}

function myCard(r) {
  var done = r.done;
  var sides = grow(R('sides', { gap: 6 }, [side('تعرض', r.has, false), swapArrows(), side('تريد', r.want, false)]));
  var kids = [
    grow(R('top', { main: 'SPACE_BETWEEN', cross: 'MIN' }, [courseTitle(r.code, r.name), done ? tag('تم التبديل', 'muted') : tag('نشط', 'ok')])),
    sides,
  ];
  if (done) {
    kids.push(grow(R('meta', { main: 'SPACE_BETWEEN' }, [txt(r.meta, { size: 12, color: C.faint }), txt('حذف', { size: 13, w: 's', color: C.danger })])));
  } else {
    kids.push(grow(R('meta', { main: 'SPACE_BETWEEN' }, [
      R('ago', { gap: 4 }, [icon('clock', 14, C.faint), txt(r.meta, { size: 12, color: C.faint })]),
      r.matches ? tag(r.matches, 'accent') : txt('لا يوجد ما يناسبه بعد', { size: 12, color: C.faint }),
    ])));
    kids.push(grow(R('actions', { gap: 8 }, [wide(button('تم التبديل', 'check', 'success', true)), wide(button('حذف', 'delete', 'danger', true))])));
  }
  return card('My request/' + r.code, kids, { opacity: done ? 0.75 : 1 });
}
function sMine() {
  return phone('10 · طلباتي (my requests)', {
    header: header('طلباتي'),
    body: [
      sectionLabel('نشطة · تظهر لطلاب مقرك'),
      myCard({ code: CS.code, name: CS.name, has: S.cs5990, want: S.cs5989, meta: 'نُشر قبل يومين', matches: '2 يناسبانك ←' }),
      myCard({ code: 'IC 103', name: 'الثقافة الإسلامية 3', has: S.ic2269, want: S.ic2270, meta: 'نُشر اليوم' }),
      sectionLabel('مكتملة · لا يراها غيرك'),
      myCard({ code: 'MATH 204', name: 'المعادلات التفاضلية', has: S.m1643, want: S.m1642, meta: 'تم التبديل في 10 ديسمبر', done: true }),
    ],
  });
}

function sConfirm() {
  var root = box('11 · «تم التبديل» confirmation', { w: W, h: H, fill: '#8C96A3', clip: true, radius: 28, stroke: '#CBD5E1', main: 'CENTER', cross: 'CENTER', pad: [0, 28, 0, 28] });
  var d = grow(V('Dialog', { gap: 10, pad: [22, 20, 18, 20], radius: 22, fill: C.surface, cross: 'CENTER' }, [
    circleIcon('check', 52, 28, C.successSoft, C.success),
    txt('هل تم التبديل؟', { size: 17, w: 'b', align: 'CENTER' }),
    wtxt('نخفي طلب CS 222 عن الطلاب ويبقى عندك في «مكتملة». لن تصلك إشعارات عنه.', { size: 13.5, color: C.muted, align: 'CENTER', lh: 21 }),
    grow(R('buttons', { gap: 8, pad: [6, 0, 0, 0] }, [wide(button('نعم، تم', null, 'primary')), wide(button('إلغاء', null, 'outline'))])),
  ]));
  add(root, d);
  return root;
}

function sNotification() {
  var root = box('12 · Match notification', { w: W, h: H, fill: '#16324A', clip: true, radius: 28, stroke: '#CBD5E1', cross: 'CENTER' });
  add(root, statusBar(true));
  add(root, V('clock', { pad: [30, 0, 30, 0], cross: 'CENTER' }, [txt('9:41', { latin: true, size: 72, w: 'm', color: '#FFFFFF', align: 'CENTER', lh: 86 }), txt('الأحد 14 ديسمبر', { size: 16, color: '#FFFFFF', align: 'CENTER' })]));
  var appIcon = image(ICON_HASH, 38, 38, 'QU Student icon', 9);
  var banner = R('Notification', { gap: 10, pad: [12, 14, 12, 14], radius: 20, fill: '#FFFFFF', op: 0.94, cross: 'MIN', w: W - 24 }, [
    appIcon,
    grow(V('text', { gap: 1 }, [
      grow(R('app line', { main: 'SPACE_BETWEEN' }, [txt('QU Student', { latin: true, size: 12, color: C.faint }), txt('الآن', { size: 12, color: C.faint })])),
      txt('وجدنا تبديلًا مباشرًا لشعبتك', { size: 14.5, w: 'b' }),
      wtxt('طالب في مقرك يعرض الشعبة 5989 في هياكل البيانات ويريد شعبتك 5990. اضغط للتواصل معه.', { size: 13, color: C.muted, lh: 20 }),
    ])),
  ]);
  add(root, banner);
  return root;
}

// ---------- read me ----------
function notes() {
  var f = V('Read me', { w: 620, gap: 14, pad: [32, 32, 32, 32], fill: '#FFFFFF', radius: 24, stroke: C.border, cross: 'MIN' }, []);
  function h(s) { add(f, txt(s, { latin: true, size: 20, w: 'b', align: 'LEFT' })); }
  function p(s) { var t = txt(s, { latin: true, size: 14, color: C.muted, align: 'LEFT', lh: 22 }); add(f, t); t.layoutSizingHorizontal = 'FILL'; t.textAutoResize = 'HEIGHT'; }
  add(f, txt('QU Student — «تبديل الشعب» (swap sections)', { latin: true, size: 26, w: 'b', align: 'LEFT' }));
  p('Design for review, 13 Dec 2026. Nothing is built yet. Phone screens, Arabic, the app\'s own colours and fields.');
  h('Flow');
  p('Home tile «تبديل الشعب» → choose the university (Qassim only for now) → choose the campus (مقر) → the campus\'s swap list. University and campus are remembered; «تغيير» on the list changes them.');
  h('A request');
  p('Course + the section you want (required) + your current section (optional: leave it empty if you are not registered in the course) + a WhatsApp number. Sections are picked from the major\'s offered-courses list (same fields as the watch page); «لم تجد الشعبة؟ أدخلها يدويًا» types the course code and section number by hand.');
  h('Matching');
  p('«تبديل مباشر» (green): they offer the section you want AND want the section you offer. You get a push notification and it is shown first.\n«يعرض الشعبة التي تريدها» (teal): they offer the section you want but want another one. Shown first under «تناسبني», no notification. If you offer nothing, every request offering your wanted section counts as a match and notifies you.');
  h('Contact');
  p('The «واتساب» button opens WhatsApp with a ready message, e.g. «السلام عليكم، شفت طلبك في QU Student لتبديل شعبة CS 222: أنت تعرض 5989 وأنا أعرض 5990. نبدّل؟». The number itself is not printed on the card.');
  h('طلباتي');
  p('«تم التبديل» hides the request from everyone and moves it to «مكتملة» (only you see it). «حذف» removes it everywhere. Completed requests never show in the list other students see.');
  h('Open points (please decide)');
  p('1. Should a request disappear on its own after some time (e.g. 14 days, or when the term\'s add/drop week ends)?\n2. One wanted section per request (as drawn), or allow several («أريد 5989 أو 5991»)?\n3. A «إبلاغ» (report) option on cards for fake requests?');
  return f;
}

function label(s, x, y) {
  var t = txt(s, { latin: true, size: 28, w: 'b', align: 'LEFT' });
  t.x = x; t.y = y;
  return t;
}

// ---------- v2 (13 Dec, late): swap = مقر → all requests + filter; watch = 5 empty filters ----------
var COLLEGES = ['الحاسب', 'الهندسة', 'العلوم', 'الصيدلة', 'الأعمال والاقتصاد', 'التربية', 'الشريعة والدراسات الإسلامية', 'العلوم الطبية التطبيقية'];

function campusCardV2() {
  return grow(R('Campus card', { gap: 10, pad: [10, 14, 10, 12], radius: 16, fill: C.surface, stroke: C.border }, [
    image(QU_HASH, 64, 20, 'QU logo'),
    grow(V('where', { gap: 0 }, [txt('جامعة القصيم', { size: 14, w: 's' }), txt('مقر الجامعة الرئيس طلاب', { size: 12, color: C.muted })])),
    txt('تغيير', { size: 13, w: 's', color: C.accent }),
  ]));
}
function filterBtn(n) {
  return R('Button/filter', { gap: 6, pad: [0, 12, 0, 12], h: 44, radius: 12, fill: n ? C.accent : C.surface, stroke: n ? null : C.border }, [
    icon('tune', 20, n ? '#FFFFFF' : C.text),
    n ? R('count', { pad: [0, 6, 0, 6], radius: 999, fill: '#FFFFFF', h: 18, main: 'CENTER' }, [txt(String(n), { latin: true, size: 11, w: 'b', color: C.accent, lh: 14 })]) : null,
  ]);
}
function activeChip(label) {
  return R('Active filter/' + label, { gap: 6, pad: [0, 12, 0, 10], h: 32, radius: 999, fill: C.accentTint, stroke: C.accentBorder }, [txt(label, { size: 12.5, w: 's', color: C.accentDark }), icon('close', 14, C.accentDark)]);
}
function requestCardV2(r, college) {
  var c = requestCard(r);
  var t = txt('كلية ' + college, { size: 11.5, color: C.faint });
  c.insertChild(1, t);
  return c;
}

function sV2List(filtered) {
  var body = [
    campusCardV2(),
    grow(R('search row', { gap: 8 }, [searchBox(null), filterBtn(filtered ? 2 : 0)])),
  ];
  if (filtered) body.push(R('active', { gap: 8 }, [activeChip('الكلية: الحاسب'), activeChip('المقرر: CS 222')]));
  body.push(R('filters', { gap: 8 }, [chip('الكل', true, filtered ? 3 : 24), chip('تناسبني', false, 1)]));
  if (filtered) {
    body.push(sectionLabel('تناسب طلبك في CS 222'));
    body.push(requestCardV2({ code: CS.code, name: CS.name, has: S.cs5989, want: S.cs5990, ago: 'قبل 25 د', match: 'direct' }, 'الحاسب'));
    body.push(sectionLabel('كل الطلبات'));
    body.push(requestCardV2({ code: CS.code, name: CS.name, has: S.cs5991, want: S.cs5989, ago: 'قبل ساعة' }, 'الحاسب'));
  } else {
    body.push(sectionLabel('كل الطلبات في المقر'));
    body.push(requestCardV2({ code: 'MATH 204', name: 'المعادلات التفاضلية', has: S.m1642, want: S.m1643, ago: 'قبل 10 د' }, 'العلوم'));
    body.push(requestCardV2({ code: CS.code, name: CS.name, has: S.cs5989, want: S.cs5990, ago: 'قبل 25 د', match: 'direct' }, 'الحاسب'));
  }
  return phone(filtered ? 'S3 · Filtered: college الحاسب + course CS 222' : 'S1 · All requests on the مقر (after choosing it)', {
    header: header('تبديل الشعب', R('actions', { gap: 6 }, [myRequestsBtn(1), iconBtn('add', 'soft')])),
    body: body,
  });
}

function checkRow(label, on, sub) {
  var box1 = box('Check', { dir: 'HORIZONTAL', main: 'CENTER', cross: 'CENTER', w: 22, h: 22, radius: 6, fill: on ? C.accent : null, stroke: on ? null : C.placeholder, sw: 2 });
  if (on) add(box1, icon('check', 16, '#FFFFFF'));
  return R('Option/' + label, { gap: 12, pad: [11, 12, 11, 12], radius: 12, fill: on ? C.accentTint : null }, [box1, grow(V('t', { gap: 0 }, [txt(label, { size: 14, w: on ? 's' : 'r', latin: /^[A-Z]/.test(label) }), sub ? txt(sub, { size: 11.5, color: C.faint }) : null]))]);
}
function accordionHead(label, summary, open) {
  return grow(R('Section/' + label, { gap: 10, pad: [12, 12, 12, 12], radius: 12, fill: C.surfaceMuted }, [
    grow(V('t', { gap: 0 }, [txt(label, { size: 14, w: 'b' }), txt(summary, { size: 12, color: summary.indexOf('الكل') === 0 ? C.faint : C.accentDark, latin: false })])),
    icon(open ? 'down' : 'chevron', 20, C.faint),
  ]));
}
function sV2FilterSheet() {
  return sheetBoard('S2 · Filter sheet: one section open at a time', 'تصفية الطلبات', [
    accordionHead('الكلية', 'الحاسب', true),
    grow(V('colleges', { gap: 2, pad: [0, 6, 0, 0] }, COLLEGES.slice(0, 5).map(function (c, i) { return grow(checkRow(c, i === 0, i === 0 ? '9 طلبات' : (3 + i) + ' طلبات')); }))),
    accordionHead('المقرر', 'CS 222', false),
    wtxt('افتح قسمًا ليُغلق الآخر. يظهر تحت كل قسم ما اخترته منه.', { size: 12, color: C.faint }),
  ], R('sheet buttons', { gap: 8 }, [wide(button('عرض 3 طلبات', null, 'primary')), wide(button('مسح', null, 'outline'))]));
}

function sV2Add(filled) {
  var where = group('Where', [
    field('place', 'المقر', 'جامعة القصيم · مقر الجامعة الرئيس طلاب', false, { hint: 'من صفحة الطلبات' }),
    field('layers', 'الدرجة العلمية', filled ? 'بكالوريوس' : 'اختر الدرجة العلمية', !filled),
    field('school', 'الكلية', filled ? 'الحاسب' : 'اختر الكلية', !filled),
    field('book', 'التخصص', filled ? 'علوم الحاسب' : 'اختر الكلية أولًا', !filled),
  ]);
  var wantVal = filled ? [R('v', { gap: 6 }, [txt('الشعبة', { size: 14.5, w: 's' }), txt('5989', { latin: true, size: 14.5, w: 's' }), txt('· CS 222', { latin: true, size: 14.5, w: 's' })]), when(S.cs5989.days, S.cs5989.time)] : 'اختر التخصص أولًا، أو أدخلها يدويًا';
  return phone(filled ? 'S5 · New request, chosen by the student' : 'S4 · New request (all empty)', {
    header: header('طلب تبديل جديد', null, { close: true }),
    body: [
      sectionLabel('أين'),
      where,
      sectionLabel('الشعب'),
      group('Sections', [field('swap', 'الشعبة التي تريدها', wantVal, !filled), field('person', 'شعبتك الحالية', 'اختياري', true)]),
      sectionLabel('للتواصل'),
      grow(V('Contact', { pad: [14, 14, 14, 14], fill: C.surface, radius: 18, stroke: C.border }, [input('رقم واتساب', null, '05XXXXXXXX', { icon: 'phone' })])),
    ],
    bottom: bottomBar([button('نشر الطلب', null, 'primary')]),
  });
}

function sV2Watch(filled) {
  return phone(filled ? 'W2 · Watch: 5 filters chosen' : 'W1 · Watch: 5 empty filters (first visit and «تغيير»)', {
    header: header('مراقبة الشعب'),
    body: [
      wtxt('اختر كل حقل بنفسك، ونراقب الشعب من صفحة المقررات المطروحة في جامعة القصيم، بدون تسجيل الدخول.', { size: 13, color: C.muted, lh: 20 }),
      group('Filters', [
        field('place', 'المقر', filled ? 'مقر الجامعة الرئيس طلاب' : 'اختر المقر', !filled),
        field('layers', 'الدرجة العلمية', filled ? 'بكالوريوس' : 'اختر الدرجة العلمية', !filled),
        field('school', 'الكلية', filled ? 'الحاسب' : 'اختر المقر والدرجة أولًا', !filled),
        field('book', 'التخصص', filled ? 'علوم الحاسب' : 'اختر الكلية أولًا', !filled),
        field('clock', 'الفصل الدراسي', filled ? 'الفصل الثاني 1448' : 'اختر التخصص أولًا', !filled),
      ]),
      note('info', 'لا نختار عنك شيئًا. نتحقق كل 5 دقائق ونخبرك بما تختاره.', 'info'),
    ],
    bottom: bottomBar([button('عرض المقررات', 'book', 'primary')]),
  });
}

function v2Notes() {
  var f = V('Read me · v2', { w: 620, gap: 12, pad: [32, 32, 32, 32], fill: '#FFFFFF', radius: 24, stroke: C.border, cross: 'MIN' }, []);
  function h(s) { add(f, txt(s, { latin: true, size: 20, w: 'b', align: 'LEFT' })); }
  function p(s) { var t = txt(s, { latin: true, size: 14, color: C.muted, align: 'LEFT', lh: 22 }); add(f, t); t.layoutSizingHorizontal = 'FILL'; t.textAutoResize = 'HEIGHT'; }
  add(f, txt('Swap and watch — v2 (13 Dec, late)', { latin: true, size: 26, w: 'b', align: 'LEFT' }));
  p('From your notes on the first college-first boards.');
  h('Swap');
  p('University (as on the "Swap sections" page, board 2) → مقر (board 3) → S1: every request on that مقر, each card naming its college. The filter icon beside the search opens S2: الكلية and المقرر as two collapsible sections, one open at a time, each showing what is chosen (several of each allowed; counts are requests on this مقر). S3: filtered, with the active filters as chips (× removes one). «+» → S4/S5: المقر fixed; الدرجة، الكلية، التخصص start empty; the request keeps the college you chose, so the college filter finds it.');
  h('Watch');
  p('W0: the university first (Qassim only for now), like the swap. W1: one screen, five filters, all empty every time (first visit and «تغيير»): المقر، الدرجة العلمية، الكلية، التخصص، الفصل. «عرض المقررات» once all five are chosen, then the course picker as today. W2: chosen.');
  h('Nothing pre-chosen');
  p('No field is filled from the last import, the watch page or a previous visit.');
  return f;
}

async function drawCollegePage() {
  var old = figma.root.children.find(function (p) { return p.name === 'College first'; });
  var PAGE = 'Swap and watch v2';
  var page = figma.root.children.find(function (p) { return p.name === PAGE; });
  if (!page) { page = figma.createPage(); page.name = PAGE; }
  await figma.setCurrentPageAsync(page);
  if (old && old !== page) old.remove();
  page.children.slice().forEach(function (n) { n.remove(); });
  var made = [];
  var cover = v2Notes(); cover.x = 0; cover.y = 0; made.push(cover);
  var X0 = 700, GAP = 60, ROW = 1040;
  var rows = [
    ['Swap: مقر → all requests + filter (department, course)', [function () { return sV2List(false); }, sV2FilterSheet, function () { return sV2List(true); }, function () { return sV2Add(false); }, function () { return sV2Add(true); }]],
    ['Watch: university → 5 empty filters', [function () { return sUniversity('مراقبة الشعب', 'W0 · Watch: choose the university first'); }, function () { return sV2Watch(false); }, function () { return sV2Watch(true); }]],
  ];
  rows.forEach(function (r, ri) {
    var y = ri * ROW;
    page.appendChild(label(r[0], X0, y - 40));
    r[1].forEach(function (fn, k) { var f = fn(); f.x = X0 + k * (W + GAP); f.y = y + 60; made.push(f); });
  });
  made.forEach(function (n) { n.exportSettings = [{ format: 'PNG', suffix: '', constraint: { type: 'SCALE', value: 1 } }]; });
  figma.viewport.scrollAndZoomIntoView(made);
  return made.length;
}

async function main() {
  await pickFonts();
  ICON_HASH = figma.createImage(figma.base64Decode(ICON_B64)).hash;
  QU_HASH = figma.createImage(figma.base64Decode(QU_B64)).hash;

  var PAGE = 'Swap sections';
  var page = figma.root.children.find(function (p) { return p.name === PAGE; });
  if (!page) {
    page = figma.currentPage.children.length === 0 ? figma.currentPage : figma.createPage();
    page.name = PAGE;
  }
  await figma.setCurrentPageAsync(page);
  page.children.slice().forEach(function (n) { n.remove(); });

  var made = [];
  var cover = notes();
  cover.x = 0; cover.y = 0;
  made.push(cover);

  var X0 = 700, GAP = 60, ROW = 1040;
  var rows = [
    ['Get in', [sHomeTile, sUniversity, sCampus]],
    ['Browse', [sList, sSearch]],
    ['Add a request', [sAddEmpty, sPicker, sManual, sAddFilled]],
    ['My requests and matches', [sMine, sConfirm, sNotification]],
  ];
  rows.forEach(function (r, ri) {
    var y = ri * ROW;
    var l = label(r[0], X0, y - 40);
    page.appendChild(l);
    r[1].forEach(function (fn, i) {
      var f = fn();
      f.x = X0 + i * (W + GAP);
      f.y = y + 60;
      made.push(f);
    });
  });
  made.forEach(function (n) { n.exportSettings = [{ format: 'PNG', suffix: '', constraint: { type: 'SCALE', value: 1 } }]; });
  var more = await drawCollegePage();
  return made.length + ' + ' + more;
}

main().then(
  function (n) { figma.closePlugin('Drew ' + n + ' boards (fonts: ' + AR.r.family + ' / ' + LA.r.family + ')'); },
  function (e) { figma.closePlugin('Error: ' + (e && e.message ? e.message : e)); }
);
