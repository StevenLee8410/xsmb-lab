/* XSMB Game Lab — luồng giao diện: vẽ cây widget GỐC (JSON từ Python trong Web Worker) thành DOM,
   gửi thao tác người dùng về Python, hộp thoại / tấm dưới / thông báo, lưu bền dữ liệu
   (IndexedDB của trình duyệt + kho riêng tư trên tài khoản Claude). */
{
'use strict';
const $ = (id) => document.getElementById(id);
/* MODE 'artifact' = trang artifact trong Claude; 'pwa' = bản chạy độc lập (GitHub Pages…), app chọn qua ?app= */
const MODE = window.__MODE__ || 'artifact';
const APP = MODE === 'pwa' ? (new URLSearchParams(location.search).get('app') || 'gamelab') : 'gamelab';
const APP_INFO = {
  gamelab: ['Game Lab', 'XSMB Game Lab v6.0', 'Trainer · PHÂN TÍCH ĐẠI NÃO (gộp RUN ANALYZER) · 🎯 3 / 5 cặp lộn (luật v5.4) · 🐣 nuôi · 🐤 nuôi tiếp · 🚦 phễu · 🎰 đủ dàn kề đầu + đuôi (GỘP 7+7 · V5.6: gộp 7 chạm yếu 2 dãy · đủ 4 phía) · 🧮 lọc lại dàn 2 chu trình (≤ 5 cặp → ≤ 10 lô đơn xếp theo điểm; cầu không lộn 3 · 4 · ≥ 5 kỳ) + đồng thuận các khâu trước + 🚦 VÀO (nhóm điểm cao) · 🔗 ghép xiên 2 lô đơn · ⏱ phiên 30 kỳ · 📋 phiếu kỳ tới + hoà vốn · 📒 sổ phiếu · 🏟 đấu trường + 🆚 mọi cách chơi · 🔬 máy dò lệch (tự học lại Đại Não Lô qua cổng chặt) · chuỗi tự động TẮT (chỉ 🐤) / BẬT (cả 🐣) · 📅 khung 3 kỳ (2 – 5 lô) + 🔄 dàn 🧮 tự vào 👥 cặp được khuyên → 🔍 phân tích (chấm số khuyên + số lộn bằng thuật toán mọi khâu) → 👣 VÀO 1 · 2 · 3 lô đủ 3 lớp (hạng ≤ 10 → cầu VT → TSĐ %) nuôi 3 kỳ, lô hoặc lộn về là xoá → 🧮 lọc lại dàn khuyên (luôn đủ 7 lô) → 🔗 2 khung ghép xiên đầy đủ + ⏱ nhịp nuôi · 💼 vốn chơi + 📒 sổ khung · ⚙ thiết lập tay (bỏ / không bỏ lô rơi riêng 🎯 · 🎰 · 🧮) · tab 2: TOP 9 SUMS 3 lớp v5.2 + ⭐ Dàn Tối ưu V5.2 · kiểm chứng trò chơi · tạo dàn số 3D · 4D.'],
  workstation: ['Workstation Lab', 'XSMB Workstation Lab v11.7', '📥 Tải dữ liệu (GitHub + dán hàng loạt) · Workstation v10.21 (tab 3: 3 – 4 cặp lộn TSĐ-A · 🐣 nuôi · 🐤 nuôi tiếp · ⭐ cầu ổn định; tab 2 · 3 · 4 chỉ phân tích 30 kỳ mới nhất, Trainer 60 kỳ) + Bí Thuật Lab v1.4 — Trainer · Analyzer · Đại Não lô / đặc biệt · ghép xiên 2 · tạo dàn số.'],
}[APP] || ['XSMB', 'XSMB', ''];
const W = new Worker('worker.js');
function fileLabel(n) {
  if (n === 'pyodide.asm.wasm') return 'lõi Python';
  if (n === 'python_stdlib.zip') return 'thư viện chuẩn Python';
  if (n.endsWith('.whl')) return n.split('-')[0].replace('_', '-');
  if (n.endsWith('.py.txt') || n === 'manifest.json' || n.endsWith('.bin')) return 'mã ' + APP_INFO[0];
  return n;
}
const N = new Map();               // nid → khung ngoài (div.n) — ổn định suốt vòng đời widget
const LAYERS = [];                 // lớp phủ đang mở (trên cùng ở cuối)
const VIEWS = new Map();           // id cửa sổ phụ Qt → phần tử
let PAL = null, NAVLIST = [], NAVSEL = null, READY = false, JSPI = true;

/* ═════════════ tiện ích ═════════════ */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}
const ICONS = {
  wrap: 'M4 6h16M4 12h13a3 3 0 0 1 0 6h-4m2-2-2 2 2 2M4 18h6',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  share: 'M12 3v12M7 8l5-5 5 5M5 13v6h14v-6',
  close: 'M6 6l12 12M18 6 6 18',
  back: 'M15 5l-7 7 7 7',
  minus: 'M5 12h14', plus: 'M12 5v14M5 12h14',
  down: 'M12 4v12m-5-5 5 5 5-5M5 20h14',
  file: 'M7 3h7l5 5v13H7zM14 3v5h5',
  folder: 'M3 6h6l2 2h10v11H3z',
  up: 'M12 19V5m-6 6 6-6 6 6',
};
function svg(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', ICONS[name] || ICONS.file);
  s.append(p);
  return s;
}
function ib(name, label, fn) {
  const b = el('button', 'ib');
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.title = label;
  b.append(svg(name));
  if (fn) b.onclick = fn;
  return b;
}
const fmtN = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const fmtKB = (b) => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(2) + ' MB';
function applyPal(node, p) {
  if (!p) return;
  const map = {bg: '--bg', panel: '--panel', card: '--card', border: '--border', text: '--text', muted: '--muted',
    accent: '--accent', inbg: '--inbg', intext: '--intext', outbg: '--outbg', outtext: '--outtext', outbd: '--outbd',
    gtitle: '--gtitle', tabtext: '--tabtext', thead: '--thead'};
  for (const k in map) if (p[k]) node.style.setProperty(map[k], p[k]);
  if (node !== document.documentElement) node.style.color = p.text;
}

/* ═════════════ gửi thao tác → Python ═════════════ */
let busyT = null, waiting = false;
function busyArm() {
  waiting = true;
  if (!busyT) busyT = setTimeout(() => { busyT = null; if (waiting) $('busy').classList.add('on'); }, 220);
}
function busyOff() { waiting = false; $('busy').classList.remove('on'); }
/* chữ đang gõ / dán: gộp theo ô (chỉ gửi bản mới nhất mỗi ~0.12 s) — tránh dồn hàng nghìn sự kiện */
const PENDING = new Map();
let pendT = null;
function flushEdits() {
  if (pendT) { clearTimeout(pendT); pendT = null; }
  if (!PENDING.size) return;
  const evs = [...PENDING].map(([i, v]) => ({e: 'n', i, k: 'edit', v}));
  PENDING.clear();
  W.postMessage({t: 'evs', v: evs});
}
function nevEdit(nid, v) {
  PENDING.set(nid, v);
  if (!pendT) pendT = setTimeout(flushEdits, 120);
}
function send(v, quiet) { flushEdits(); W.postMessage({t: 'ev', v}); if (!quiet) busyArm(); }
function nev(nid, k, extra, quiet) {
  if (k === 'edit') { nevEdit(nid, extra.v); return; }
  send(Object.assign({e: 'n', i: nid, k}, extra || {}), quiet);
}
function answer(id, v) { send({e: 'ans', id, v}); }

/* ═════════════ dựng nút DOM từ mô tả JSON ═════════════ */
function mkWrap(i) {
  const w = el('div', 'n');
  w.dataset.i = i;
  N.set(i, w);
  return w;
}
function setDis(w, v) { w.classList.toggle('dis', v); w.inert = v; }
function wrap(s) {
  if (s.r !== undefined) return N.get(s.r) || mkWrap(s.r);
  const w = N.get(s.i) || mkWrap(s.i);
  w.hidden = !!s.h;
  setDis(w, !!s.d);
  if (s.tip) w.title = s.tip;
  if (s.c) fill(w, s.c);
  return w;
}
function fill(w, c) {
  const e = build(c, +w.dataset.i);
  w._k = c.k;
  w._c = e;
  w.replaceChildren(e);
}
function child(s) { return (s.i !== undefined || s.r !== undefined) ? wrap(s) : build(s, 0); }
function kids(parent, arr) { for (const s of arr || []) parent.append(child(s)); }

