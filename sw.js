/* 离线支持：把应用的全部文件存进浏览器，以后没有网络、或者网站一时连不上，也能照常打开。

   要存哪些文件不写死在这里，而是从 index.html 里读出来（所有 <script src> 和样式表）。
   所以发新版时不用改这个文件，照常把 index.html 里改过的文件的 ?v= 加一就行。

   规则：
   - 打开页面：先走网络拿最新的 index.html；3.5 秒拿不到就用存下来的那份
   - 带 ?v= 的文件：同一个网址内容永远不变，存过就直接用，不再联网
   - 其余同源文件：直接联网，连不上再看有没有存过
   - 别的网站（在线翻译、在线发音）：完全不管
   换版本是“一步到位”的：新版引用的文件全部存好之后，才把存着的 index.html 换成新的、删掉旧文件。
   中途断网就保持旧版完整可用，不会出现新旧文件混用。 */
const CACHE = 'longread';
const SCOPE = self.registration.scope;
const INDEX = new URL('index.html', SCOPE).href;

// index.html 里引用的全部本站文件
function assetsOf(html) {
  const urls = new Set();
  const re = /<(?:script\b[^>]*?\ssrc|link\b[^>]*?\shref)="([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(m[1])) continue;        // data:、http: 等不是本站文件
    urls.add(new URL(m[1], SCOPE).href);
  }
  return [...urls];
}

// 把一份 index.html 连同它引用的文件存好；全部成功才替换旧版
async function adopt(html) {
  const cache = await caches.open(CACHE);
  const wanted = assetsOf(html);
  if (!wanted.length) throw new Error('index.html 里没有找到任何脚本，不像是这个应用的页面');
  await Promise.all(wanted.map(async (url) => {
    if (await cache.match(url)) return;
    const res = await fetch(url);
    if (!res.ok) throw new Error(url + ' → HTTP ' + res.status);
    await cache.put(url, res);
  }));
  await cache.put(INDEX, new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
  const keep = new Set(wanted.concat(INDEX));
  for (const req of await cache.keys()) {
    if (!keep.has(req.url)) await cache.delete(req);
  }
}

// 同一时间只做一件存取的事，免得两次换版本互相打架
let chain = Promise.resolve();
const queue = (job) => (chain = chain.then(job, job));

const latestIndex = () => fetch(INDEX, { cache: 'no-cache' }).then((res) => {
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res;
});

self.addEventListener('install', (event) => {
  // 存不全（比如网络太差）也照样装上，下次打开页面时会再试
  event.waitUntil(latestIndex().then((res) => res.text()).then((html) => queue(() => adopt(html))).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith(SCOPE)) return;

  if (req.mode === 'navigate') {
    const online = latestIndex();
    // 新版的文件在后台慢慢存，不耽误这一次打开页面
    event.waitUntil(online.then((res) => res.clone().text()).then((html) => queue(() => adopt(html))).catch(() => {}));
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
