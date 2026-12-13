/* global self, caches, fetch, Response, URL */
/*
 * Service worker do Open Stream (ADR 0026). Escopo propositalmente pequeno:
 * - guarda só a página "sem conexão" e os ícones;
 * - navegações vão sempre à rede; sem rede, mostra a página "sem conexão";
 * - API, mídia e páginas autenticadas nunca são guardadas (licenças e dados pessoais).
 */
const CACHE = 'openstream-shell-v1';
const OFFLINE_URL = '/offline';
const SHELL = [OFFLINE_URL, '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match(OFFLINE_URL).then((cached) => cached ?? Response.error()),
      ),
    );
    return;
  }
  const url = new URL(request.url);
  if (url.origin === self.location.origin && SHELL.includes(url.pathname)) {
    event.respondWith(caches.match(request).then((cached) => cached ?? fetch(request)));
  }
});
