/* XSMB Lab — service worker: chạy không cần mạng sau lần tải đầu.
   • Trang + mã app (đã mã hoá): bộ đệm theo PHIÊN BẢN — bản mới lên thì thay trọn bộ.
   • Lõi Python (Pyodide + numpy/scipy/sklearn): bộ đệm riêng, giữ qua các lần cập nhật app (khỏi tải lại ~35 MB). */
'use strict';
const VERSION = '2.3-390384f8';
const APP_CACHE = 'xsmb-app-' + VERSION;
const RT_CACHE = 'xsmb-rt-pyodide-0.29.5';
const SHELL = ["index.html", "app.html", "app.js", "app.css", "worker.js", "manifest.webmanifest", "bundles.json", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "mono.woff2"];
const RT = /^(pyodide\.js|pyodide\.asm\.js|pyodide\.asm\.wasm|python_stdlib\.zip|.+\.whl)$/;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(APP_CACHE);
    await c.addAll(SHELL.map((u) => new Request(u, {cache: 'reload'})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) {
      if ((k.startsWith('xsmb-app-') && k !== APP_CACHE) || (k.startsWith('xsmb-rt-') && k !== RT_CACHE)) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin) return;
  const scope = new URL(self.registration.scope);
  if (!u.pathname.startsWith(scope.pathname)) return;
  const name = u.pathname.slice(scope.pathname.length) || 'index.html';
  if (name.includes('/')) return;
  e.respondWith(serve(req, u, name));
});

async function serve(req, u, name) {
  const rt = RT.test(name);
  const cache = await caches.open(rt ? RT_CACHE : APP_CACHE);
  const nav = req.mode === 'navigate';
  /* trang (index.html?app=…, app.html?app=…) dùng chung một bản đệm; tệp khác khớp đúng địa chỉ (gồm ?v=) */
  const key = nav || SHELL.includes(name) ? new URL(name, self.registration.scope).href : u.href;
  const hit = await cache.match(key);
  if (hit) return hit;
  try {
    const res = await fetch(nav ? key : req.url, {cache: rt ? 'default' : 'no-cache', credentials: 'same-origin'});
    if (res.ok && res.status === 200 && res.type === 'basic') cache.put(key, res.clone()).catch(() => {});
    return res;
  } catch (err) {
    if (nav) {
      const idx = await caches.match(new URL('index.html', self.registration.scope).href);
      if (idx) return idx;
    }
    throw err;
  }
}