function runs(parent, arr, nid) {
  for (const r of arr || []) {
    const t = r[0], st = r[1];
    if (!st) { parent.append(document.createTextNode(t)); continue; }
    const s = el(st.a ? 'a' : 'span', null, t);
    if (st.c) s.style.color = st.c;
    if (st.b) s.style.fontWeight = '700';
    if (st.i) s.style.fontStyle = 'italic';
    if (st.u) s.style.textDecoration = 'underline';
    if (st.m) s.style.fontFamily = 'var(--mono)';
    if (st.px) s.style.fontSize = st.px + 'px';
    else if (st.sz) s.style.fontSize = st.sz + 'em';
    if (st.bg) s.style.background = st.bg;
    if (st.a) {
      s.href = '#';
      s.onclick = (e) => { e.preventDefault(); if (nid) nev(nid, 'link', {v: st.a}); };
    }
    parent.append(s);
  }
}

function textBody(pre, text, hl) {
  const lines = text.split('\n');
  const frag = document.createDocumentFragment();
  let plain = [];
  const flush = () => { if (plain.length) { frag.append(document.createTextNode(plain.join(''))); plain = []; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const h = hl && hl[i];
    if (!h) { plain.push(line, '\n'); continue; }
    flush();
    let pos = 0;
    for (const [s0, n, c, b] of h) {
      if (s0 > pos) frag.append(document.createTextNode(line.slice(pos, s0)));
      const sp = el('span', null, line.slice(s0, s0 + n));
      if (c) sp.style.color = c;
      if (b) sp.style.fontWeight = '700';
      frag.append(sp);
      pos = s0 + n;
    }
    frag.append(document.createTextNode(line.slice(pos) + '\n'));
  }
  flush();
  pre.replaceChildren(frag);
}

function setProg(d, f, t) {
  const pb = d.firstChild;
  pb.classList.toggle('ind', f === null || f === undefined);
  pb.firstChild.style.width = (f === null || f === undefined ? 35 : Math.round(f * 1000) / 10) + '%';
  d.lastChild.textContent = t || '';
  d.lastChild.hidden = !t;
}

function selTab(bar, k) {
  [...bar.children].forEach((b, i) => {
    b.classList.toggle('on', i === k);
    b.setAttribute('aria-selected', i === k ? 'true' : 'false');
    b.style.color = i === k ? '' : (b.dataset.c || '');
  });
  const b = bar.children[k];
  if (b) b.scrollIntoView({block: 'nearest', inline: 'nearest'});
}

function tableEl(c, nid) {
  const d = el('div', 'tbl');
  if (!c.heads || !c.heads.length) { d.append(el('div', 'tph', '— bảng trống —')); return d; }
  const sc = el('div', 'tscroll');
  const tb = el('table');
  const hr = el('tr');
  if (c.vh) hr.append(el('th', null, '#'));
  for (const h of c.heads) hr.append(el('th', null, h));
  const th = el('thead');
  th.append(hr);
  const body = el('tbody');
  const dark = !PAL || PAL.dark;
  for (const row of c.rows) {
    const tr = el('tr', row.sel ? 'sel' : null);
    if (c.vh) tr.append(el('td', 'vh', row.v || ''));
    row.c.forEach((cell, ci) => {
      const td = el('td', c.num && c.num[ci] ? 'num' : null, cell[0]);
      if (cell[1]) td.style.color = cell[1];
      if (cell[2]) td.style.background = dark ? cell[2] + '55' : cell[2];
      if (!c.full) td.onclick = () => nev(nid, 'cell', {r: row.r, c: ci});
      tr.append(td);
    });
    body.append(tr);
  }
  tb.append(th, body);
  sc.append(tb);
  d.append(sc);
  if (!c.full && c.total) {
    const f = el('div', 'tfoot');
    f.append(el('span', null, c.total > c.rows.length ? `Đang hiện ${c.rows.length}/${fmtN(c.total)} hàng` : `${fmtN(c.total)} hàng`));
    const b = el('button', null, c.total > c.rows.length ? 'Xem toàn bộ' : 'Toàn màn hình');
    b.type = 'button';
    b.onclick = () => nev(nid, 'full');
    f.append(b);
    d.append(f);
  }
  return d;
}

const TXT = new Map();             // nid → nội dung khung kết quả (sao chép / toàn màn hình không cần hỏi Python)
const WRAPPED = new Set(), WRAP0 = new Set();

function chartEl(c) {
  const d = el('div', 'chart');
  const sp = c.spec;
  const H = c.h || 240, Wd = 360;
  if (!sp) { d.style.height = H + 'px'; return d; }
  if (sp.title) d.append(el('b', null, sp.title));
  const sub = [sp.xtitle, sp.ytitle].filter(Boolean).join(' · ');
  if (sub) d.append(el('small', null, sub));
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', `0 0 ${Wd} ${H}`);
  const add = (tag, at, text) => {
    const e = document.createElementNS(ns, tag);
    for (const k in at) e.setAttribute(k, at[k]);
    if (text !== undefined) e.textContent = text;
    s.append(e);
    return e;
  };
  const ml = 40, mr = 10, mt = 8, mb = 28, pw = Wd - ml - mr, ph = H - mt - mb;
  const col = sp.color || 'var(--accent)';
  const ticks = (lo, hi, n) => {
    if (!(isFinite(lo) && isFinite(hi)) || hi <= lo) return [lo];
    const raw = (hi - lo) / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    let step = mag;
    for (const m of [1, 2, 2.5, 5, 10]) { step = m * mag; if (raw <= step) break; }
    const out = [];
    for (let v = Math.floor(lo / step) * step; v <= hi + step * 0.5 && out.length < 12; v += step) if (v >= lo - step * 0.01) out.push(v);
    return out;
  };
  const fmt = (v) => Math.abs(v - Math.round(v)) < 1e-9 ? String(Math.round(v)) : v.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  const txt = {fill: 'var(--muted)', 'font-size': 10};
  if (sp.kind === 'bar' && sp.vals && sp.vals.length) {
    const vals = sp.vals, cats = sp.cats || [];
    const lo = Math.min(0, ...vals);
    let hi = Math.max(...vals); if (hi <= lo) hi = lo + 1;
    const tk = ticks(lo, hi, 5); hi = Math.max(hi, tk[tk.length - 1]);
    const Y = (v) => mt + ph - (v - lo) / (hi - lo) * ph;
    for (const t of tk) {
      add('line', {x1: ml, x2: ml + pw, y1: Y(t), y2: Y(t), stroke: 'var(--border)'});
      add('text', Object.assign({x: ml - 4, y: Y(t) + 3, 'text-anchor': 'end'}, txt), fmt(t));
    }
    const bw = pw / vals.length;
    vals.forEach((v, i) => {
      const y0 = Y(Math.max(0, v)), y1 = Y(Math.min(0, v));
      add('rect', {x: ml + i * bw + bw * 0.15, y: y0, width: Math.max(1, bw * 0.7), height: Math.max(1, y1 - y0), rx: 2, fill: col});
    });
    const st = Math.max(1, Math.ceil(vals.length / Math.max(1, pw / 34)));
    for (let i = 0; i < vals.length; i += st) add('text', Object.assign({x: ml + i * bw + bw / 2, y: mt + ph + 14, 'text-anchor': 'middle'}, txt), String(cats[i] !== undefined ? cats[i] : i).slice(0, 6));
  } else if (sp.kind === 'line' && sp.xy && sp.xy.length) {
    const xs = sp.xy.map((p) => p[0]), ys = sp.xy.map((p) => p[1]);
    const x0 = Math.min(...xs); let x1 = Math.max(...xs); if (x1 <= x0) x1 = x0 + 1;
    const y0 = Math.min(...ys); let y1 = Math.max(...ys); if (y1 <= y0) y1 = y0 + 1;
    const X = (v) => ml + (v - x0) / (x1 - x0) * pw, Y = (v) => mt + ph - (v - y0) / (y1 - y0) * ph;
    for (const t of ticks(y0, y1, 5)) if (t >= y0 && t <= y1) {
      add('line', {x1: ml, x2: ml + pw, y1: Y(t), y2: Y(t), stroke: 'var(--border)'});
      add('text', Object.assign({x: ml - 4, y: Y(t) + 3, 'text-anchor': 'end'}, txt), fmt(t));
    }
    add('path', {d: sp.xy.map((p, i) => (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join(''), fill: 'none', stroke: col, 'stroke-width': 1.6});
    for (const t of ticks(x0, x1, 4)) if (t >= x0 && t <= x1) add('text', Object.assign({x: X(t), y: mt + ph + 14, 'text-anchor': 'middle'}, txt), fmt(t));
  }
  add('line', {x1: ml, x2: ml + pw, y1: mt + ph, y2: mt + ph, stroke: 'var(--border)'});
  add('line', {x1: ml, x2: ml, y1: mt, y2: mt + ph, stroke: 'var(--border)'});
  d.append(s);
  return d;
}

function build(c, nid) {
  switch (c.k) {
    case 'col': { const d = el('div', 'col'); if (c.gap) d.style.gap = c.gap + 'px'; kids(d, c.c); return d; }
    case 'row': { const d = el('div', 'row'); kids(d, c.c); return d; }
    case 'box': {
      const d = el('div', c.cls || 'card');
      if (c.bg) d.style.background = c.bg;
      if (c.bd) d.style.borderColor = c.bd;
      kids(d, c.c);
      return d;
    }
    case 'themed': { const d = el('div', 'themed'); applyPal(d, c.pal); kids(d, c.c); return d; }
    case 'group': {
      const d = el('div', 'group' + (c.cb && !c.on ? ' off' : ''));
      if (c.title || c.cb) {
        const h = el(c.cb ? 'label' : 'div', 'gt');
        if (c.cb) {
          const i = el('input');
          i.type = 'checkbox';
          i.checked = !!c.on;
          i.onchange = () => nev(nid, 'check', {v: i.checked ? 1 : 0});
          h.append(i);
        }
        h.append(el('span', null, c.title));
        d.append(h);
      }
      const b = el('div', 'gb col');
      kids(b, c.c);
      d.append(b);
      return d;
    }
    case 'lbl': {
      const d = el('div', 'lbl');
      const tgt = c.chip ? el('span', 'chip') : d;
      if (c.runs) runs(tgt, c.runs, nid); else tgt.textContent = c.t || '';
      if (c.color) tgt.style.color = c.color;
      if (c.px) d.style.fontSize = c.px + 'px';
      if (c.b) d.style.fontWeight = '700';
      if (c.m) d.style.fontFamily = 'var(--mono)';
      if (c.al) d.style.textAlign = c.al;
      if (c.chip) { tgt.style.background = c.chip[0]; tgt.style.color = c.chip[1]; d.append(tgt); }
      else if (c.bg) { d.style.background = c.bg; d.style.padding = '3px 6px'; d.style.borderRadius = '6px'; }
      return d;
    }
    case 'btn': {
      const b = el('button', 'btn ' + (c.role || 'default'), c.t);
      b.type = 'button';
      if (c.ck) { b.classList.add('ck'); if (c.on) b.classList.add('on'); b.setAttribute('aria-pressed', c.on ? 'true' : 'false'); }
      if (c.menu) b.classList.add('menu');
      if (c.busy) b.disabled = true;
      b.onclick = () => nev(nid, 'click');
      return b;
    }
    case 'chk': {
      const l = el('label', 'chk');
      const i = el('input');
      i.type = 'checkbox';
      i.checked = !!c.on;
      i.onchange = () => nev(nid, 'click', {v: i.checked ? 1 : 0});
      l.append(i);
      if (c.t) l.append(el('span', null, c.t));
      l._inp = i;
      return l;
    }
    case 'radio': {
      const b = el('button', 'radio' + (c.on ? ' on' : ''));
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', c.on ? 'true' : 'false');
      b.append(el('i'), el('span', null, c.t));
      b.onclick = () => nev(nid, 'click');
      return b;
    }
    case 'edit': {
      const i = el('input', 'edit' + (c.ro ? ' ro' : ''));
      i.type = c.pw ? 'password' : 'text';
      if (c.num) i.inputMode = 'decimal';
      i.value = c.v || '';
      if (c.ph) i.placeholder = c.ph;
      if (c.ro) i.readOnly = true;
      if (c.w) i.style.width = c.w + 'px';
      i.autocomplete = 'off';
      i.spellcheck = false;
      i.oninput = () => nev(nid, 'edit', {v: i.value}, true);
      i.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); nev(nid, 'submit'); } };
      i.onblur = () => nev(nid, 'blur', null, true);
      return i;
    }
    case 'combo': {
      if (c.ed) {
        const d = el('div');
        const i = el('input', 'combo');
        const id = 'dl' + nid + '_' + Math.random().toString(36).slice(2, 7);
        const dl = el('datalist');
        dl.id = id;
        for (const t of c.items) { const o = el('option'); o.value = t; dl.append(o); }
        i.setAttribute('list', id);
        i.value = c.txt || '';
        if (c.ph) i.placeholder = c.ph;
        if (c.w) i.style.width = c.w + 'px';
        i.oninput = () => nev(nid, 'edit', {v: i.value}, true);
        i.onchange = () => { const k = c.items.indexOf(i.value); if (k >= 0) nev(nid, 'sel', {v: k}); };
        d.append(i, dl);
        return d;
      }
      const s = el('select', 'combo');
      c.items.forEach((t, k) => { const o = el('option', null, t); o.value = k; s.append(o); });
      s.selectedIndex = c.cur >= 0 ? c.cur : -1;
      if (c.w) s.style.width = c.w + 'px';
      s.onchange = () => nev(nid, 'sel', {v: +s.value});
      return s;
    }
    case 'spin': {
      const d = el('div', 'spin');
      if (c.pre) d.append(el('span', null, c.pre));
      const m = el('button', null, '−'), p = el('button', null, '+'), i = el('input');
      m.type = p.type = 'button';
      m.setAttribute('aria-label', 'Giảm');
      p.setAttribute('aria-label', 'Tăng');
      i.value = c.v;
      i.inputMode = c.dbl ? 'decimal' : 'numeric';
      if (c.ph) i.placeholder = c.ph;
      m.onclick = () => nev(nid, 'step', {v: -1});
      p.onclick = () => nev(nid, 'step', {v: 1});
      i.onchange = () => nev(nid, 'set', {v: i.value});
      i.onfocus = () => setTimeout(() => i.select(), 0);        /* 2.2: chạm vào ô số → chọn sẵn, gõ số mới là thay luôn */
      i.onkeydown = (e) => { if (e.key === 'Enter') i.blur(); };
      d.append(m, i, p);
      if (c.suf) d.append(el('span', null, c.suf));
      d._inp = i;
      return d;
    }
    case 'date': {
      const i = el('input', 'date');
      i.type = 'date';
      i.value = c.v || '';
      i.onchange = () => nev(nid, 'set', {v: i.value});
      return i;
    }
    case 'slider': {
      const i = el('input');
      i.type = 'range';
      i.min = c.min; i.max = c.max; i.value = c.v;
      i.style.accentColor = 'var(--accent)';
      i.onchange = () => nev(nid, 'set', {v: i.value});
      return i;
    }
    case 'prog': {
      const d = el('div', 'prog');
      const pb = el('div', 'pb');
      pb.append(el('i'));
      d.append(pb, el('span'));
      if (c.row) d.style.width = '170px';
      setProg(d, c.f, c.t);
      return d;
    }
    case 'lcd': return el('div', 'lcd', c.t);
    case 'tin': {
      const t = el('textarea', 'tin');
      t.rows = Math.max(1, Math.min(c.rows || 6, 10));
      t.value = c.v || '';
      if (!c.m) t.style.fontFamily = 'var(--sans)';
      if (c.ph) t.placeholder = c.ph;
      t.spellcheck = false;
      t.autocapitalize = 'off';
      t.oninput = () => nev(nid, 'edit', {v: t.value}, true);
      return t;
    }
    case 'tout': {
      const d = el('div', 'tout');
      const h = el('div', 'thead');
      h.append(el('span', null, c.n > 1 ? fmtN(c.n) + ' dòng' : ''));
      if (c.w && !WRAP0.has(nid)) { WRAP0.add(nid); WRAPPED.add(nid); }   /* 2.1: khung 📅 xuống dòng sẵn; nút 'Xuống dòng' vẫn đổi được */
      let body;
      if (c.ph) {
        body = el('div', 'tph', c.ph);
        TXT.delete(nid);
      } else {
        body = el('pre', 'tbody' + (c.runs ? ' rich' : '') + (WRAPPED.has(nid) ? ' wrap' : ''));
        if (c.runs) runs(body, c.runs, nid); else textBody(body, c.text || '', c.hl);
        TXT.set(nid, c.more ? null : {text: c.runs ? c.runs.map((r) => r[0]).join('') : c.text, hl: c.hl, title: c.title});
      }
      const wb = ib('wrap', 'Xuống dòng / giữ cột', () => {
        if (WRAPPED.has(nid)) WRAPPED.delete(nid); else WRAPPED.add(nid);
        body.classList.toggle('wrap', WRAPPED.has(nid));
        wb.classList.toggle('on', WRAPPED.has(nid));
      });
      wb.classList.toggle('on', WRAPPED.has(nid));
      h.append(wb,
        ib('copy', 'Sao chép tất cả', () => { const t = TXT.get(nid); if (t) copyText(t.text); else nev(nid, 'copy'); }),
        ib('full', 'Toàn màn hình', () => { const t = TXT.get(nid); if (t) openViewer({title: t.title, text: t.text, hl: t.hl, n: c.n}); else nev(nid, 'full'); }),
        ib('share', 'Chia sẻ / tải về', () => { const t = TXT.get(nid); if (t) openShare({v: t.text, title: t.title, name: slug(t.title) + '.txt'}); else nev(nid, 'share'); }));
      d.append(h, body);
      if (c.more) {
        const m = el('button', 'more', `… còn ${fmtN(c.more)} dòng — mở toàn màn hình`);
        m.type = 'button';
        m.onclick = () => nev(nid, 'full');
        d.append(m);
      }
      return d;
    }
    case 'tabs': {
      const d = el('div', 'tabs');
      if (!c.nav) {
        const bar = el('div', 'tbar');
        bar.setAttribute('role', 'tablist');
        (c.bar || []).forEach((t, k) => {
          const b = el('button', 'tab', t.t);
          b.type = 'button';
          b.setAttribute('role', 'tab');
          if (t.c) b.dataset.c = t.c;
          b.disabled = !!t.d;
          b.onclick = () => { selTab(bar, k); nev(nid, 'tab', {v: k}); };
          bar.append(b);
        });
        selTab(bar, c.sel || 0);
        d.append(bar);
        d._bar = bar;
      }
      const pg = el('div', 'tpage');
      if (c.page) pg.append(child(c.page));
      d.append(pg);
      d._page = pg;
      return d;
    }
    case 'table': return tableEl(c, nid);
    case 'list': {
      const d = el('div', 'lst');
      (c.items || []).forEach(([t, fg], k) => {
        const r = el('div', k === c.cur ? 'on' : null, t);
        if (fg) r.style.color = fg;
        r.onclick = () => nev(nid, 'item', {v: k});
        d.append(r);
      });
      if (c.more) d.append(el('div', 'tph', `… và ${c.more} mục nữa`));
      if (!(c.items || []).length) d.append(el('div', 'tph', '— trống —'));
      return d;
    }
    case 'chart': return chartEl(c);
    case 'hr': return el('div', 'hr');
    case 'vr': return el('div', 'vr');
    default: return el('div');
  }
}

