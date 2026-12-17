/* 离线缓存。
   要缓存的文件从 index.html 里读（<script src>、样式表），发新版时不用改这里，改 ?v= 就行。
   - 页面：先联网取 index.html，3.5 秒没拿到就用缓存
   - 带 ?v= 的文件：网址不变内容就不变，有缓存直接用
   - 其他同源文件：联网优先，失败用缓存
   新版引用的文件全部存好后才替换 index.html，断网时旧版仍然完整。
   完整词典（data/lexicon/，约 6 MB）不挡更新，在后台一份一份补齐。 */
const CACHE = 'longread';
const SCOPE = self.registration.scope;
const INDEX = new URL('index.html', SCOPE).href;
const SHARDS = 'abcdefghijklmnopqrstuvwxyz0'.split('');

function assetsOf(html) {
  const urls = new Set();
  const re = /<(?:script\b[^>]*?\ssrc|link\b[^>]*?\shref)="([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(m[1])) continue;   // data:、http: 之类
    urls.add(new URL(m[1], SCOPE).href);
  }
  return [...urls];
}

// 词典分片的网址，版本号在 <meta name="lexicon-version">
function lexiconOf(html) {
  const m = /<meta name="lexicon-version" content="([^"]*)"/.exec(html);
  if (!m || !m[1]) return [];
  return SHARDS.map((k) => new URL('data/lexicon/' + k + '.js?v=' + m[1], SCOPE).href);
}

async function adopt(html) {
  const cache = await caches.open(CACHE);
  const wanted = assetsOf(html);
  if (!wanted.length) throw new Error('index.html 里没有脚本');
  await Promise.all(wanted.map(async (url) => {
    if (await cache.match(url)) return;
    const res = await fetch(url);
    if (!res.ok) throw new Error(url + ' → HTTP ' + res.status);
    await cache.put(url, res);
  }));
  await cache.put(INDEX, new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
  const keep = new Set(wanted.concat(INDEX, lexiconOf(html)));
  for (const req of await cache.keys()) {
    if (!keep.has(req.url)) await cache.delete(req);
  }
}

// 省流量模式或 2G 下不自动下载词典，设置里可以手动下
async function fillLexicon(html) {
  const c = self.navigator.connection;
  if (c && (c.saveData || /2g/.test(c.effectiveType || ''))) return;
  const cache = await caches.open(CACHE);
  for (const url of lexiconOf(html)) {
    if (await cache.match(url)) continue;
    const res = await fetch(url);
    if (!res.ok) return;
    await cache.put(url, res);
  }
}

// 缓存操作排队做，免得两次更新互相打架
let chain = Promise.resolve();
const queue = (job) => (chain = chain.then(job, job));

const latestIndex = () => fetch(INDEX, { cache: 'no-cache' }).then((res) => {
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res;
});

const update = (html) => queue(() => adopt(html)).then(() => queue(() => fillLexicon(html))).catch(() => {});

self.addEventListener('install', (event) => {
  // 网太差存不全也先装上，下次打开再补
  event.waitUntil(latestIndex().then((res) => res.text()).then((html) => queue(() => adopt(html))).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim()
    .then(() => caches.open(CACHE)).then((cache) => cache.match(INDEX))
    .then((res) => res && res.text()).then((html) => html && queue(() => fillLexicon(html))).catch(() => {}));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith(SCOPE)) return;

  if (req.mode === 'navigate') {
    const online = latestIndex();
    event.waitUntil(online.then((res) => res.clone().text()).then(update).catch(() => {}));
    event.respondWith((async () => {
      const cached = await (await caches.open(CACHE)).match(INDEX);
      if (!cached) return online;
      const tooSlow = new Promise((resolve) => setTimeout(resolve, 3500, null));
      try {
        return (await Promise.race([online, tooSlow])) || cached;
      } catch (e) {
        return cached;
      }
    })());
    return;
  }

  const versioned = new URL(req.url).searchParams.has('v');
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (versioned) {
      const hit = await cache.match(req.url);
      if (hit) return hit;
    }
    try {
      const res = await fetch(req);
      if (versioned && res.ok) cache.put(req.url, res.clone());
      return res;
    } catch (e) {
      const hit = await cache.match(req.url);
      if (hit) return hit;
      throw e;
    }
  })());
});
