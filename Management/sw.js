/* Service worker da área de Gestão: as páginas abrem mesmo sem rede.
 * - Páginas e ficheiros do site: tenta a rede primeiro (para receber sempre a
 *   versão mais recente) e usa a cópia guardada se a rede falhar ou demorar.
 * - Bibliotecas e tipos de letra externos (endereços com versão): cópia guardada.
 * - Pedidos ao Supabase nunca passam por aqui (são tratados por shared/offline.js).
 */
const VERSION = 'osteo-gestao-v10';
const CORE = [
  './', 'index.html',
  'shared/config.js', 'shared/auth.js', 'shared/offline.js', 'shared/tasks.js', 'shared/tasks.css', 'shared/templates.js', 'shared/theme.css', 'shared/brand.js', 'shared/monitor.js', 'shared/feedback.js', 'shared/passa.js', 'shared/columns.js', 'shared/agenda.js', 'Agenda/', 'shared/list.css', 'NotasClinicas/', 'shared/admin.css',
  'shared/logo.png', 'shared/favicon.png',
  'Pacientes/', 'Pacientes/index.html', 'Pacientes/ficha.html', 'Pacientes/ficha.js', 'Pacientes/forms.js',
  'Pacientes/common.js', 'Pacientes/data.js', 'Pacientes/pacientes.css',
  'Assimetrias/', 'Assimetrias/index.html', 'Assimetrias/relatorio.html', 'Assimetrias/plg.css', 'Assimetrias/calc.js',
  'Assimetrias/advice.js', 'Assimetrias/db.js',
];
const LIBS = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js',
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.4/dist/chart.umd.js',
];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await Promise.all(CORE.concat(LIBS).map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

async function networkFirst(req) {
  const c = await caches.open(VERSION);
  try {
    const res = await withTimeout(fetch(req), 6000);
    if (res && res.ok) c.put(req, res.clone());
    return res;
  } catch (e) {
    const hit = await c.match(req) || await c.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') return new Response('<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="font-family:sans-serif;text-align:center;padding:3rem 1rem;color:#33452F">Sem ligação, e esta página ainda não foi aberta neste dispositivo.<br><br><a href="./">Voltar ao painel</a></body>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    throw e;
  }
}
async function cacheFirst(req) {
  const c = await caches.open(VERSION);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (/supabase\.co$/.test(url.hostname)) return;                       // dados: nunca em cache aqui
  if (url.origin === location.origin) {
    if (!url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
    e.respondWith(networkFirst(req));
  } else if (/cdn\.jsdelivr\.net|fonts\.(googleapis|gstatic)\.com/.test(url.hostname)) {
    e.respondWith(cacheFirst(req));
  }
});
