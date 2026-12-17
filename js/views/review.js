/* 复习：按间隔重复安排到期的生词，用阅读时的原句作提示 */
(function () {
  'use strict';
  const RL = (window.RL = window.RL || {});
  const { h, icon } = RL.ui;
  const ui = RL.ui;
  const lex = RL.lex;
  const store = RL.store;

  let session = null;
  let keyHandler = null;

  function previewIvl(rec, grade) {
    const ivl = rec.ivl || 0, ease = rec.ease || 2.5, reps = rec.reps || 0;
    if (grade === 0) return 0;
    if (grade === 1) return reps === 0 ? 1 : Math.max(1, Math.round(ivl * 1.2));
    if (grade === 2) return reps === 0 ? 1 : reps === 1 ? 3 : Math.round(ivl * ease);
    return reps === 0 ? 4 : Math.max(ivl + 2, Math.round(ivl * Math.min(3, ease + 0.15) * 1.3));
  }

  function mount(root) {
    const start = (queue, ahead) => {
      session = { queue, total: queue.length, done: 0, again: 0, graduated: 0, ahead, root };
      next();
    };
    const due = store.dueWords();
    if (due.length) { start(due.slice(0, store.settings.dailyCap), false); bindKeys(); return; }
    renderIdle(root, start);
  }

  function bindKeys() {
    if (keyHandler) return;
    keyHandler = (e) => {
      if (!session || document.querySelector('.modal-wrap') || (e.target.closest && e.target.closest('input, textarea, select'))) return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); const b = session.root.querySelector('.rv-reveal'); if (b) b.click(); }
      else if (/^[1-4]$/.test(e.key)) { const b = session.root.querySelector('.rv-grade[data-g="' + (+e.key - 1) + '"]'); if (b) b.click(); }
      else if (e.key.toLowerCase() === 's' && session.current) ui.speak(session.current);
      else if (e.key.toLowerCase() === 't' && session.tr) session.tr.toggle();
    };
    document.addEventListener('keydown', keyHandler);
  }
  function unmount() {
    if (keyHandler) document.removeEventListener('keydown', keyHandler);
    keyHandler = null;
    session = null;
  }

  function renderIdle(root, start) {
    root.textContent = '';
    const counts = store.counts();
    root.appendChild(h('header.page-head', h('h1', '复习')));
    if (!counts.learning) {
      root.appendChild(h('div.empty', h('h3', '还没有要复习的词'), h('p.muted', '阅读时把不认识的词加入生词本，它们会按记忆曲线在这里出现：1 天后、3 天后、一周后……间隔越来越长。'), h('a.btn.primary', { href: '#/library' }, '去书架读一篇')));
      return;
    }
    const words = store.state.words;
    const upcoming = Object.keys(words).filter((l) => words[l].s === 'l').sort((a, b) => words[a].due - words[b].due);
    const today = store.today();
    root.appendChild(h('div.empty',
      h('h3', '今天的复习做完了'),
      h('p.muted', '今天复习了 ' + today.reviewed + ' 次。生词本里还有 ' + counts.learning + ' 个词在排队，最近的一个' + ui.fmtDue(words[upcoming[0]].due) + '。'),
      h('div.row-center',
        h('a.btn.primary', { href: '#/library' }, '继续阅读'),
        h('button.btn', { onclick: () => { start(upcoming.slice(0, 20), true); bindKeys(); } }, '提前复习 ' + Math.min(20, upcoming.length) + ' 个'))));
  }

  function next() {
    const root = session.root;
    root.textContent = '';
    if (!session.queue.length) { renderSummary(root); return; }
    const lemma = session.queue[0];
    const rec = store.word(lemma);
    const e = lex.entry(lemma);
    if (!rec || rec.s !== 'l' || !e) { session.queue.shift(); next(); return; }
    session.current = lemma;

    const left = session.queue.length;
    root.appendChild(h('header.rv-head',
      h('h1', '复习'),
      h('span.muted', '剩余 ' + left + ' 个' + (session.ahead ? ' · 提前复习' : '')),
      h('div.rv-bar', h('i', { style: { width: (session.done / Math.max(1, session.done + left)) * 100 + '%' } }))));

    const card = h('div.rv-card');
    card.appendChild(h('div.rv-word', h('span', { lang: 'en' }, lemma), ui.speakBtn(lemma, '朗读单词')));
    card.appendChild(h('div.rv-ph', ui.fmtPhon(e.ph), ' ', ui.tagPills(e)));
    const ctx = rec.ctx && rec.ctx[0];
    let ctxBox = null, ctxFoot = null;
    session.tr = null;
    if (ctx && ctx.t) {
      const src = RL.findText(ctx.src);
      ctxFoot = h('footer', ui.speakBtn(ctx.t, '朗读句子'), src ? '《' + (src.titleZh || src.title) + '》' : '');
      ctxBox = h('blockquote.rv-ctx', h('p', { lang: 'en', html: ui.markWord(ctx.t, lemma) }), ctxFoot);
      card.appendChild(ctxBox);
    } else {
      card.appendChild(h('p.muted.rv-noctx', '这个词是从词表直接加入的，没有阅读例句。'));
    }
    const back = h('div.rv-back');
    const reveal = h('button.btn.primary.rv-reveal', { onclick: () => {
      reveal.remove();
      // 翻开之后才给“译”按钮，免得还没回想就先看了译文
      const tr = ctxBox && RL.translate.widget(ctx.t);
      if (tr) { ctxFoot.insertBefore(tr.btn, ctxFoot.firstChild); ctxBox.appendChild(tr.out); session.tr = tr; }
      back.appendChild(ui.defList(e));
      const forms = [];
      'pdi3srt'.split('').forEach((k) => { if (e.ex[k] && e.ex[k] !== e.w) forms.push(lex.FORM_LABEL[k] + ' ' + e.ex[k]); });
      if (forms.length) back.appendChild(h('p.muted.tiny', forms.join(' · ')));
      (rec.ctx || []).slice(1).forEach((c) => back.appendChild(h('p.rv-more', { lang: 'en', html: ui.markWord(c.t, lemma) })));
      const grades = h('div.rv-grades');
      [['忘了', 'g0'], ['模糊', 'g1'], ['记得', 'g2'], ['很熟', 'g3']].forEach(([label, cls], g) => {
        grades.appendChild(h('button.rv-grade.' + cls, { dataset: { g }, onclick: () => grade(lemma, g) },
          h('b', label), h('span', ui.fmtIvl(previewIvl(rec, g)) + '后'), h('kbd', String(g + 1))));
      });
      back.appendChild(grades);
    } }, '想好了，看释义', h('kbd', '空格'));
    card.appendChild(back);
    card.appendChild(reveal);
    root.appendChild(card);
    root.appendChild(h('p.muted.tiny.center', '先看着原句回想词义，再翻开核对。按自己的真实感觉打分，间隔会自动调整。'));
  }

  function grade(lemma, g) {
    const res = store.review(lemma, g);
    session.queue.shift();
    if (g === 0) { session.again++; session.queue.push(lemma); }
    else { session.done++; if (res && res.graduated) session.graduated++; }
    next();
  }

  function renderSummary(root) {
    const s = session;
    session = null;
    root.appendChild(h('div.empty',
      h('h3', '这一轮复习完成'),
      h('p.muted', '复习了 ' + s.done + ' 个词' + (s.again ? '，其中 ' + s.again + ' 次没想起来、已重新安排' : '') + (s.graduated ? '，有 ' + s.graduated + ' 个词毕业进入“已掌握”' : '') + '。'),
      h('div.row-center', h('a.btn.primary', { href: '#/library' }, '继续阅读'), h('a.btn', { href: '#/words' }, '看生词本'))));
    RL.updateBadge();
  }

  RL.views = RL.views || {};
  RL.views.review = { mount, unmount };
})();