/* ═════════════ áp thay đổi (ops) ═════════════ */
function setVal(w, v) {
  const c = w._c;
  if (!c) return;
  switch (w._k) {
    case 'edit': if (c.value !== v) c.value = v; break;
    case 'tin': if (c.value !== v) c.value = v; break;
    case 'chk': c._inp.checked = !!v; break;
    case 'combo': if (c.tagName === 'SELECT') c.selectedIndex = v; break;
    case 'spin': if (c._inp.value !== v) c._inp.value = v; break;
    case 'prog': setProg(c, v[0], v[1]); break;
  }
}
function applyOps(ops) {
  for (const op of ops) {
    const t = op[0], nid = op[1];
    let w = N.get(nid);
    try {
      if (t === 'set') { if (!w) w = mkWrap(nid); fill(w, op[2]); }
      else if (!w) continue;
      else if (t === 'vis') w.hidden = !op[2];
      else if (t === 'dis') setDis(w, !!op[2]);
      else if (t === 'val') setVal(w, op[2]);
      else if (t === 'tab') {
        const c = w._c;
        if (!c) continue;
        if (op[2] !== null && c._bar) selTab(c._bar, op[2]);
        if (c._page) c._page.replaceChildren(...(op[3] ? [child(op[3])] : []));
      }
    } catch (e) { console.error('op', op, e); }
  }
}

