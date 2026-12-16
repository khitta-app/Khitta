/* خطة — العامل المساعد (service worker)
   ================================================================
   ١) التطبيق بيفتح من غير نت: index.html والأيقونات والمانيفست محفوظين في كاش.
   ٢) الصفحة نفسها دايماً بتحاول تجيب أحدث نسخة من النت الأول، والكاش بديل بس
      لو النت وقع أو اتأخر — فالنشر الجديد بيبان أول ما تفتح التطبيق، ومش بيتقفل
      على نسخة قديمة.
   ٣) التلاوات: أول مرة تتشغل بتتحفظ كاملة، وبعد كده بتشتغل من الكاش بدون نت.
      مش بنحمّلها كلها مرة واحدة عشان مبنزّلش ميجابايتات من غير ما حد يطلبها.
   ملاحظة للمين دلوقتي: index.html بيتحدّث لوحده مع كل نشر (الشبكة الأول)، فمش
   لازم تغيّر رقم SHELL_CACHE. غيّره بس لو عدّلت منطق الـ sw.js نفسه.
   كل المسارات نسبية (./) عشان يشتغل تحت /Khitta/ على GitHub Pages. */

var SHELL_CACHE = 'khitta-shell-v2';
var AUDIO_CACHE = 'khitta-audio-v2';

var SHELL = [
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];

/* التلاوات اللي برّه الريبو (سيرفر mp3quran) — بندعمها لو السيرفر سامح بالـ CORS */
var CDN_AUDIO_HOSTS = { 'cdn.mp3quran.net': 1 };

var AUDIO_MAX_ENTRIES = 12;   /* سقف عدد التلاوات المحفوظة */
var DOC_TIMEOUT_MS = 6000;    /* لو النت أبطأ من كده، بنفتح المحفوظ */

var SCOPE_PATH = (function(){
  try{ return new URL('./', self.location).pathname; }catch(e){ return '/'; }
})();

/* ---------------------------------------------------------------- install */
self.addEventListener('install', function(e){
  e.waitUntil((async function(){
    var cache = await caches.open(SHELL_CACHE);
    /* add واحد واحد: لو أيقونة ناقصة متوقّعش التنزيل كله */
    await Promise.all(SHELL.map(function(u){
      return cache.add(new Request(u, { cache: 'reload' })).catch(function(){ return null; });
    }));
    await self.skipWaiting();
  })());
});

/* --------------------------------------------------------------- activate */
self.addEventListener('activate', function(e){
  e.waitUntil((async function(){
    var keys = await caches.keys();
    await Promise.all(keys.map(function(k){
      if(k === SHELL_CACHE || k === AUDIO_CACHE) return null;
      if(k.indexOf('khitta') === 0) return caches.delete(k);  /* كاش العامل القديم */
      return null;
    }));
    await self.clients.claim();
  })());
});

/* ------------------------------------------------------------------ fetch */
self.addEventListener('fetch', function(e){
  var req = e.request;
  var p = '';
  try{ p = new URL(req.url).pathname; }catch(err){}
  if(p.indexOf('/montage/') !== -1){ e.respondWith(fetch(req)); return; }
  if(req.method !== 'GET') return;

  var url;
  try{ url = new URL(req.url); }catch(err){ return; }
  if(url.protocol !== 'http:' && url.protocol !== 'https:') return;

  if(req.mode === 'navigate' || req.destination === 'document'){
    e.respondWith(handleDocument(e, req));
    return;
  }

  if(isAudioUrl(url)){
    e.respondWith(handleAudio(e, req, url));
    return;
  }

  if(url.origin === self.location.origin && url.pathname.indexOf(SCOPE_PATH) === 0){
    e.respondWith(handleStatic(req));
    return;
  }

  /* أي حاجة تانية (سوبابيز، نص القرآن، روابط برّه) بتروح للنت زي ما هي */
});

