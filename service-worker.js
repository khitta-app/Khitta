/* خطة — service worker
   الشبكة الأول للصفحة نفسها (عشان أي نشر جديد يبان أول ما تفتح)،
   والكاش للأيقونات والملفات الثابتة، والصفحة محفوظة كاملة عشان تشتغل من غير نت.
   + إشعارات الموبايل: بيستقبل الإشعار من السيرفر ويعرضه، والضغط عليه بيفتح التطبيق. */
var CACHE = 'khitta-v2';
var SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', function(e){
  e.waitUntil(
    caches.open(CACHE).then(function(c){
      return c.addAll(SHELL).catch(function(){ return null; });
    }).then(function(){ return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function(e){
  e.waitUntil(
    caches.keys().then(function(keys){
      return Promise.all(keys.map(function(k){
        return k === CACHE ? null : caches.delete(k);
      }));
    }).then(function(){ return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function(e){
  var req = e.request;
  if(req.method !== 'GET') return;
  var url;
  try{ url = new URL(req.url); }catch(err){ return; }
  if(url.origin !== self.location.origin) return;   /* مواقيت الصلاة بتروح للنت مباشرة */

  if(req.mode === 'navigate' || req.destination === 'document'){
    e.respondWith(
      fetch(req).then(function(res){
        if(res && res.ok){
          var copy = res.clone();
          caches.open(CACHE).then(function(c){ c.put('./index.html', copy); });
        }
        return res;
      }).catch(function(){
        return caches.match(req).then(function(hit){
          return hit || caches.match('./index.html') || caches.match('./');
        });
      })
    );
    return;
  }

  e.respondWith(
    caches.match(req).then(function(hit){
      if(hit) return hit;
      return fetch(req).then(function(res){
        if(res && res.ok && res.type === 'basic'){
          var copy = res.clone();
          caches.open(CACHE).then(function(c){ c.put(req, copy); });
        }
        return res;
      });
    })
  );
});

/* ---------- الإشعارات ---------- */
self.addEventListener('push', function(e){
  var d = {};
  try{ d = e.data ? e.data.json() : {}; }catch(err){
    try{ d = { body: e.data ? e.data.text() : '' }; }catch(err2){ d = {}; }
  }
  var title = d.title || 'خطة';
  var opts = {
    body: d.body || '',
    icon: './icon-192.png',
    badge: './icon-192.png',
    tag: d.tag || 'khitta',
    renotify: true,
    dir: 'rtl',
    lang: 'ar',
    data: { url: d.url || './' }
  };
  e.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener('notificationclick', function(e){
  e.notification.close();
  var url = (e.notification.data && e.notification.data.url) || './';
  e.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(list){
      for(var i=0;i<list.length;i++){
        var u = list[i].url || '';
        if(u.indexOf('/Khitta/') > -1){ return list[i].focus(); }
      }
      if(clients.openWindow) return clients.openWindow(url);
      return null;
    })
  );
});
