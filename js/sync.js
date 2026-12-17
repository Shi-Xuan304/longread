/* 云同步：数据存在用户自己 Gitee 账号下的私有仓库 longread-sync 里。
   Gitee 国内能用，网页可以直接调它的接口，有个私人令牌就行，不需要自己的服务器。

   仓库里的文件：
     accounts.json            账号列表（名字、颜色、密码校验信息；不含令牌）
     <账号id>/core.bin         设置、阅读进度、语法课、练习、收藏句子、导入文章目录
     <账号id>/words-N.bin      生词，按词分成 16 份，改一个词只需要上传其中一份
     <账号id>/study-<设备>.bin 每台设备各自的每日统计，只由那台设备上传
     <账号id>/text-<id>.bin    导入的文章正文（只上传一次）
   .bin 文件是 gzip 压缩后的 JSON；账号设了密码时再用 AES-GCM 加密，没有密码的人打不开。
   合并规则：每条记录带修改时间，新的覆盖旧的；阅读进度里“读完的页”取并集；删除留下删除标记。 */
(function () {
  'use strict';
  const RL = (window.RL = window.RL || {});
  const store = RL.store;
  const sec = store.secure;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const REPO = 'longread-sync';
  const NB = 16;                         // 生词分成几份
  // Gitee 每次写文件都是一次提交。为了不让仓库越积越大，自动同步不要太勤：
  // 改动后 3 分钟、两次至少隔 10 分钟；离开页面（切到别的应用、关掉标签）时会马上同步一次
  const AUTO_DELAY = 180000;
  const MIN_GAP = 600000;
  const api = () => localStorage.getItem('rl:syncApi') || 'https://gitee.com/api/v5';   // 测试时可以指向本机的模拟服务

  const fail = (code, message) => Object.assign(new Error(message), { code });

  // ---- 小工具 -------------------------------------------------------------
  // 键排好序的 JSON：内容相同，字符串就相同，用来判断要不要上传
  function canon(v) {
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  function hash(s) {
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
  const bucketOf = (lemma) => parseInt(hash(lemma).slice(-4), 36) % NB;
  function concat(...parts) {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    parts.forEach((p) => { out.set(p, o); o += p.length; });
    return out;
  }
  // git 给文件内容算的 sha，Gitee 返回的就是它，用来核对文件有没有被改动
  async function gitSha(u8) {
    const d = await crypto.subtle.digest('SHA-1', concat(enc.encode('blob ' + u8.length + '\0'), u8));
    return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const fromB64 = (s) => sec.unb64(String(s).replace(/\s+/g, ''));
  const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

  async function pipe(u8, Stream, kind) {
    const s = new Blob([u8]).stream().pipeThrough(new Stream(kind));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }

  // 文件格式：第 1 个字节 'J' 原样 JSON、'Z' gzip。
  // 加密的是 'K' + 密码指纹（11 字节）+ iv（12 字节）+ 密文，解密后又是 'J' 或 'Z' 开头。
  // 早先的加密文件是 'E' + iv + 密文，没有指纹，读的时候把手上的密钥挨个试一遍
  async function pack(text, key, fp) {
    let body = enc.encode(text), flag = 'J';
    if (self.CompressionStream) { body = await pipe(body, CompressionStream, 'gzip'); flag = 'Z'; }
    const plain = concat(enc.encode(flag), body);
    if (!key) return plain;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
    return concat(enc.encode('K' + fp), iv, ct);
  }
  async function unpack(u8, ring) {
    if (u8[0] === 0x7b) return JSON.parse(dec.decode(u8));      // 以 { 开头：普通 JSON（accounts.json）
    let flag = String.fromCharCode(u8[0]);
    let body = u8.subarray(1);
    if (flag === 'E' || flag === 'K') {
      ring = ring || {};
      if (!Object.keys(ring).length) throw fail('locked', '这个账号的云端数据加了密，要先输入密码');
      let tries = Object.values(ring), fileFp = '';
      if (flag === 'K') {
        fileFp = dec.decode(body.subarray(0, 11));
        tries = ring[fileFp] ? [ring[fileFp]] : [];
        body = body.subarray(11);
      }
      let plain = null;
      for (const k of tries) {
        try {
          plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: body.subarray(0, 12) }, k, body.subarray(12)));
          break;
        } catch (e) { /* 换下一把 */ }
      }
      if (!plain) throw Object.assign(fail('badkey', '云端有数据是用别的密码加密的'), { fmt: flag === 'K' ? '指纹 ' + fileFp.slice(0, 4) : '旧格式', size: u8.length });
      flag = String.fromCharCode(plain[0]);
      body = plain.subarray(1);
    }
    if (flag === 'Z') {
      if (!self.DecompressionStream) throw fail('old', '这个浏览器太旧，读不了云端数据');
      body = await pipe(body, DecompressionStream, 'gzip');
    }
    return JSON.parse(dec.decode(body));
  }

  // ---- Gitee 接口 ---------------------------------------------------------
  async function call(cloud, method, path, body) {
    const url = new URL(api() + path);
    const init = { method, credentials: 'omit', referrerPolicy: 'no-referrer', headers: {} };
    if (method === 'GET' || method === 'DELETE') {
      url.searchParams.set('access_token', cloud.token);
      if (body) Object.keys(body).forEach((k) => url.searchParams.set(k, body[k]));
    } else {
      init.headers['Content-Type'] = 'application/json;charset=UTF-8';
      init.body = JSON.stringify(Object.assign({ access_token: cloud.token }, body || {}));
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 25000);
    init.signal = ctl.signal;
    let res;
    try {
      res = await fetch(url, init);
    } catch (e) {
      throw fail('network', navigator.onLine === false ? '现在没有网络' : '连不上 Gitee');
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 404) return null;
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (res.status === 401) throw fail('auth', 'Gitee 令牌无效或已过期');
    if (res.status === 403) throw fail('denied', 'Gitee 拒绝了请求（令牌权限不够，或请求太频繁）');
    if (res.status >= 400) throw fail(res.status >= 500 ? 'server' : 'conflict', (data && data.message) || 'Gitee 返回错误 ' + res.status);
    return data;
  }
  const P = (s) => s.split('/').map(encodeURIComponent).join('/');
  const repoPath = (cloud) => '/repos/' + P(cloud.owner) + '/' + P(cloud.repo);

  const gitee = {
    user: (cloud) => call(cloud, 'GET', '/user'),
    repo: (cloud) => call(cloud, 'GET', repoPath(cloud)),
    createRepo: (cloud) => call(cloud, 'POST', '/user/repos', { name: cloud.repo, private: true, auto_init: true, description: '长读的学习数据，由应用自动维护' }),
    async list(cloud, dir) {
      const r = await call(cloud, 'GET', repoPath(cloud) + '/contents/' + P(dir));
      return Array.isArray(r) ? r.filter((f) => f.type === 'file') : [];
    },
    async read(cloud, path, ring) {
      const r = await call(cloud, 'GET', repoPath(cloud) + '/contents/' + P(path));
      if (!r || Array.isArray(r)) return null;
      let bytes = r.content ? fromB64(r.content) : null;
      // 内容缺了（大文件）或者和 sha 对不上，改从 blobs 接口取
      if (r.sha && (!bytes || (await gitSha(bytes)) !== r.sha)) {
        const blob = await call(cloud, 'GET', repoPath(cloud) + '/git/blobs/' + r.sha);
        if (blob && blob.content) bytes = fromB64(blob.content);
      }
      if (!bytes) return { sha: r.sha, value: null };
      return { sha: r.sha, value: await unpack(bytes, ring) };
    },
    async write(cloud, path, bytes, sha) {
      const body = { content: sec.b64(bytes), message: '长读同步' };
      if (sha) body.sha = sha;
      const r = await call(cloud, sha ? 'PUT' : 'POST', repoPath(cloud) + '/contents/' + P(path), body);
      const got = (r && r.content && r.content.sha) || null;
      // Gitee 回的 sha 和上传的内容对不上时，读回来逐字节比一下，确认它没有改动文件
      if (got && got !== (await gitSha(bytes))) {
        const blob = await call(cloud, 'GET', repoPath(cloud) + '/git/blobs/' + got).catch(() => null);
        const back = blob && blob.content ? fromB64(blob.content) : null;
        if (back && !sameBytes(back, bytes)) throw fail('mangled', 'Gitee 存下的文件和上传的不一样');
      }
      return got;
    },
    remove: (cloud, path, sha) => call(cloud, 'DELETE', repoPath(cloud) + '/contents/' + P(path), { sha, message: '长读同步' }),
  };

  // ---- 合并 ---------------------------------------------------------------
  const newer = (a, b, f) => ((b && (b[f] || 0)) > ((a && a[f]) || 0) ? b : a);
  function lww(a, b, f) {
    const out = Object.assign({}, a);
    Object.keys(b || {}).forEach((k) => { out[k] = out[k] ? newer(out[k], b[k], f) : b[k]; });
    return out;
  }
  function mergeProgress(a, b) {
    const out = Object.assign({}, a);
    Object.keys(b || {}).forEach((id) => {
      const x = out[id], y = b[id];
      if (!x) { out[id] = y; return; }
      if (x.d || y.d) { out[id] = newer(x, y, 'at'); return; }
      const pos = newer(x, y, 'at');
      const done = Object.assign({}, x.done);
      Object.keys(y.done || {}).forEach((k) => { done[k] = Math.max(+done[k] || 0, +y.done[k] || 0) || y.done[k]; });
      out[id] = { ch: pos.ch, page: pos.page, at: Math.max(x.at || 0, y.at || 0), done };
    });
    return out;
  }
  function mergeTombs(a, b) {
    const out = { sent: Object.assign({}, a.sent), imp: Object.assign({}, a.imp) };
    ['sent', 'imp'].forEach((t) => Object.keys((b && b[t]) || {}).forEach((k) => { out[t][k] = Math.max(out[t][k] || 0, b[t][k]); }));
    return out;
  }
  function mergeList(a, b, key, tomb) {
    const map = new Map();
    a.concat(b || []).forEach((it) => { const x = map.get(it[key]); map.set(it[key], x ? newer(x, it, 'at') : it); });
    return [...map.values()].filter((it) => !(tomb && tomb[it[key]] >= (it.at || 0))).sort((x, y) => (y.at || 0) - (x.at || 0));
  }
  function mergeCore(local, remote) {
    const tombs = mergeTombs(local.tombs, remote.tombs);
    const lsv = local.settings, rsv = remote.settings || { v: {}, m: {} };
    const settings = { v: Object.assign({}, lsv.v), m: Object.assign({}, lsv.m) };
    Object.keys(rsv.m || {}).forEach((k) => {
      if ((rsv.m[k] || 0) > (settings.m[k] || 0)) { settings.v[k] = rsv.v[k]; settings.m[k] = rsv.m[k]; }
    });
    return {
      v: 1,
      settings,
      progress: mergeProgress(local.progress, remote.progress),
      grammar: lww(local.grammar, remote.grammar, 'at'),
      quiz: lww(local.quiz, remote.quiz, 'at'),
      tombs,
      sentences: mergeList(local.sentences, remote.sentences, 't', tombs.sent),
      imports: mergeList(local.imports, remote.imports, 'id', tombs.imp),
      lookups: mergeList(local.lookups.map((x) => ({ w: x.w, at: x.at })), remote.lookups, 'w').slice(0, 100),
    };
  }
  function mergeStudyDays(a, b) {
    const out = Object.assign({}, a);
    Object.keys(b || {}).forEach((k) => {
      const x = out[k] || {}, y = b[k];
      const o = {};
      new Set(Object.keys(x).concat(Object.keys(y))).forEach((f) => { o[f] = Math.max(x[f] || 0, y[f] || 0); });
      out[k] = o;
    });
    return out;
  }

  // 本地数据 → 要上传的文件
  function coreOf(d) {
    return {
      v: 1, settings: { v: d.acctSettings, m: d.settingsM }, progress: d.progress, grammar: d.grammar, quiz: d.quiz,
      tombs: d.tombs, sentences: d.sentences, imports: d.imports, lookups: d.lookups,
    };
  }
  function filesOf(d) {
    const files = { core: coreOf(d) };
    const buckets = Array.from({ length: NB }, () => ({}));
    Object.keys(d.words).forEach((l) => { buckets[bucketOf(l)][l] = d.words[l]; });
    buckets.forEach((b, i) => { files['words-' + i] = b; });
    files['study-' + store.accounts.device] = (d.study[store.accounts.device]) || {};
    d.imports.forEach((it) => { if (d.texts[it.id]) files['text-' + it.id] = d.texts[it.id]; });
    return files;
  }
  // 远端文件合并进本地，返回改动了哪些集合
  function absorb(d, name, value) {
    const cols = new Set();
    if (value == null) return cols;
    if (name === 'core') {
      const m = mergeCore(coreOf(d), value);
      d.acctSettings = m.settings.v; d.settingsM = m.settings.m;
      d.progress = m.progress; d.grammar = m.grammar; d.quiz = m.quiz; d.tombs = m.tombs;
      d.sentences = m.sentences; d.imports = m.imports; d.lookups = m.lookups;
      Object.keys(d.texts).forEach((id) => { if (!d.imports.some((it) => it.id === id)) delete d.texts[id]; });
      ['settings', 'progress', 'grammar', 'quiz', 'tombs', 'sentences', 'imports', 'lookups'].forEach((c) => cols.add(c));
    } else if (name.startsWith('words-')) {
      Object.keys(value).forEach((l) => {
        const x = d.words[l], y = value[l];
        if (!x || (y.m || 0) > (x.m || 0)) { d.words[l] = y; cols.add('words'); }
      });
    } else if (name.startsWith('study-')) {
      const dev = name.slice(6);
      d.study[dev] = dev === store.accounts.device ? mergeStudyDays(d.study[dev] || {}, value) : value;
      cols.add('study');
    } else if (name.startsWith('text-')) {
      const id = name.slice(5);
      if (!d.tombs.imp[id]) { d.texts[id] = value; cols.add('texts:' + id); }
    }
    return cols;
  }

  // ---- 账号列表 accounts.json --------------------------------------------
  // pwPrev 是改密码前的密码信息：别的设备还没跟上、云端还留着旧数据时，凭它验证旧密码
  const publicInfo = (a) => ({ id: a.id, name: a.name, color: a.color, created: a.created, pw: a.pw || null, pwPrev: a.pwPrev || null, updated: Math.max(a.renamed || 0, a.pwChanged || 0, a.created || 0) });
  async function readRegistry(cloud) {
    const r = await gitee.read(cloud, 'accounts.json', null);
    return { sha: r ? r.sha : null, list: (r && r.value && r.value.accounts) || [] };
  }
  // accounts.json 是普通的 JSON，在 Gitee 网页上也能看懂
  async function writeRegistry(cloud, list, sha) {
    return gitee.write(cloud, 'accounts.json', enc.encode(JSON.stringify({ v: 1, accounts: list }, null, 1)), sha);
  }
  async function upsertRegistry(cloud, acct, remove) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const reg = await readRegistry(cloud);
      let list = reg.list.filter((x) => x.id !== acct.id);
      if (!remove) {
        const old = reg.list.find((x) => x.id === acct.id);
        const mine = publicInfo(acct);
        list.push(old && (old.updated || 0) > mine.updated ? old : mine);
      }
      list = list.sort((x, y) => (x.created || 0) - (y.created || 0));
      if (canon(list) === canon(reg.list)) return;
      try { await writeRegistry(cloud, list, reg.sha); return; } catch (e) { if (e.code !== 'conflict') throw e; }
    }
  }

  // ---- 一次同步 -----------------------------------------------------------
  const status = { state: 'off', last: 0, error: '', busy: false };
  const listeners = [];
  const emit = () => listeners.forEach((fn) => { try { fn(status); } catch (e) { console.error(e); } });
  function setStatus(patch) {
    if (patch.state) patch = Object.assign({ code: '' }, patch.state === 'oldkey' ? null : { detail: '', canOld: false }, patch);
    Object.assign(status, patch);
    emit();
  }

  const stateKey = (id) => 'u:' + id + ':syncstate';

  // 同步排队做：手动的操作（输入旧密码、覆盖云端）要等正在跑的那次结束，再用最新的密钥跑自己的
  let queue = Promise.resolve();
  function syncActive(opts) {
    const run = queue.then(() => runSync(opts || {}));
    queue = run.catch(() => {});
    return run;
  }

  async function runSync(opts) {
    const acct = store.accounts.active();
    if (!acct || !acct.cloud) { setStatus({ state: 'off' }); return; }
    if (navigator.onLine === false) { setStatus({ state: 'offline' }); return; }
    const cloud = acct.cloud;
    const key = acct.pw ? store.accounts.key(acct.id) : null;
    if (acct.pw && !key) { setStatus({ state: 'locked', error: '需要重新输入这个账号的密码才能同步' }); return; }
    const ring = store.accounts.keyring(acct.id);
    const fp = key ? store.secure.fp(acct.pw) : null;
    setStatus({ busy: true, state: 'syncing', error: '' });
    const id = acct.id;
    try {
      const st = (await RL.kv.get(stateKey(id))) || { shas: {}, hashes: {} };
      const full = !!(opts.full || opts.overwrite || cloud.repush);
      const listing = await gitee.list(cloud, id);
      const remote = {};
      listing.forEach((f) => { remote[f.name.replace(/\.bin$/, '')] = f.sha; });
      const d = store._data();
      const cols = new Set();

      // 1. 拉取远端有变化的文件。用本机数据覆盖时一个都不读，只记下它们现在的样子，以后变了再读
      for (const name of Object.keys(remote)) {
        if (opts.overwrite) { st.shas[name] = remote[name]; continue; }
        if (!full && st.shas[name] === remote[name]) continue;
        if (name.startsWith('text-') && (d.texts[name.slice(5)] || d.tombs.imp[name.slice(5)])) { st.shas[name] = remote[name]; continue; }
        let r;
        try { r = await gitee.read(cloud, id + '/' + name + '.bin', ring); } catch (e) { e.file = name; throw e; }
        if (!r) continue;
        absorb(d, name, r.value).forEach((c) => cols.add(c));
        st.shas[name] = r.sha;
        st.hashes[name] = hash(canon(r.value));
      }
      if (cols.size) {
        const plain = [...cols].filter((c) => !c.startsWith('texts:'));
        // 新下载的文章正文单独存
        await Promise.all([...cols].filter((c) => c.startsWith('texts:')).map((c) => RL.kv.set('u:' + id + ':text:' + c.slice(6), d.texts[c.slice(6)])));
        store._afterMerge(plain);
      }

      // 2. 上传本地有变化的文件
      const files = filesOf(d);
      for (const name of Object.keys(files)) {
        let text = canon(files[name]);
        let h = hash(text);
        if (remote[name] && !full && st.hashes[name] === h) continue;
        if (!remote[name] && name.startsWith('text-') && st.hashes[name] === h) continue;
        for (let attempt = 0; ; attempt++) {
          try {
            const sha = await gitee.write(cloud, id + '/' + name + '.bin', await pack(text, key, fp), remote[name] || null);
            remote[name] = sha;
            st.shas[name] = sha;
            st.hashes[name] = h;
            break;
          } catch (e) {
            if (e.code !== 'conflict' || attempt >= 2) throw e;
            // 别的设备刚刚改过这个文件：读回来合并后再传
            const r = await gitee.read(cloud, id + '/' + name + '.bin', ring);
            remote[name] = r ? r.sha : null;
            if (r) {
              const c2 = absorb(d, name, r.value);
              if (c2.size) store._afterMerge([...c2].filter((c) => !c.startsWith('texts:')));
            }
            text = canon(filesOf(d)[name]);
            h = hash(text);
          }
        }
      }

      // 3. 已删除的导入文章，删掉云端的正文。用本机数据覆盖时，本机没有的文件也删掉：
      //    它们解不开，留着下次还会卡住；别的设备下次同步会把自己的重新传上来
      for (const name of Object.keys(remote)) {
        const gone = name.startsWith('text-') && d.tombs.imp[name.slice(5)];
        if (remote[name] && (gone || (opts.overwrite && !(name in files)))) {
          try { await gitee.remove(cloud, id + '/' + name + '.bin', remote[name]); } catch (e) { /* 下次再删 */ }
          delete st.shas[name];
          delete st.hashes[name];
        }
      }

      // 4. 账号列表（名字、密码信息有变化时）
      if (full || !st.registered || st.registered !== hash(canon(publicInfo(acct)))) {
        await upsertRegistry(cloud, acct);
        st.registered = hash(canon(publicInfo(acct)));
      }
      if (cloud.repush) { delete cloud.repush; await store.accounts.update(id, { cloud }); }
      await RL.kv.set(stateKey(id), st);
      lastRun = Date.now();
      dirtySince = 0;
      setStatus({ busy: false, state: 'idle', last: Date.now(), error: '' });
    } catch (e) {
      console.warn('同步失败', e);
      if (e.code === 'badkey') await whyBadKey(cloud, acct, e);
      else setStatus({ busy: false, state: e.code === 'network' ? 'offline' : e.code === 'locked' ? 'locked' : 'error', error: e.message || String(e), code: e.code || '' });
    }
  }

  // 还能试的旧密码信息：本机和云端记着的、手上还没有对应密钥的
  function oldInfos(acct, r) {
    const fp = store.secure.fp;
    const seen = new Set([fp(acct.pw)].concat(Object.keys(store.accounts.keyring(acct.id))));
    return [acct.pwPrev, r.pw, r.pwPrev].filter((x) => x && !seen.has(fp(x)) && seen.add(fp(x)));
  }

  // 云端文件解不开：先看是不是别的设备改了密码；不是的话，看还有没有旧密码可试
  async function whyBadKey(cloud, acct, err) {
    const fp = store.secure.fp;
    let r = null;
    try { r = (await readRegistry(cloud)).list.find((x) => x.id === acct.id) || null; } catch (e) { /* 读不到就按旧数据处理 */ }
    if (r && r.pw && fp(r.pw) !== fp(acct.pw) && (r.updated || 0) > (acct.pwChanged || 0)) {
      await store.accounts.adoptPw(acct.id, r.pw, r.updated);
      setStatus({ busy: false, state: 'locked', error: '这个账号的密码在别的设备上改过，请输入新密码' });
      return;
    }
    const canOld = oldInfos(acct, r || {}).length > 0;
    // 排查用：哪个文件、什么格式、手上几把密钥、云端记的密码和本机是否相同
    const detail = [(err.file || '?') + '.bin', err.fmt, (err.size || 0) + ' 字节', '本机 ' + Object.keys(store.accounts.keyring(acct.id)).length + ' 把钥匙',
      r ? '云端密码' + (fp(r.pw) === fp(acct.pw) ? '相同' : '不同') + (r.pwPrev ? '，有旧密码记录' : '') : '读不到云端账号列表'].join(' · ');
    setStatus({ busy: false, state: 'oldkey', canOld, error: canOld ? '云端有数据是用以前的密码加密的' : '云端有数据解不开', detail });
  }

  // 输入以前的密码。返回 true 成功，false 密码不对，'none' 没有旧密码可试，'still' 密码对了但还有数据解不开
  async function oldPassword(password) {
    const acct = store.accounts.active();
    let r = {};
    try { r = (await readRegistry(acct.cloud)).list.find((x) => x.id === acct.id) || {}; } catch (e) { /* 只用本机记的 */ }
    const infos = oldInfos(acct, r);
    if (!infos.length) return 'none';
    if (!(await store.accounts.addOldKey(acct.id, password, infos))) return false;
    await syncActive({ full: true });
    return status.state === 'idle' ? true : status.state === 'oldkey' ? 'still' : 'error';
  }

  // ---- 自动同步 -----------------------------------------------------------
  let timer = null, lastRun = 0, dirtySince = 0;
  function schedule(delay) {
    const acct = store.accounts.active();
    if (!acct || !acct.cloud) return;
    clearTimeout(timer);
    const wait = Math.max(delay == null ? AUTO_DELAY : delay, lastRun ? MIN_GAP - (Date.now() - lastRun) : 0);
    timer = setTimeout(() => syncActive(), Math.max(0, wait));
  }

  function start() {
    store.on((type, payload) => {
      if (type === 'change') {
        if (!dirtySince) dirtySince = Date.now();
        // 学习时长每 15 秒记一次，查词记录也很零碎：这两样不单独触发同步，跟着别的改动或离开页面时一起传
        if (payload !== 'study' && payload !== 'lookups') schedule();
      } else if (type === 'account') {
        lastRun = 0;
        const a = store.accounts.active();
        setStatus({ state: a && a.cloud ? 'idle' : 'off', last: 0, error: '' });
        if (a && a.cloud) schedule(1500);
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && dirtySince) syncActive();
      else if (document.visibilityState === 'visible' && Date.now() - lastRun > 10 * 60000) schedule(2000);
    });
    window.addEventListener('online', () => schedule(1000));
    setInterval(() => { if (dirtySince && Date.now() - dirtySince > 15 * 60000 && document.visibilityState === 'visible') syncActive(); }, 60000);
    // 换账号、退出之前：等正在跑的同步结束（它还在读写当前账号的数据），有没传上去的改动就再同步一次
    store.accounts.beforeLeave = () => {
      clearTimeout(timer);
      const a = store.accounts.active();
      return a && a.cloud && dirtySince ? syncActive() : queue;
    };
    const a = store.accounts.active();
    if (a && a.cloud) { setStatus({ state: 'idle' }); schedule(1500); }
  }

  // ---- 连接、登录、断开 ---------------------------------------------------
  // 用令牌找到（或建好）私有仓库，返回 {owner, repo, accounts}
  async function discover(token, create) {
    const cloud = { token: String(token).trim(), owner: '', repo: REPO };
    const me = await gitee.user(cloud);
    if (!me || !me.login) throw fail('auth', 'Gitee 令牌无效');
    cloud.owner = me.login;
    let repo = await gitee.repo(cloud);
    if (repo && !repo.private) throw fail('public', '你的 Gitee 上已经有一个叫 ' + REPO + ' 的公开仓库。学习数据不能放在公开仓库里，请先把它改成私有或者改名。');
    if (!repo && create) {
      repo = await gitee.createRepo(cloud);
      if (!repo) throw fail('denied', '没能在 Gitee 上创建私有仓库');
    }
    const accounts = repo ? (await readRegistry(cloud)).list : [];
    return { cloud: { provider: 'gitee', token: cloud.token, owner: cloud.owner, repo: REPO }, accounts, login: me.login, name: me.name || me.login };
  }

  // 给当前账号开启同步
  async function connect(token) {
    const acct = store.accounts.active();
    if (!acct || acct.guest) throw fail('guest', '游客不能同步，请先创建账号');
    const found = await discover(token, true);
    await store.accounts.update(acct.id, { cloud: Object.assign(found.cloud, { since: Date.now() }) });
    await RL.kv.del(stateKey(acct.id));
    await syncActive({ full: true });
    if (failed()) throw fail('sync', status.error);
    return found;
  }
  const failed = () => status.state === 'error' || status.state === 'locked' || status.state === 'oldkey';

  // 在新设备上登录云端已有的账号
  async function login(found, remoteAcct, password) {
    const local = store.accounts.find(remoteAcct.id);
    if (local) {
      // 这台设备上本来就有，但密码可能在别处改过：以云端较新的为准
      const fp = store.secure.fp;
      if (fp(remoteAcct.pw) !== fp(local.pw) && (remoteAcct.updated || 0) > (local.pwChanged || 0)) await store.accounts.adoptPw(local.id, remoteAcct.pw, remoteAcct.updated);
      if (store.accounts.active().id === local.id) {
        if (local.pw && !(await store.accounts.unlock(local.id, password))) throw fail('password', '密码不对');
      } else {
        await store.accounts.switchTo(local.id, password);
      }
      if (!local.cloud) await store.accounts.update(local.id, { cloud: Object.assign({}, found.cloud, { since: Date.now() }) });
    } else {
      if (remoteAcct.pw && !(await sec.check(remoteAcct.pw, password || ''))) throw fail('password', '密码不对');
      await store.accounts.create({ id: remoteAcct.id, name: remoteAcct.name, color: remoteAcct.color, created: remoteAcct.created, pw: remoteAcct.pw, pwPrev: remoteAcct.pwPrev, cloud: Object.assign({}, found.cloud, { since: Date.now() }) });
      await store.accounts.switchTo(remoteAcct.id, password);
    }
    await RL.kv.del(stateKey(remoteAcct.id));
    await syncActive({ full: true });
    if (failed()) throw fail('sync', status.error);
  }

  // 令牌失效或被删掉时换一个。必须是同一个 Gitee 账号的令牌
  async function changeToken(token) {
    const acct = store.accounts.active();
    if (!acct || !acct.cloud) throw fail('off', '这个账号还没有开启同步');
    // 先认人，不是同一个 Gitee 账号就不往下走，免得在别人的账号下建仓库
    const me = await gitee.user({ token: String(token).trim() });
    if (!me || !me.login) throw fail('auth', 'Gitee 令牌无效');
    if (me.login !== acct.cloud.owner) throw fail('owner', '这是 Gitee 账号 ' + me.login + ' 的令牌，同步用的是 ' + acct.cloud.owner);
    const found = await discover(token, true);
    await store.accounts.update(acct.id, { cloud: Object.assign({}, acct.cloud, { token: found.cloud.token }) });
    await syncActive();
    if (failed()) throw fail('sync', status.error);
  }

  // 只断开这台设备；云端的数据不动
  async function disconnect() {
    const acct = store.accounts.active();
    if (!acct) return;
    await store.accounts.update(acct.id, { cloud: null });
    await RL.kv.del(stateKey(acct.id));
    clearTimeout(timer);
    setStatus({ state: 'off', last: 0, error: '' });
  }

  // 删除云端这个账号的全部数据
  async function deleteRemote(acct) {
    const cloud = acct.cloud;
    const files = await gitee.list(cloud, acct.id);
    for (const f of files) await gitee.remove(cloud, acct.id + '/' + f.name, f.sha);
    await upsertRegistry(cloud, acct, true);
  }

  RL.sync = {
    status,
    on(fn) { listeners.push(fn); },
    start,
    now: () => syncActive(),
    full: () => syncActive({ full: true }),
    overwrite: () => syncActive({ overwrite: true }),
    oldPassword,
    discover,
    connect,
    changeToken,
    login,
    disconnect,
    deleteRemote,
    REPO,
    // 下面几个给测试用
    _merge: { mergeCore, mergeProgress, mergeList, mergeStudyDays, canon, bucketOf, pack, unpack },
  };
})();
