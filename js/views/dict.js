/* 词典：输入英文或中文都能查。释义由几份开放词典合成：
   ECDICT（中文释义、考试标签）、WordNet（英文释义、同义词）、ipa-dict（英美音标）、Tatoeba（双语例句），
   例句还会从书架上的读物里找。另附有道、牛津、剑桥的在线链接。
   RL.lookup.open() 是随处可用的快速查词框（Ctrl/⌘ + K）。 */
(function () {
  'use strict';
  const RL = (window.RL = window.RL || {});
  const { h, icon } = RL.ui;
  const ui = RL.ui;
  const lex = RL.lex;
  const store = RL.store;
  const CJK = /[㐀-鿿]/;
  const POS = { n: '名词', v: '动词', adj: '形容词', adv: '副词' };
  const ONLINE = [
    ['有道', (w) => 'https://www.youdao.com/result?word=' + encodeURIComponent(w) + '&lang=en'],
    ['牛津', (w) => 'https://www.oxfordlearnersdictionaries.com/definition/english/' + encodeURIComponent(w)],
    ['剑桥', (w) => 'https://dictionary.cambridge.org/dictionary/english-chinese-simplified/' + encodeURIComponent(w)],
    ['柯林斯', (w) => 'https://www.collinsdictionary.com/dictionary/english/' + encodeURIComponent(w)],
    ['Wiktionary', (w) => 'https://en.wiktionary.org/wiki/' + encodeURIComponent(w)],
  ];

  // ---- 候选词 -------------------------------------------------------------
  function candidates(q, limit) {
    q = q.trim();
    if (!q) return [];
    limit = limit || 10;
    if (CJK.test(q)) return lex.searchZh(q, limit);
    const low = q.toLowerCase().replace(/[’]/g, "'");
    let hits = lex.prefixSearch(low, limit);
    const r = lex.lookup(low);
    if (r && !hits.includes(r.lemma)) hits = [r.lemma].concat(hits);
    if (lex.has(low)) hits = [low].concat(hits.filter((x) => x !== low));
    return hits.slice(0, limit);
  }

  // 搜索框 + 下拉候选。onPick(词)
  function searchField(opts) {
    const input = h('input', { type: 'search', placeholder: '输入英文或中文', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off', enterkeyhint: 'search', value: opts.value || '' });
    const drop = h('div.dict-drop', { role: 'listbox' });
    let sel = -1, items = [];
    function draw() {
      const q = input.value;
      items = candidates(q, 10);
      sel = items.length ? 0 : -1;
      drop.textContent = '';
      if (!q.trim()) return;
      if (!items.length) { drop.appendChild(h('div.dd-none', '没有找到')); return; }
      items.forEach((w, i) => {
        const e = lex.entry(w);
        drop.appendChild(h('button.dd-item' + (i === sel ? '.on' : ''), { type: 'button', onmousedown: (ev) => ev.preventDefault(), onclick: () => opts.onPick(w) },
          h('b', { lang: 'en' }, w), h('span', lex.shortDef(e, 40))));
      });
    }
    function move(d) {
      if (!items.length) return;
      sel = (sel + d + items.length) % items.length;
      [...drop.children].forEach((c, i) => c.classList.toggle('on', i === sel));
      const el = drop.children[sel];
      if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    }
    input.addEventListener('input', draw);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        if (!items.length) draw();
        if (items[sel >= 0 ? sel : 0]) opts.onPick(items[sel >= 0 ? sel : 0]);
      }
    });
    if (opts.value) draw();
    const wrap = h('div.dict-search' + (opts.cls ? '.' + opts.cls : ''), h('div.ds-field', h('span.ds-ico', { html: icon('search', 18) }), input), drop);
    wrap.input = input;
    wrap.clear = () => { drop.textContent = ''; items = []; };
    return wrap;
  }

  // ---- 书架里的例句 -------------------------------------------------------
  function corpusExamples(lemma, max) {
    const forms = new Set([lemma]);
    const e = lex.entry(lemma);
    if (e) 'pdi3srt'.split('').forEach((k) => { if (e.ex[k]) forms.add(e.ex[k]); });
    const re = new RegExp("(^|[^A-Za-z'’-])(" + [...forms].map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ")(?![A-Za-z'’-])", 'i');
    const found = [];
    const texts = (window.RL_DATA && window.RL_DATA.texts) || [];
    for (const t of texts) {
      let best = null;
      for (let ci = 0; ci < t.chapters.length && !best; ci++) {
        for (const b of t.chapters[ci].blocks) {
          if (b.startsWith('## ') || !re.test(b)) continue;
          for (const s of lex.splitSentences(b)) {
            const n = s.split(/\s+/).length;
            if (n >= 8 && n <= 32 && re.test(s)) { best = { t: s.trim(), id: t.id, ch: ci, title: t.titleZh || t.title, n }; break; }
          }
          if (best) break;
        }
      }
      if (best) found.push(best);
      if (found.length >= max * 3) break;
    }
    return found.sort((a, b) => a.n - b.n).slice(0, max);
  }

  // ---- 词条 ---------------------------------------------------------------
  function section(title, ...kids) { return h('section.de-sec', h('h3', title), kids); }

  function entryView(word, surface) {
    const box = h('article.dict-entry');
    const r = lex.lookup(word);
    const lemma = lex.entry(word) ? word : r ? r.lemma : null;
    if (!lemma) {
      box.appendChild(h('div.empty', h('h3', { lang: 'en' }, word), h('p.muted', '词典里没有这个词。'), onlineLinks(word)));
      return box;
    }
    const card = ui.wordCard(lemma, {
      surface: surface || word, via: r && r.lemma === lemma ? r.via : undefined,
      alts: r ? [r.lemma].concat(r.alts).filter((a) => a !== lemma) : [],
      onalt: (a) => { location.hash = '#/dict/' + encodeURIComponent(a); },
      context: null, noDictLink: true,
    });
    card.classList.add('de-card');
    box.appendChild(card);
    const ext = h('div.de-ext', h('p.muted.de-loading', '正在加载完整释义…'));
    box.appendChild(ext);
    RL.lexicon.get(lemma).then((x) => fillExt(ext, card, lemma, x));
    return box;
  }

  function fillExt(ext, card, lemma, x) {
    ext.textContent = '';
    if (x) {
      // 音标：有英美两种就分开写
      if (x.p && (x.p[0] || x.p[1])) {
        const ph = card.querySelector('.wc-ph');
        const pair = h('span.de-ph');
        [['英', x.p[0], 'en-GB'], ['美', x.p[1], 'en-US']].forEach(([label, ipa, lang]) => {
          if (!ipa) return;
          pair.appendChild(h('button.ph-btn', { type: 'button', title: '朗读（' + label + '）', onclick: () => ui.speak(lemma, lang) }, h('em', label), '/' + ipa + '/', h('span', { html: icon('speak', 13) })));
        });
        if (ph) ph.replaceWith(pair);
      }
      // 完整的中文释义替换掉卡片里的简版
      if (x.z && x.z.length) {
        const defs = card.querySelector('.defs');
        if (defs) defs.replaceWith(ui.defList({ defs: x.z }));
      }
      if (x.e && x.e.length) {
        const groups = {};
        x.e.forEach(([pos, gloss, exs]) => { (groups[pos] = groups[pos] || []).push([gloss, exs || []]); });
        const list = h('div.en-defs');
        Object.keys(groups).forEach((pos) => {
          const ol = h('ol');
          groups[pos].forEach(([gloss, exs]) => ol.appendChild(h('li', h('span', { lang: 'en' }, gloss), exs.map((ex) => h('q', { lang: 'en' }, ex)))));
          list.appendChild(h('div.en-group', h('span.pos', pos + '.'), h('span.en-pos', POS[pos] || ''), ol));
        });
        ext.appendChild(section('英文释义', list));
      }
    }
    // 例句：双语例句、书架里的句子、自己读到的句子
    const ex = h('div.de-examples');
    ((x && x.x) || []).forEach(([en, zh]) => ex.appendChild(h('div.de-ex',
      h('p', { lang: 'en', html: ui.markWord(en, lemma) }), h('p.zh', zh), ui.speakBtn(en, '朗读例句'))));
    const rec = store.word(lemma);
    ((rec && rec.ctx) || []).slice(0, 2).forEach((c) => {
      const src = RL.findText(c.src);
      ex.appendChild(h('div.de-ex.mine', h('p', { lang: 'en', html: ui.markWord(c.t, lemma) }),
        h('p.src', '我读到的' + (src ? ' · ' : ''), src ? h('a', { href: '#/read/' + c.src + '/' + (c.ch || 0) }, '《' + (src.titleZh || src.title) + '》') : null), ui.speakBtn(c.t, '朗读句子')));
    });
    corpusExamples(lemma, 3).forEach((c) => ex.appendChild(h('div.de-ex.corpus',
      h('p', { lang: 'en', html: ui.markWord(c.t, lemma) }),
      h('p.src', h('a', { href: '#/read/' + c.id + '/' + c.ch }, '《' + c.title + '》')), ui.speakBtn(c.t, '朗读句子'))));
    if (ex.childNodes.length) ext.appendChild(section('例句', ex));

    if (x && x.ph && x.ph.length) {
      ext.appendChild(section('词组', h('ul.de-phrases', x.ph.map(([p, zh]) => h('li', h('b', { lang: 'en' }, p), h('span', zh))))));
    }
    const chips = (list) => h('div.de-chips', list.map((w) => (lex.has(w)
      ? h('a.chip.small', { href: '#/dict/' + encodeURIComponent(w), lang: 'en' }, w)
      : h('span.chip.small.plain', { lang: 'en' }, w))));
    if (x && ((x.s && x.s.length) || (x.a && x.a.length))) {
      ext.appendChild(section('同义 · 反义',
        x.s && x.s.length ? h('div.de-rel', h('span.muted', '同义'), chips(x.s)) : null,
        x.a && x.a.length ? h('div.de-rel', h('span.muted', '反义'), chips(x.a)) : null));
    }
    ext.appendChild(section('在线词典', onlineLinks(lemma)));
  }

  function onlineLinks(w) {
    return h('div.de-online', ONLINE.map(([name, url]) => h('a', { href: url(w), target: '_blank', rel: 'noopener' }, name, h('span', { html: icon('external', 12) }))));
  }

  // ---- 页面 ---------------------------------------------------------------
  function mount(root, params) {
    const word = params[0] ? params[0].trim() : '';
    root.appendChild(ui.pageHead('词典'));
    const field = searchField({ value: word && !lex.has(word.toLowerCase()) ? word : '', onPick: (w) => { field.clear(); go(w); }, cls: 'big' });
    root.appendChild(field);
    if (word) {
      const low = word.toLowerCase();
      if (CJK.test(word)) {
        // 中文：列出对应的英文词
        const hits = lex.searchZh(word, 30);
        root.appendChild(h('div.zh-results', hits.length ? hits.map((w) => h('a.wrow-lite', { href: '#/dict/' + encodeURIComponent(w) }, h('b', { lang: 'en' }, w), h('span', lex.shortDef(lex.entry(w), 60))))
          : h('p.muted', '没有找到“' + word + '”对应的英文词。')));
      } else {
        store.addLookup(lex.lookup(low) ? lex.lookup(low).lemma : low);
        root.appendChild(entryView(low, word));
      }
    } else {
      setTimeout(() => field.input.focus(), 30);
      const recent = store.state.lookups.slice(0, 30);
      if (recent.length) {
        root.appendChild(h('section.dict-recent', h('div.panel-head', h('h2', '最近查过'), h('button.linkish', { type: 'button', onclick: () => { store.clearLookups(); RL.rerender(); } }, '清空')),
          h('div.de-chips', recent.map((x) => h('a.chip', { href: '#/dict/' + encodeURIComponent(x.w), lang: 'en' }, x.w)))));
      }
    }
  }
  function go(w) { location.hash = '#/dict/' + encodeURIComponent(w); }

  // ---- 快速查词框 ---------------------------------------------------------
  function open(q) {
    let close = null;
    const reading = document.body.classList.contains('reading');
    const field = searchField({
      value: q || '',
      onPick: (w) => {
        close();
        if (reading) { store.addLookup(w); ui.openWord(w); } else go(w);
      },
    });
    close = ui.modal({ body: h('div.palette-body', field), cls: 'palette', noFocus: true });
    setTimeout(() => { field.input.focus(); field.input.select(); }, 20);
  }

  RL.lookup = { open, candidates };
  RL.views = RL.views || {};
  RL.views.dict = { mount };
})();
