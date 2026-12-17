/* 本地存储：设置、单词状态、阅读进度、每日统计。全部保存在浏览器 localStorage 里。 */
(function () {
  'use strict';
  const RL = (window.RL = window.RL || {});
  const PREFIX = 'rl.';
  const DAY = 86400000;

  const DEFAULT_SETTINGS = {
    onboarded: false,
    targets: ['cet4'],        // 目标词表：cet4 / cet6 / ky
    baseline: 1,              // 起点：1 初中词已掌握，2 高中，3 四级，4 六级
    theme: 'auto',            // auto / light / dark / sepia
    fontSize: 19,
    lineHeight: 1.85,
    pageWords: 500,
    showBeyond: false,        // 是否标出超纲词
    autoKnown: false,         // 翻页时把未处理的高亮词自动记为已掌握
    dailyCap: 80,             // 每日复习上限
    ttsRate: 0.95,
    ttsMode: 'system',        // system 系统语音 / online 在线发音（需用户开启）
    ttsVoice: '',
    trMode: 'ask',            // 整句翻译：ask 第一次用时询问 / on 已开启 / off 关闭（不显示“译”按钮）
    trEmail: '',              // 可选：随翻译请求发给 MyMemory 的邮箱，用来提高每日额度
  };

  function load(key, fallback) {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  let quotaWarned = false;
  let frozen = false;        // 清空或导入备份后置为 true：页面即将刷新，别再把内存里的旧数据写回去
  function save(key, value) {
    if (frozen) return false;
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
      return true;
    } catch (e) {
      if (!quotaWarned && RL.ui) {
        quotaWarned = true;
        RL.ui.toast('浏览器存储空间已满，新的数据没有保存。请到“我的”里导出备份并清理导入的文章。', 6000);
      }
      return false;
    }
  }

  const state = {
    settings: Object.assign({}, DEFAULT_SETTINGS, load('settings', {})),
    words: load('words', {}),          // lemma -> {s, a, due, ivl, ease, reps, lapses, ctx:[{t, src, ch}]}
    progress: load('progress', {}),    // textId -> {ch, page, done:{'ch:page':1}, at}
    daily: load('daily', {}),          // 'YYYY-MM-DD' -> {read, added, known, reviewed}
    grammar: load('grammar', {}),      // lessonId -> {read, score, total, at}
    sentences: load('sentences', []),  // [{t, src, ch, tags, at}]
    imports: load('imports', []),      // 导入文章的 id 列表（正文另存）
    quiz: load('quiz', {}),            // 读后练习成绩：'textId:章号' -> {score, total, at}
  };
  let importCache = null;              // 导入的文章解析一次后留在内存里，整本书反复 JSON.parse 太慢

  let wordsTimer = null;
  function saveWordsSoon() {
    clearTimeout(wordsTimer);
    wordsTimer = setTimeout(() => save('words', state.words), 250);
  }
  window.addEventListener('pagehide', () => {
    clearTimeout(wordsTimer);
    save('words', state.words);
  });

  function dayKey(ts) {
    const d = ts ? new Date(ts) : new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function bump(field, n) {
    const k = dayKey();
    const d = state.daily[k] || (state.daily[k] = { read: 0, added: 0, known: 0, reviewed: 0 });
    d[field] = (d[field] || 0) + (n == null ? 1 : n);
    save('daily', state.daily);
  }

  const listeners = [];
  function emit(type, payload) {
    listeners.forEach((fn) => fn(type, payload));
  }

  const Store = {
    DAY,
    state,
    dayKey,
    bump,
    on(fn) { listeners.push(fn); },

    // ---- 设置 -------------------------------------------------------------
    get settings() { return state.settings; },
    setSetting(key, value) {
      state.settings[key] = value;
      save('settings', state.settings);
      emit('settings', key);
    },

    // ---- 单词状态 ---------------------------------------------------------
    // 返回 'learning' | 'known' | 'ignored' | 'new'；未显式标记的词按“起点”推断
    status(lemma, level) {
      const w = state.words[lemma];
      if (w) return w.s === 'l' ? 'learning' : w.s === 'k' ? 'known' : 'ignored';
      if (level != null && level <= state.settings.baseline) return 'known';
      return 'new';
    },
    word(lemma) { return state.words[lemma]; },

    learn(lemma, ctx) {
      let w = state.words[lemma];
      const now = Date.now();
      if (!w || w.s !== 'l') {
        const old = w || {};
        w = state.words[lemma] = {
          s: 'l', a: old.a || now, due: now, ivl: 0, ease: 2.5, reps: 0, lapses: old.lapses || 0, ctx: old.ctx || [],
        };
        bump('added');
      }
      if (ctx && ctx.t && !w.ctx.some((c) => c.t === ctx.t)) {
        w.ctx.unshift(ctx);
        if (w.ctx.length > 4) w.ctx.length = 4;
      }
      saveWordsSoon();
      emit('word', lemma);
    },
    markKnown(lemma, silent) {
      const old = state.words[lemma] || {};
      if (old.s !== 'k') bump('known');
      state.words[lemma] = { s: 'k', a: old.a || Date.now(), ctx: old.ctx || [], k: Date.now() };
      saveWordsSoon();
      if (!silent) emit('word', lemma);
    },
    ignore(lemma) {
      state.words[lemma] = { s: 'i', a: Date.now(), ctx: [] };
      saveWordsSoon();
      emit('word', lemma);
    },
    forget(lemma) {
      delete state.words[lemma];
      saveWordsSoon();
      emit('word', lemma);
    },
    flushWords() {
      clearTimeout(wordsTimer);
      save('words', state.words);
      emit('words');
    },

    // ---- 间隔重复 ---------------------------------------------------------
    dueWords(now) {
      now = now || Date.now();
      const out = [];
      for (const lemma in state.words) {
        const w = state.words[lemma];
        if (w.s === 'l' && w.due <= now) out.push(lemma);
      }
      out.sort((a, b) => state.words[a].due - state.words[b].due);
      return out;
    },
    dueCount() { return this.dueWords().length; },
    // grade: 0 忘了  1 模糊  2 记得  3 很熟
    review(lemma, grade) {
      const w = state.words[lemma];
      if (!w || w.s !== 'l') return null;
      const now = Date.now();
      let ivl = w.ivl || 0;
      let ease = w.ease || 2.5;
      if (grade === 0) {
        w.lapses = (w.lapses || 0) + 1;
        ease = Math.max(1.3, ease - 0.2);
        ivl = 0;
        w.reps = 0;
        w.due = now + 10 * 60000;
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
        // 以当天零点为基准，这样明天一早就能复习
        const base = new Date(now);
        base.setHours(4, 0, 0, 0);
        w.due = base.getTime() + ivl * DAY;
      }
      w.ivl = ivl;
      w.ease = ease;
      w.last = now;
      bump('reviewed');
      if (ivl >= 60) {
        this.markKnown(lemma);            // 间隔超过两个月，视为已掌握
        return { graduated: true, ivl };
      }
      saveWordsSoon();
      emit('word', lemma);
      return { graduated: false, ivl };
    },

    // ---- 阅读进度 ---------------------------------------------------------
    progressOf(id) { return state.progress[id]; },
    setPosition(id, ch, page) {
      const p = state.progress[id] || (state.progress[id] = { ch: 0, page: 0, done: {} });
      p.ch = ch;
      p.page = page;
      p.at = Date.now();
      save('progress', state.progress);
    },
    // 标记一页已读。只有第一次读完才计入当日阅读量
    finishPage(id, ch, page, words) {
      const p = state.progress[id] || (state.progress[id] = { ch, page, done: {} });
      const k = ch + ':' + page;
      if (!p.done[k]) {
        p.done[k] = words;
        p.at = Date.now();
        save('progress', state.progress);
        bump('read', words);
        return true;
      }
      return false;
    },
    wordsReadIn(id) {
      const p = state.progress[id];
      if (!p) return 0;
      let n = 0;
      for (const k in p.done) n += p.done[k] === true ? 0 : p.done[k];
      return n;
    },

    // ---- 语法课 -----------------------------------------------------------
    lessonState(id) { return state.grammar[id] || {}; },
    setLesson(id, patch) {
      state.grammar[id] = Object.assign({}, state.grammar[id], patch, { at: Date.now() });
      save('grammar', state.grammar);
    },

    // ---- 句子收藏 ---------------------------------------------------------
    hasSentence(t) { return state.sentences.some((s) => s.t === t); },
    toggleSentence(entry) {
      const i = state.sentences.findIndex((s) => s.t === entry.t);
      if (i >= 0) state.sentences.splice(i, 1);
      else state.sentences.unshift(Object.assign({ at: Date.now() }, entry));
      save('sentences', state.sentences);
      return i < 0;
    },

    // ---- 其他模块自己管理的小块数据（如译文缓存） -------------------------
    loadKey(key, fallback) { return load(key, fallback); },
    saveKey(key, value) { return save(key, value); },

    // ---- 导入的文章 -------------------------------------------------------
    importedTexts() {
      if (!importCache) importCache = state.imports.map((id) => load('text.' + id, null)).filter(Boolean);
      return importCache;
    },
    // 存不下（浏览器给每个网站的空间有限）时返回 false，并且不留下半截数据
    addImport(item) {
      try {
        localStorage.setItem(PREFIX + 'text.' + item.id, JSON.stringify(item));
      } catch (e) {
        return false;
      }
      state.imports.unshift(item.id);
      save('imports', state.imports);
      importCache = null;
      return true;
    },
    removeImport(id) {
      localStorage.removeItem(PREFIX + 'text.' + id);
      state.imports = state.imports.filter((x) => x !== id);
      save('imports', state.imports);
      importCache = null;
      delete state.progress[id];
      save('progress', state.progress);
      Object.keys(state.quiz).filter((k) => k.startsWith(id + ':')).forEach((k) => delete state.quiz[k]);
      save('quiz', state.quiz);
    },

    // ---- 读后练习 ---------------------------------------------------------
    quizResult(id, ch) { return state.quiz[id + ':' + ch] || null; },
    setQuizResult(id, ch, score, total) {
      state.quiz[id + ':' + ch] = { score, total, at: Date.now() };
      save('quiz', state.quiz);
    },
    // 一章里已经读完的词数
    wordsReadInChapter(id, ch) {
      const p = state.progress[id];
      if (!p) return 0;
      let n = 0;
      for (const k in p.done) if (k.startsWith(ch + ':') && p.done[k] !== true) n += p.done[k];
      return n;
    },

    // ---- 统计 -------------------------------------------------------------
    today() { return state.daily[dayKey()] || { read: 0, added: 0, known: 0, reviewed: 0 }; },
    streak() {
      let n = 0;
      let t = Date.now();
      const active = (k) => { const d = state.daily[k]; return d && (d.read || d.reviewed || d.added); };
      if (!active(dayKey(t))) t -= DAY;           // 今天还没学，不算断
      while (active(dayKey(t))) { n++; t -= DAY; }
      return n;
    },
    counts() {
      let learning = 0, known = 0;
      for (const k in state.words) {
        const s = state.words[k].s;
        if (s === 'l') learning++;
        else if (s === 'k') known++;
      }
      return { learning, known };
    },

    // ---- 备份 -------------------------------------------------------------
    exportAll() {
      clearTimeout(wordsTimer);
      save('words', state.words);
      const dump = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k.startsWith(PREFIX)) dump[k.slice(PREFIX.length)] = localStorage.getItem(k);
      }
      return JSON.stringify({ app: 'longread', version: 1, at: new Date().toISOString(), data: dump });
    },
    importAll(json) {
      const obj = JSON.parse(json);
      if (!obj || obj.app !== 'longread' || !obj.data) throw new Error('不是本应用导出的备份文件');
      clearTimeout(wordsTimer);
      Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k));
      for (const k in obj.data) localStorage.setItem(PREFIX + k, obj.data[k]);
      frozen = true;
    },
    resetAll() {
      clearTimeout(wordsTimer);
      Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k));
      frozen = true;
    },
  };

  RL.store = Store;
})();
