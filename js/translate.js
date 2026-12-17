/* 整句翻译：把一句英文发给在线翻译接口换取中文译文，译过的句子缓存在本机。
   这是全应用唯一会把正文内容发到网上的地方，所以只有用户明确开启后才会联网。
   接口用的是 MyMemory（mymemory.translated.net）的免费公开接口：
   单次最多 500 字符；匿名每天 5,000 字符，带邮箱每天 50,000 字符。 */
(function () {
  'use strict';
  const RL = (window.RL = window.RL || {});
  const { h } = RL.ui;
  const ui = RL.ui;
  const store = RL.store;

  const PROVIDER = { name: 'MyMemory', host: 'mymemory.translated.net', url: 'https://mymemory.translated.net/' };
  const ENDPOINT = 'https://api.mymemory.translated.net/get';
  const MAX_Q = 400;          // 接口上限是 500，弯引号、破折号这类字符可能按多个字节算，留足余量
  const CACHE_MAX = 1500;     // 最多缓存多少句，超出后丢掉最久没看的
  const TIMEOUT = 15000;

  // ---- 缓存 ---------------------------------------------------------------
  // Map 记得写入顺序：每次命中都挪到末尾，于是开头的就是最久没看的
  const cache = new Map(store.loadKey('tr', []));
  let saveTimer = null;
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => store.saveKey('tr', [...cache]), 300);
  }
  window.addEventListener('pagehide', () => {
    if (saveTimer == null) return;
    clearTimeout(saveTimer);
    store.saveKey('tr', [...cache]);
  });

  const norm = (text) => String(text).replace(/\s+/g, ' ').trim();
  // cyrb53：把句子压成一个短键，省得拿整句当键
  function keyOf(text) {
    const s = norm(text);
    let h1 = 0xdeadbeef ^ s.length, h2 = 0x41c6ce57 ^ s.length;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }

  // 已经译过就返回译文，否则返回 null。不联网
  function peek(text) {
    const k = keyOf(text);
    if (!cache.has(k)) return null;
    const zh = cache.get(k);
    cache.delete(k);
    cache.set(k, zh);
    return zh;
  }
  function remember(text, zh) {
    cache.set(keyOf(text), zh);
    while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    saveSoon();
  }

  // ---- 读物自带的参考译文 -------------------------------------------------
  // 仿真阅读每一句都带人工校对过的译文，放在章节的 tr 里：[[英文句子, 译文], ...]。不联网、不占额度
  let shipped = null;
  function bundled(text) {
    if (!shipped) {
      shipped = new Map();
      ((window.RL_DATA && window.RL_DATA.texts) || []).forEach((t) => t.chapters.forEach((c) => (c.tr || []).forEach((pair) => shipped.set(norm(pair[0]), pair[1]))));
    }
    return shipped.get(norm(text)) || null;
  }

  // ---- 请求 ---------------------------------------------------------------
  function fail(code, message) {
    const e = new Error(message);
    e.code = code;
    return e;
  }

  // 超过单次上限的长句，在分号、冒号、破折号处切开；找不到再退到逗号、空格
  function pieces(text) {
    const out = [];
    let rest = text;
    while (rest.length > MAX_Q) {
      const head = rest.slice(0, MAX_Q);
      let cut = -1;
      [/[;:]\s|—/g, /,\s/g, /\s/g].some((re) => {
        let m, last = -1;
        while ((m = re.exec(head))) last = m.index + m[0].length;
        if (last > MAX_Q * 0.4) cut = last;
        return cut > 0;
      });
      if (cut < 0) cut = MAX_Q;
      out.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) out.push(rest);
    return out;
  }

  // 接口偶尔会把引号等写成 HTML 实体
  function decode(s) {
    if (!/&[#a-z0-9]+;/i.test(s)) return s;
    const ta = document.createElement('textarea');
    ta.innerHTML = s;
    return ta.value;
  }

  async function fetchPiece(text) {
    const email = (store.settings.trEmail || '').trim();
    const url = ENDPOINT + '?q=' + encodeURIComponent(text) + '&langpair=' + encodeURIComponent('en|zh-CN') + (email ? '&de=' + encodeURIComponent(email) : '');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT);
    let res;
    try {
      res = await fetch(url, { signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    } catch (e) {
      if (e && e.name === 'AbortError') throw fail('timeout', '翻译服务半天没有回应，稍后再试。');
      throw fail('network', navigator.onLine === false ? '现在没有网络，连上网后再点一次“译”。' : '连不上翻译服务（' + PROVIDER.host + '），可能是网络问题，稍后再试。');
    } finally {
      clearTimeout(timer);
    }
    let data;
    try {
      data = await res.json();
    } catch (e) {
      throw fail('service', '翻译服务返回了看不懂的内容（HTTP ' + res.status + '），稍后再试。');
    }
    const raw = (data && data.responseData && data.responseData.translatedText) || '';
    const status = +(data && data.responseStatus);
    if (status === 429 || res.status === 429 || /^MYMEMORY WARNING/i.test(raw)) {
      const m = /NEXT AVAILABLE IN\s+(\d+)\s+HOURS?\s+(\d+)\s+MINUTES?/i.exec(raw);
      const wait = m ? '，大约 ' + (+m[1] ? +m[1] + ' 小时 ' : '') + (+m[2]) + ' 分钟后恢复' : '';
      throw fail('quota', '今天的免费翻译额度用完了' + wait + '。' + (email ? '' : '在“我的 → 翻译额度”里填一个邮箱，每天的额度可以从 5,000 字符提高到 50,000。'));
    }
    if (status !== 200 || !raw) throw fail('service', '翻译服务报错：' + ((data && data.responseDetails) || raw || 'HTTP ' + res.status));
    // 返回里既有机器翻译，也可能有别人上传的“翻译记忆”条目，后者质量参差，所以有机器翻译就用机器翻译
    const mt = (data.matches || []).find((x) => x && x['created-by'] === 'MT!' && x.translation);
    return decode(String(mt ? mt.translation : raw)).trim();
  }

  const pending = new Map();       // 同一句话同时只发一次请求
  function get(text) {
    const hit = peek(text);
    if (hit != null) return Promise.resolve(hit);
    const k = keyOf(text);
    if (pending.has(k)) return pending.get(k);
    const job = (async () => {
      const out = [];
      for (const part of pieces(norm(text))) out.push(await fetchPiece(part));
      const zh = out.join('');
      remember(text, zh);
      return zh;
    })();
    pending.set(k, job);
    const done = () => pending.delete(k);
    job.then(done, done);
    return job;
  }

  // ---- 征得同意 -----------------------------------------------------------
  function consent() {
    return new Promise((resolve) => {
      let ok = false;
      const close = ui.modal({
        title: '开启整句翻译',
        body: h('div',
          h('p', '整句翻译需要联网。开启后，每次点“译”，会把那一句英文发送到 ' + PROVIDER.name + '（' + PROVIDER.host + '）换取机器译文。'),
          h('p.muted.tiny', { style: { marginTop: '8px' } }, '只发送你点了“译”的那一句，不发送生词本或其他学习记录。译过的句子存在这台设备上，再看不用联网。免费额度每天约 5,000 个字符（三四十句）。随时可以在“我的”里关闭。')),
        actions: [h('button.btn', { onclick: () => close() }, '不用'),
          h('button.btn.primary', { onclick: () => { ok = true; store.setSetting('trMode', 'on'); close(); } }, '开启翻译')],
        onclose: () => resolve(ok),
      });
    });
  }

  // ---- 界面 ---------------------------------------------------------------
  /* 一个“译”按钮加一块译文区，由调用方各自摆放：
       const tr = RL.translate.widget(sentence);
       if (tr) { head.appendChild(tr.btn); box.appendChild(tr.out); }
     句子自带参考译文时直接用它；否则走在线翻译，设置里关掉了就返回 null。
     opts.onshow(out) 在译文区内容变化后调用。 */
  function widget(text, opts) {
    opts = opts || {};
    const ref = bundled(text);
    if ((store.settings.trMode === 'off' && !ref) || !norm(text)) return null;
    const out = h('div.tr-out', { hidden: true, 'aria-live': 'polite' });
    const btn = h('button.tr-btn', { type: 'button', title: '翻译这句话', 'aria-label': '翻译这句话', 'aria-expanded': 'false' }, '译');
    let loaded = false, busy = false;

    const open = (on) => {
      out.hidden = !on;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-expanded', on ? 'true' : 'false');
      if (on && opts.onshow) opts.onshow(out);
    };
    const fill = (...kids) => { out.textContent = ''; kids.forEach((k) => out.appendChild(k)); };

    async function toggle() {
      if (busy) return;
      if (loaded) { open(out.hidden); return; }
      if (ref) {
        fill(h('p.tr-zh', { lang: 'zh-CN' }, ref), h('p.tr-note', '参考译文'));
        loaded = true;
        open(true);
        return;
      }
      // 已经译过的句子直接显示，不用联网，也就不用先问
      if (peek(text) == null && store.settings.trMode !== 'on' && !(await consent())) return;
      busy = true;
      btn.classList.add('busy');
      fill(h('p.tr-wait', '翻译中…'));
      open(true);
      try {
        const zh = await get(text);
        fill(h('p.tr-zh', { lang: 'zh-CN' }, zh),
          h('p.tr-note', '机器翻译，仅供参考 · ', h('a', { href: PROVIDER.url, target: '_blank', rel: 'noopener' }, PROVIDER.name)));
        loaded = true;
      } catch (e) {
        fill(h('p.tr-err', e && e.code ? e.message : '翻译失败，稍后再试。'),
          h('button.linkish', { type: 'button', onclick: toggle }, '重试'));
      }
      busy = false;
      btn.classList.remove('busy');
      open(true);
    }
    btn.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
    return { btn, out, toggle };
  }

  RL.translate = {
    PROVIDER,
    bundled,
    peek,
    get,
    widget,
    pieces,
    cacheSize: () => cache.size,
    clearCache() { cache.clear(); clearTimeout(saveTimer); saveTimer = null; store.saveKey('tr', []); },
  };
})();
