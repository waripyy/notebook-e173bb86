'use strict';
// Расшифровывает файлы прямо в браузере и отвечает читалке так же, как server.py.
const root = new URL('./', self.location).pathname;
const TYPES = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', webm: 'video/webm',
  mp4: 'video/mp4', mov: 'video/quicktime', ogg: 'audio/ogg', m4a: 'audio/mp4', mp3: 'audio/mpeg',
};
const recent = new Map(); // несколько последних расшифрованных файлов, для перемотки
let waves = null;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

/* ключи лежат в IndexedDB неизвлекаемыми: сам пароль не хранится */
function store(mode, action) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('chitalka', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('k');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('k', mode);
      const request = action(tx.objectStore('k'));
      tx.oncomplete = () => { open.result.close(); resolve(request.result); };
      tx.onerror = () => reject(tx.error);
    };
  });
}
const loadKeys = () => store('readonly', (s) => s.get('keys'));

async function derive(password) {
  const meta = await (await fetch('meta.json', { cache: 'no-cache' })).json();
  const salt = Uint8Array.from(meta.salt.match(/../g), (h) => parseInt(h, 16));
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: meta.iterations }, base, 512);
  return {
    aes: await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['decrypt']),
    mac: await crypto.subtle.importKey('raw', bits.slice(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
  };
}

async function unseal(keys, file, label) {
  const res = await fetch(file, { cache: 'no-cache' });
  if (!res.ok) throw new Error('нет файла');
  const bytes = await res.arrayBuffer();
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: new TextEncoder().encode(label) },
    keys.aes, bytes.slice(12));
}

const gunzip = (buffer) => new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip')));
const json = (body) => new Response(body, { headers: { 'Content-Type': 'application/json' } });
const status = (code, text = null) => new Response(text, { status: code });

async function login(request) {
  const { password } = await request.json();
  const keys = await derive(password);
  try {
    await unseal(keys, 'data.bin', 'data');
  } catch (e) {
    return status(403, 'Неверный пароль.');
  }
  await store('readwrite', (s) => s.put(keys, 'keys'));
  return status(204);
}

async function logout() {
  recent.clear();
  waves = null;
  await store('readwrite', (s) => s.delete('keys'));
  return status(204);
}

async function data(keys) {
  try {
    return json(gunzip(await unseal(keys, 'data.bin', 'data')).body);
  } catch (e) {
    await logout(); // сайт пересобрали с другим паролем
    return status(401);
  }
}

async function wave(keys, path) {
  waves ??= gunzip(await unseal(keys, 'waves.bin', 'waves')).json();
  return json(JSON.stringify((await waves)[path] || []));
}

async function media(keys, path, range) {
  if (!recent.has(path)) {
    const sign = await crypto.subtle.sign('HMAC', keys.mac, new TextEncoder().encode(path));
    const name = [...new Uint8Array(sign)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
    recent.set(path, unseal(keys, `m/${name}`, path));
    if (recent.size > 6) recent.delete(recent.keys().next().value);
  }
  let buffer;
  try {
    buffer = await recent.get(path);
  } catch (e) {
    recent.delete(path);
    return status(404);
  }
  const headers = {
    'Content-Type': TYPES[path.split('.').pop().toLowerCase()] || 'application/octet-stream',
    'Accept-Ranges': 'bytes',
  };
  const size = buffer.byteLength;
  const m = /^bytes=(\d*)-(\d*)$/.exec(range || '');
  if (!m || !(m[1] || m[2])) return new Response(buffer, { headers: { ...headers, 'Content-Length': size } });
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start > end || start >= size) return status(416);
  headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  headers['Content-Length'] = end - start + 1;
  return new Response(buffer.slice(start, end + 1), { status: 206, headers });
}

async function route(request, path, url) {
  if (request.method === 'POST') return path === 'login' ? login(request) : logout();
  const keys = await loadKeys();
  if (!keys) return status(401);
  if (path === 'api/data') return data(keys);
  const rest = decodeURIComponent(path.replace(/^(media|api\/wave)\//, ''));
  if (path.startsWith('api/wave/')) return wave(keys, rest);
  const m4a = url.searchParams.get('as') === 'm4a' ? '.m4a' : '';
  return media(keys, rest + m4a, request.headers.get('Range'));
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(root)) return;
  const path = url.pathname.slice(root.length);
  if (/^(login|logout|api\/data|api\/wave\/|media\/)/.test(path)) e.respondWith(route(e.request, path, url));
});