/* ═════════════ khung app: tiêu đề, ngăn điều hướng, chip ═════════════ */
const NAV_ICON = [['train', 'M4 18 9 12l4 3 7-8'], ['analy', 'M5 19V10m7 9V5m7 14v-7'], ['đặc biệt', 'M12 3l2.6 5.6 6 .7-4.5 4 1.3 6L12 16l-5.4 3.3 1.3-6-4.5-4 6-.7z'],
  ['não', 'M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 3 4 3 3 0 0 0 5 2V4zm6 0a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-3 4 3 3 0 0 1-5 2'],
  ['kiểm chứng', 'M5 12l4 4 10-10'], ['dàn', 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z'], ['nuôi', 'M12 3c4 0 7 5 7 10a7 7 0 0 1-14 0c0-5 3-10 7-10z'],
  ['cầu', 'M3 17c3-6 6-6 9 0s6 6 9 0'], ['trò chơi', 'M6 8h12a4 4 0 0 1 0 8H6a4 4 0 0 1 0-8zM8 11v2M7 12h2M16 11h.01M18 13h.01']];
function navIcon(label) {
  const s = (label || '').toLowerCase();
  const hit = NAV_ICON.find(([k]) => s.includes(k));
  const ns = 'http://www.w3.org/2000/svg';
  const g = document.createElementNS(ns, 'svg');
  g.setAttribute('viewBox', '0 0 24 24');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', hit ? hit[1] : 'M4 6h16v12H4z');
  g.append(p);
  return g;
}
function buildDrawer(app, ver) {
  const d = $('drawer');
  d.replaceChildren();
  const h = el('header');
  h.append(el('b', null, app || APP_INFO[0]), el('small', null, MODE === 'pwa' ? `v${ver} · chạy độc lập · dữ liệu trên máy này` : `v${ver} · chạy trong Claude · riêng tư`));
  d.append(h);
  let last = null;
  NAVLIST.forEach(([grp, label], k) => {
    if (grp && grp !== last) d.append(el('div', 'grp', grp));
    last = grp;
    const b = el('button', k === NAVSEL ? 'on' : null);
    b.type = 'button';
    b.append(navIcon(label), el('span', null, label));
    b.onclick = () => { closeDrawer(); goNav(k); };
    d.append(b);
  });
}
function goNav(k) { send({e: 'nav', v: k}); $('body').scrollTop = 0; }
function setNav(m) {
  if (m.nav) NAVLIST = m.nav;
  NAVSEL = m.sel;
  $('t-title').textContent = m.title || APP_INFO[0];
  $('t-sub').textContent = m.sub || '';
  $('t-sub').hidden = !m.sub;
  const st = $('strip');
  st.replaceChildren();
  for (const [k, label, on] of m.strip || []) {
    const b = el('button', 'chipb' + (on ? ' on' : ''), label);
    b.type = 'button';
    b.onclick = () => goNav(k);
    st.append(b);
  }
  st.hidden = !(m.strip && m.strip.length);
  const on = st.querySelector('.on');
  if (on) on.scrollIntoView({inline: 'center', block: 'nearest'});
  buildDrawer(APPNAME, APPVER);
}
let APPNAME = APP_INFO[0], APPVER = '1.0';
function openDrawer() { $('drawer').classList.add('open'); $('scrim').hidden = false; }
function closeDrawer() { $('drawer').classList.remove('open'); $('scrim').hidden = true; }
$('b-menu').onclick = openDrawer;
$('scrim').onclick = closeDrawer;

function onMain(m) {
  PAL = m.pal;
  APPNAME = m.app; APPVER = m.ver;
  applyPal(document.documentElement, m.pal);
  $('body').replaceChildren(child(m.root));
  setNav(m);
  $('app').hidden = false;
  $('splash').hidden = true;
  READY = true;
  if (!JSPI) {
    const msg = 'Trình duyệt này thiếu JSPI (WebAssembly) — hộp thoại hỏi/đáp, dán hàng loạt sẽ không chờ được. Hãy mở bằng Chrome mới (≥ 137) hoặc cập nhật app Claude / Android System WebView.';
    toast(msg, 'warning', 12000);
    $('status').textContent = '⚠ Thiếu JSPI — mở bằng Chrome mới để dùng đủ chức năng';
    $('status').hidden = false;
  }
}

/* ═════════════ thông báo ═════════════ */
const KIND = {information: 'ℹ️', warning: '⚠️', critical: '⛔', question: '❔'};
function toast(text, kind, ms) {
  const t = el('div', 'toast');
  t.setAttribute('role', 'status');
  t.append(el('i', null, KIND[kind] || '•'), el('span', null, text));
  $('toasts').append(t);
  const kill = () => t.remove();
  t.onclick = kill;
  setTimeout(kill, ms || 4200);
  while ($('toasts').children.length > 3) $('toasts').firstChild.remove();
}

/* ═════════════ lớp phủ ═════════════ */
function push(node, onBack) { node._back = onBack; LAYERS.push(node); $('layers').append(node); }
function pop(node) { const i = LAYERS.indexOf(node); if (i >= 0) LAYERS.splice(i, 1); node.remove(); }
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const top = LAYERS[LAYERS.length - 1];
  if (top && top._back) top._back(); else closeDrawer();
});