/* ------------------------------------------------------- الصفحة نفسها */
function shellDoc(){
  return caches.open(SHELL_CACHE).then(function(cache){
    return cache.match('./index.html');
  });
}

function saveShellDoc(res){
  return caches.open(SHELL_CACHE).then(function(cache){
    return cache.put('./index.html', res.clone());
  });
}

function offlinePage(){
  var html = '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>خطة</title><body style="margin:0;font:16px/1.7 system-ui,Tahoma,Arial;background:#f7f8f6;color:#111614">' +
    '<div style="max-width:420px;margin:60px auto;padding:0 22px;text-align:center">' +
    '<div style="font-size:26px;font-weight:700;color:#0f9d6e;margin-bottom:10px">خطة</div>' +
    '<p>مفيش نت، ونسخة التطبيق لسه مش محفوظة على الجهاز.</p>' +
    '<p style="color:#8b938e">افتح التطبيق مرة واحدة والنت شغال، وبعدها هيفتح عادي من غيره.</p>' +
    '</div></body></html>';
  return new Response(html, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' }
  });
}

function handleDocument(e, req){
  var net = fetch(req, { cache: 'no-cache' }).then(function(res){
    if(res && res.status === 200 && res.type === 'basic'){
      e.waitUntil(saveShellDoc(res.clone()).catch(function(){}));
    }
    return res;
  });
  e.waitUntil(net.catch(function(){}));

  return new Promise(function(resolve){
    var settled = false;
    var timer = setTimeout(function(){
      if(settled) return;
      settled = true;
      shellDoc().then(function(hit){
        if(hit) return resolve(hit);
        return net.then(resolve, function(){ resolve(offlinePage()); });
      }).catch(function(){ resolve(offlinePage()); });
    }, DOC_TIMEOUT_MS);

    net.then(function(res){
      if(settled) return;
      settled = true; clearTimeout(timer); resolve(res);
    }, function(){
      if(settled) return;
      settled = true; clearTimeout(timer);
      shellDoc().then(function(hit){ resolve(hit || offlinePage()); })
        .catch(function(){ resolve(offlinePage()); });
    });
  });
}

/* ------------------------------------------------- الملفات الثابتة */
function handleStatic(req){
  return caches.open(SHELL_CACHE).then(function(cache){
    return cache.match(req, { ignoreSearch: true }).then(function(hit){
      if(hit) return hit;
      return fetch(req).then(function(res){
        if(res && res.ok && res.type === 'basic'){
          cache.put(req, res.clone()).catch(function(){});
        }
        return res;
      }).catch(function(){
        return new Response('', { status: 504, statusText: 'Offline' });
      });
    });
  });
}

/* ----------------------------------------------------------- التلاوات */
function isAudioUrl(url){
  if(url.origin !== self.location.origin && !CDN_AUDIO_HOSTS[url.hostname]) return false;
  return url.pathname.indexOf('/audio/') !== -1;
}

function handleAudio(e, req, url){
  var key = url.origin + url.pathname;
  var range = req.headers.get('range') || '';

  return caches.open(AUDIO_CACHE).then(function(cache){
    return cache.match(key).then(function(hit){
      if(hit){
        if(!range) return hit;
        return sliceCached(hit, range);
      }
      /* المستخدم بيدوّر في نص ملف لسه متحفظش: بنسيب الطلب يروح للنت زي ما هو */
      if(range && !/^bytes=0-/.test(range)) return fetch(req);

      var sameOrigin = (url.origin === self.location.origin);
      var init = sameOrigin ? { mode: 'same-origin' } : { mode: 'cors', credentials: 'omit' };

      return fetch(new Request(key, init)).then(function(res){
        if(!res || res.status !== 200 || !res.ok || !res.body) return fetch(req);
        return streamIntoCache(e, cache, key, res);
      }).catch(function(){ return fetch(req); });
    });
  });
}

