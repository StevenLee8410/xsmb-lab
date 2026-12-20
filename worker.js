self.__MODE__ = 'pwa';
self.__SIZES__ = {"pyodide.asm.wasm": 8647684, "python_stdlib.zip": 2424003, "pyodide-lock.json": 1615, "numpy-2.2.5-cp313-cp313-pyemscripten_2025_0_wasm32.whl": 2823762, "scipy-1.14.1-cp313-cp313-pyemscripten_2025_0_wasm32.whl": 16426457, "scikit_learn-1.7.0-cp313-cp313-pyemscripten_2025_0_wasm32.whl": 5627515, "joblib-1.4.2-py3-none-any.whl": 175431, "threadpoolctl-3.5.0-py3-none-any.whl": 18414, "bundles.json": 0, "gamelab.bin": 4023538, "workstation.bin": 15642069};
/* XSMB Game Lab — Web Worker: Pyodide (CPython/WebAssembly) chạy mã Python GỐC của Game Lab.
   Luồng giao diện (app.js) chỉ vẽ; mọi logic, thuật toán, trạng thái widget nằm ở đây. */
'use strict';
const BASE = new URL('./', self.location.href).href;
/* Pyodide 0.29.5 (CPython 3.13.2 + numpy/scipy/scikit-learn) đặt NGAY TRÊN artifact: trang artifact chỉ cho
   fetch() tới chính nó (connect-src 'self'), nên mọi tệp nhị phân đi từ cùng nguồn — tệp của trang (py/) và
   tài sản /_blob/ (thư viện chuẩn + wheel, ánh xạ trong py/assets.json). */
const LOCAL = /^(127\.0\.0\.1|localhost)$/.test(self.location.hostname);
const CDN = 'https://cdn.jsdelivr.net/pyodide/v0.29.5/full/';
/* MODE 'artifact' (trong Claude): chỉ MÃ JS (pyodide.js, pyodide.asm.js) nạp bằng importScripts từ CDN Pyodide mà
   artifact cho phép (script-src); chạy thử trên máy thì lấy bản sao cục bộ.
   MODE 'pwa' (chạy độc lập): mọi tệp Pyodide nằm phẳng cạnh trang, mã app là gói mã hoá <app>.bin */
const MODE = self.__MODE__ || 'artifact';
let APP = 'gamelab';
const JSDIR = MODE === 'pwa' ? BASE : (LOCAL ? BASE + 'py/' : CDN);
const PYDIR = MODE === 'pwa' ? BASE : BASE + 'py/';
let ASSETS = {};
const SIZES = self.__SIZES__ || {};          /* kích thước tệp (để báo tiến trình tải thật) — assemble chèn */
let py = null, api = null;
const inbox = [];
let waiter = null, busy = false, pumpTimer = null, lastFs = 0, started = false;

function post(m, tr) { try { self.postMessage(m, tr || []); } catch (e) { console.error(e); } }

/* ── lỗi tải tệp lõi: báo NGAY. Pyodide tự nuốt lỗi nạp wasm / thư viện chuẩn (chỉ console.warn) rồi đứng
      im mãi ở "Tải Python" — chính là lỗi màn hình treo trên S24 (12/12/2026) ── */
let failBoot = () => {};
const bootFailed = new Promise((_, rej) => { failBoot = rej; });
bootFailed.catch(() => {});
function loadFail(name, why) {
  const e = new Error('Không tải được ' + name + ' — ' + why + '.\nMở lại trang; nếu vẫn lỗi, chụp màn hình này gửi người hỗ trợ.');
  failBoot(e);
  return e;
}
for (const fn of ['instantiateStreaming', 'instantiate']) {
  const orig = WebAssembly[fn];
  if (typeof orig !== 'function') continue;
  WebAssembly[fn] = async function (...a) {
    try { return await orig.apply(WebAssembly, a); } catch (err) {
      failBoot(new Error('Không khởi tạo được lõi Python (WebAssembly): ' + err));
      throw err;
    }
  };
}

/* ── tệp nhị phân (lõi wasm, thư viện chuẩn, wheel) giữ trong bộ đệm của trình duyệt (Cache Storage):
      lần mở sau không tải lại ~35 MB. Tài sản /_blob/ bất biến (mỗi lần tải lên là một id mới) ── */
