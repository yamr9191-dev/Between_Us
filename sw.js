importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyDZsAZs8dDLHiye1nD-R0FkQ0yK4SSyalM",
  authDomain: "between-us-f25af.firebaseapp.com",
  projectId: "between-us-f25af",
  storageBucket: "between-us-f25af.firebasestorage.app",
  messagingSenderId: "1088648696859",
  appId: "1:1088648696859:web:98ae40344b2791e43754be"
});

const messaging = firebase.messaging();
messaging.onBackgroundMessage(payload => {
  if (!payload.notification) {
    self.registration.showNotification(payload.data?.title || "Between Us ♡", {
      body: payload.data?.body || "A little note for you.",
      icon: "./assets/icon-192.png",
      badge: "./assets/icon-192.png",
      tag: "between-us-note",
      data: { url: "./" }
    });
  }
});

const CACHE = "between-us-shell-v3";
const CORE = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./firebase-config.js",
  "./manifest.webmanifest",
  "./assets/icon-192.png",
  "./assets/icon-512.png"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(CORE).catch(console.warn))
  );
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== location.origin) return;
  event.respondWith(
    fetch(event.request)
      .then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then(cache => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request).then(response => response || caches.match("./index.html")))
  );
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
      for (const client of list) {
        if ("focus" in client) return client.focus();
      }
      return clients.openWindow("./");
    })
  );
});
