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

// Njoftimet nga serveri. Teksti bëhet këtu, me gjuhën dhe orën e pajisjes.
const hm = (ts) => new Date(ts).toTimeString().slice(0, 5);
const TEXT = {
  sq: {
    expiring: (d) => ["Koha e parkimit po mbaron", `${d.key}: edhe ${left(d.until)} min, deri në orën ${hm(d.until)}. Hape për ta zgjatur me 1 orë.`],
    expired: (d) => ["Koha e planifikuar mbaroi", `${d.key}: pagesa vazhdon sipas kohës reale derisa të dalësh.`],
    waitlist_offer: (d) => ["U lirua një vend për ty", `${d.key} mbahet për ty deri në orën ${hm(d.until)}. Hape për ta pranuar.`],
    waitlist_expired: (d) => ["Mundësia skadoi", `${d.key} i kaloi tjetrit në radhë. Mund të hysh përsëri në listë.`],
  },
  en: {
    expiring: (d) => ["Your parking time is ending", `${d.key}: ${left(d.until)} min left, until ${hm(d.until)}. Open to extend by 1 hour.`],
    expired: (d) => ["Your planned time has ended", `${d.key}: you keep paying for actual time until you leave.`],
    waitlist_offer: (d) => ["A spot opened up for you", `${d.key} is held for you until ${hm(d.until)}. Open to accept it.`],
    waitlist_expired: (d) => ["Your offer has expired", `${d.key} went to the next person in line. You can join the list again.`],
  },
};
const left = (ts) => Math.max(1, Math.ceil((ts - Date.now()) / 60_000));
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* njoftim pa përmbajtje */ }
  const [title, body] = (TEXT[d.lang] || TEXT.sq)[d.kind]?.(d) || ["AutoParking", ""];
  e.waitUntil(self.registration.showNotification(title, { body, tag: d.tag, icon: "assets/icons/icon-192.png", badge: "assets/icons/icon-192.png", data: { url: "/#/reserve" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "/", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (all) => {
    const open = all.find((c) => new URL(c.url).origin === self.location.origin);
    if (!open) return self.clients.openWindow(url);
    await open.focus();
    return open.navigate(url).catch(() => self.clients.openWindow(url));
  }));
});
self.addEventListener("fetch", (e) => {
  if (e.request.mode === "navigate") {
    e.respondWith(fetch(e.request).catch(async () => (await caches.match("offline.html")) || Response.error()));
  } else if (e.request.url.endsWith("/assets/icons/icon-192.png")) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
  }
});
