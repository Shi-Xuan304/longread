/* 学习数据：账号、设置、生词、阅读进度、学习统计。
   启动时从 IndexedDB（kv.js）读进内存，界面同步读写，改动后稍等一下再写回。
   每个账号的数据各存各的，键名以 u:<账号id>: 开头；主题、字号这类本机偏好所有账号共用。
   每条记录都带修改时间，多台设备同步时按时间合并（见 sync.js）。 */
(function () {
  'use strict';
  const RL = (window.RL = window.RL || {});
  const kv = RL.kv;
  const DAY = 86400000;
  const now = () => Date.now();

  // 跟着账号走、会同步的设置
  const ACCOUNT_DEFAULTS = {
    onboarded: false,
    targets: ['cet4'],        // 高亮哪些词表：cet4 / cet6 / ky
    baseline: 1,              // 起点：1 初中 2 高中 3 四级 4 六级，起点以内的词视为认识
    showBeyond: false,
    autoKnown: false,
    dailyCap: 80,             // 一次最多复习多少个词
    goalWords: 1500,          // 每天阅读目标（词）
    goalMinutes: 30,          // 每天学习目标（分钟）
    exam: '',                 // 备考哪个考试，用来算倒计时
    examDate: '',             // 'YYYY-MM-DD'
    trMode: 'ask',            // 在线整句翻译：ask / on / off
    trEmail: '',
  };
  // 只属于这台设备的偏好
  const DEVICE_DEFAULTS = {
    theme: 'auto', fontSize: 19, lineHeight: 1.85, pageWords: 500,
    ttsRate: 0.95, ttsMode: 'system', ttsVoice: '',
  };
  const COLS = ['settings', 'words', 'progress', 'study', 'grammar', 'sentences', 'quiz', 'imports', 'tombs', 'lookups'];
  const COLORS = ['#0071e3', '#30a14e', '#af52de', '#ff9500', '#ff2d55', '#32ade6', '#a2845e', '#5856d6'];
  const emptyDay = () => ({ read: 0, added: 0, known: 0, reviewed: 0, secs: 0 });

  const blank = () => ({
    acctSettings: {}, settingsM: {}, words: {}, progress: {}, study: {}, grammar: {}, sentences: [], quiz: {},
    imports: [], tombs: { sent: {}, imp: {} }, lookups: [], texts: {},
  });

  const state = blank();          // 当前账号的数据
  const merged = {};              // store.settings：默认值 + 账号设置 + 本机偏好
  let prefs = Object.assign({}, DEVICE_DEFAULTS);
  let registry = { v: 1, list: [], active: null };
  let device = '';
  let acctId = null;
  const globals = {};             // 不属于账号的小数据，比如译文缓存
  // 已解锁账号的密钥（只在内存和本机）：{cur: 当前密码的指纹, keys: {指纹: 密钥}}。
  // 改过密码后旧密钥也留着，用来读云端还没重新加密的旧数据
  const rings = {};

  Object.defineProperty(state, 'settings', { get: () => merged });
  Object.defineProperty(state, 'daily', { get: () => daily() });

  // ---- 事件 ---------------------------------------------------------------
  const listeners = [];
  const emit = (type, payload) => listeners.forEach((fn) => { try { fn(type, payload); } catch (e) { console.error(e); } });

  // ---- 写回 ---------------------------------------------------------------
  const dirty = new Set();
  let saveTimer = null;
  let frozen = false;             // 整体替换数据后页面马上要刷新，别再写
  let quotaWarned = false;
  const keyOf = (col, id) => 'u:' + (id || acctId) + ':' + col;
  const colValue = (col) => (col === 'settings' ? { v: state.acctSettings, m: state.settingsM } : state[col]);

  function changed(col) {
    dirty.add(col);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 400);
    if (col === 'study') aggCache = null;
    emit('change', col);
  }

  async function flush() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (frozen || !acctId || !dirty.size) return;
    const cols = [...dirty];
    dirty.clear();
    try {
      await kv.setMany(cols.map((c) => [keyOf(c), colValue(c)]));
    } catch (e) {
      cols.forEach((c) => dirty.add(c));
      if (!quotaWarned && RL.ui) {
        quotaWarned = true;
        RL.ui.toast('存储空间不够，刚才的改动没有保存。可以删掉一些导入的书再试。', 6000);
      }
    }
  }
  const flushNow = () => { flush(); };
  window.addEventListener('pagehide', flushNow);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNow(); });

  // ---- 设置 ---------------------------------------------------------------
  function rebuildSettings() {
    Object.keys(merged).forEach((k) => delete merged[k]);
    Object.assign(merged, ACCOUNT_DEFAULTS, state.acctSettings, prefs);
  }

  // ---- 日期与统计 ---------------------------------------------------------
  function dayKey(ts) {
    const d = ts ? new Date(ts) : new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function myDay(k) {
    const s = state.study[device] || (state.study[device] = {});
    return s[k] || (s[k] = emptyDay());
  }
  function bump(field, n) {
    const d = myDay(dayKey());
    d[field] = (d[field] || 0) + (n == null ? 1 : n);
    changed('study');
  }
  // 各台设备的每日记录加在一起
  let aggCache = null;
  function daily() {
    if (aggCache) return aggCache;
    const out = {};
    for (const dev in state.study) {
      const days = state.study[dev];
      for (const k in days) {
        const d = days[k];
        const o = out[k] || (out[k] = emptyDay());
        for (const f in d) o[f] = (o[f] || 0) + (d[f] || 0);
      }
    }
    return (aggCache = out);
  }
  const activeDay = (d) => d && (d.read || d.reviewed || d.added || d.known || d.secs >= 60);

  // ---- 账号数据的读写 -----------------------------------------------------
  async function readAccount(id) {
    const vals = await Promise.all(COLS.map((c) => kv.get(keyOf(c, id))));
    const data = blank();
    COLS.forEach((c, i) => {
      const v = vals[i];
      if (v == null) return;
      if (c === 'settings') { data.acctSettings = v.v || {}; data.settingsM = v.m || {}; } else data[c] = v;
    });
    if (!data.tombs.sent) data.tombs.sent = {};
    if (!data.tombs.imp) data.tombs.imp = {};
    const bodies = await Promise.all(data.imports.map((it) => kv.get(keyOf('text:' + it.id, id))));
    data.imports.forEach((it, i) => { if (bodies[i]) data.texts[it.id] = bodies[i]; });
    return data;
  }

  async function writeAccount(id, data) {
    const entries = COLS.map((c) => [keyOf(c, id), c === 'settings' ? { v: data.acctSettings || {}, m: data.settingsM || {} } : data[c] != null ? data[c] : blank()[c]]);
    Object.keys(data.texts || {}).forEach((tid) => entries.push([keyOf('text:' + tid, id), data.texts[tid]]));
    await kv.setMany(entries);
  }

  async function loadAccount(id) {
    const data = await readAccount(id);
    Object.keys(data).forEach((k) => { state[k] = data[k]; });
    acctId = id;
    aggCache = null;
    rebuildSettings();
  }

  async function dropAccountData(id) {
    const all = await kv.keys('u:' + id + ':');
    await kv.delMany(all);
  }

  const saveRegistry = () => kv.set('accounts', registry);
  const newId = (p) => (p || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  // ---- 旧版数据（localStorage 里 rl. 开头的键）搬进来 --------------------
  function readLegacy() {
    const names = Object.keys(localStorage).filter((k) => k.startsWith('rl.'));
    if (!names.length) return null;
    const raw = {};
    names.forEach((k) => { raw[k] = localStorage.getItem(k); });
    const L = (k, fb) => { try { const r = raw['rl.' + k]; return r == null ? fb : JSON.parse(r); } catch (e) { return fb; } };
    return { raw, ...fromOldDump(L) };
  }

  // 旧格式（逐键 JSON 字符串）→ 新格式。导入旧版备份文件也走这里
  function fromOldDump(L) {
    const t = now();
    const old = L('settings', {});
    const acctSettings = {}, devicePrefs = {}, settingsM = {};
    Object.keys(old).forEach((k) => {
      if (k in DEVICE_DEFAULTS) devicePrefs[k] = old[k];
      else if (k in ACCOUNT_DEFAULTS) { acctSettings[k] = old[k]; settingsM[k] = t; }
    });
    const words = L('words', {});
    Object.keys(words).forEach((l) => { const w = words[l]; w.m = w.last || w.k || w.a || t; });
    const days = {};
    const oldDaily = L('daily', {});
    Object.keys(oldDaily).forEach((k) => { days[k] = Object.assign(emptyDay(), oldDaily[k]); });
    const texts = {}, imports = [];
    L('imports', []).forEach((tid) => {
      const item = L('text.' + tid, null);
      if (item) { texts[tid] = item; imports.push({ id: tid, title: item.title, at: t }); }
    });
    return {
      devicePrefs, tr: L('tr', []),
      data: Object.assign(blank(), {
        acctSettings, settingsM, words, progress: L('progress', {}), study: { [device]: days }, grammar: L('grammar', {}),
        sentences: L('sentences', []), quiz: L('quiz', {}), imports, texts,
      }),
    };
  }

  // ---- 密码与加密（WebCrypto；http 局域网地址上不可用） ------------------
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (s) => { const bin = atob(s); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8; };
  const secure = {
    get available() { return !!(window.crypto && crypto.subtle && window.isSecureContext !== false); },
    async bits(password, salt, iter) {
      const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
      return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(salt), iterations: iter }, base, 256));
    },
    async verifierOf(bits) { return b64(new Uint8Array(await crypto.subtle.digest('SHA-256', bits))); },
    async make(password) {
      const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
      const iter = 150000;
      const bits = await secure.bits(password, salt, iter);
      return { info: { salt, iter, verifier: await secure.verifierOf(bits) }, bits };
    },
    // 密码对就返回派生出的密钥字节，不对返回 null
    async check(info, password) {
      if (!info) return null;
      const bits = await secure.bits(password, info.salt, info.iter);
      return (await secure.verifierOf(bits)) === info.verifier ? bits : null;
    },
    aesKey: (bits) => crypto.subtle.importKey('raw', bits, 'AES-GCM', false, ['encrypt', 'decrypt']),
    // 密码的指纹：校验值的前 11 个字符。云端文件里记着它，读的时候就知道该用哪把密钥
    fp: (info) => (info && info.verifier ? info.verifier.slice(0, 11) : null),
    b64, unb64,
  };

  const ringOf = (id) => rings[id] || (rings[id] = { cur: null, keys: {} });
  async function saveRing(id) {
    if (kv.kind === 'idb' && rings[id]) { try { await kv.set(keyOf('ck', id), rings[id]); } catch (e) { /* 存不了就只留在内存 */ } }
  }
  // current 为 false 时只是留着读旧数据，不拿来加密
  async function rememberKey(id, bits, info, current) {
    const r = ringOf(id), fp = secure.fp(info);
    r.keys[fp] = await secure.aesKey(bits);
    if (current !== false) r.cur = fp;
    await saveRing(id);
  }
  async function forgetKey(id) {
    delete rings[id];
    try { await kv.del(keyOf('ck', id)); } catch (e) { /* 忽略 */ }
  }

  // ---- 账号 ---------------------------------------------------------------
  const findAcct = (id) => registry.list.find((a) => a.id === id) || null;
  async function leave() {
    if (accounts.beforeLeave) { try { await accounts.beforeLeave(); } catch (e) { /* 同步不成功也照样切换 */ } }
  }
  function makeAccount(opts) {
    const used = registry.list.map((a) => a.color);
    return {
      id: opts.id || newId('a'),
      name: opts.name || '',
      guest: !!opts.guest,
      color: opts.color || COLORS.find((c) => !used.includes(c)) || COLORS[registry.list.length % COLORS.length],
      created: opts.created || now(),
      last: now(),
      pw: opts.pw || null,
      pwPrev: opts.pwPrev || null,
      cloud: opts.cloud || null,
    };
  }

  const accounts = {
    list: () => registry.list.slice(),
    active: () => findAcct(registry.active),
    find: findAcct,
    // 加密用的当前密钥
    key: (id) => { const r = rings[id || acctId]; return r && r.cur ? r.keys[r.cur] || null : null; },
    // 解密时可以试的全部密钥 {指纹: 密钥}
    keyring: (id) => Object.assign({}, (rings[id || acctId] || {}).keys),
    get device() { return device; },

    async create(opts) {
      const a = makeAccount(opts || {});
      if (opts && opts.password) {
        const made = await secure.make(opts.password);
        a.pw = made.info;
        await rememberKey(a.id, made.bits, made.info);
      }
      registry.list.push(a);
      await saveRegistry();
      if (opts && opts.data) await writeAccount(a.id, opts.data);
      emit('accounts');
      return a;
    },

    // 离开当前账号之前调用（同步模块挂在这里：等正在跑的同步结束，把还没传上去的改动传完）
    beforeLeave: null,

    // 换到另一个账号。有密码的账号要先输对密码
    async switchTo(id, password) {
      const a = findAcct(id);
      if (!a) throw new Error('没有这个账号');
      if (id === acctId) return a;
      if (a.pw) {
        const bits = await secure.check(a.pw, password || '');
        if (!bits) throw new Error('密码不对');
        await rememberKey(id, bits, a.pw);
      }
      await leave();
      await flush();
      const prev = acctId;
      a.last = now();
      registry.active = id;
      await saveRegistry();
      await loadAccount(id);
      if (prev && findAcct(prev) && findAcct(prev).pw) await forgetKey(prev);
      emit('account', a);
      return a;
    },

    async update(id, patch) {
      const a = findAcct(id);
      if (!a) return null;
      Object.assign(a, patch);
      await saveRegistry();
      emit('accounts');
      return a;
    },

    async rename(id, name) { return accounts.update(id, { name: String(name).trim().slice(0, 24), renamed: now() }); },

    // 只验证密码、记住密钥，不改密码（同步提示“需要密码”时用）
    async unlock(id, password) {
      const a = findAcct(id);
      const bits = a && a.pw ? await secure.check(a.pw, password || '') : null;
      if (!bits) return false;
      await rememberKey(id, bits, a.pw);
      return true;
    },

    // 用以前的密码补上旧密钥（云端还有旧密码加密的数据时用）。infos 是可能的旧密码信息
    async addOldKey(id, password, infos) {
      for (const info of infos) {
        const bits = await secure.check(info, password || '');
        if (bits) { await rememberKey(id, bits, info, false); return true; }
      }
      return false;
    },

    // newPassword 为空表示取消密码。改了密码，云端的数据下次同步时全部重新上传。
    // 旧密钥留着：重新上传之前还要用它把云端的数据读出来
    async setPassword(id, oldPassword, newPassword) {
      const a = findAcct(id);
      if (!a) throw new Error('没有这个账号');
      if (a.pw) {
        const oldBits = await secure.check(a.pw, oldPassword || '');
        if (!oldBits) throw new Error('原密码不对');
        if (id === acctId) await rememberKey(id, oldBits, a.pw, false);
        a.pwPrev = a.pw;
      }
      if (newPassword) {
        const made = await secure.make(newPassword);
        a.pw = made.info;
        if (id === acctId) await rememberKey(id, made.bits, made.info);
      } else {
        a.pw = null;
        if (rings[id]) { rings[id].cur = null; await saveRing(id); }
      }
      a.pwChanged = now();
      if (a.cloud) a.cloud.repush = true;
      await saveRegistry();
      emit('accounts');
      return a;
    },

    // 别的设备改了密码：换成云端记的密码信息，之后要输入新密码才能同步
    async adoptPw(id, info, changedAt) {
      const a = findAcct(id);
      if (!a) return;
      if (a.pw) a.pwPrev = a.pw;
      a.pw = info || null;
      a.pwChanged = changedAt || now();
      const r = rings[id];
      if (r) {
        const fp = secure.fp(a.pw);
        r.cur = fp && r.keys[fp] ? fp : null;
        await saveRing(id);
      }
      await saveRegistry();
      emit('accounts');
    },

    // 游客转成正式账号，数据原样保留
    async promote(name, password) {
      const a = findAcct(acctId);
      a.name = String(name).trim().slice(0, 24);
      a.guest = false;
      if (password) {
        const made = await secure.make(password);
        a.pw = made.info;
        await rememberKey(a.id, made.bits, made.info);
      }
      await saveRegistry();
      emit('accounts');
      return a;
    },

    // 把账号从这台设备上移除（云端的数据不动）。删的是当前账号时，换到别的账号或新的游客
    async remove(id) {
      const a = findAcct(id);
      if (!a) return;
      const wasActive = id === acctId;
      if (wasActive) {
        await leave();
        let next = registry.list.find((x) => x.id !== id && !x.pw) || null;
        if (!next) next = await accounts.create({ guest: true });
        clearTimeout(saveTimer);
        dirty.clear();
        registry.active = next.id;
        await loadAccount(next.id);
      }
      registry.list = registry.list.filter((x) => x.id !== id);
      await saveRegistry();
      await forgetKey(id);
      await dropAccountData(id);
      // 移除的不是当前账号时，当前页面不用重新加载
      emit(wasActive ? 'account' : 'accounts', findAcct(acctId));
    },

    // 用一整份数据替换某个账号的数据（从云端登录、恢复备份时用）
    async replaceData(id, data) {
      await writeAccount(id, Object.assign(blank(), data));
      if (id === acctId) {
        clearTimeout(saveTimer);
        dirty.clear();
        await loadAccount(id);
        emit('data');
      }
    },
  };

  // ---- 对外接口 -----------------------------------------------------------
  const Store = {
    DAY,
    COLORS,
    state,
    dayKey,
    bump,
    accounts,
    secure,
    ACCOUNT_DEFAULTS,
    DEVICE_DEFAULTS,
    on(fn) { listeners.push(fn); },
    flush,

    async init() {
      await kv.ready;
      device = localStorage.getItem('rl:device') || (await kv.get('device')) || newId('d');
      try { localStorage.setItem('rl:device', device); } catch (e) { /* 忽略 */ }
      await kv.set('device', device);
      prefs = Object.assign({}, DEVICE_DEFAULTS, (await kv.get('prefs')) || {});
      globals.tr = (await kv.get('tr')) || [];
      const saved = await kv.get('accounts');
      if (saved && saved.list && saved.list.length) {
        registry = saved;
      } else {
        // 第一次打开新版：建一个游客账号；旧版留下的数据搬进这个账号
        const legacy = readLegacy();
        const guest = makeAccount({ guest: true });
        registry = { v: 1, list: [guest], active: guest.id };
        if (legacy) {
          await writeAccount(guest.id, legacy.data);
          Object.assign(prefs, legacy.devicePrefs);
          await kv.set('prefs', prefs);
          if (legacy.tr && legacy.tr.length) { globals.tr = legacy.tr; await kv.set('tr', legacy.tr); }
          await kv.set('legacy-backup', legacy.raw);
          Object.keys(legacy.raw).forEach((k) => localStorage.removeItem(k));
          registry.migrated = now();
        }
        await saveRegistry();
      }
      if (!findAcct(registry.active)) registry.active = registry.list[0].id;
      const ck = await kv.get(keyOf('ck', registry.active));
      if (ck && ck.keys) rings[registry.active] = ck;
      else if (ck) {
        // 旧版只存了一把 CryptoKey，就是当前密码的
        const fp = secure.fp((findAcct(registry.active) || {}).pw);
        if (fp) rings[registry.active] = { cur: fp, keys: { [fp]: ck } };
      }
      await loadAccount(registry.active);
    },

    // ---- 设置 -------------------------------------------------------------
    get settings() { return merged; },
    setSetting(key, value) {
      if (key in DEVICE_DEFAULTS) {
        prefs[key] = value;
        kv.set('prefs', prefs);
      } else {
        state.acctSettings[key] = value;
        state.settingsM[key] = now();
        changed('settings');
      }
      merged[key] = value;
      emit('settings', key);
    },

    // ---- 单词状态 ---------------------------------------------------------
    // 'learning' | 'known' | 'ignored' | 'new'；没有标记过的词按“起点”推断
    status(lemma, level) {
      const w = state.words[lemma];
      if (w && !w.d) return w.s === 'l' ? 'learning' : w.s === 'k' ? 'known' : 'ignored';
      if (level != null && level <= merged.baseline) return 'known';
      return 'new';
    },
    word(lemma) { const w = state.words[lemma]; return w && !w.d ? w : null; },

    learn(lemma, ctx) {
      let w = Store.word(lemma);
      if (!w || w.s !== 'l') {
        const old = w || {};
        w = state.words[lemma] = { s: 'l', a: old.a || now(), due: now(), ivl: 0, ease: 2.5, reps: 0, lapses: old.lapses || 0, ctx: old.ctx || [], m: now() };
        bump('added');
      }
      if (ctx && ctx.t && !w.ctx.some((c) => c.t === ctx.t)) {
        w.ctx.unshift(ctx);
        if (w.ctx.length > 4) w.ctx.length = 4;
        w.m = now();
      }
      changed('words');
      emit('word', lemma);
    },
    markKnown(lemma, silent) {
      const old = Store.word(lemma) || {};
      if (old.s !== 'k') bump('known');
      state.words[lemma] = { s: 'k', a: old.a || now(), ctx: old.ctx || [], k: now(), m: now() };
      changed('words');
      if (!silent) emit('word', lemma);
    },
    ignore(lemma) {
      state.words[lemma] = { s: 'i', a: now(), ctx: [], m: now() };
      changed('words');
      emit('word', lemma);
    },
    forget(lemma) {
      state.words[lemma] = { d: 1, m: now() };
      changed('words');
      emit('word', lemma);
    },
    flushWords() { flush(); emit('words'); },

    // ---- 间隔重复 ---------------------------------------------------------
    dueWords(at) {
      at = at || now();
      const out = [];
      for (const lemma in state.words) {
        const w = state.words[lemma];
        if (w.s === 'l' && !w.d && w.due <= at) out.push(lemma);
      }
      out.sort((a, b) => state.words[a].due - state.words[b].due);
      return out;
    },
    dueCount() { return Store.dueWords().length; },
    // grade: 0 忘了  1 模糊  2 记得  3 很熟
    review(lemma, grade) {
      const w = Store.word(lemma);
      if (!w || w.s !== 'l') return null;
      const t = now();
      let ivl = w.ivl || 0;
      let ease = w.ease || 2.5;
      if (grade === 0) {
        w.lapses = (w.lapses || 0) + 1;
        ease = Math.max(1.3, ease - 0.2);
        ivl = 0;
        w.reps = 0;
        w.due = t + 10 * 60000;
      } else {
        if (grade === 1) {
          ease = Math.max(1.3, ease - 0.15);
          ivl = w.reps === 0 ? 1 : Math.max(1, Math.round(ivl * 1.2));
        } else if (grade === 2) {
          ivl = w.reps === 0 ? 1 : w.reps === 1 ? 3 : Math.round(ivl * ease);
        } else {
          ease = Math.min(3.0, ease + 0.15);
          ivl = w.reps === 0 ? 4 : Math.max(ivl + 2, Math.round(ivl * ease * 1.3));
        }
        w.reps = (w.reps || 0) + 1;
        // 以当天凌晨四点为基准，到期的词第二天一早就能复习
        const base = new Date(t);
        base.setHours(4, 0, 0, 0);
        w.due = base.getTime() + ivl * DAY;
      }
      w.ivl = ivl;
      w.ease = ease;
      w.last = t;
      w.m = t;
      bump('reviewed');
      if (ivl >= 60) {
        Store.markKnown(lemma);            // 间隔超过两个月，算作掌握
        return { graduated: true, ivl };
      }
      changed('words');
      emit('word', lemma);
      return { graduated: false, ivl };
    },

    // ---- 阅读进度 ---------------------------------------------------------
    progressOf(id) { const p = state.progress[id]; return p && !p.d ? p : null; },
    setPosition(id, ch, page) {
      let p = Store.progressOf(id);
      if (!p) p = state.progress[id] = { ch: 0, page: 0, done: {} };
      p.ch = ch;
      p.page = page;
      p.at = now();
      changed('progress');
    },
    // 标记一页读完。同一页只在第一次读完时计入当天阅读量
    finishPage(id, ch, page, words) {
      let p = Store.progressOf(id);
      if (!p) p = state.progress[id] = { ch, page, done: {} };
      const k = ch + ':' + page;
      if (p.done[k]) return false;
      p.done[k] = words;
      p.at = now();
      changed('progress');
      bump('read', words);
      return true;
    },
    wordsReadIn(id) {
      const p = Store.progressOf(id);
      if (!p) return 0;
      let n = 0;
      for (const k in p.done) n += p.done[k] === true ? 0 : p.done[k];
      return n;
    },
    wordsReadInChapter(id, ch) {
      const p = Store.progressOf(id);
      if (!p) return 0;
      let n = 0;
      for (const k in p.done) if (k.startsWith(ch + ':') && p.done[k] !== true) n += p.done[k];
      return n;
    },

    // ---- 语法课 -----------------------------------------------------------
    lessonState(id) { return state.grammar[id] || {}; },
    setLesson(id, patch) {
      state.grammar[id] = Object.assign({}, state.grammar[id], patch, { at: now() });
      changed('grammar');
    },

    // ---- 句子收藏 ---------------------------------------------------------
    hasSentence(t) { return state.sentences.some((s) => s.t === t); },
    toggleSentence(entry) {
      const i = state.sentences.findIndex((s) => s.t === entry.t);
      if (i >= 0) {
        state.sentences.splice(i, 1);
        state.tombs.sent[entry.t] = now();
      } else {
        state.sentences.unshift(Object.assign({}, entry, { at: now() }));
        delete state.tombs.sent[entry.t];
      }
      changed('sentences');
      changed('tombs');
      return i < 0;
    },

    // ---- 读后练习 ---------------------------------------------------------
    quizResult(id, ch) { const r = state.quiz[id + ':' + ch]; return r && !r.d ? r : null; },
    setQuizResult(id, ch, score, total) {
      state.quiz[id + ':' + ch] = { score, total, at: now() };
      changed('quiz');
    },

    // ---- 导入的文章 -------------------------------------------------------
    importedTexts() { return state.imports.map((it) => state.texts[it.id]).filter(Boolean); },
    addImport(item) {
      state.texts[item.id] = item;
      state.imports.unshift({ id: item.id, title: item.title, at: now() });
      kv.set(keyOf('text:' + item.id), item).catch(() => {
        if (RL.ui) RL.ui.toast('存储空间不够，这篇没能存下来，刷新后会消失。', 6000);
      });
      changed('imports');
      return true;
    },
    removeImport(id) {
      state.imports = state.imports.filter((it) => it.id !== id);
      delete state.texts[id];
      kv.del(keyOf('text:' + id));
      state.tombs.imp[id] = now();
      if (state.progress[id]) state.progress[id] = { d: 1, at: now() };
      Object.keys(state.quiz).forEach((k) => { if (k.startsWith(id + ':')) state.quiz[k] = { d: 1, at: now() }; });
      ['imports', 'tombs', 'progress', 'quiz'].forEach(changed);
    },

    // ---- 查词记录 ---------------------------------------------------------
    addLookup(w) {
      state.lookups = [{ w, at: now() }].concat(state.lookups.filter((x) => x.w !== w)).slice(0, 100);
      changed('lookups');
    },
    clearLookups() { state.lookups = []; changed('lookups'); },

    // ---- 学习时长与统计 ---------------------------------------------------
    addStudySeconds(s) { if (s > 0) bump('secs', Math.round(s)); },
    daily,
    day(k) { return daily()[k] || emptyDay(); },
    today() { return Store.day(dayKey()); },
    streak() {
      const all = daily();
      let n = 0;
      let t = now();
      if (!activeDay(all[dayKey(t)])) t -= DAY;           // 今天还没学，不算断
      while (activeDay(all[dayKey(t)])) { n++; t -= DAY; }
      return n;
    },
    longestStreak() {
      const days = Object.keys(daily()).filter((k) => activeDay(daily()[k])).sort();
      let best = 0, run = 0, prev = null;
      days.forEach((k) => {
        const t = new Date(k + 'T12:00:00').getTime();
        run = prev != null && Math.round((t - prev) / DAY) === 1 ? run + 1 : 1;
        best = Math.max(best, run);
        prev = t;
      });
      return best;
    },
    totals() {
      const all = daily();
      const out = emptyDay();
      let days = 0;
      for (const k in all) { for (const f in out) out[f] += all[k][f] || 0; if (activeDay(all[k])) days++; }
      out.days = days;
      return out;
    },
    counts() {
      let learning = 0, known = 0;
      for (const k in state.words) {
        const w = state.words[k];
        if (w.d) continue;
        if (w.s === 'l') learning++;
        else if (w.s === 'k') known++;
      }
      return { learning, known, learned: learning + known };
    },

    // ---- 不属于账号的小数据 -----------------------------------------------
    getGlobal(key, fallback) { return globals[key] != null ? globals[key] : fallback; },
    setGlobal(key, value) { globals[key] = value; return kv.set(key, value); },

    // ---- 备份 -------------------------------------------------------------
    snapshot() {
      const out = {};
      Object.keys(blank()).forEach((k) => { out[k] = JSON.parse(JSON.stringify(state[k])); });
      return out;
    },
    exportAll() {
      const a = accounts.active();
      return JSON.stringify({ app: 'longread', version: 2, at: new Date().toISOString(), account: { name: a ? a.name : '' }, data: Store.snapshot() });
    },
    // 解析备份文件，返回可以交给 accounts.replaceData 的数据
    parseBackup(json) {
      const obj = JSON.parse(json);
      if (!obj || obj.app !== 'longread' || !obj.data) throw new Error('不是长读导出的备份文件');
      if (obj.version >= 2) return { name: (obj.account && obj.account.name) || '', data: Object.assign(blank(), obj.data) };
      const L = (k, fb) => { try { const r = obj.data[k]; return r == null ? fb : JSON.parse(r); } catch (e) { return fb; } };
      return { name: '', data: fromOldDump(L).data };
    },
    async importAll(json) {
      const parsed = Store.parseBackup(json);
      await accounts.replaceData(acctId, parsed.data);
    },
    // 清空当前账号的学习记录（账号本身保留）
    async resetAll() {
      const keep = { acctSettings: Object.assign({}, state.acctSettings, { onboarded: false }), settingsM: state.settingsM };
      await accounts.replaceData(acctId, Object.assign(blank(), keep));
    },
    freeze() { frozen = true; },

    // ---- 给同步模块用 -----------------------------------------------------
    _data: () => state,
    _changed: changed,
    _afterMerge(cols) {
      aggCache = null;
      rebuildSettings();
      cols.forEach((c) => dirty.add(c));
      flush();
      emit('data', cols);
    },
    get _acctId() { return acctId; },
  };

  RL.store = Store;
})();