function viewShell(title, actions, onClose, icon) {
  const v = el('div', 'view');
  const bar = el('header', 'bar');
  bar.append(ib(icon || 'close', 'Đóng', onClose));
  const h = el('h1');
  h.append(el('b', null, title));
  bar.append(h);
  for (const a of actions || []) bar.append(a);
  const body = el('div', 'vb');
  v.append(bar, body);
  v._body = body;
  return v;
}

function onView(m) {
  const close = () => send({e: 'vclose', id: m.id});
  const v = viewShell(m.title, [], close);
  if (m.pal) applyPal(v, m.pal);
  v._body.append(child(m.node));
  VIEWS.set(m.id, v);
  push(v, close);
}
function onUnview(m) { const v = VIEWS.get(m.id); if (v) { VIEWS.delete(m.id); pop(v); } }

function dialog(title, kind, bodyNodes, buttons, onDismiss, mono) {
  const mask = el('div', 'mask');
  const d = el('div', 'dlg');
  d.setAttribute('role', 'dialog');
  d.setAttribute('aria-modal', 'true');
  const h = el('h2');
  if (KIND[kind]) h.append(el('i', null, KIND[kind]));
  h.append(el('span', null, title));
  const b = el('div', 'db' + (mono ? ' mono' : ''));
  b.append(...bodyNodes);
  const a = el('div', 'da');
  for (const btn of buttons) a.append(btn);
  d.append(h, b, a);
  mask.append(d);
  const done = () => pop(mask);
  if (onDismiss) mask.onclick = (e) => { if (e.target === mask) { done(); onDismiss(); } };
  push(mask, onDismiss ? () => { done(); onDismiss(); } : null);
  const def = a.querySelector('.def') || a.lastChild;
  setTimeout(() => { const f = b.querySelector('input,textarea'); (f || def) && (f || def).focus({preventScroll: true}); }, 30);
  return done;
}
function dbtn(label, def, fn) {
  const b = el('button', def ? 'def' : null, label);
  b.type = 'button';
  b.onclick = fn;
  return b;
}

function onAsk(m) {
  let closed = false;
  const fin = (v) => { if (closed) return; closed = true; done(); answer(m.id, v); };
  const parts = [document.createTextNode(m.text)];
  if (m.detail) { const dt = el('details'); dt.append(el('summary', null, 'Chi tiết'), document.createTextNode(m.detail)); parts.push(dt); }
  const modal = ['question', 'warning', 'critical'].includes(m.kind) || m.btns.length > 1;
  const done = dialog(m.title, m.kind, parts, m.btns.map(([label, val]) => dbtn(label, val === m.dflt, () => fin(val))),
    modal ? null : () => { if (!closed) { closed = true; answer(m.id, null); } }, m.mono);
}

function onInput(m) {
  let closed = false;
  const fin = (v) => { if (closed) return; closed = true; done(); answer(m.id, v); };
  const parts = [];
  if (m.label) parts.push(el('label', null, m.label));
  let get;
  if (m.mode === 'text') {
    const f = el(m.ml ? 'textarea' : 'input');
    if (m.ml) f.rows = 6; else f.type = 'text';
    f.value = m.v || '';
    f.spellcheck = false;
    if (!m.ml) f.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); fin([f.value, true]); } };
    parts.push(f);
    get = () => [f.value, true];
  } else if (m.mode === 'item') {
    if (m.ed) {
      const f = el('input');
      f.value = m.items[m.cur] || '';
      parts.push(f);
      const ch = el('div', 'opts');
      for (const t of m.items.slice(0, 40)) { const b = el('button', null, t); b.type = 'button'; b.onclick = () => { f.value = t; }; ch.append(b); }
      parts.push(ch);
      get = () => [f.value, true];
    } else {
      let sel = m.cur;
      const ch = el('div', 'opts');
      m.items.forEach((t, k) => {
        const b = el('button', k === sel ? 'on' : null, t);
        b.type = 'button';
        b.onclick = () => { sel = k; [...ch.children].forEach((x, j) => x.classList.toggle('on', j === k)); };
        b.ondblclick = () => fin([m.items[k], true]);
        ch.append(b);
      });
      parts.push(ch);
      get = () => sel >= 0 ? [m.items[sel], true] : [null, false];
    }
  } else {
    const f = el('input');
    f.inputMode = m.dec ? 'decimal' : 'numeric';
    f.value = m.dec ? Number(m.v).toFixed(m.dec) : String(Math.round(m.v));
    f.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); fin([f.value, true]); } };
    parts.push(f, el('small', null, `${m.lo} … ${m.hi}`));
    get = () => [f.value, true];
  }
  const done = dialog(m.title, '', parts, [dbtn('Huỷ', false, () => fin([null, false])), dbtn('OK', true, () => fin(get()))], null);
}

function sheet(title, build, onDismiss) {
  const mask = el('div', 'mask');
  mask.style.alignItems = 'flex-end';
  mask.style.padding = '0';
  const s = el('div', 'sheet');
  s.setAttribute('role', 'dialog');
  if (title) s.append(el('h3', null, title));
  mask.append(s);
  const done = () => pop(mask);
  const dismiss = () => { done(); if (onDismiss) onDismiss(); };
  mask.onclick = (e) => { if (e.target === mask) dismiss(); };
  build(s, done);
  push(mask, dismiss);
  return done;
}
function sitem(label, icon, fn, disabled) {
  const b = el('button', 'it');
  b.type = 'button';
  b.append(el('em', null, icon || ''), el('span', null, label));
  b.disabled = !!disabled;
  b.onclick = fn;
  return b;
}

function onMenu(m) {
  let closed = false;
  const fin = (v) => { if (closed) return; closed = true; answer(m.id, v); };
  const done = sheet(m.title, (s, close) => {
    m.items.forEach((it, k) => {
      if (it.sep) { if (it.t) s.append(el('div', 'sub', it.t)); else s.append(el('div', 'sep')); return; }
      s.append(sitem(it.t + (it.sub ? ' ›' : ''), it.ck ? (it.on ? '☑' : '☐') : '', () => { close(); fin(k); }, !it.en));
    });
  }, () => fin(null));
  return done;
}

