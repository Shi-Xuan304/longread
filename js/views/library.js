/* 书架：今日概况、继续阅读、内置读物与导入的文章 */
(function () {
  'use strict';
  const RL = (window.RL = window.RL || {});
  const { h, icon } = RL.ui;
  const ui = RL.ui;
  const lex = RL.lex;
  const store = RL.store;

  const LEVELS = { cet4: '四级起步', cet6: '六级', ky: '考研', hard: '挑战' };
  const LEVEL_ORDER = ['cet4', 'cet6', 'ky', 'hard'];
  const KINDS = { science: '科普说明文', story: '短篇小说', book: '整本书', essay: '思想论著', mine: '我的导入' };
  const filter = { level: 'all', kind: 'all' };

  RL.allTexts = () => store.importedTexts().concat((window.RL_DATA && window.RL_DATA.texts) || []);
  RL.findText = (id) => RL.allTexts().find((t) => t.id === id) || null;

  // 与 tools/build_texts.py 里的 add_stats 保持同一套算法
  function computeStats(item) {
    const uniq = { cet4: new Set(), cet6: new Set(), ky: new Set(), x: new Set() };
    let tokens = 0, sents = 0, hard = 0;
    item.chapters.forEach((ch) => {
      let n = 0;
      ch.blocks.forEach((b) => {
        if (b.startsWith('## ')) return;
        sents += Math.max(1, lex.splitSentences(b).length);
        lex.scan(b, (raw) => {
          n++;
          const r = lex.lookup(raw);
          if (!r) return;
          const e = r.entry;
          if (e.level <= 2 && !(e.bits & lex.EXAM_BITS)) return;
          if (e.bits & 1) return;
          uniq[e.tier].add(r.lemma);
          if (e.tier !== 'cet4' && !/^[A-Z]/.test(raw)) hard++;
        }, () => {});
      });
      ch.words = n;
      tokens += n;
    });
    const asl = tokens / Math.max(1, sents);
    const hardPct = (hard / Math.max(1, tokens)) * 100;
    const score = hardPct * 2.2 + asl * 0.55;
    item.stats = { words: tokens, cet4: uniq.cet4.size, cet6: uniq.cet6.size, ky: uniq.ky.size, beyond: uniq.x.size, asl: +asl.toFixed(1), hard: +hardPct.toFixed(1), score: +score.toFixed(1) };
    item.level = score < 20 ? 'cet4' : score < 28 ? 'cet6' : score < 36 ? 'ky' : 'hard';
    return item;
  }

  function buildImported(title, raw) {
    const text = raw.replace(/\r\n?/g, '\n').replace(/ /g, ' ');
    let paras = text.split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (paras.length < 3 && /\n/.test(text)) paras = text.split('\n').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const total = paras.reduce((a, p) => a + lex.words(p).length, 0);
    const chapters = [];
    if (total > 6000) {
      let cur = [], n = 0;
      paras.forEach((p) => {
        cur.push(p);
        n += lex.words(p).length;
        if (n >= 3000) { chapters.push({ title: '第 ' + (chapters.length + 1) + ' 部分', blocks: cur }); cur = []; n = 0; }
      });
      if (cur.length) chapters.push({ title: '第 ' + (chapters.length + 1) + ' 部分', blocks: cur });
    } else {
      chapters.push({ title: title, blocks: paras });
    }
    return computeStats({
      id: 'my-' + Date.now().toString(36), kind: 'mine', title, titleZh: '', author: '', year: '', license: '自行导入',
      url: '', intro: paras[0] ? paras[0].slice(0, 110) + (paras[0].length > 110 ? '…' : '') : '', chapters,
    });
  }

  function openImport(done) {
    const title = h('input', { type: 'text', placeholder: '标题，例如：2023 年考研英语一 Text 1', maxlength: 80 });
    const area = h('textarea', { rows: 12, placeholder: '把英文文章粘贴到这里。段落之间空一行。\n\n真题阅读、外刊文章、电子书章节都可以——导入后同样会按四六级 / 考研词表高亮。' });
    const file = h('input', { type: 'file', accept: '.txt,text/plain', style: { display: 'none' }, onchange: () => {
      const f = file.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => { area.value = reader.result; if (!title.value) title.value = f.name.replace(/\.[^.]+$/, ''); count(); };
      reader.readAsText(f);
    } });
    const counter = h('span.muted', '0 词');
    const count = () => { counter.textContent = ui.fmtNum(lex.words(area.value).length) + ' 词'; };
    area.addEventListener('input', count);
    const body = h('div.import-form',
      h('label', '标题', title),
      h('label', '正文', area),
      h('div.import-foot', h('button.btn.small', { onclick: () => file.click() }, h('span', { html: icon('upload', 15) }), '选择 .txt 文件'), file, counter),
      h('p.muted.tiny', '文章只保存在这台设备的浏览器里，不会上传到任何地方。'));
    let close;
    const submit = h('button.btn.primary', { onclick: () => {
      const raw = area.value.trim();
      if (lex.words(raw).length < 30) { ui.toast('正文太短了，至少需要 30 个英文单词'); return; }
      const item = buildImported(title.value.trim() || '未命名文章', raw);
      if (!store.addImport(item)) return;
      close();
      ui.toast('已导入，共 ' + ui.fmtNum(item.stats.words) + ' 词');
      done(item);
    } }, '导入并开始阅读');
    close = ui.modal({ title: '导入文章', body, actions: [submit], wide: true });
  }

  function tierBar(st) {
    const total = st.cet4 + st.cet6 + st.ky + st.beyond || 1;
    const bar = h('div.tierbar', { title: '文中出现的不重复词汇：四级 ' + st.cet4 + ' · 六级新增 ' + st.cet6 + ' · 考研新增 ' + st.ky + ' · 超纲 ' + st.beyond });
    [['cet4', st.cet4], ['cet6', st.cet6], ['ky', st.ky], ['x', st.beyond]].forEach(([k, v]) => {
      if (v) bar.appendChild(h('i.bg-' + k, { style: { width: (v / total) * 100 + '%' } }));
    });
    return bar;
  }

  function card(t, rerender) {
    const st = t.stats;
    const read = store.wordsReadIn(t.id);
    const pct = Math.min(100, Math.round((read / Math.max(1, st.words)) * 100));
    const prog = store.progressOf(t.id);
    const el = h('a.tcard.lv-' + t.level, { href: '#/read/' + t.id + (prog ? '/' + prog.ch : '') },
      h('div.tc-top', h('span.lv', LEVELS[t.level]), h('span.kind', KINDS[t.kind] || ''),
        t.kind === 'mine' ? h('button.icon-btn.sm.tc-del', { title: '删除这篇导入的文章', 'aria-label': '删除', html: icon('trash', 15), onclick: (e) => {
          e.preventDefault(); e.stopPropagation();
          const close = ui.modal({ title: '删除文章', body: h('p', '确定删除《' + t.title + '》吗？阅读进度会一起删除，已加入生词本的单词不受影响。'),
            actions: [h('button.btn', { onclick: () => close() }, '取消'), h('button.btn.danger', { onclick: () => { store.removeImport(t.id); close(); rerender(); } }, '删除')] });
        } }) : null),
      h('h3', { lang: 'en' }, t.title),
      t.titleZh ? h('div.tc-zh', t.titleZh + (t.author ? ' · ' + t.author : '')) : (t.author ? h('div.tc-zh', t.author) : null),
      h('p.tc-intro', t.intro),
      tierBar(st),
      h('div.tc-meta',
        h('span', ui.fmtNum(st.words) + ' 词'),
        t.chapters.length > 1 ? h('span', t.chapters.length + ' 章') : null,
        h('span', '约 ' + Math.max(1, Math.round(st.words / 150)) + ' 分钟'),
        h('span', '句均 ' + Math.round(st.asl) + ' 词')),
      pct > 0 ? h('div.tc-prog', h('i', { style: { width: pct + '%' } }), h('span', pct >= 100 ? '已读完' : '已读 ' + pct + '%')) : null);
    return el;
  }

  function mount(root) {
    const draw = () => { root.textContent = ''; render(root, draw); };
    draw();
  }

  function render(root, rerender) {
    const texts = RL.allTexts();
    const today = store.today();
    const due = store.dueCount();
    const counts = store.counts();

    const stat = (num, label, extra) => h('div.stat', h('b', num), h('span', label), extra || null);
    root.appendChild(h('section.dash',
      h('div.dash-title', h('h1', '书架'), h('p.muted', '在长文章里遇见单词，比背词表记得牢。')),
      h('div.stats',
        stat(ui.fmtNum(today.read), '今日阅读词数'),
        stat(today.added, '今日新增生词'),
        stat(due, '待复习', due ? h('a.btn.small.primary', { href: '#/review' }, '开始复习') : null),
        stat(counts.learning, '生词本'),
        stat(store.streak(), '连续学习天数'))));

    // 继续阅读
    let last = null;
    texts.forEach((t) => { const p = store.progressOf(t.id); if (p && p.at && (!last || p.at > last.p.at)) last = { t, p }; });
    if (last) {
      const t = last.t;
      const ch = t.chapters[Math.min(last.p.ch, t.chapters.length - 1)];
      const pct = Math.min(100, Math.round((store.wordsReadIn(t.id) / Math.max(1, t.stats.words)) * 100));
      root.appendChild(h('a.continue', { href: '#/read/' + t.id + '/' + last.p.ch },
        h('div', h('span.muted', '继续阅读'), h('h3', { lang: 'en' }, t.title), h('p.muted', (t.chapters.length > 1 ? ch.title + ' · ' : '') + '第 ' + (last.p.page + 1) + ' 页 · 全书已读 ' + pct + '%')),
        h('span.btn.primary', '接着读', h('span', { html: icon('next', 16) }))));
    }

    // 筛选
    const chipRow = (key, options) => {
      const row = h('div.chips');
      options.forEach(([val, label]) => row.appendChild(h('button.chip' + (filter[key] === val ? '.on' : ''), { onclick: () => { filter[key] = val; rerender(); } }, label)));
      return row;
    };
    const hasMine = texts.some((t) => t.kind === 'mine');
    root.appendChild(h('section.filters',
      h('div.filter-line', h('span.muted', '难度'), chipRow('level', [['all', '全部']].concat(LEVEL_ORDER.map((k) => [k, LEVELS[k]])))),
      h('div.filter-line', h('span.muted', '类型'), chipRow('kind', [['all', '全部'], ['science', '科普说明文'], ['story', '短篇小说'], ['book', '整本书'], ['essay', '思想论著']].concat(hasMine ? [['mine', '我的导入']] : [])),
        h('button.btn.small.import-btn', { onclick: () => openImport((item) => { location.hash = '#/read/' + item.id; }) }, h('span', { html: icon('plus', 15) }), '导入文章'))));

    const shown = texts.filter((t) => (filter.level === 'all' || t.level === filter.level) && (filter.kind === 'all' || t.kind === filter.kind))
      .sort((a, b) => (a.kind === 'mine' ? -1 : 0) - (b.kind === 'mine' ? -1 : 0) || a.stats.score - b.stats.score);
    const grid = h('section.grid');
    shown.forEach((t) => grid.appendChild(card(t, rerender)));
    if (!shown.length) grid.appendChild(h('div.empty', h('p.muted', '这个筛选条件下没有读物。')));
    root.appendChild(grid);
    root.appendChild(h('p.muted.tiny.legend-line',
      '色条表示文中不重复词汇的构成：', h('i.dot.bg-cet4'), '四级 ', h('i.dot.bg-cet6'), '六级新增 ', h('i.dot.bg-ky'), '考研新增 ', h('i.dot.bg-x'), '超纲。',
      '难度按超纲词比例和平均句长估算。'));
  }

  RL.views = RL.views || {};
  RL.views.library = { mount, computeStats };
})();