const BIN_CACHE = 'xsmb-gl-bin-v1';
const netStat = {net: 0, netBytes: 0, cache: 0};
async function binGet(url) {
  try {
    if (!self.caches) return null;
    const r = await (await caches.open(BIN_CACHE)).match(url);
    return r ? await r.blob() : null;
  } catch (err) { return null; }
}
async function binPut(url, blob, type) {
  try {
    if (!self.caches) return;
    await (await caches.open(BIN_CACHE)).put(url, new Response(blob, {headers: {'Content-Type': type}}));
  } catch (err) { console.warn('[web] không ghi được bộ đệm', err); }
}
async function sha256hex(blob) {
  if (!(self.crypto && crypto.subtle)) return '';
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

/* ── tải tệp có báo tiến trình + sửa kiểu MIME (wasm) ── */
let gotBytes = 0, totalBytes = 0, lastProgT = performance.now();
for (const k in SIZES) totalBytes += SIZES[k];
function prog(n, name) {
  gotBytes += n;
  lastProgT = performance.now();
  post({t: 'prog', got: gotBytes, total: totalBytes, name});
}
const _fetch = self.fetch.bind(self);
self.fetch = async function (input, init) {
  const url = typeof input === 'string' ? input : (input instanceof URL ? input.href : (input && input.url) || '');
  const name = url.slice(url.lastIndexOf('/') + 1).split('?')[0];
  const asset = ASSETS[name] && (url.startsWith(BASE) || url.startsWith(JSDIR)) ? ASSETS[name] : null;
  if (!asset && !url.startsWith(BASE)) {
    /* tệp khác nguồn ngoài bảng tài sản: trang artifact chặn (connect-src 'self') → báo ngay, không treo */
    return _fetch(input, init).catch((err) => { throw loadFail(name, 'trang chặn tải khác nguồn (' + err + ')'); });
  }
  const target = asset ? new URL(asset.url, self.location.origin).href : url;
  const type = name.endsWith('.wasm') ? 'application/wasm' : (name.endsWith('.json') ? 'application/json' : 'application/octet-stream');
  if (asset) {
    const hit = await binGet(target);
    if (hit && (!asset.size || hit.size === asset.size)) {
      netStat.cache++;
      prog(hit.size, name);
      return new Response(hit, {status: 200, headers: {'Content-Type': type}});
    }
  }
  let res;
  try {
    res = await _fetch(target, init && init.integrity ? Object.assign({}, init, {integrity: undefined}) : init);
  } catch (err) {
    throw loadFail(name, 'mạng bị ngắt hoặc bị chặn (' + err + ')');
  }
  if (!res.ok) throw loadFail(name, 'máy chủ trả HTTP ' + res.status);
  const chunks = [];
  try {
    if (res.body) {
      const reader = res.body.getReader();
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        chunks.push(value);
        prog(value.length, name);
      }
    } else chunks.push(new Uint8Array(await res.arrayBuffer()));
  } catch (err) {
    throw loadFail(name, 'đứt kết nối giữa chừng (' + err + ')');
  }
  const blob = new Blob(chunks);
  if (asset) {
    if (asset.sha256) {
      const h = await sha256hex(blob);
      if (h && h !== asset.sha256) throw loadFail(name, 'nội dung tải về sai mã kiểm tra (' + blob.size + ' byte)');
    }
    netStat.net++; netStat.netBytes += blob.size;
    binPut(target, blob, type);
  }
  return new Response(blob, {status: 200, headers: {'Content-Type': type}});
};

/* canh mạng đứng: không nhận thêm byte nào quá 90 giây trong lúc nạp → báo lỗi thay vì treo màn hình */
function stallGuard() {
  let timer = null;
  const p = new Promise((_, rej) => {
    timer = setInterval(() => {
      if (performance.now() - lastProgT > 90000) {
        rej(new Error('Mạng đứng quá 90 giây khi tải Python (đã tải ' + (gotBytes / 1048576).toFixed(1) + ' MB). '
          + 'Kiểm tra kết nối rồi mở lại trang — phần đã tải được giữ lại, lần sau tải tiếp nhanh hơn.'));
      }
    }, 5000);
  });
  p.catch(() => {});
  return {p, stop: () => clearInterval(timer)};
}

