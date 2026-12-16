/* 语法与基础知识：课程目录、课程正文、随堂测验 */
(function () {
  'use strict';
  const RL = (window.RL = window.RL || {});
  const { h, esc, icon } = RL.ui;
  const ui = RL.ui;
  const store = RL.store;

  const GROUPS = [
    ['英语基础', '从零开始：词性、句子成分、基本句型、构词法、音标'],
    ['词法', '名词、代词、介词、形容词与副词'],
    ['动词', '时态、语态、情态动词与虚拟语气'],
    ['非谓语动词', '不定式、动名词与分词'],
    ['从句与句法', '三大从句与倒装、强调、省略'],
    ['阅读实战', '把语法用在长难句和篇章理解上'],
  ];
  const lessons = () => (window.RL_DATA && window.RL_DATA.grammar) || [];
  RL.findLesson = (id) => lessons().find((l) => l.id === id) || null;

  // 课程正文里允许的写法：空行分段、“- ”列表、**加粗**
  function richText(text) {
    const frag = document.createDocumentFragment();
    const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    String(text || '').split(/\n{2,}/).forEach((block) => {
      const lines = block.split('\n');
      let ul = null;
      let para = [];
      const flush = () => { if (para.length) { frag.appendChild(h('p', { html: para.map(inline).join('<br>') })); para = []; } };
      lines.forEach((ln) => {
        if (/^\s*[-•]\s+/.test(ln)) {
          flush();
          if (!ul) { ul = h('ul'); frag.appendChild(ul); }
          ul.appendChild(h('li', { html: inline(ln.replace(/^\s*[-•]\s+/, '')) }));
        } else if (ln.trim()) {
          ul = null;
          para.push(ln);
        }
      });
      flush();
    });
    return frag;
  }

  function exampleEl(ex) {
    const plain = ex.en.replace(/\[\[|\]\]/g, '');
    const html = esc(ex.en).replace(/\[\[(.+?)\]\]/g, '<mark>$1</mark>');
    return h('div.ex',
      h('div.ex-en', h('p', { lang: 'en', html }), ui.speakBtn(plain, '朗读例句')),
      h('p.ex-zh', ex.zh),
      ex.note ? h('p.ex-note', ex.note) : null);
  }

  function tableEl(t) {
    const table = h('table');
    table.appendChild(h('thead', h('tr', t.head.map((c) => h('th', { html: esc(c).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>') })))));
    const tb = h('tbody');
    t.rows.forEach((r) => tb.appendChild(h('tr', r.map((c) => h('td', { html: esc(c).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>') })))));
    table.appendChild(tb);
    return h('div.table-wrap', table);
  }

  function quizEl(lesson) {
    const box = h('section.quiz', h('h2', '随堂测验'));
    const state = { answered: 0, right: 0 };
    const result = h('div.quiz-result');
    lesson.quiz.forEach((q, qi) => {
      const item = h('div.q', h('p.q-stem', h('b', (qi + 1) + '. '), q.q));
      const opts = h('div.q-opts');
      const explain = h('p.q-explain', { hidden: true }, q.explain);
      q.options.forEach((o, oi) => {
        const btn = h('button.q-opt', { onclick: () => {
          if (item.dataset.done) return;
          item.dataset.done = '1';
          state.answered++;
          const ok = oi === q.answer;
          if (ok) state.right++;
          btn.classList.add(ok ? 'right' : 'wrong');
          opts.children[q.answer].classList.add('right');
          explain.hidden = false;
          if (state.answered === lesson.quiz.length) {
            store.setLesson(lesson.id, { read: true, score: state.right, total: lesson.quiz.length });
            result.textContent = '';
            result.appendChild(h('b', '答对 ' + state.right + ' / ' + lesson.quiz.length));
            result.appendChild(h('span.muted', state.right === lesson.quiz.length ? ' 全对，这一课掌握得不错。' : state.right >= 3 ? ' 还可以，把错题对应的小节再看一遍。' : ' 建议把这一课从头再读一遍。'));
            result.appendChild(h('button.btn.small', { onclick: () => box.replaceWith(quizEl(lesson)) }, '重做'));
          }
        } }, h('i', 'ABCD'[oi]), h('span', o));
        opts.appendChild(btn);
      });
      item.appendChild(opts);
      item.appendChild(explain);
      box.appendChild(item);
    });
    box.appendChild(result);
    return box;
  }

  function lessonBody(lesson, opts) {
    opts = opts || {};
    const el = h('article.lesson');
    el.appendChild(h('header.lesson-head',
      h('div.lesson-kicker', h('span', lesson.group), h('span.lvl.lvl-' + lesson.level, lesson.level)),
      h('h1', lesson.title),
      h('p.lesson-sum', lesson.summary)));
    if (lesson.sections.length > 3) {
      const toc = h('nav.toc');
      lesson.sections.forEach((s, i) => toc.appendChild(h('button', { onclick: () => { const t = el.querySelector('[data-sec="' + i + '"]'); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, s.heading)));
      el.appendChild(toc);
    }
    lesson.sections.forEach((s, i) => {
      const sec = h('section.sec', { dataset: { sec: i } }, h('h2', s.heading));
      sec.appendChild(richText(s.body));
      if (s.table) sec.appendChild(tableEl(s.table));
      (s.examples || []).forEach((ex) => sec.appendChild(exampleEl(ex)));
      el.appendChild(sec);
    });
    if (lesson.examTips && lesson.examTips.length) {
      el.appendChild(h('section.tips', h('h2', '考点提示'), h('ul', lesson.examTips.map((t) => h('li', t)))));
    }
    const saved = store.state.sentences.filter((s) => (s.tags || []).includes(lesson.id));
    if (saved.length) {
      const sec = h('section.saved', h('h2', '你在阅读中收藏的例句'));
      saved.slice(0, 8).forEach((s) => {
        const src = RL.findText(s.src);
        sec.appendChild(h('div.ex', h('div.ex-en', h('p', { lang: 'en' }, s.t), ui.speakBtn(s.t, '朗读句子')), src ? h('p.ex-note', '出自《' + (src.titleZh || src.title) + '》') : null));
      });
      el.appendChild(sec);
    }
    if (lesson.quiz && lesson.quiz.length) el.appendChild(quizEl(lesson));
    if (!opts.inModal) {
      const all = lessons();
      const idx = all.indexOf(lesson);
      const nav = h('div.lesson-nav');
      if (idx > 0) nav.appendChild(h('a.btn', { href: '#/grammar/' + all[idx - 1].id }, h('span', { html: icon('back', 16) }), all[idx - 1].title));
      else nav.appendChild(h('span'));
      if (idx < all.length - 1) nav.appendChild(h('a.btn.primary', { href: '#/grammar/' + all[idx + 1].id }, '下一课：' + all[idx + 1].title, h('span', { html: icon('next', 16) })));
      el.appendChild(nav);
    }
    return el;
  }

  // 阅读时从语法点直接打开课程，不离开正文
  function openLesson(id) {
    const lesson = RL.findLesson(id);
    if (!lesson) { ui.toast('这一课还没有加载'); return; }
    store.setLesson(id, { read: true });
    ui.modal({ title: '语法 · ' + lesson.title, body: lessonBody(lesson, { inModal: true }), wide: true, noFocus: true });
  }

  function mount(root, params) {
    const all = lessons();
    if (params[0]) {
      const lesson = RL.findLesson(params[0]);
      if (!lesson) { root.appendChild(h('div.empty', h('h2', '没有这一课'), h('a.btn', { href: '#/grammar' }, '返回课程目录'))); return; }
      store.setLesson(lesson.id, { read: true });
      root.appendChild(h('a.backlink', { href: '#/grammar' }, h('span', { html: icon('back', 16) }), '课程目录'));
      root.appendChild(lessonBody(lesson));
      window.scrollTo(0, 0);
      return;
    }
    const done = all.filter((l) => store.lessonState(l.id).read).length;
    root.appendChild(h('header.page-head',
      h('div', h('h1', '语法与基础'), h('p.muted', '共 ' + all.length + ' 课，已学 ' + done + ' 课。阅读时点句子里的语法点，也会直接跳到对应的课。'))));
    if (!all.length) {
      root.appendChild(h('div.empty', h('p.muted', '课程数据没有加载（缺少 data/grammar.js）。')));
      return;
    }
    GROUPS.forEach(([name, desc]) => {
      const items = all.filter((l) => l.group === name);
      if (!items.length) return;
      const sec = h('section.lgroup', h('div.lgroup-head', h('h2', name), h('span.muted', desc)));
      const grid = h('div.lgrid');
      items.forEach((l) => {
        const st = store.lessonState(l.id);
        grid.appendChild(h('a.lcard' + (st.read ? '.read' : ''), { href: '#/grammar/' + l.id },
          h('div.lcard-top', h('span.lvl.lvl-' + l.level, l.level),
            st.total ? h('span.score', '测验 ' + st.score + '/' + st.total) : st.read ? h('span.score', '已读') : null),
          h('h3', l.title),
          h('p', l.summary)));
      });
      sec.appendChild(grid);
      root.appendChild(sec);
    });
  }

  RL.views = RL.views || {};
  RL.views.grammar = { mount, openLesson };
})();
