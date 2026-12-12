/* خطة — بيبعت إشعار قبل الحصة
   بيشتغل من GitHub Actions كل ٥ دقايق. بياخد من Supabase الاشتراكات
   والدروس اللي جاي ميعادها في النافذة دي (مرة واحدة بس لكل درس)،
   وبيبعت لكل موبايل إشعار Web Push.

   الأسرار (Repository secrets):
     KHITTA_SUPABASE_KEY   المفتاح العام للمشروع (sb_publishable_...)
     KHITTA_PUSH_SECRET    نفس السر اللي في جدول app_config
     KHITTA_VAPID_PUBLIC   المفتاح العام VAPID
     KHITTA_VAPID_PRIVATE  المفتاح الخاص VAPID
   اختياري: KHITTA_VAPID_SUBJECT (افتراضي: لينك الموقع)
*/
import webpush from 'web-push';

const SB = (process.env.SUPABASE_URL || 'https://hfzawwuxcmnkpdwiblir.supabase.co').replace(/\/+$/, '');
const KEY = process.env.KHITTA_SUPABASE_KEY || '';
const SECRET = process.env.KHITTA_PUSH_SECRET || '';
const VPUB = process.env.KHITTA_VAPID_PUBLIC || '';
const VPRIV = process.env.KHITTA_VAPID_PRIVATE || '';
const VSUB = process.env.KHITTA_VAPID_SUBJECT || 'https://khitta-app.github.io/Khitta/';

const missing = Object.entries({
  KHITTA_SUPABASE_KEY: KEY, KHITTA_PUSH_SECRET: SECRET,
  KHITTA_VAPID_PUBLIC: VPUB, KHITTA_VAPID_PRIVATE: VPRIV
}).filter(function (kv) { return !kv[1]; }).map(function (kv) { return kv[0]; });

if (missing.length) {
  console.error('missing secrets: ' + missing.join(', '));
  process.exit(1);
}

const AR = '٠١٢٣٤٥٦٧٨٩';
const ar = (n) => String(n).replace(/[0-9]/g, (d) => AR[+d]);

async function rpc(fn, body) {
  const res = await fetch(SB + '/rest/v1/rpc/' + fn, {
    method: 'POST',
    headers: {
      apikey: KEY,
      Authorization: 'Bearer ' + KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body || {})
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  if (!res.ok) throw new Error(fn + ' -> HTTP ' + res.status + ': ' + String(text).slice(0, 300));
  return data;
}

function payloadFor(it) {
  const mins = Math.max(1, Number(it.mins) || 30);
  const pre = it.kind === 'block' ? 'مذاكرة ' : 'درس ';
  const title = (pre + (it.name || '')).trim();
  const bits = ['بعد ' + ar(mins) + ' دقيقة'];
  if (it.place) bits.push(it.place);
  return JSON.stringify({
    title,
    body: bits.join(' — '),
    tag: it.sub_id + ':' + it.time + ':' + (it.lead || 0),
    url: '/Khitta/'
  });
}

webpush.setVapidDetails(VSUB, VPUB, VPRIV);

const claim = await rpc('khitta_push_claim', { p_secret: SECRET });
if (!claim || claim.ok !== true) {
  console.error('claim refused: ' + JSON.stringify(claim));
  process.exit(1);
}

const items = Array.isArray(claim.items) ? claim.items : [];
console.log('claimed ' + items.length);

let sent = 0, failed = 0;
const gone = [];

for (const it of items) {
  try {
    await webpush.sendNotification(
      { endpoint: it.endpoint, keys: { p256dh: it.p256dh, auth: it.auth } },
      payloadFor(it),
      { TTL: 1800, urgency: 'high' }
    );
    sent++;
  } catch (e) {
    const code = e && e.statusCode;
    if (code === 404 || code === 410) {
      gone.push(it.sub_id);
    } else {
      failed++;
      const detail = (e && e.body) ? String(e.body).slice(0, 200) : ((e && e.message) || String(e));
      console.error('send failed [' + (code || '?') + '] ' + detail);
    }
  }
}

console.log('sent ' + sent + ', dead ' + gone.length + ', failed ' + failed);

/* ---------- إشعارات الشلة (مؤقت المذاكرة الجماعي) ----------
   طابور مستقل في khitta_pings. بيتاخد هنا وبيتبعت بنفس الطريقة،
   والنص جاهز من السيرفر. لو الجدول لسه مش موجود، الدالة بترجع خطأ
   والدرس/البلوك بيكملوا عادي. */
let gsent = 0, gfailed = 0;
try {
  const gc = await rpc('khitta_group_claim', { p_secret: SECRET });
  if (gc && gc.ok === true) {
    const gitems = Array.isArray(gc.items) ? gc.items : [];
    for (const it of gitems) {
      try {
        await webpush.sendNotification(
          { endpoint: it.endpoint, keys: { p256dh: it.p256dh, auth: it.auth } },
          JSON.stringify({
            title: it.title || 'خطة',
            body: it.body || '',
            tag: it.tag || 'khitta-group',
            url: it.url || '/Khitta/'
          }),
          { TTL: 1800, urgency: 'high' }
        );
        gsent++;
      } catch (e) {
        const code = e && e.statusCode;
        if ((code === 404 || code === 410) && it.sub_id) {
          gone.push(it.sub_id);
        } else {
          gfailed++;
          const detail = (e && e.body) ? String(e.body).slice(0, 200) : ((e && e.message) || String(e));
          console.error('group send failed [' + (code || '?') + '] ' + detail);
        }
      }
    }
  } else {
    console.error('group claim refused: ' + JSON.stringify(gc));
  }
} catch (e) {
  console.error('group claim failed: ' + String((e && e.message) || e));
}
console.log('group sent ' + gsent + ', failed ' + gfailed);

if (gone.length) {
  const drop = await rpc('khitta_push_drop', { p_secret: SECRET, p_ids: gone });
  console.log('dropped: ' + JSON.stringify(drop));
}
