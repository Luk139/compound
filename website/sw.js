/**
 * sw.js - a deliberately minimal service worker.
 *
 * Its only real job is to exist and handle the fetch event, since that's part of what Chrome
 * and Edge look for before offering to install a site as a PWA. It does NOT cache anything -
 * this site is actively being redeployed constantly during development, and a caching service
 * worker that serves yesterday's JS after today's deploy is a worse bug than having no offline
 * support at all. Every request just passes straight through to the network, unchanged.
 *
 * Worth revisiting once the site's release cadence slows down - a real cache-then-network
 * strategy (with a version-based cache name that changes on each deploy, so old caches get
 * cleared automatically) would be the natural next step for genuine offline support.
 */

self.addEventListener('install', () => {
  self.skipWaiting(); // don't make the person wait for every open tab to close before an update applies
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  event.respondWith(fetch(event.request));
});
