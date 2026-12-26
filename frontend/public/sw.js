"use strict";

// Ruhet vetëm faqja "pa lidhje". Aplikacioni dhe gjendja e vendeve vijnë
// gjithmonë nga serveri, që të mos shfaqet kurrë një gjendje e vjetër.
const CACHE = "autoparking-offline-1";
const FILES = ["offline.html", "assets/icons/icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("autoparking-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.mode === "navigate") {
    e.respondWith(fetch(e.request).catch(async () => (await caches.match("offline.html")) || Response.error()));
  } else if (e.request.url.endsWith("/assets/icons/icon-192.png")) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
  }
});
