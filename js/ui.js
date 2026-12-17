/* 通用界面组件：元素构造、图标、提示、弹窗、朗读、单词卡片 */
(function () {
  'use strict';
  const RL = (window.RL = window.RL || {});
  const lex = RL.lex;
  const store = RL.store;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // h('div.card', {onclick}, child, ...)
  function h(spec, attrs, ...kids) {
    const m = spec.split('.');
    const el = document.createElement(m[0] || 'div');
    if (m.length > 1) el.className = m.slice(1).join(' ');
    if (attrs != null && (typeof attrs !== 'object' || attrs.nodeType || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
    if (attrs) {
      for (const k in attrs) {
        const v = attrs[k];
        if (v == null || v === false) continue;
        if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k === 'html') el.innerHTML = v;
        else if (k === 'class') el.className += (el.className ? ' ' : '') + v;
        else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    const append = (c) => {
      if (c == null || c === false) return;
      if (Array.isArray(c)) c.forEach(append);
      else el.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
    };
    kids.forEach(append);
    return el;
  }

  const ICONS = {
    book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/>',
    cards: '<rect x="3" y="6" width="14" height="14" rx="2"/><path d="M7 6V4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-3"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
    grammar: '<path d="M4 20l5-14 5 14M6 15h6"/><path d="M15 9h6M18 9v11"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
    speak: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    next: '<path d="M9 5l7 7-7 7"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.500l6.1-.9z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.500-3.500"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    flame: '<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1"/><path d="M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 16l-4-4 4-4M6 12h10"/>',
    sync: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.5 4.5L20 16"/><path d="M20 20v-4h-4"/>',
    cloud: '<path d="M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9.5a4.2 4.2 0 0 1-.5 8.5z"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 3-5.5 6.5-5.5s6.5 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.8c1.9.7 3 2.4 3 5.2"/>',
    filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    shuffle: '<path d="M4 7h3c4 0 6 10 10 10h3M4 17h3c1.5 0 2.7-1.4 3.7-3M14 10c1-1.7 2.2-3 3.3-3H20"/><path d="M17 4l3 3-3 3M17 14l3 3-3 3"/>',
    pen: '<path d="M15.5 4.5l4 4L8 20H4v-4z"/><path d="M13 7l4 4"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6C3.9 8.3 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  };
  function icon(name, size) {
    size = size || 18;
    return '<svg class="ico" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }
  const iconEl = (name, size) => h('span.ico-wrap', { html: icon(name, size) });

  // ---- 轻提示 -------------------------------------------------------------
  let toastTimer = null;
  function toast(msg, ms) {
    let el = document.getElementById('toast');
    if (!el) { el = h('div', { id: 'toast', role: 'status' }); document.body.appendChild(el); }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms || 2200);
  }

  // ---- 弹窗 ---------------------------------------------------------------
  const modalStack = [];
  function modal(opts) {
    const box = h('div.modal' + (opts.wide ? '.wide' : '') + (opts.cls ? '.' + opts.cls : ''), { role: 'dialog', 'aria-modal': 'true' });
    const closeBtn = h('button.icon-btn.modal-x', { 'aria-label': '关闭', html: icon('close'), onclick: () => close() });
    if (opts.title) box.appendChild(h('div.modal-head', h('h2', opts.title), closeBtn));
    else box.appendChild(closeBtn);
    const body = h('div.modal-body');
    body.appendChild(opts.body);
    box.appendChild(body);
    if (opts.actions) box.appendChild(h('div.modal-foot', opts.actions));
    const wrap = h('div.modal-wrap', { onmousedown: (e) => { if (e.target === wrap && !opts.sticky) close(); } }, box);
    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      const i = modalStack.indexOf(close);
      if (i >= 0) modalStack.splice(i, 1);
      wrap.remove();
      if (opts.onclose) opts.onclose();
    }
    if (opts.sticky) closeBtn.remove();
    else modalStack.push(close);
    document.body.appendChild(wrap);
    const focusable = box.querySelector('input, textarea, button.primary');
    if (focusable && !opts.noFocus) focusable.focus();
    return close;
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modalStack.length) { e.stopPropagation(); modalStack[modalStack.length - 1](); }
  }, true);
  const closeModals = () => modalStack.slice().reverse().forEach((f) => f());

  // ---- 朗读 ---------------------------------------------------------------
  const synth = window.speechSynthesis;
  let voices = [];
  function loadVoices() {
    if (!synth) return;
    voices = synth.getVoices().filter((v) => /^en[-_]/i.test(v.lang));
  }
  if (synth) {
    loadVoices();
    if (synth.addEventListener) synth.addEventListener('voiceschanged', loadVoices);
  }
  function pickVoice(lang) {
    const want = store.settings.ttsVoice;
    if (lang) {
      const re = new RegExp('^' + lang.replace('-', '[-_]'), 'i');
      const pick = voices.find((v) => v.name === want && re.test(v.lang)) || voices.find((v) => re.test(v.lang) && /natural|google|daniel|serena|libby|sonia|aria|jenny|samantha/i.test(v.name)) || voices.find((v) => re.test(v.lang));
      if (pick) return pick;
    }
    return voices.find((v) => v.name === want) ||
      voices.find((v) => /en[-_]US/i.test(v.lang) && /natural|google|samantha|aria|jenny/i.test(v.name)) ||
      voices.find((v) => /en[-_]US/i.test(v.lang)) || voices[0] || null;
  }
  // 在线发音：有道词典的公开发音接口。只有用户明确开启后才会使用
  let audio = null;
  function speakOnline(text, lang) {
    if (!audio) audio = new Audio();
    audio.src = 'https://dict.youdao.com/dictvoice?type=' + (lang === 'en-GB' ? 1 : 2) + '&audio=' + encodeURIComponent(text.slice(0, 600));
    audio.playbackRate = Math.max(0.7, Math.min(1.3, (store.settings.ttsRate || 0.95) / 0.95));
    audio.play().catch(() => toast('在线发音播放失败，请检查网络'));
  }
  let askedOnline = false;
  function offerOnline(text) {
    if (askedOnline) { toast('没有可用的英语语音，可以在设置里改用在线发音'); return; }
    askedOnline = true;
    const close = modal({
      title: '没有找到英语语音',
      body: h('div', h('p', '这个浏览器没有可用的英语朗读语音。可以改用在线发音。'),
        h('p.muted.tiny', { style: { marginTop: '8px' } }, '在线发音会把要读的单词或句子发给有道词典。可以在设置里关掉。')),
      actions: [h('button.btn', { onclick: () => close() }, '不用'),
        h('button.btn.primary', { onclick: () => { store.setSetting('ttsMode', 'online'); close(); speakOnline(text); } }, '使用在线发音')],
    });
  }
  function speak(text, lang) {
    if (store.settings.ttsMode === 'online') { speakOnline(text, lang); return; }
    if (!synth) { offerOnline(text); return; }
    if (!voices.length) loadVoices();
    if (!voices.length) { offerOnline(text); return; }
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice(lang);
    if (v) u.voice = v;
    u.lang = v ? v.lang : 'en-US';
    u.rate = store.settings.ttsRate || 0.95;
    synth.speak(u);
  }
  const speakBtn = (text, label) => h('button.icon-btn.speak', {
    'aria-label': label || '朗读', title: label || '朗读', html: icon('speak', 17),
    onclick: (e) => { e.stopPropagation(); speak(typeof text === 'function' ? text() : text); },
  });

  // ---- 格式化 -------------------------------------------------------------
  const fmtPhon = (ph) => (ph ? '/' + ph.replace(/'/g, 'ˈ').replace(/,/g, 'ˌ').replace(/:/g, 'ː') + '/' : '');
  const fmtNum = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  function fmtDue(ts) {
    const d = ts - Date.now();
    if (d <= 0) return '现在可复习';
    if (d < 3600000) return Math.max(1, Math.round(d / 60000)) + ' 分钟后复习';
    if (d < store.DAY) return Math.round(d / 3600000) + ' 小时后复习';
    return Math.round(d / store.DAY) + ' 天后复习';
  }
  function fmtIvl(days) {
    if (days <= 0) return '10 分钟';
    if (days < 30) return days + ' 天';
    return (days / 30).toFixed(days < 90 ? 1 : 0).replace(/\.0$/, '') + ' 个月';
  }
  const TIER_NAME = { cet4: '四级', cet6: '六级', ky: '考研', x: '超纲' };

  function tagPills(e) {
    const wrap = h('span.pills');
    lex.tagsOf(e.bits).forEach((t) => wrap.appendChild(h('span.pill.pill-' + t, lex.TAG_LABEL[t])));
    return wrap;
  }

  // 把释义行拆成 词性 + 内容
  function defList(e) {
    const ol = h('ul.defs');
    e.defs.forEach((d) => {
      const m = /^([a-z]+\.)\s*(.*)$/.exec(d);
      if (m) ol.appendChild(h('li', h('i.pos', m[1]), m[2]));
      else ol.appendChild(h('li', d));
    });
    return ol;
  }

  /* 单词卡片。opts: {surface, via, alts, context:{t,src,ch}, onchange, compact}
     surface 是文中出现的写法；context 是加入生词本时一并保存的例句 */
  function wordCard(lemma, opts) {
    opts = opts || {};
    const e = lex.entry(lemma);
    const root = h('div.wc');
    if (!e) {
      root.appendChild(h('div.wc-head', h('span.wc-word', opts.surface || lemma), speakBtn(opts.surface || lemma)));
      root.appendChild(h('p.muted', '词库里没有收录这个词，可能是专有名词、罕见词或外来语。'));
      return root;
    }
    root.appendChild(h('div.wc-head', h('span.wc-word', e.w), speakBtn(e.w, '朗读单词'), h('span.wc-ph', fmtPhon(e.ph))));
    const meta = h('div.wc-meta', tagPills(e));
    if (e.collins) meta.appendChild(h('span.stars', { title: '柯林斯词频星级' }, '★'.repeat(e.collins) + '☆'.repeat(5 - e.collins)));
    if (e.rank) meta.appendChild(h('span.rank', '词频第 ' + fmtNum(e.rank) + ' 位'));
    root.appendChild(meta);
    if (opts.surface && opts.surface.toLowerCase() !== e.w && opts.via !== undefined) {
      const kinds = (opts.via || '').split('').map((c) => lex.FORM_LABEL[c]).filter(Boolean);
      root.appendChild(h('div.wc-via', h('b', opts.surface.toLowerCase()), ' 是 ', h('b', e.w), kinds.length ? ' 的' + kinds.join(' / ') : ' 的变形'));
    }
    root.appendChild(defList(e));
    const formBits = [];
    'pdi3srt'.split('').forEach((k) => { if (e.ex[k] && e.ex[k] !== e.w) formBits.push(h('span', h('em', lex.FORM_LABEL[k]), ' ' + e.ex[k])); });
    if (formBits.length) root.appendChild(h('div.wc-forms', formBits));

    const actions = h('div.wc-actions');
    root.appendChild(actions);
    const renderActions = () => {
      actions.textContent = '';
      const st = store.status(lemma, e.level);
      const rec = store.word(lemma);
      const changed = () => { renderActions(); if (opts.onchange) opts.onchange(lemma); };
      if (st === 'learning') {
        actions.appendChild(h('span.state.state-l', '学习中 · ' + fmtDue(rec.due)));
        actions.appendChild(h('button.btn.small', { onclick: () => { store.markKnown(lemma); changed(); } }, h('span', { html: icon('check', 15) }), '已掌握'));
        actions.appendChild(h('button.btn.small.ghost', { onclick: () => { store.forget(lemma); changed(); } }, '移出生词本'));
      } else if (st === 'known') {
        actions.appendChild(h('span.state.state-k', rec ? '已掌握' : '已掌握（按起点推定）'));
        actions.appendChild(h('button.btn.small', { onclick: () => { store.learn(lemma, opts.context); changed(); } }, h('span', { html: icon('plus', 15) }), '重新学习'));
      } else if (st === 'ignored') {
        actions.appendChild(h('span.state', '已忽略'));
        actions.appendChild(h('button.btn.small.ghost', { onclick: () => { store.forget(lemma); changed(); } }, '恢复'));
      } else {
        actions.appendChild(h('button.btn.small.primary', { 'data-act': 'add', onclick: () => { store.learn(lemma, opts.context); changed(); } }, h('span', { html: icon('plus', 15) }), '加入生词本'));
        actions.appendChild(h('button.btn.small', { 'data-act': 'known', onclick: () => { store.markKnown(lemma); changed(); } }, h('span', { html: icon('check', 15) }), '我认识'));
        actions.appendChild(h('button.btn.small.ghost', { onclick: () => { store.ignore(lemma); changed(); } }, '忽略'));
      }
    };
    renderActions();
    root.refresh = renderActions;

    if (!opts.noDictLink) {
      actions.after(h('a.wc-dict', { href: '#/dict/' + encodeURIComponent(e.w), onclick: () => closeModals() }, '完整释义', h('span', { html: icon('next', 13) })));
    }
    if (opts.alts && opts.alts.length) {
      const box = h('div.wc-alts', h('span.muted', '也可能是：'));
      opts.alts.forEach((a) => {
        const ae = lex.entry(a);
        if (!ae) return;
        box.appendChild(h('button.linkish', { onclick: () => opts.onalt && opts.onalt(a) }, a, h('span.muted', ' ' + lex.shortDef(ae, 18))));
      });
      if (box.childNodes.length > 1) root.appendChild(box);
    }
    return root;
  }

  // 在句子里把某个词（含变形）加粗，返回 HTML
  function markWord(sentence, lemma) {
    let out = '';
    lex.scan(sentence, (raw) => {
      const r = lex.lookup(raw);
      out += r && r.lemma === lemma ? '<mark>' + esc(raw) + '</mark>' : esc(raw);
    }, (gap) => { out += esc(gap); });
    return out;
  }

  // 生词详情弹窗（生词本、词表、查词共用）
  function openWord(lemma, opts) {
    opts = opts || {};
    const body = h('div.word-modal');
    const draw = (lm) => {
      body.textContent = '';
      // 给的是词典里的词条就原样显示；否则（查词时输入了变形）还原成原形
      const r = lex.resolve(lm);
      const target = lex.entry(lm) ? lm : r ? r.lemma : lm;
      const alts = r ? [r.lemma].concat(r.alts).filter((a) => a !== target) : [];
      body.appendChild(wordCard(target, {
        surface: lm, via: r && r.lemma === target ? r.via : undefined, alts, onalt: draw,
        onchange: () => { if (opts.onchange) opts.onchange(); },
      }));
      const rec = store.word(target);
      if (rec && rec.ctx && rec.ctx.length) {
        const box = h('div.ctx-list', h('h4', '阅读中遇到的句子'));
        rec.ctx.forEach((c) => {
          const src = RL.findText ? RL.findText(c.src) : null;
          const tr = RL.translate ? RL.translate.widget(c.t) : null;
          box.appendChild(h('div.ctx',
            h('p.ctx-en', { html: markWord(c.t, target) }),
            tr && tr.out,
            h('div.ctx-src', tr && tr.btn, speakBtn(c.t, '朗读句子'), src ? h('a', { href: '#/read/' + c.src + '/' + (c.ch || 0), onclick: closeModals }, '《' + (src.titleZh || src.title) + '》') : null)));
        });
        body.appendChild(box);
      }
      if (rec && rec.s === 'l') {
        body.appendChild(h('p.muted.srs-line', '已复习 ' + (rec.reps || 0) + ' 次 · 当前间隔 ' + fmtIvl(rec.ivl || 0) + ' · 忘记 ' + (rec.lapses || 0) + ' 次'));
      }
    };
    draw(lemma);
    return modal({ title: '单词', body, noFocus: true });
  }

  /* 一组选择题（语法课的随堂测验、仿真阅读的读后练习共用）。
     questions: [{q, options, answer, explain, type?}]
     opts: {title, hint, lang, comment(right, total), ondone(right, total)} */
  function quiz(questions, opts) {
    opts = opts || {};
    const box = h('section.quiz', h('h2', opts.title || '随堂测验'));
    if (opts.hint) box.appendChild(h('p.muted.quiz-hint', opts.hint));
    const state = { answered: 0, right: 0 };
    const result = h('div.quiz-result');
    const lang = opts.lang ? { lang: opts.lang } : null;
    questions.forEach((q, qi) => {
      const item = h('div.q', h('p.q-stem', h('b', (qi + 1) + '. '), h('span', lang, q.q), q.type ? h('i.q-type', q.type + '题') : null));
      const optsEl = h('div.q-opts');
      const explain = h('p.q-explain', { hidden: true }, q.explain);
      q.options.forEach((o, oi) => {
        const btn = h('button.q-opt', { type: 'button', onclick: () => {
          if (item.dataset.done) return;
          item.dataset.done = '1';
          state.answered++;
          const ok = oi === q.answer;
          if (ok) state.right++;
          btn.classList.add(ok ? 'right' : 'wrong');
          optsEl.children[q.answer].classList.add('right');
          explain.hidden = !q.explain;
          if (state.answered < questions.length) return;
          if (opts.ondone) opts.ondone(state.right, questions.length);
          result.textContent = '';
          result.appendChild(h('b', '答对 ' + state.right + ' / ' + questions.length));
          if (opts.comment) result.appendChild(h('span.muted', opts.comment(state.right, questions.length)));
          result.appendChild(h('button.btn.small', { type: 'button', onclick: () => { const fresh = quiz(questions, opts); box.replaceWith(fresh); fresh.scrollIntoView({ block: 'start', behavior: 'smooth' }); } }, '重做'));
        } }, h('i', 'ABCD'[oi]), h('span', lang, o));
        optsEl.appendChild(btn);
      });
      item.appendChild(optsEl);
      item.appendChild(explain);
      box.appendChild(item);
    });
    box.appendChild(result);
    return box;
  }

  // ---- 弹出菜单 -------------------------------------------------------------
  // 宽屏上贴着按钮弹出；窄屏上改成从底部升起的面板
  const pops = [];
  const narrow = () => window.matchMedia('(max-width: 820px)').matches;
  function popover(anchor, content, opts) {
    opts = opts || {};
    closePopovers();
    if (narrow() && !opts.inline) {
      const close = modal({ body: content, title: opts.title, cls: 'sheet' + (opts.cls ? '.' + opts.cls : ''), noFocus: true,
        onclose: () => { const i = pops.indexOf(close); if (i >= 0) pops.splice(i, 1); if (opts.onclose) opts.onclose(); } });
      pops.push(close);
      return close;
    }
    const box = h('div.popover' + (opts.cls ? '.' + opts.cls : ''), { role: 'menu' }, content);
    document.body.appendChild(box);
    const r = anchor.getBoundingClientRect();
    const w = box.offsetWidth, hgt = box.offsetHeight;
    const below = r.bottom + 8 + hgt < window.innerHeight || r.top < hgt + 16;
    box.style.top = (below ? r.bottom + 8 : r.top - hgt - 8) + 'px';
    const left = opts.align === 'right' ? r.right - w : r.left;
    box.style.left = Math.max(8, Math.min(left, window.innerWidth - w - 8)) + 'px';
    box.classList.add(below ? 'from-top' : 'from-bottom');
    const away = (e) => { if (!box.contains(e.target) && !anchor.contains(e.target)) close(); };
    const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    function close() {
      box.remove();
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('keydown', esc, true);
      const i = pops.indexOf(close);
      if (i >= 0) pops.splice(i, 1);
      if (opts.onclose) opts.onclose();
    }
    setTimeout(() => { document.addEventListener('pointerdown', away, true); document.addEventListener('keydown', esc, true); }, 0);
    pops.push(close);
    return close;
  }
  const closePopovers = () => pops.slice().reverse().forEach((f) => f());

  // 菜单里的一行
  const menuItem = (ic, label, onclick, extra) => h('button.menu-item', { type: 'button', onclick: (e) => { closePopovers(); onclick(e); } },
    h('span.mi-ico', { html: ic ? icon(ic, 17) : '' }), h('span.mi-label', label), extra ? h('span.mi-extra', extra) : null);

  // 密码输入框，右边的按钮切换显示和隐藏。返回 input，放进页面的是 input.wrap
  function pwInput(attrs) {
    const input = h('input', Object.assign({ type: 'password', spellcheck: 'false', autocapitalize: 'off' }, attrs));
    const eye = h('button.pw-eye', { type: 'button', tabindex: '-1', 'aria-label': '显示密码', html: icon('eye', 17) });
    eye.addEventListener('mousedown', (e) => e.preventDefault());
    eye.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      eye.innerHTML = icon(show ? 'eyeOff' : 'eye', 17);
      eye.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
      input.focus();
    });
    input.wrap = h('span.pw-wrap', input, eye);
    return input;
  }

  // 头像：账号颜色的圆，写名字的第一个字；游客显示人形
  function avatar(acct, size) {
    size = size || 28;
    const guest = !acct || acct.guest || !acct.name;
    const el = h('span.avatar' + (guest ? '.guest' : ''), { style: { width: size + 'px', height: size + 'px', fontSize: Math.round(size * 0.46) + 'px', background: guest ? '' : acct.color } });
    if (guest) el.innerHTML = icon('user', Math.round(size * 0.6));
    else el.textContent = Array.from(acct.name.trim())[0].toUpperCase();
    return el;
  }

  // 页面标题栏。窄屏时右上角多一个头像，点开是账号菜单（宽屏上账号入口在侧边栏左下角）
  function pageHead(title, ...right) {
    const side = h('div.ph-right', right);
    if (RL.account) side.appendChild(RL.account.mobileButton());
    return h('header.page-head', h('h1', title), side);
  }

  RL.ui = { h, esc, icon, iconEl, toast, modal, closeModals, speak, speakBtn, fmtPhon, fmtNum, fmtDue, fmtIvl, TIER_NAME, tagPills, defList, wordCard, markWord, openWord, quiz, popover, closePopovers, menuItem, pwInput, avatar, pageHead };
})();