/* بنقسّم التنزيل: نص بيروح للمشغّل عشان الصوت يبدأ فوراً، ونص بيتحفظ */
function streamIntoCache(e, cache, key, res){
  var headers = {
    'Content-Type': res.headers.get('content-type') || 'audio/mpeg',
    'Accept-Ranges': 'bytes'
  };
  /* v2: بنمرّر الطول الحقيقي للملف وهو لسه بيتنزّل. من غيره المتصفح مايعرفش
     مدة التلاوة، والشريط بيفضل مقفول أو بيقدر يقدّم في المحمّل بس. */
  var totalLen = res.headers.get('content-length');
  if(totalLen) headers['Content-Length'] = totalLen;
  var parts = null;
  try{ parts = res.body.tee(); }catch(err){ parts = null; }

  if(!parts){
    var copy = res.clone();
    e.waitUntil(cache.put(key, copy).then(function(){ return trimAudio(cache); }).catch(function(){}));
    return res;
  }

  /* v2: الرد اللي بيروح للمشغّل من غير Content-Length. الهيدر ده صح على النسخة
     المحفوظة لأنها الملف كامل، لكن على ستريم لسه بيتنزّل بيكسر التشغيل في كروم. */
  var liveHeaders = { 'Content-Type': headers['Content-Type'], 'Accept-Ranges': 'bytes' };
  var forCache = new Response(parts[1], { status: 200, statusText: 'OK', headers: headers });
  e.waitUntil(cache.put(key, forCache).then(function(){ return trimAudio(cache); }).catch(function(){
    /* متصفح مش بيعرف يخزّن body جاي من stream: بننزّلها تاني ونخزّنها كاملة */
    return fetch(key, { mode: (new URL(key)).origin === self.location.origin ? 'same-origin' : 'cors' })
      .then(function(r2){ return r2 && r2.ok ? r2.arrayBuffer() : null; })
      .then(function(buf){
        if(!buf) return null;
        return cache.put(key, new Response(buf, { status:200, statusText:'OK', headers: headers }))
          .then(function(){ return trimAudio(cache); });
      }).catch(function(){ return null; });
  }));
  return new Response(parts[0], { status: 200, statusText: 'OK', headers: liveHeaders });
}

function sliceCached(hit, range){
  var m = /^bytes=(\d*)-(\d*)$/.exec(String(range).replace(/\s+/g, ''));
  if(!m) return hit;

  return hit.clone().arrayBuffer().then(function(buf){
    var size = buf.byteLength;
    var start, end;
    if(m[1] === ''){
      var n = parseInt(m[2], 10);
      if(!n) return hit;
      start = Math.max(0, size - n);
      end = size - 1;
    }else{
      start = parseInt(m[1], 10);
      end = m[2] ? Math.min(parseInt(m[2], 10), size - 1) : size - 1;
    }
    if(isNaN(start) || isNaN(end) || start >= size || end < start){
      return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
    }
    var chunk = buf.slice(start, end + 1);
    return new Response(chunk, {
      status: 206,
      statusText: 'Partial Content',
      headers: {
        'Content-Type': hit.headers.get('content-type') || 'audio/mpeg',
        'Content-Range': 'bytes ' + start + '-' + end + '/' + size,
        'Content-Length': String(chunk.byteLength),
        'Accept-Ranges': 'bytes'
      }
    });
  }).catch(function(){ return hit; });
}

function trimAudio(cache){
  return cache.keys().then(function(keys){
    if(keys.length <= AUDIO_MAX_ENTRIES) return null;
    var extra = keys.slice(0, keys.length - AUDIO_MAX_ENTRIES);
    return Promise.all(extra.map(function(k){ return cache.delete(k); }));
  }).catch(function(){});
}

/* --------------------------------------------------------- الإشعارات */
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

self.addEventListener('message', function(e){
  var d = e.data;
  if(d === 'SKIP_WAITING' || (d && d.type === 'SKIP_WAITING')) self.skipWaiting();
});