/* ── tệp: chọn (input file) ── */
function onPick(m) {
  let closed = false;
  const inp = el('input');
  inp.type = 'file';
  if (m.accept) inp.accept = m.accept;
  inp.multiple = !!m.multi;
  let close = null;
  const fin = (files) => {
    if (closed) return;
    closed = true;
    if (close) close();
    if (!files) { answer(m.id, []); return; }
    Promise.all(files.map((f) => f.arrayBuffer().then((buf) => ({name: f.name, buf})))).then((list) => {
      W.postMessage({t: 'ev', v: {e: 'ans', id: m.id, files: list}}, list.map((x) => x.buf));
      busyArm();
    }).catch(() => answer(m.id, []));
  };
  inp.onchange = () => fin(inp.files && inp.files.length ? [...inp.files] : null);
  inp.addEventListener('cancel', () => {});
  close = sheet(m.caption, (s) => {
    if (m.cands && m.cands.length) {
      s.append(el('div', 'sub', 'Tệp có sẵn trong app (chạm để dùng):'));
      for (const [path, name, size, rel] of m.cands) {
        const it = sitem(name + '  ·  ' + fmtKB(size), '📄', () => { if (closed) return; closed = true; close(); answer(m.id, [path]); });
        it.title = rel;
        s.append(it);
      }
      s.append(el('div', 'sep'));
    }
    inp.hidden = true;
    s.append(inp);
    s.append(el('div', 'sub', (m.cands && m.cands.length ? 'Hoặc chọn tệp từ máy — ' : '') + (m.accept ? 'loại tệp: ' + m.accept.replace(/,/g, ' ') : 'mọi loại tệp')));
    const p = el('div', 'pad');
    const acts = el('div', 'acts');
    const go = el('button', 'btn primary', 'Chọn tệp…');
    go.type = 'button';
    go.onclick = () => inp.click();
    const no = el('button', 'btn outline', 'Huỷ');
    no.type = 'button';
    no.onclick = () => fin(null);
    acts.append(go, no);
    p.append(acts);
    s.append(p);
  }, () => fin(null));
  try { if (!navigator.userActivation || navigator.userActivation.isActive) inp.click(); } catch (e) { }
}

/* ── tải về (capability downloads) + bộ nhớ tạm ── */
let DL = null;
const DL_OK = new Set('gif png jpg jpeg webp mp4 webm mov txt json md docx pptx epub csv ttf html svg pdf xlsx zip'.split(' '));
function slug(s) { return (s || 'xsmb').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'xsmb'; }
async function download(name, data) {
  let fname = name;
  const ext = (fname.split('.').pop() || '').toLowerCase();
  if (MODE !== 'pwa' && !DL_OK.has(ext)) fname += '.txt';
  if (!DL) { toast('Trang này chưa được cấp quyền tải tệp — dùng nút Sao chép.', 'warning'); return false; }
  try {
    await DL.save({filename: fname, data: data instanceof Blob ? data : new Blob([data])});
    toast('Đã lưu ' + fname);
    return true;
  } catch (e) {
    const code = e && e.code;
    if (code === 'declined') return false;
    if (code === 'host_unavailable') toast('App Claude trên máy này chưa lưu được tệp — mở trang trong trình duyệt (Chrome) để tải về.', 'warning', 7000);
    else if (code === 'rate_limited') toast('Đang có một hộp lưu tệp mở — thử lại sau giây lát.', 'warning');
    else toast('Không lưu được tệp (' + (code || e) + ').', 'warning');
    return false;
  }
}
async function copyText(text, quiet) {
  try {
    await navigator.clipboard.writeText(text);
    toast(quiet ? 'Đã sao chép' : `Đã sao chép ${fmtN((text || '').length)} ký tự`);
  } catch (e) {
    sheet('Sao chép', (s, close) => {
      const p = el('div', 'pad');
      const t = el('textarea', 'tin');
      t.value = text;
      t.rows = 6;
      t.readOnly = true;
      const acts = el('div', 'acts');
      const b = el('button', 'btn primary', 'Sao chép');
      b.type = 'button';
      b.onclick = () => navigator.clipboard.writeText(text).then(() => { close(); toast('Đã sao chép'); }).catch(() => { t.focus(); t.select(); toast('Hãy chạm giữ để chọn rồi Sao chép.', 'warning'); });
      const c = el('button', 'btn outline', 'Đóng');
      c.type = 'button';
      c.onclick = close;
      acts.append(b, c);
      p.append(t, acts);
      s.append(p);
    });
  }
}
function openShare(m) {
  sheet(m.title || 'Chia sẻ', (s, close) => {
    s.append(sitem('Sao chép nội dung', '⧉', () => { close(); copyText(m.v); }));
    s.append(sitem('Tải về tệp .txt', '⤓', () => { close(); download(m.name || 'xsmb.txt', m.v); }, !DL));
  });
}
function onExport(m, buf) {
  sheet(null, (s, close) => {
    const p = el('div', 'pad');
    p.append(el('b', null, m.name), el('small', null, fmtKB(m.size) + ' · tệp do Game Lab xuất'));
    const acts = el('div', 'acts');
    const dl = el('button', 'btn primary', 'Tải về máy');
    dl.type = 'button';
    dl.disabled = !buf || !DL;
    dl.onclick = () => { download(m.name, buf.slice(0)).then((ok) => { if (ok) close(); }); };
    acts.append(dl);
    if (buf && m.size < 4e6 && /\.(csv|txt|json|md|log|html?|tsv)$/i.test(m.name)) {
      const cp = el('button', 'btn outline', 'Sao chép nội dung');
      cp.type = 'button';
      cp.onclick = () => { close(); copyText(new TextDecoder().decode(buf)); };
      acts.append(cp);
    }
    const no = el('button', 'btn outline', 'Đóng');
    no.type = 'button';
    no.onclick = close;
    acts.append(no);
    p.append(acts);
    if (!DL) p.append(el('small', null, MODE === 'pwa' ? 'Trình duyệt này chưa cho tải tệp.' : 'Tải về cần mở trang trên claude.ai (quyền “downloads”).'));
    s.append(p);
  });
}

/* ── xem toàn màn hình ── */
let VFS = 12;
function openViewer(m) {
  let fs = VFS, wrapOn = false;
  const pre = el('pre', 'tbody');
  pre.style.maxHeight = 'none';
  pre.style.fontSize = fs + 'px';
  if (m.runs) { pre.classList.add('rich'); runs(pre, m.runs, 0); } else textBody(pre, m.text || '', m.hl);
  const setFs = (d) => { fs = Math.max(7, Math.min(22, fs + d)); VFS = fs; pre.style.fontSize = fs + 'px'; };
  const wb = ib('wrap', 'Xuống dòng', () => { wrapOn = !wrapOn; pre.classList.toggle('wrap', wrapOn); wb.classList.toggle('on', wrapOn); });
  let v;
  const close = () => pop(v);
  v = viewShell(m.title || 'Kết quả', [ib('minus', 'Chữ nhỏ hơn', () => setFs(-1)), ib('plus', 'Chữ lớn hơn', () => setFs(1)), wb,
    ib('copy', 'Sao chép', () => copyText(m.text || '')), ib('share', 'Tải về', () => openShare({v: m.text || '', title: m.title, name: slug(m.title) + '.txt'}))], close, 'back');
  v._body.classList.add('pad0');
  v._body.style.background = 'var(--outbg)';
  v._body.append(pre);
  push(v, close);
}
function onTViewer(m) {
  let v;
  const close = () => pop(v);
  v = viewShell(m.title || 'Bảng', [], close, 'back');
  const t = tableEl(m.spec, 0);
  t.querySelector('.tscroll').style.maxHeight = 'none';
  v._body.append(t);
  push(v, close);
}
function onFolder(m) {
  let v;
  const close = () => pop(v);
  v = viewShell(m.path.split('/').pop() || m.path, [], close, 'back');
  const list = el('div', 'col');
  list.append(el('small', null, m.path));
  if (m.up) {
    const b = el('button', 'btn outline', '↑ Thư mục trên');
    b.type = 'button';
    b.onclick = () => { close(); send({e: 'act', v: 'folder', path: m.up}); };
    list.append(b);
  }
  for (const [name, isdir, size, path] of m.items) {
    const b = el('button', 'it');
    b.type = 'button';
    b.className = 'radio';
    b.style.width = '100%';
    b.append(svg(isdir ? 'folder' : 'file'), el('span', null, name + (isdir ? '/' : '  ·  ' + fmtKB(size))));
    b.querySelector('svg').style.cssText = 'width:20px;height:20px;flex:none;fill:none;stroke:var(--accent);stroke-width:2';
    b.onclick = () => { if (isdir) { close(); send({e: 'act', v: 'folder', path}); } else send({e: 'act', v: 'export', path}); };
    list.append(b);
  }
  if (!m.items.length) list.append(el('div', 'tph', 'Thư mục trống.'));
  v._body.append(list);
  push(v, close);
}