/* ── nhường định kỳ như luồng thật (GIL đổi luồng mỗi vài ms): CPython/Emscripten đọc bộ đệm tín hiệu
      này ở các điểm kiểm tra của vòng thông dịch; quá ~0.1 s chưa nhường → báo SIGINT → Python nhường JS ── */
let lastYieldT = performance.now(), sigCnt = 0, sigArmed = false, JSPI_OK = false;
const SIGBUF = {
  get 0() {
    if (!sigArmed || ((++sigCnt) & 63) !== 0) return 0;
    const t = performance.now();
    if (t - lastYieldT < 110) return 0;
    lastYieldT = t;
    return 2;
  },
  set 0(v) { },
};

/* ── cầu nối Python ⇄ JS ── */
self.XB = {
  send(s) { post({t: 'm', s}); },
  sendx(s) {
    let m;
    try { m = JSON.parse(s); } catch (e) { return; }
    if (m.t === 'export') {
      let buf = null;
      try { buf = py.FS.readFile(m.path); } catch (e) { }
      post({t: 'mx', s, buf}, buf ? [buf.buffer] : []);
    } else if (m.t === 'fs') {
      shipFs(m.v);
    } else post({t: 'm', s});
  },
  take() {
    if (!inbox.length) return '';
    const a = inbox.splice(0);
    return JSON.stringify(a);
  },
  wait(ms) {
    lastYieldT = performance.now();
    if (ms >= 30) post({t: 'idle'});
    return new Promise((res) => {
      if (inbox.length) { res(); return; }
      waiter = res;
      setTimeout(() => { if (waiter === res) { waiter = null; res(); } }, Math.max(0, ms | 0));
    });
  },
  sleep(ms) { lastYieldT = performance.now(); return new Promise((res) => setTimeout(res, Math.max(0, ms | 0))); },
  arm(on) { sigArmed = !!on && JSPI_OK; lastYieldT = performance.now(); },
};

function shipFs(v) {
  const HOME = '/data/home/';
  const ch = [], tr = [];
  for (const [rel, size, mt] of (v.ch || [])) {
    try {
      const buf = py.FS.readFile(HOME + rel);
      ch.push({rel, size, mt, buf}); tr.push(buf.buffer);
    } catch (e) { }
  }
  post({t: 'fs', ch, del: v.del || []}, tr);
}

function pushEv(v) {
  /* gõ / dán liên tiếp vào cùng một ô: giữ bản mới nhất */
  if (v && v.k === 'edit') {
    for (let j = inbox.length - 1; j >= 0; j--) {
      const x = inbox[j];
      if (x.k === 'edit' && x.i === v.i) { inbox.splice(j, 1); break; }
      if (x.k !== 'edit') break;
    }
  }
  inbox.push(v);
}

/* tệp dữ liệu vừa đổi → luồng giao diện lưu bền (tối đa 1 lần / 2.5 s; lượt bị dồn được hẹn lại) */
let fsTimer = null;
function fsCheck() {
  const now = Date.now();
  if (now - lastFs < 2500) {
    if (!fsTimer) fsTimer = setTimeout(() => { fsTimer = null; if (busy) return; fsCheck(); }, 2600 - (now - lastFs));
    return;
  }
  lastFs = now;
  try {
    const s = api.fs_changes();
    if (s) shipFs(JSON.parse(s));
  } catch (e) { console.error(e); }
}

/* gọi Python: có JSPI → callPromising (hộp thoại chặn được); không có → gọi thường (bản rút gọn) */
function callPy(fn, ...args) { return JSPI_OK ? fn.callPromising(...args) : Promise.resolve(fn(...args)); }

/* bộ đệm .pyc trong IndexedDB của worker */
function pycDb() {
  return new Promise((res) => {
    try {
      const r = indexedDB.open('xsmb_' + APP + '_pyc', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('c');
      r.onsuccess = () => res(r.result);
      r.onerror = r.onblocked = () => res(null);
    } catch (e) { res(null); }
  });
}
async function pycLoad(ver) {
  const db = await pycDb();
  if (!db) return null;
  return new Promise((res) => {
    try {
      const q = db.transaction('c').objectStore('c').get('pyc');
      q.onsuccess = () => { const v = q.result; res(v && v.ver === ver ? v.files : null); };
      q.onerror = () => res(null);
    } catch (e) { res(null); }
  });
}
async function pycSave(ver, files) {
  const db = await pycDb();
  if (!db || !files.length) return;
  try { db.transaction('c', 'readwrite').objectStore('c').put({ver, files}, 'pyc'); } catch (e) { }
}
function walkPyc(dir, out) {
  for (const n of py.FS.readdir(dir)) {
    if (n === '.' || n === '..') continue;
    const p = dir + '/' + n;
    const st = py.FS.stat(p);
    if (py.FS.isDir(st.mode)) walkPyc(p, out);
    else if (n.endsWith('.pyc') && dir.endsWith('__pycache__')) { const b = py.FS.readFile(p); out.push({path: p, buf: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)}); }
  }
  return out;
}

