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
  const KINDS = { exam: '考试仿真', science: '科普说明文', story: '短篇小说', book: '整本书', essay: '思想论著', mine: '我的导入' };
  // 不筛选时书架分成这几栏
  const SHELVES = [
    { kinds: ['mine'], name: '我的导入' },
    { kinds: ['exam'], name: '考试仿真阅读' },
    { kinds: ['science'], name: '科普说明文' },
    { kinds: ['story', 'book'], name: '小说与整本书' },
    { kinds: ['essay'], name: '思想论著' },
  ];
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

  // chapters: [{title, blocks}]
  function buildImported(title, chapters, author) {
    const first = (chapters[0].blocks.find((b) => !b.startsWith('## ')) || '');
    return computeStats({
      id: 'my-' + Date.now().toString(36), kind: 'mine', title, titleZh: '', author: author || '', year: '', license: '自行导入',
      url: '', intro: first.slice(0, 110) + (first.length > 110 ? '…' : ''), chapters,
    });
  }

  function openImport(done) {
    const imp = RL.importer;
    const title = h('input', { type: 'text', placeholder: '标题，例如：2023 年考研英语一 Text 1', maxlength: 120 });
    const area = h('textarea', { rows: 11, placeholder: '粘贴英文文章，段落之间空一行。真题可以连题目和答案一起贴。' });
    const counter = h('span.muted', '0 词');
    const summary = h('div.import-book', { hidden: true });
    const areaLabel = h('label', '正文', area);
    let book = null;                       // 选了文件之后：{author, chapters}
    const count = () => { counter.textContent = ui.fmtNum(lex.words(area.value).length) + ' 词'; };
    area.addEventListener('input', count);

    const showBook = (b, fileName) => {
      book = b;
      const words = b.chapters.reduce((n, c) => n + imp.countWords(c.blocks), 0);
      areaLabel.hidden = true;
      counter.textContent = ui.fmtNum(words) + ' 词';
      summary.hidden = false;
      summary.textContent = '';
      const nq = imp.quizCount(b.chapters);
      summary.appendChild(h('p', h('b', fileName), h('span.muted', ' · ' + (b.author ? b.author + ' · ' : '') + b.chapters.length + ' 章 · ' + ui.fmtNum(words) + ' 词' + (nq ? ' · 认出 ' + nq + ' 道题' : ''))));
      const ol = h('ol', { lang: 'en' });
      b.chapters.slice(0, 8).forEach((c) => ol.appendChild(h('li', c.title, h('span.muted', '  ' + ui.fmtNum(imp.countWords(c.blocks)) + ' 词' + (c.quiz ? ' · ' + c.quiz.length + ' 题' : '')))));
      summary.appendChild(ol);
      if (b.chapters.length > 8) summary.appendChild(h('p.muted.tiny', '…… 共 ' + b.chapters.length + ' 章'));
      summary.appendChild(h('button.linkish', { type: 'button', onclick: () => { book = null; summary.hidden = true; areaLabel.hidden = false; count(); } }, '改为粘贴文字'));
    };

    const file = h('input', { type: 'file', accept: '.txt,.docx,.epub,text/plain,application/epub+zip,application/vnd.openxmlformats-officedocument.wordprocessingml.document', style: { display: 'none' }, onchange: async () => {
      const f = file.files[0];
      file.value = '';
      if (!f) return;
      const name = f.name.replace(/\.[^.]+$/, '');
      if (/\.(doc|pdf|mobi|azw3?)$/i.test(f.name)) {
        ui.toast(/\.pdf$/i.test(f.name) ? 'PDF 读不了：请在 PDF 里选中文字复制，再粘贴到上面的输入框。' : /\.doc$/i.test(f.name) ? '老式的 .doc 读不了：请在 Word 里另存为 .docx 再选。' : '这种电子书格式读不了，只支持没有加密的 .epub。', 6000);
        return;
      }
      try {
        const buf = await f.arrayBuffer();
        if (/\.docx$/i.test(f.name)) {
          if (!title.value) title.value = name;
          showBook({ author: '', chapters: imp.chaptersFromParagraphs(name, await imp.readDocx(buf)) }, f.name);
        } else if (/\.epub$/i.test(f.name)) {
          const b = await imp.readEpub(buf);
          if (!title.value) title.value = b.title || name;
          showBook(b, f.name);
        } else {
          const text = imp.decodeText(buf);
          if (!title.value) title.value = name;
          if (text.length > 60000) showBook({ author: '', chapters: imp.chaptersFromText(name, text) }, f.name);   // 整本书不往输入框里塞
          else { book = null; summary.hidden = true; areaLabel.hidden = false; area.value = text; count(); }
        }
      } catch (err) {
        ui.toast((err && err.message) || '这个文件读不了', 5000);
      }
    } });

    const body = h('div.import-form',
      h('label', '标题', title),
      areaLabel, summary,
      h('div.import-foot', h('button.btn.small', { type: 'button', onclick: () => file.click() }, h('span', { html: icon('upload', 15) }), '选择 .txt / .docx / .epub 文件'), file, counter),
      h('details.import-help', h('summary', '连题目一起导入真题'),
        h('p', '文章、题目、答案原样贴进来就行，认出来的题目会放在文章后面，可以直接做。'),
        h('ul',
          h('li', '一次贴好几篇时，每篇前面要有单独一行的 ', h('code', 'Text 1'), ' 或 ', h('code', 'Passage One'), '。'),
          h('li', '题目以题号开头，如 ', h('code', '21. …'), '；四个选项写成 ', h('code', '[A]'), '、', h('code', 'A)'), ' 或 ', h('code', 'A.'), ' 都行。'),
          h('li', '答案写成 ', h('code', '21-25 CADBA'), '、', h('code', '21.C 22.A'), ' 或 ', h('code', '答案：C A D B A'), '，放在每篇后面或全文最后。没有答案的题目会留在文章后面当普通文字。'),
          h('li', '从 PDF 复制的文字常常没有空行，段落之间补一个空行最稳。'))));
    let close;
    const submit = h('button.btn.primary', { onclick: () => {
      const name = title.value.trim() || '未命名文章';
      const chapters = book ? book.chapters : imp.chaptersFromText(name, area.value);
      const words = chapters.reduce((n, c) => n + imp.countWords(c.blocks), 0);
      if (words < 30) { ui.toast('正文太短了，至少需要 30 个英文单词'); return; }
      const item = buildImported(name, chapters, book ? book.author : '');
      if (!store.addImport(item)) { ui.toast('浏览器的存储空间不够，放不下这些内容。可以先删掉以前导入的书，或只导入其中一部分。', 6000); return; }
      close();
      const nq = imp.quizCount(item.chapters);
      ui.toast('已导入，共 ' + (item.chapters.length > 1 ? item.chapters.length + ' 章、' : '') + ui.fmtNum(item.stats.words) + ' 词' + (nq ? '，认出 ' + nq + ' 道题' : ''), 3200);
      done(item);
    } }, '导入并开始阅读');
    close = ui.modal({ title: '导入文章或书', body, actions: [submit], wide: true });
  }

  function tierBar(st) {
    const total = st.cet4 + st.cet6 + st.ky + st.beyond || 1;
    const bar = h('div.tierbar', { title: '文中的词：四级 ' + st.cet4 + ' · 六级 ' + st.cet6 + ' · 考研 ' + st.ky + ' · 超纲 ' + st.beyond });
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
    const isExam = t.kind === 'exam';
    let practice = null;
    const withQuiz = t.chapters.filter((c) => c.quiz && c.quiz.length).length;
    if (withQuiz) {
      const done = t.chapters.map((c, i) => (c.quiz ? store.quizResult(t.id, i) : null)).filter(Boolean);
      if (done.length) {
        const right = done.reduce((n, r) => n + r.score, 0), all = done.reduce((n, r) => n + r.total, 0);
        practice = h('span.tc-practice', '已练 ' + done.length + '/' + withQuiz + ' 篇 · 正确率 ' + Math.round((right / all) * 100) + '%');
      } else if (!isExam) {
        practice = h('span.tc-practice', '带 ' + t.chapters.reduce((n, c) => n + (c.quiz ? c.quiz.length : 0), 0) + ' 道练习题');
      }
    }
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
        t.chapters.length > 1 ? h('span', t.chapters.length + (isExam ? ' 篇' : ' 章')) : null,
        isExam ? h('span', '每篇约 ' + Math.round(st.words / t.chapters.length / 10) * 10 + ' 词') : h('span', '约 ' + Math.max(1, Math.round(st.words / 150)) + ' 分钟'),
        practice),
      pct > 0 ? h('div.tc-prog', h('i', { style: { width: pct + '%' } }), h('span', pct >= 100 ? '已读完' : '已读 ' + pct + '%')) : null);
    return el;
  }

  function mount(root) {
    const draw = () => { root.textContent = ''; render(root, draw); };
    draw();
  }

  // ---- 每日一句 -----------------------------------------------------------
  let quoteShift = 0;
  function quoteCard() {
    const list = (window.RL_DATA && window.RL_DATA.quotes) || [];
    if (!list.length) return null;
    const day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / store.DAY);
    const box = h('section.quote');
    const draw = () => {
      const q = list[(((day + quoteShift) % list.length) + list.length) % list.length];
      const zhFirst = q.orig === 'zh';
      box.textContent = '';
      box.appendChild(h('p.q-main' + (zhFirst ? '.zh' : ''), zhFirst ? { lang: 'zh-CN' } : { lang: 'en' }, zhFirst ? q.zh : q.en));
      box.appendChild(h('p.q-sub', zhFirst ? { lang: 'en' } : { lang: 'zh-CN' }, zhFirst ? q.en : q.zh));
      box.appendChild(h('div.q-foot',
        h('span.q-by', q.by + (q.src ? ' · ' + q.src : '')),
        ui.speakBtn(q.en, '朗读英文'),
        h('button.icon-btn.sm', { type: 'button', title: '换一句', 'aria-label': '换一句', html: icon('shuffle', 15), onclick: () => { quoteShift += 1 + Math.floor(Math.random() * 7); draw(); } })));
    };
    draw();
    return box;
  }

  // ---- 今天 ---------------------------------------------------------------
  function ring(pct) { return h('span.ring.lg', { style: { '--p': Math.min(100, Math.round(pct)) } }); }
  function todayStrip() {
    const cfg = store.settings;
    const t = store.today();
    const due = store.dueCount();
    const min = Math.round(t.secs / 60);
    return h('section.today',
      h('a.td', { href: '#/progress' }, ring((min / cfg.goalMinutes) * 100), h('div', h('b', min, h('small', ' 分钟')), h('span', '今天学习'))),
      h('a.td', { href: '#/progress' }, ring((t.read / cfg.goalWords) * 100), h('div', h('b', ui.fmtNum(t.read), h('small', ' 词')), h('span', '今天阅读'))),
      h('a.td' + (due ? '.due' : ''), { href: '#/review' }, h('span.td-ico', { html: icon('cards', 18) }), h('div', h('b', due), h('span', due ? '待复习' : '复习已清空'))),
      h('a.td', { href: '#/progress' }, h('span.td-ico', { html: icon('flame', 18) }), h('div', h('b', store.streak(), h('small', ' 天')), h('span', '连续学习'))));
  }

  // ---- 筛选 ---------------------------------------------------------------
  const KIND_OPTIONS = [['all', '全部'], ['exam', '考试仿真'], ['science', '科普说明文'], ['story', '短篇小说'], ['book', '整本书'], ['essay', '思想论著'], ['mine', '我的导入']];
  function filterButton(onchange) {
    const label = h('span');
    const btn = h('button.btn.small', { type: 'button' }, h('span', { html: icon('filter', 15) }), label);
    const sync = () => {
      const n = (filter.level !== 'all') + (filter.kind !== 'all');
      label.textContent = n ? '筛选 · ' + n : '筛选';
      btn.classList.toggle('active', !!n);
    };
    sync();
    btn.addEventListener('click', () => {
      const hasMine = RL.allTexts().some((t) => t.kind === 'mine');
      const box = h('div.filter-pop');
      const draw = () => {
        box.textContent = '';
        const row = (title, key, options) => h('div.fp-row', h('span.fp-title', title), h('div.chips', options.map(([val, text]) => h('button.chip' + (filter[key] === val ? '.on' : ''), { type: 'button', onclick: () => { filter[key] = val; sync(); draw(); onchange(); } }, text))));
        box.appendChild(row('难度', 'level', [['all', '全部']].concat(LEVEL_ORDER.map((k) => [k, LEVELS[k]]))));
        box.appendChild(row('类型', 'kind', KIND_OPTIONS.filter(([k]) => k !== 'mine' || hasMine)));
        box.appendChild(h('div.fp-foot',
          h('span.fp-legend', h('i.dot.bg-cet4'), '四级', h('i.dot.bg-cet6'), '六级', h('i.dot.bg-ky'), '考研', h('i.dot.bg-x'), '超纲'),
          filter.level !== 'all' || filter.kind !== 'all' ? h('button.linkish', { type: 'button', onclick: () => { filter.level = 'all'; filter.kind = 'all'; sync(); draw(); onchange(); } }, '清除') : null));
      };
      draw();
      ui.popover(btn, box, { title: '筛选', align: 'right', cls: 'fp' });
    });
    return btn;
  }

  function render(root, rerender) {
    const texts = RL.allTexts();
    const shelves = h('div.shelves');
    const drawShelves = () => {
      shelves.textContent = '';
      const LV = { cet4: 0, cet6: 1, ky: 2, hard: 3 };
      // 成套的读物排前面，其余由易到难；仿真阅读按四级、六级、考研的顺序
      const order = (a, b) => (a.kind === 'exam' && b.kind === 'exam' ? LV[a.level] - LV[b.level] : 0) ||
        (b.chapters.length > 1 && b.kind === 'science' ? 1 : 0) - (a.chapters.length > 1 && a.kind === 'science' ? 1 : 0) || a.stats.score - b.stats.score;
      const shown = texts.filter((t) => (filter.level === 'all' || t.level === filter.level) && (filter.kind === 'all' || t.kind === filter.kind));
      const gridOf = (items) => { const g = h('div.grid'); items.sort(order).forEach((t) => g.appendChild(card(t, rerender))); return g; };
      if (!shown.length) { shelves.appendChild(h('div.empty', h('p.muted', '没有符合条件的读物。'))); return; }
      if (filter.kind === 'all') {
        SHELVES.forEach((shelf) => {
          const items = shown.filter((t) => shelf.kinds.includes(t.kind));
          if (items.length) shelves.appendChild(h('section.shelf', h('div.shelf-head', h('h2', shelf.name), h('span.muted', items.length)), gridOf(items)));
        });
      } else {
        shelves.appendChild(gridOf(shown));
      }
    };

    root.appendChild(ui.pageHead('书架',
      filterButton(drawShelves),
      h('button.btn.small', { type: 'button', onclick: () => openImport((item) => { location.hash = '#/read/' + item.id; }) }, h('span', { html: icon('plus', 15) }), '导入')));

    const quote = quoteCard();
    if (quote) root.appendChild(quote);

    // 继续阅读
    let last = null;
    texts.forEach((t) => { const p = store.progressOf(t.id); if (p && p.at && (!last || p.at > last.p.at)) last = { t, p }; });
    if (last) {
      const t = last.t;
      const ch = t.chapters[Math.min(last.p.ch, t.chapters.length - 1)];
      const pct = Math.min(100, Math.round((store.wordsReadIn(t.id) / Math.max(1, t.stats.words)) * 100));
      root.appendChild(h('a.continue', { href: '#/read/' + t.id + '/' + last.p.ch },
        h('div', h('span.muted', '继续阅读'), h('h3', { lang: 'en' }, t.title), h('p.muted', (t.chapters.length > 1 ? ch.title + ' · ' : '') + '第 ' + (last.p.page + 1) + ' 页 · 已读 ' + pct + '%')),
        h('span.btn.primary', '接着读', h('span', { html: icon('next', 16) }))));
    }

    root.appendChild(todayStrip());
    root.appendChild(shelves);
    drawShelves();
  }

  RL.views = RL.views || {};
  RL.views.library = { mount, computeStats };
})();
