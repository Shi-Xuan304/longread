/* 生词本：学习中 / 已掌握 / 考试词表 / 句子收藏，以及查词 */
(function () {
  'use strict';
  const RL = (window.RL = window.RL || {});
  const { h, icon } = RL.ui;
  const ui = RL.ui;
  const lex = RL.lex;
  const store = RL.store;

  const LIST_NAME = { cet4: '四级', cet6: '六级', ky: '考研' };
  const PAGE = 80;
  const view = { tab: 'learning', list: 'cet4', status: 'todo', page: 0, sort: 'due' };

  function mount(root, params) {
    if (params[0] && ['learning', 'known', 'lists', 'sentences'].includes(params[0])) view.tab = params[0];
    if (params[1] && LIST_NAME[params[1]]) view.list = params[1];
    const draw = () => { root.textContent = ''; render(root, draw); };
    draw();
  }

  function searchBox() {
    const input = h('input', { type: 'search', placeholder: '查词：输入英文单词', autocomplete: 'off', spellcheck: 'false' });
    const drop = h('div.search-drop');
    const run = () => {
      const q = input.value.trim().toLowerCase();
      drop.textContent = '';
      if (!q) return;
      let hits = lex.prefixSearch(q, 12);
      const r = lex.lookup(q);
      if (r && !hits.includes(r.lemma)) hits = [r.lemma].concat(hits);
      if (!hits.length) { drop.appendChild(h('div.search-none', '没有找到 “' + q + '”')); return; }
      hits.slice(0, 12).forEach((w) => {
        const e = lex.entry(w);
        drop.appendChild(h('button', { onclick: () => { ui.openWord(w); } }, h('b', w), h('span', lex.shortDef(e, 36))));
      });
    };
    input.addEventListener('input', run);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const b = drop.querySelector('button'); if (b) b.click(); } });
    return h('div.search', h('span.search-ico', { html: icon('search', 16) }), input, drop);
  }

  function wordRow(lemma, rerender, extra) {
    const e = lex.entry(lemma);
    if (!e) return null;
    return h('button.wrow', { onclick: () => ui.openWord(lemma, { onchange: rerender }) },
      h('span.wr-word.t-' + e.tier, lemma),
      h('span.wr-ph', ui.fmtPhon(e.ph)),
      h('span.wr-def', lex.shortDef(e, 60)),
      extra || null);
  }

  function exportWords(lemmas) {
    const lines = ['word\tphonetic\tmeaning\tsentence'];
    lemmas.forEach((l) => {
      const e = lex.entry(l);
      const rec = store.word(l) || {};
      const ctx = rec.ctx && rec.ctx[0] ? rec.ctx[0].t : '';
      lines.push([l, e ? ui.fmtPhon(e.ph) : '', e ? e.defs.join('; ') : '', ctx].map((x) => String(x).replace(/[\t\n]/g, ' ')).join('\t'));
    });
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/tab-separated-values;charset=utf-8' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'longread-words-' + store.dayKey() + '.tsv' });
    document.body.appendChild(a);
    a.click();
    a.remove();
    ui.toast('已导出 ' + lemmas.length + ' 个词（制表符分隔，可直接导入 Anki 或 Excel）');
  }

  function render(root, rerender) {
    const words = store.state.words;
    const learning = [], known = [];
    for (const l in words) (words[l].s === 'l' ? learning : words[l].s === 'k' ? known : []).push(l);

    root.appendChild(h('header.page-head', h('h1', '生词本'), searchBox()));
    const tabs = h('div.tabs');
    [['learning', '学习中 ' + learning.length], ['known', '已掌握 ' + known.length], ['lists', '考试词表'], ['sentences', '句子 ' + store.state.sentences.length]].forEach(([k, label]) => {
      tabs.appendChild(h('button' + (view.tab === k ? '.on' : ''), { onclick: () => { view.tab = k; view.page = 0; history.replaceState(null, '', '#/words/' + k); rerender(); } }, label));
    });
    root.appendChild(tabs);

    if (view.tab === 'learning') {
      if (!learning.length) {
        root.appendChild(h('div.empty', h('h3', '生词本还是空的'), h('p.muted', '去读一篇文章，点击不认识的词，选“加入生词本”。'), h('a.btn.primary', { href: '#/library' }, '去书架')));
        return;
      }
      const sorters = { due: (a, b) => words[a].due - words[b].due, added: (a, b) => words[b].a - words[a].a, alpha: (a, b) => (a < b ? -1 : 1) };
      learning.sort(sorters[view.sort]);
      const bar = h('div.list-bar', h('div.seg', [['due', '按复习时间'], ['added', '按加入时间'], ['alpha', '按字母']].map(([k, t]) =>
        h('button' + (view.sort === k ? '.on' : ''), { onclick: () => { view.sort = k; rerender(); } }, t))),
        h('button.btn.small', { onclick: () => exportWords(learning) }, '导出'));
      root.appendChild(bar);
      const list = h('div.wlist');
      learning.forEach((l) => list.appendChild(wordRow(l, rerender, h('span.wr-due' + (words[l].due <= Date.now() ? '.now' : ''), ui.fmtDue(words[l].due)))));
      root.appendChild(list);
    } else if (view.tab === 'known') {
      if (!known.length) {
        root.appendChild(h('div.empty', h('p.muted', '这里列出你亲手标记为“已掌握”的词，以及复习间隔超过两个月自动毕业的词。按“起点”推定掌握的基础词不在此列。')));
        return;
      }
      known.sort((a, b) => (words[b].k || 0) - (words[a].k || 0));
      const list = h('div.wlist');
      known.slice(0, 600).forEach((l) => list.appendChild(wordRow(l, rerender)));
      root.appendChild(list);
      if (known.length > 600) root.appendChild(h('p.muted.tiny', '仅显示最近标记的 600 个。'));
    } else if (view.tab === 'lists') {
      renderLists(root, rerender);
    } else {
      renderSentences(root, rerender);
    }
  }

  function renderLists(root, rerender) {
    const lists = lex.examLists();
    const all = lists[view.list];
    const buckets = { todo: [], learning: [], known: [] };
    all.forEach((w) => {
      const st = store.status(w, lex.entry(w).level);
      buckets[st === 'learning' ? 'learning' : st === 'new' ? 'todo' : 'known'].push(w);
    });
    root.appendChild(h('div.list-bar',
      h('div.seg', Object.keys(LIST_NAME).map((k) => h('button' + (view.list === k ? '.on' : ''), { onclick: () => { view.list = k; view.page = 0; rerender(); } }, LIST_NAME[k] + ' ' + ui.fmtNum(lists[k].length)))),
      h('div.seg', [['todo', '未掌握 ' + buckets.todo.length], ['learning', '学习中 ' + buckets.learning.length], ['known', '已掌握 ' + buckets.known.length]].map(([k, t]) =>
        h('button' + (view.status === k ? '.on' : ''), { onclick: () => { view.status = k; view.page = 0; rerender(); } }, t)))));
    const pct = (n) => (n / all.length) * 100 + '%';
    root.appendChild(h('div.listprog', { title: '已掌握 / 学习中 / 未掌握' },
      h('i.k', { style: { width: pct(buckets.known.length) } }), h('i.l', { style: { width: pct(buckets.learning.length) } })));
    root.appendChild(h('p.muted.tiny', LIST_NAME[view.list] + '大纲词汇共 ' + ui.fmtNum(all.length) + ' 个，按词频从高到低排列。已掌握 ' +
      Math.round((buckets.known.length / all.length) * 100) + '%（含按“起点”推定掌握的基础词，可在“我的”里调整起点）。'));

    const items = buckets[view.status];
    const pages = Math.max(1, Math.ceil(items.length / PAGE));
    if (view.page >= pages) view.page = pages - 1;
    const list = h('div.wlist');
    items.slice(view.page * PAGE, view.page * PAGE + PAGE).forEach((w) => {
      const quick = view.status === 'todo' ? h('span.wr-quick',
        h('span.icon-btn.sm', { role: 'button', title: '加入生词本', html: icon('plus', 15), onclick: (e) => { e.stopPropagation(); store.learn(w); rerender(); } }),
        h('span.icon-btn.sm', { role: 'button', title: '我认识', html: icon('check', 15), onclick: (e) => { e.stopPropagation(); store.markKnown(w); rerender(); } })) : null;
      list.appendChild(wordRow(w, rerender, quick));
    });
    if (!items.length) list.appendChild(h('div.empty', h('p.muted', '这一栏目前没有单词。')));
    root.appendChild(list);
    if (pages > 1) {
      root.appendChild(h('div.pager',
        h('button.btn.small', { disabled: view.page === 0, onclick: () => { view.page--; rerender(); window.scrollTo(0, 0); } }, '上一页'),
        h('span.muted', (view.page + 1) + ' / ' + pages),
        h('button.btn.small', { disabled: view.page >= pages - 1, onclick: () => { view.page++; rerender(); window.scrollTo(0, 0); } }, '下一页')));
    }
  }

  function renderSentences(root, rerender) {
    const items = store.state.sentences;
    if (!items.length) {
      root.appendChild(h('div.empty', h('p.muted', '阅读时点一个词，在右侧“所在句子”旁点星标，就能把值得反复看的长难句收藏到这里。')));
      return;
    }
    const list = h('div.slist');
    items.forEach((s) => {
      const src = RL.findText(s.src);
      const tags = h('div.s-tags');
      (s.tags || []).forEach((id) => { const lesson = RL.findLesson(id); if (lesson) tags.appendChild(h('button.chip.small', { onclick: () => RL.views.grammar.openLesson(id) }, lesson.title)); });
      const tr = RL.translate.widget(s.t);
      list.appendChild(h('div.sitem',
        h('p', { lang: 'en' }, s.t),
        tr && tr.out,
        tags,
        h('div.s-foot', tr && tr.btn, ui.speakBtn(s.t, '朗读句子'),
          src ? h('a.muted', { href: '#/read/' + s.src + '/' + (s.ch || 0) }, '《' + (src.titleZh || src.title) + '》') : null,
          h('button.icon-btn.sm', { title: '取消收藏', 'aria-label': '取消收藏', html: icon('trash', 15), onclick: () => { store.toggleSentence(s); rerender(); } }))));
    });
    root.appendChild(list);
  }

  RL.views = RL.views || {};
  RL.views.words = { mount };
})();