function kick() {
  if (waiter) { const w = waiter; waiter = null; w(); return; }
  if (started && !busy) schedule(0);
}

function schedule(ms) {
  if (pumpTimer !== null) clearTimeout(pumpTimer);
  pumpTimer = setTimeout(() => { pumpTimer = null; runPump(); }, Math.max(0, ms));
}

async function runPump() {
  if (busy || !api) return;
  busy = true;
  lastYieldT = performance.now();
  let next = -1;
  try {
    next = await callPy(api.pump);
  } catch (e) {
    post({t: 'err', v: String(e && e.message || e)});
    console.error(e);
  } finally { busy = false; }
  post({t: 'idle'});
  fsCheck();
  if (inbox.length) schedule(0);
  else if (next >= 0) schedule(Math.min(next, 2147483647));
}

let dataResolve = null;
function importFiles(v) {
  /* tệp người dùng chọn (input file) → /data/imports → Python nhận đường dẫn như QFileDialog */
  const paths = [];
  py.FS.mkdirTree('/data/imports');
  for (const f of v.files || []) {
    let name = String(f.name || 'tep').replace(/[\\/:*?"<>|]+/g, '_').slice(-120) || 'tep';
    let p = '/data/imports/' + name, k = 2;
    while (py.FS.analyzePath(p).exists) { const dot = name.lastIndexOf('.'); p = '/data/imports/' + (dot > 0 ? name.slice(0, dot) + '_' + k + name.slice(dot) : name + '_' + k); k++; }
    py.FS.writeFile(p, new Uint8Array(f.buf));
    paths.push(p);
  }
  v.v = paths;
  delete v.files;
}

self.onmessage = async (e) => {
  const m = e.data;
  if (m.t === 'ev') { if (m.v && m.v.files) { try { importFiles(m.v); } catch (err) { console.error(err); m.v.v = []; delete m.v.files; } } pushEv(m.v); kick(); return; }
  if (m.t === 'data') { if (dataResolve) dataResolve(m.files || []); return; }
  if (m.t === 'evs') { for (const v of m.v) pushEv(v); kick(); return; }
  if (m.t === 'init') { boot(m).catch((err) => post({t: 'fatal', v: String(err && err.stack || err)})); return; }
  if (m.t === 'readfile') {
    let buf = null;
    try { buf = py.FS.readFile(m.path); } catch (err) { }
    post({t: 'file', id: m.id, buf}, buf ? [buf.buffer] : []);
  }
};

/* ── bản chạy độc lập: khoá giải mã (CryptoKey AES-GCM, không xuất được) do trang mở khoá lưu trong IndexedDB ── */
function keyLoad(name) {
  return new Promise((res) => {
    try {
      const r = indexedDB.open('xsmb_lab', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('k');
      r.onsuccess = () => {
        try {
          const g = r.result.transaction('k', 'readonly').objectStore('k').get(name || 'aes');
          g.onsuccess = () => res(g.result || null);
          g.onerror = () => res(null);
        } catch (e) { res(null); }
      };
      r.onerror = r.onblocked = () => res(null);
    } catch (e) { res(null); }
  });
}
/* v1.6: app có khoá riêng (apps.<app>.kdf trong bundles.json) → khoá 'aes_<app>'; không có → khoá chung 'aes' */
function keyName(B, app) {
  const a = B && B.apps && B.apps[app];
  return a && a.kdf && a.check ? (a.key || ('aes_' + app)) : 'aes';
}
async function keyFor(app) {
  let B = null;
  try {
    const br = await self.fetch(BASE + 'bundles.json', {cache: 'no-cache'});
    if (br.ok) B = await br.json();
  } catch (e) { }
  return keyLoad(keyName(B, app));
}
async function loadBundle(app) {
  const br = await self.fetch(BASE + 'bundles.json', {cache: 'no-cache'});
  if (!br.ok) throw new Error('Không tải được bundles.json (' + br.status + ')');
  const B = await br.json();
  const info = B.apps && B.apps[app];
  if (!info) throw new Error('Bộ cài không có app "' + app + '"');
  const key = await keyLoad(keyName(B, app));
  if (!key) return null;
  const r = await self.fetch(BASE + info.file + '?v=' + info.sha256.slice(0, 16));
  if (!r.ok) throw loadFail(info.file, 'máy chủ trả HTTP ' + r.status);
  const buf = new Uint8Array(await r.arrayBuffer());
  if (new TextDecoder().decode(buf.subarray(0, 8)) !== 'XSMBENC1') throw loadFail(info.file, 'không phải gói mã hoá của app');
  let plain;
  try {
    plain = await crypto.subtle.decrypt({name: 'AES-GCM', iv: buf.subarray(8, 20)}, key, buf.subarray(20));
  } catch (err) { return null; }          // sai khoá (đổi mật khẩu / bộ cài mới) → mở khoá lại
  py.FS.mkdirTree('/app');
  py.FS.writeFile('/tmp/_app.zip', new Uint8Array(plain));
  /* giải nén + đặt mốc giờ cố định (để .pyc của lần trước vẫn hợp lệ) */
  py.runPython(`
def _xsmb_unpack(mt):
    import os, zipfile
    with zipfile.ZipFile('/tmp/_app.zip') as z:
        z.extractall('/app')
    for d, ds, fs in os.walk('/app'):
        for f in fs:
            os.utime(os.path.join(d, f), (mt, mt))
    os.remove('/tmp/_app.zip')
_xsmb_unpack(${Math.floor(B.mtime || 1797000000)})
del _xsmb_unpack
`);
  return {version: info.sha256.slice(0, 16), mtime: B.mtime};
}

async function boot(m) {
  const t0 = performance.now();
  const step = (v) => post({t: 'boot', v});
  if (typeof WebAssembly === 'undefined') throw new Error('Trình duyệt không có WebAssembly.');
  const jspi = !(m.cfg && m.cfg.nojspi) && (typeof WebAssembly.Suspending === 'function' || typeof WebAssembly.Function === 'function');
  JSPI_OK = jspi;
  post({t: 'jspi', v: jspi});
  APP = (m.cfg && m.cfg.app) || 'gamelab';
  step('Tải Python (Pyodide)…');
  ASSETS = {};
  if (MODE === 'pwa') {
    for (const k in SIZES) if (k.endsWith('.bin') && k !== APP + '.bin') totalBytes -= SIZES[k];
    /* có khoá giải mã chưa? chưa → về màn hình mở khoá ngay, khỏi tải Python vô ích */
    if (!(await keyFor(APP))) { post({t: 'needkey'}); return; }
  } else {
    let ar;
    try { ar = await _fetch(PYDIR + 'assets.json'); } catch (err) { throw loadFail('py/assets.json', String(err)); }
    if (!ar.ok) throw loadFail('py/assets.json', 'máy chủ trả HTTP ' + ar.status);
    const amap = await ar.json();
    for (const k in amap) ASSETS[k] = typeof amap[k] === 'string' ? {url: amap[k]} : amap[k];
  }
  try {
    importScripts(JSDIR + 'pyodide.js');
  } catch (err) {
    throw new Error('Không tải được ' + JSDIR + 'pyodide.js — kiểm tra kết nối mạng rồi mở lại trang.\n' + err);
  }
  /* Pyodide nuốt lỗi nạp WebAssembly / thư viện chuẩn rồi treo — lỗi tải báo ngay (bootFailed), mạng đứng thì canh giờ */
  let sg = stallGuard();
  try {
    py = await Promise.race([loadPyodide({indexURL: JSDIR, lockFileURL: PYDIR + 'pyodide-lock.json',
      stdout: (s) => console.log(s), stderr: (s) => console.warn(s)}), bootFailed, sg.p]);
  } finally { sg.stop(); }
  try { py.setInterruptBuffer(SIGBUF); } catch (err) { console.warn('interrupt buffer', err); }
  step('Tải numpy · scipy · scikit-learn…');
  lastProgT = performance.now();
  sg = stallGuard();
  try {
    await Promise.race([py.loadPackage(['numpy', 'scipy', 'scikit-learn'],
      {messageCallback: () => {}, errorCallback: (s) => console.warn(s)}), bootFailed, sg.p]);
  } finally { sg.stop(); }
  if (MODE !== 'pwa') {
    console.log('[web] thư viện nhị phân: ' + netStat.net + ' tệp tải mạng (' + (netStat.netBytes / 1048576).toFixed(1)
      + ' MB), ' + netStat.cache + ' tệp từ bộ đệm máy');
  }
  let man;
  if (MODE === 'pwa') {
    step('Giải mã + nạp mã app (mã gốc, không sửa)…');
    man = await loadBundle(APP);
    if (!man) { post({t: 'needkey'}); return; }
  } else {
    step('Tải mã Game Lab (mã gốc, không sửa)…');
    const mres = await self.fetch(BASE + 'app/manifest.json');
    if (!mres.ok) throw new Error('Không tải được app/manifest.json (' + mres.status + ')');
    man = await mres.json();
    const MT = man.mtime * 1000;
    await Promise.all(man.files.map(async ([rel]) => {
      const r = await self.fetch(BASE + 'app/' + rel + '.txt');
      if (!r.ok) throw new Error('Không tải được ' + rel + ' (' + r.status + ')');
      const p = '/app/' + rel;
      py.FS.mkdirTree(p.slice(0, p.lastIndexOf('/')));
      py.FS.writeFile(p, new Uint8Array(await r.arrayBuffer()));
      py.FS.utime(p, MT, MT);
    }));
  }
  /* mã đã biên dịch (.pyc) của lần chạy trước — cùng phiên bản mã thì dùng lại, khỏi biên dịch ~3 MB nguồn */
  const pyc = MODE === 'pwa' ? true : await pycLoad(man.version);   /* bản độc lập: .pyc đã nằm sẵn trong gói */
  if (Array.isArray(pyc)) {
    for (const f of pyc) {
      try { py.FS.mkdirTree(f.path.slice(0, f.path.lastIndexOf('/'))); py.FS.writeFile(f.path, new Uint8Array(f.buf)); } catch (err) { }
    }
  }
  py.runPython('import sys\nsys.dont_write_bytecode = False');
  /* dữ liệu đã lưu (IndexedDB / kho riêng tư của tài khoản) → /data/home */
  step('Nạp dữ liệu đã lưu…');
  const files = await new Promise((res) => { dataResolve = res; post({t: 'need-data'}); });
  const HOME = '/data/home/';
  py.FS.mkdirTree('/data/home');
  let nf = 0;
  for (const f of files) {
    try {
      const p = HOME + f.rel;
      py.FS.mkdirTree(p.slice(0, p.lastIndexOf('/')));
      py.FS.writeFile(p, new Uint8Array(f.buf));
      if (f.mt) { const t = f.mt; py.FS.utime(p, t, t); }
      nf++;
    } catch (err) { console.warn('restore', f.rel, err); }
  }
  if (nf) console.log('[web] khôi phục ' + nf + ' tệp dữ liệu');
  py.runPython("import sys\nif '/app' not in sys.path: sys.path.insert(0, '/app')");
  const boot = py.pyimport('xsmb_web.boot');
  api = {pump: boot.pump, fs_changes: boot.fs_changes};
  step(MODE === 'pwa' ? 'Khởi động…' : (pyc ? 'Khởi động Game Lab…' : 'Biên dịch mã Game Lab lần đầu (lần sau nhanh hơn)…'));
  started = false;
  busy = true;
  lastYieldT = performance.now();
  let next = -1;
  try {
    next = await callPy(boot.start, self.XB, JSON.stringify(m.cfg || {}));
  } finally { busy = false; }
  started = true;
  post({t: 'ready', ms: Math.round(performance.now() - t0)});
  if (!pyc) setTimeout(() => { try { pycSave(man.version, walkPyc('/app', [])); } catch (err) { console.warn('pyc', err); } }, 1500);
  post({t: 'idle'});
  lastFs = Date.now();
  if (inbox.length) schedule(0); else if (next >= 0) schedule(next);
}