/* ═════════════ thông điệp từ Python ═════════════ */
function onMsg(m, buf) {
  switch (m.t) {
    case 'ops': applyOps(m.ops); break;
    case 'main': onMain(m); break;
    case 'nav': setNav(m); break;
    case 'status': $('status').textContent = m.v; $('status').hidden = !m.v; break;
    case 'snack': toast(m.v, m.kind); break;
    case 'boot': $('sp-stage').textContent = m.v; break;
    case 'ask': onAsk(m); break;
    case 'input': onInput(m); break;
    case 'menu': onMenu(m); break;
    case 'pick': onPick(m); break;
    case 'view': onView(m); break;
    case 'unview': onUnview(m); break;
    case 'viewer': openViewer(m); break;
    case 'tviewer': onTViewer(m); break;
    case 'copy': copyText(m.v, !!m.quiet); break;
    case 'share': openShare(m); break;
    case 'export': onExport(m, buf); break;
    case 'url': sheet('Liên kết', (s, close) => {
      const p = el('div', 'pad');
      const a = el('a', null, 'Mở liên kết ↗');
      if (/^https:\/\//.test(m.v)) { a.href = m.v; a.target = '_blank'; a.rel = 'noopener'; }
      a.style.color = 'var(--accent)';
      p.append(a, el('small', null, m.v));
      const b = el('button', 'btn outline', 'Sao chép liên kết');
      b.type = 'button';
      b.onclick = () => { close(); copyText(m.v); };
      p.append(b);
      s.append(p);
    }); break;
    case 'folder': onFolder(m); break;
    case 'log': openViewer({title: 'Nhật ký chạy', text: m.v}); break;
    case 'about': { const done = dialog('Giới thiệu', 'information', [document.createTextNode(m.v)], [dbtn('Đóng', true, () => done())], () => {}); break; }
    case 'reset':
      N.clear(); TXT.clear();
      for (const l of [...LAYERS]) pop(l);
      VIEWS.clear();
      $('body').replaceChildren();
      $('sp-stage').textContent = m.v || 'Đang mở lại…';
      $('splash').hidden = false;
      break;
    case 'closed': {
      $('splash').hidden = true;
      $('app').hidden = false;
      const d = el('div', 'closed');
      d.append(el('div', null, 'Đã đóng ' + APPNAME + ' (dữ liệu đã lưu).'));
      const b = el('button', 'btn primary', 'Mở lại');
      b.type = 'button';
      b.onclick = () => send({e: 'act', v: 'reopen'});
      d.append(b);
      if (MODE === 'pwa') {
        const h = el('button', 'btn outline', 'Chọn app khác');
        h.type = 'button';
        h.onclick = () => location.assign('index.html?pick=1');
        d.append(h);
      }
      $('body').replaceChildren(d);
      $('strip').hidden = true;
      break;
    }
    case 'fatal': fatal(m.v); break;
    case 'buzz': try { navigator.vibrate && navigator.vibrate(25); } catch (e) { } break;
  }
}
function fatal(text) {
  const f = el('div', 'fatal');
  f.append(el('h2', null, 'Lỗi khởi động / chạy'), el('div', null, 'Chép nội dung dưới đây gửi cho người hỗ trợ.'));
  const b = el('button', 'btn outline', 'Sao chép lỗi');
  b.type = 'button';
  b.onclick = () => copyText(text);
  f.append(b, el('pre', null, text));
  document.body.append(f);
  $('splash').hidden = true;
}

/* ═════════════ lưu bền: IndexedDB (máy này) + kho riêng tư trên tài khoản (mọi thiết bị) ═════════════ */
const IDB = {db: null};
function idbOpen() {
  return new Promise((res) => {
    try {
      const r = indexedDB.open('xsmb_' + APP + '_web', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('files', {keyPath: 'rel'}); r.result.createObjectStore('meta'); };
      r.onsuccess = () => { IDB.db = r.result; res(r.result); };
      r.onerror = () => res(null);
      r.onblocked = () => res(null);
    } catch (e) { res(null); }
  });
}
function idbReq(store, mode, fn) {
  return new Promise((res, rej) => {
    if (!IDB.db) { res(null); return; }
    try {
      const tx = IDB.db.transaction(store, mode);
      const st = tx.objectStore(store);
      const out = fn(st);
      tx.oncomplete = () => res(out && typeof out === 'object' && 'result' in out ? out.result : undefined);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error);
    } catch (e) { rej(e); }
  });
}
async function idbAll() {
  if (!IDB.db) await idbOpen();
  if (!IDB.db) return {files: [], savedAt: 0};
  try {
    const files = await idbReq('files', 'readonly', (st) => st.getAll());
    const savedAt = await idbReq('meta', 'readonly', (st) => st.get('savedAt'));
    return {files: files || [], savedAt: savedAt || 0};
  } catch (e) { return {files: [], savedAt: 0}; }
}
async function idbApply(ch, del, savedAt) {
  if (!IDB.db) await idbOpen();
  if (!IDB.db) return;
  await idbReq('files', 'readwrite', (st) => {
    for (const f of ch) st.put({rel: f.rel, mt: f.mt, size: f.size, buf: f.buf, sha: f.sha || null});
    for (const r of del) st.delete(r);
  });
  await idbReq('meta', 'readwrite', (st) => st.put(savedAt, 'savedAt'));
}
async function idbReplace(files, savedAt) {
  if (!IDB.db) await idbOpen();
  if (!IDB.db) return;
  await idbReq('files', 'readwrite', (st) => { st.clear(); for (const f of files) st.put(f); });
  await idbReq('meta', 'readwrite', (st) => st.put(savedAt, 'savedAt'));
}

const CL = {db: null, base: null, ok: false, man: null, dirty: false, timer: null, busy: false, state: 'tắt', at: 0};
const CHUNK = 180000;
async function sha40(buf) {
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
}
function b64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function unb64(s) {
  const bin = atob(s);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej({code: 'timeout'}), ms))]);
async function cloudInit() {
  if (!window.claude || typeof window.claude.use !== 'function') return;
  try {
    const [db, user, dl] = await withTimeout(Promise.all([claude.use('db'), claude.use('user'), claude.use('downloads')]), 15000);
    DL = dl || null;
    if (!db || !user) return;
    const uid = await user.id();
    if (!uid) return;
    CL.db = db;
    CL.base = 'data/users/' + uid;
    const snap = await withTimeout(db.doc(CL.base + '/manifest').get(), 10000);
    if (!snap.exists && snap.metadata && snap.metadata.fromCache) { CL.state = 'chưa đọc được'; return; }
    CL.man = snap.exists ? snap.data() : null;
    CL.ok = true;
    CL.state = CL.man ? 'đã nối' : 'trống';
  } catch (e) { CL.state = 'lỗi ' + (e && e.code || ''); console.warn('[web] kho tài khoản', e); }
}
async function cloudFiles(man, local) {
  const byRel = new Map(local.files.map((f) => [f.rel, f]));
  const out = [];
  for (const rel in man.files) {
    const f = man.files[rel];
    const lf = byRel.get(rel);
    if (lf && lf.sha && lf.sha === f.sha) { out.push(lf); continue; }
    const parts = [];
    for (let k = 0; k < f.n; k++) {
      const s = await withTimeout(CL.db.doc(`${CL.base}/c_${f.sha}_${k}`).get(), 15000);
      if (!s.exists) throw new Error('thiếu mảnh ' + rel);
      parts.push(unb64(s.data().d));
    }
    const buf = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
    let o = 0;
    for (const p of parts) { buf.set(p, o); o += p.length; }
    out.push({rel, mt: f.mt, size: f.size, sha: f.sha, buf: buf.buffer});
  }
  return out;
}
function cloudLater(ms) {
  CL.dirty = true;
  if (!CL.ok) return;
  if (CL.timer) clearTimeout(CL.timer);
  CL.timer = setTimeout(() => { CL.timer = null; cloudSync(); }, ms);
}
async function cloudSync() {
  if (!CL.ok || CL.busy) return;
  CL.busy = true;
  CL.dirty = false;
  try {
    const local = await idbAll();
    const prev = (CL.man && CL.man.files) || {};
    const have = new Set(Object.values(prev).map((p) => p.sha));
    const files = {};
    for (const f of local.files) {
      if (!f.sha) f.sha = await sha40(f.buf);
      const u8 = new Uint8Array(f.buf);
      const n = Math.max(1, Math.ceil(u8.length / CHUNK));
      files[f.rel] = {sha: f.sha, n, size: u8.length, mt: f.mt || 0};
      if (!have.has(f.sha)) {
        for (let k = 0; k < n; k++) await CL.db.doc(`${CL.base}/c_${f.sha}_${k}`).set({d: b64(u8.subarray(k * CHUNK, (k + 1) * CHUNK))});
        have.add(f.sha);
      }
    }
    const man = {v: 1, savedAt: local.savedAt || Date.now(), files};
    await CL.db.doc(CL.base + '/manifest').set(man);
    const keep = new Set(Object.values(files).map((p) => p.sha));
    for (const rel in prev) {
      const p = prev[rel];
      if (keep.has(p.sha)) continue;
      keep.add(p.sha);
      for (let k = 0; k < p.n; k++) { try { await CL.db.doc(`${CL.base}/c_${p.sha}_${k}`).delete(); } catch (e) { } }
    }
    CL.man = man;
    CL.state = 'đã đồng bộ';
    CL.at = Date.now();
  } catch (e) {
    CL.state = 'lỗi ' + (e && e.code || e);
    if (e && e.code === 'quota_exceeded') toast('Kho riêng tư trên tài khoản đã đầy — dữ liệu vẫn lưu trong trình duyệt này.', 'warning', 7000);
    CL.dirty = true;
  } finally {
    CL.busy = false;
    if (CL.dirty && CL.ok) cloudLater(15000);
  }
}
const toAB = (x) => x instanceof ArrayBuffer ? x : x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength);
let fsChain = Promise.resolve();
function onFs(m) {
  const now = Date.now();
  fsChain = fsChain.then(async () => {
    for (const f of m.ch) { f.buf = toAB(f.buf); f.sha = await sha40(f.buf); }
    await idbApply(m.ch, m.del, now);
    cloudLater(5000);
  }).catch((e) => console.warn('lưu', e));
}

