/* sw.js — 앱 껍데기를 캐시해 오프라인에서도 바로 뜨게 한다.
 * 캐시를 먼저 보여 주고(빠른 실행) 뒤에서 최신 파일로 조용히 갱신한다.
 * 사용자 기록(localStorage)은 여기서 다루지 않는다.
 */
var CACHE = 'pf-cache-v1.1.0';
var ASSETS = [
  './',
  './index.html',
  './styles.css',
  './calc.js',
  './app.js',
  './manifest.json',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      // 설치 시에는 브라우저 HTTP 캐시를 쓰지 않고 파일을 새로 받아 둔다
      return Promise.all(ASSETS.map(function (url) {
        return fetch(new Request(url, { cache: 'reload' })).then(function (response) {
          if (response && response.status === 200) { return cache.put(url, response); }
          return null;
        }).catch(function () { return null; });
      }));
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key !== CACHE) { return caches.delete(key); }
        return null;
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') { return; }

  var url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) { return; }

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then(function (hit) {
      // 브라우저 HTTP 캐시(깃허브 Pages 10분)를 건너뛰고 서버에 최신 여부를 확인한다
      var network = fetch(request, { cache: 'no-cache' }).then(function (response) {
        if (response && response.status === 200 && response.type === 'basic') {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      }).catch(function () {
        if (request.mode === 'navigate') {
          return caches.match('./index.html');
        }
        return hit || new Response('', { status: 504, statusText: 'offline' });
      });
      return hit || network;
    })
  );
});