/* ═════════════ menu ⋮ ═════════════ */
let OFS = 12.5;
try { OFS = parseFloat(localStorage.getItem('xsmb_ofs')) || 12.5; } catch (e) { }
document.documentElement.style.setProperty('--ofs', OFS + 'px');
function setOfs(d) {
  OFS = Math.max(8, Math.min(18, OFS + d));
  document.documentElement.style.setProperty('--ofs', OFS + 'px');
  try { localStorage.setItem('xsmb_ofs', String(OFS)); } catch (e) { }
  toast('Cỡ chữ khung kết quả: ' + OFS);
}
$('b-more').onclick = () => {
  sheet(null, (s, close) => {
    const act = (v) => () => { close(); send({e: 'act', v}); };
    s.append(sitem(APP === 'gamelab' ? 'Lưu ngay (ô kỳ + sổ trò chơi)' : 'Lưu ngay', '💾', act('save')));
    s.append(sitem('Cỡ chữ kết quả: lớn hơn', 'A+', () => setOfs(1)), sitem('Cỡ chữ kết quả: nhỏ hơn', 'A−', () => setOfs(-1)));
    s.append(el('div', 'sep'));
    s.append(sitem('Sao lưu dữ liệu (.zip)', '⤓', act('backup')), sitem('Nhập dữ liệu (.zip từ máy tính / bản sao lưu)', '⤒', act('restore')));
    s.append(sitem('Thư mục dữ liệu', '🗀', act('folder')), sitem('Nhật ký chạy', '≡', act('log')));
    if (MODE === 'pwa') {
      s.append(sitem('Chọn app khác (Game Lab / Workstation)', '⇄', () => { close(); send({e: 'pause'}, true); setTimeout(() => location.assign('index.html?pick=1'), 600); }));
    } else {
      const when = CL.at ? ' · ' + new Date(CL.at).toLocaleTimeString('vi-VN') : '';
      s.append(sitem('Đồng bộ tài khoản: ' + CL.state + when + (CL.ok ? ' — bấm để đồng bộ ngay' : ''), '☁', () => { close(); if (CL.ok) { cloudSync().then(() => toast('Đồng bộ: ' + CL.state)); } }, !CL.ok));
    }
    s.append(el('div', 'sep'));
    s.append(sitem('Giới thiệu', 'ⓘ', act('about')), sitem('Đóng ' + APPNAME, '⏻', act('exit')));
  });
};

/* ═════════════ vòng đời ═════════════ */
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && READY) {
    send({e: 'pause'}, true);
    if (CL.dirty && CL.ok) setTimeout(cloudSync, 400);
  }
});
let rzT = null;
addEventListener('resize', () => {
  clearTimeout(rzT);
  rzT = setTimeout(() => send({e: 'resize', w: innerWidth, h: innerHeight}, true), 200);
});

/* ═════════════ worker ═════════════ */
let dataReady = null;
W.onmessage = (e) => {
  const m = e.data;
  switch (m.t) {
    case 'm': {
      let x;
      try { x = JSON.parse(m.s); } catch (err) { console.error(err); return; }
      onMsg(x);
      break;
    }
    case 'mx': { let x; try { x = JSON.parse(m.s); } catch (err) { return; } onMsg(x, m.buf); break; }
    case 'idle': busyOff(); break;
    case 'prog': {
      const pct = m.total ? Math.min(100, m.got / m.total * 100) : 0;
      $('sp-bar').style.width = pct.toFixed(1) + '%';
      $('sp-note').textContent = `Đã tải ${fmtKB(m.got)} / ${fmtKB(m.total)}` + (m.name ? ' · ' + fileLabel(m.name) : '');
      break;
    }
    case 'boot': $('sp-stage').textContent = m.v; break;
    case 'jspi': JSPI = !!m.v; break;
    case 'need-data':
      $('sp-stage').textContent = 'Nạp dữ liệu đã lưu…';
      dataReady.then((files) => W.postMessage({t: 'data', files}, files.map((f) => f.buf)));
      break;
    case 'ready':
      $('sp-bar').style.width = '100%';
      console.log('[web] sẵn sàng sau ' + (m.ms / 1000).toFixed(1) + ' s');
      break;
    case 'fs': onFs(m); break;
    case 'err': toast('Lỗi: ' + m.v, 'critical', 7000); break;
    case 'fatal': fatal(m.v); break;
    case 'needkey': location.replace('index.html?app=' + encodeURIComponent(APP)); break;
  }
};
W.onerror = (e) => fatal('Worker: ' + (e.message || e));

async function loadData() {
  const local = await idbAll();
  await cloudInit();
  console.log(`[web] dữ liệu: máy này ${local.files.length} tệp (lưu ${local.savedAt ? new Date(local.savedAt).toLocaleString('vi-VN') : '—'}) · kho tài khoản: ${CL.state}${CL.man ? ' ' + Object.keys(CL.man.files || {}).length + ' tệp (lưu ' + new Date(CL.man.savedAt || 0).toLocaleString('vi-VN') + ')' : ''}`);
  let files = local.files;
  if (CL.ok && CL.man && (CL.man.savedAt || 0) > (local.savedAt || 0) + 2000) {
    try {
      files = await cloudFiles(CL.man, local);
      await idbReplace(files, CL.man.savedAt);
      console.log('[web] dữ liệu lấy từ kho tài khoản (' + files.length + ' tệp)');
    } catch (e) { console.warn('[web] không lấy được dữ liệu từ kho tài khoản', e && (e.code || e.message) || e); files = local.files; }
  } else if (CL.ok && local.files.length && (!CL.man || (local.savedAt || 0) > (CL.man.savedAt || 0) + 2000)) {
    cloudLater(8000);
  }
  return files.map((f) => ({rel: f.rel, mt: f.mt, buf: toAB(f.buf).slice(0)}));
}
dataReady = withTimeout(loadData(), 30000).catch(() => idbAll().then((l) => l.files.map((f) => ({rel: f.rel, mt: f.mt, buf: toAB(f.buf).slice(0)}))).catch(() => []));
if (MODE === 'pwa') {
  /* tải về = tải thẳng của trình duyệt (thư mục Download); dữ liệu chỉ trên máy này → xin lưu bền */
  DL = {
    save: async ({filename, data}) => {
      const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data]));
      const a = document.createElement('a');
      a.href = url; a.download = filename; a.hidden = true;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    },
  };
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { }
  try { if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) { }
  document.title = APP_INFO[1];
  if ($('sp-title')) $('sp-title').textContent = APP_INFO[1];
  if ($('sp-desc')) $('sp-desc').textContent = APP_INFO[2];
}
W.postMessage({t: 'init', cfg: {app: APP, mode: MODE, w: innerWidth, h: innerHeight, nojspi: location.hostname === '127.0.0.1' && location.search.includes('nojspi')}});
}
