/* 阅读器：分页显示正文，按词表高亮，点词查看释义与所在句子的语法点 */
(function () {
  'use strict';
  const RL = (window.RL = window.RL || {});
  const { h, esc, icon } = RL.ui;
  const lex = RL.lex;
  const store = RL.store;
  const ui = RL.ui;

  let S = null;          // 当前阅读状态
  let keyHandler = null;

  // 一个词在正文里该用什么样式
  function classOf(lemma, e, isName) {
    if (!e) return 'w';
    const st = store.status(lemma, e.level);
    if (st === 'learning') return 'w lrn t-' + e.tier;
    if (st !== 'new' || isName) return 'w';
    const cfg = store.settings;
    if (lex.inTargets(e, cfg.targets)) return 'w hl t-' + e.tier;
    if (cfg.showBeyond && e.level === 6) return 'w hl t-x';
    return 'w';
  }

  function renderSentence(s) {
    let out = '';
    let first = true;
    lex.scan(s, (raw) => {
      const r = lex.lookup(raw);
      const isName = !first && /^[A-Z][a-z]/.test(raw);
      out += '<span class="' + (r ? classOf(r.lemma, r.entry, isName) : 'w') + '"' + (r ? ' data-l="' + esc(r.lemma) + '"' : '') + (isName ? ' data-n="1"' : '') + '>' + esc(raw) + '</span>';
      first = false;
    }, (gap) => { out += esc(gap); });
    return out;
  }

  function paginate(blocks, target) {
    const pages = [];
    let cur = [], n = 0;
    const count = (b) => (b.startsWith('## ') ? 0 : lex.words(b).length);
    blocks.forEach((b) => {
      const wc = count(b);
      if (n > 0 && n + wc > target * 1.3) { pages.push(cur); cur = []; n = 0; }
      cur.push(b);
      n += wc;
      if (n >= target) { pages.push(cur); cur = []; n = 0; }
    });
    if (cur.length) pages.push(cur);
    for (let i = 0; i < pages.length - 1; i++) {          // 小标题不留在页尾
      const p = pages[i];
      while (p.length > 1 && p[p.length - 1].startsWith('## ')) pages[i + 1].unshift(p.pop());
    }
    if (pages.length > 1) {                                // 最后一页太短就并到前一页
      const last = pages[pages.length - 1];
      if (last.reduce((a, b) => a + count(b), 0) < target * 0.2) pages[pages.length - 2].push(...pages.pop());
    }
    return pages.length ? pages : [[]];
  }

  function mount(root, params) {
    const text = RL.findText(params[0]);
    if (!text) {
      root.appendChild(h('div.empty', h('h2', '找不到这篇文章'), h('a.btn', { href: '#/library' }, '回到书架')));
      return;
    }
    const prog = store.progressOf(text.id);
    let ch = params[1] != null ? +params[1] : prog ? prog.ch : 0;
    if (!(ch >= 0 && ch < text.chapters.length)) ch = 0;
    S = { text, ch, page: prog && prog.ch === ch ? prog.page || 0 : 0, root, sentences: [], active: null, card: null };
    S.pages = paginate(text.chapters[ch].blocks, store.settings.pageWords);
    if (S.page >= S.pages.length) S.page = S.pages.length - 1;

    const tocBtn = h('button.rd-chapter', { type: 'button', title: '目录（共 ' + text.chapters.length + ' 章）', 'aria-haspopup': 'dialog', onclick: openToc },
      h('span', text.chapters[ch].title), h('i', { html: icon('down', 14) }));
    S.pageLabel = h('span.rd-page');
    S.bar = h('i');
    const settingsBtn = h('button.icon-btn', { 'aria-label': '阅读设置', title: '阅读设置', html: icon('gear'), onclick: (e) => { e.stopPropagation(); toggleSettings(settingsBtn); } });
    const header = h('header.rd-bar',
      h('a.icon-btn', { href: '#/library', 'aria-label': '返回书架', title: '返回书架', html: icon('back') }),
      h('div.rd-title', h('b', text.titleZh || text.title), text.chapters.length > 1 ? tocBtn : h('span.muted', text.author || '')),
      h('div.rd-tools', S.pageLabel, settingsBtn),
      h('div.rd-progress', S.bar));
    S.article = h('article.rd-text', { lang: 'en', onclick: onTextClick });
    S.panel = h('aside.rd-panel');
    root.appendChild(h('div.reader', header, h('div.rd-body', S.article, S.panel)));
    renderPage();

    keyHandler = (e) => {
      if ((e.target.closest && e.target.closest('input, textarea, select')) || document.querySelector('.modal-wrap') || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); nextPage(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); prevPage(); }
      else if (e.key === 'Escape') closePanel();
      else if (S.tr && /^t$/i.test(e.key)) S.tr.toggle();
      else if (S.card && /^[aks]$/i.test(e.key)) {
        const k = e.key.toLowerCase();
        if (k === 's') ui.speak(S.card.lemma);
        else {
          const btn = S.panel.querySelector('[data-act="' + (k === 'a' ? 'add' : 'known') + '"]');
          if (btn) btn.click();
        }
      }
    };
    document.addEventListener('keydown', keyHandler);
    S.offStore = (type, key) => { if (type === 'settings' && ['targets', 'baseline', 'showBeyond'].includes(key)) refreshAll(); };
    store.on(S.offStore);
  }

  function unmount() {
    if (keyHandler) document.removeEventListener('keydown', keyHandler);
    keyHandler = null;
    if (S) S.dead = true;
    S = null;
    const pop = document.querySelector('.rd-settings');
    if (pop) pop.remove();
  }

  // ---- 正文 ---------------------------------------------------------------
  function renderPage() {
    const blocks = S.pages[S.page];
    const chapter = S.text.chapters[S.ch];
    S.sentences = [];
    let html = '';
    if (S.page === 0) {
      html += '<h1>' + esc(chapter.title) + '</h1>';
      const sub = [chapter.topic, chapter.titleZh].filter(Boolean).join(' · ');
      if (sub) html += '<p class="rd-sub">' + esc(sub) + '</p>';
    }
    let words = 0;
    blocks.forEach((b) => {
      if (b.startsWith('## ')) { html += '<h3>' + esc(b.slice(3)) + '</h3>'; return; }
      html += '<p>';
      lex.splitSentences(b).forEach((s) => {
        html += '<span class="s" data-s="' + S.sentences.length + '">' + renderSentence(s) + '</span>';
        S.sentences.push(s.trim());
      });
      html += '</p>';
      words += lex.words(b).length;
    });
    S.pageWords = words;
    S.article.innerHTML = html;
    const extra = chapterExtras(chapter);
    if (extra) S.article.appendChild(extra);
    S.pageEnd = h('section.page-end');
    S.article.appendChild(S.pageEnd);
    renderPageEnd();
    S.pageLabel.textContent = (S.page + 1) + ' / ' + S.pages.length + ' 页';
    const total = S.text.stats ? S.text.stats.words : 0;
    let before = 0;
    for (let i = 0; i < S.ch; i++) before += S.text.chapters[i].words || 0;
    const inChapter = (chapter.words || words) * ((S.page + 1) / S.pages.length);
    S.bar.style.width = (total ? Math.min(100, ((before + inChapter) / total) * 100) : ((S.page + 1) / S.pages.length) * 100) + '%';
    store.setPosition(S.text.id, S.ch, S.page);
    closePanel(true);
    window.scrollTo(0, 0);
  }

  // 仿真阅读在一章的最后一页附上读后练习和全文参考译文
  function chapterExtras(chapter) {
    const hasQuiz = chapter.quiz && chapter.quiz.length, hasTr = chapter.tr && chapter.tr.length;
    if (S.page !== S.pages.length - 1 || !(hasQuiz || hasTr)) return null;
    const box = h('section.rd-extra');
    if (hasQuiz) {
      const id = S.text.id, ch = S.ch;
      const last = store.quizResult(id, ch);
      box.appendChild(ui.quiz(chapter.quiz, {
        title: '读后练习', lang: 'en',
        hint: (last ? '上次答对 ' + last.score + ' / ' + last.total + '。' : '') + '读完再做，像考试一样先自己选；选了之后会显示' + (chapter.quiz.some((q) => q.explain) ? '答案和解析。' : '正确答案。'),
        comment: (right, total) => (right === total ? ' 全对。' : right >= total - 1 ? ' 不错，把错的那题的定位句再找一遍。' : ' 回到原文，把每道题的定位句找出来再做一遍。'),
        ondone: (right, total) => store.setQuizResult(id, ch, right, total),
      }));
    }
    if (hasTr) {
      const det = h('details.fulltr', h('summary', '全文参考译文'));
      chapter.blocks.forEach((b) => {
        if (b.startsWith('## ')) return;
        const zh = lex.splitSentences(b).map((x) => RL.translate.bundled(x) || '').join('');
        if (zh) det.appendChild(h('p', { lang: 'zh-CN' }, zh));
      });
      det.appendChild(h('p.muted.tiny', '读的时候点任意一个词，再点“译”，可以只看那一句的译文。'));
      box.appendChild(det);
    }
    return box;
  }

  // 目录：每章的标题、读了多少、练习成绩
  function openToc() {
    const t = S.text;
    const list = h('div.toc-list');
    t.chapters.forEach((c, i) => {
      const pct = Math.min(100, Math.round((store.wordsReadInChapter(t.id, i) / Math.max(1, c.words || 1)) * 100));
      const qr = c.quiz ? store.quizResult(t.id, i) : null;
      const sub = [c.topic, c.titleZh].filter(Boolean).join(' · ');
      list.appendChild(h('a.toc-row' + (i === S.ch ? '.on' : ''), { href: '#/read/' + t.id + '/' + i, onclick: ui.closeModals },
        h('div.toc-main', h('b', { lang: 'en' }, c.title), sub ? h('span.muted', sub) : null),
        h('div.toc-side', qr ? h('span.score', '练习 ' + qr.score + '/' + qr.total) : null,
          h('span.muted', pct >= 100 ? '已读' : pct > 0 ? '已读 ' + pct + '%' : ui.fmtNum(c.words || 0) + ' 词'))));
    });
    ui.modal({ title: '目录 · ' + (t.titleZh || t.title), body: list, noFocus: true });
    const on = list.querySelector('.on');
    if (on) on.scrollIntoView({ block: 'center' });
  }

  function pageLemmas() {
    const map = new Map();
    S.article.querySelectorAll('.w.hl, .w.lrn').forEach((el) => {
      const l = el.dataset.l;
      if (!map.has(l)) map.set(l, el);
    });
    return map;
  }

  function renderPageEnd() {
    const box = S.pageEnd;
    box.textContent = '';
    const map = pageLemmas();
    const fresh = [], learning = [];
    map.forEach((el, l) => (el.classList.contains('lrn') ? learning : fresh).push(l));
    const isLastPage = S.page === S.pages.length - 1;
    const isLastChapter = S.ch === S.text.chapters.length - 1;

    box.appendChild(h('div.pe-head', h('b', '本页词汇'),
      h('span.muted', '本页 ' + S.pageWords + ' 词 · 待处理 ' + fresh.length + ' 个 · 生词本 ' + learning.length + ' 个')));
    if (fresh.length + learning.length) {
      const list = h('div.pe-words');
      fresh.concat(learning).forEach((l) => {
        const e = lex.entry(l);
        const isL = learning.includes(l);
        const row = h('div.pe-w' + (isL ? '.is-l' : ''), { dataset: { l } },
          h('button.pe-word.t-' + e.tier, { onclick: () => { const el = S.article.querySelector('.w[data-l="' + CSS.escape(l) + '"]'); if (el) showWord(el, true); } }, l),
          h('span.pe-def', lex.shortDef(e, 30)));
        if (isL) row.appendChild(h('span.pe-state', '学习中'));
        else {
          row.appendChild(h('button.icon-btn.sm', { title: '加入生词本', 'aria-label': '加入生词本', html: icon('plus', 15), onclick: () => { const el = S.article.querySelector('.w[data-l="' + CSS.escape(l) + '"]'); store.learn(l, contextOf(el)); refreshWord(l); } }));
          row.appendChild(h('button.icon-btn.sm', { title: '我认识', 'aria-label': '我认识', html: icon('check', 15), onclick: () => { store.markKnown(l); refreshWord(l); } }));
        }
        list.appendChild(row);
      });
      box.appendChild(list);
    } else {
      box.appendChild(h('p.muted', '这一页没有需要处理的目标词。'));
    }
    const actions = h('div.pe-actions');
    if (S.page > 0 || S.ch > 0) actions.appendChild(h('button.btn', { onclick: prevPage }, '上一页'));
    if (fresh.length) {
      actions.appendChild(h('button.btn', { title: '把本页还没处理的高亮词全部记为已掌握', onclick: () => { fresh.forEach((l) => store.markKnown(l, true)); store.flushWords(); refreshAll(); ui.toast('已把 ' + fresh.length + ' 个词记为已掌握'); } }, '其余 ' + fresh.length + ' 个我都认识'));
    }
    actions.appendChild(h('button.btn.primary', { onclick: nextPage },
      isLastPage ? (isLastChapter ? '读完了' : S.text.kind === 'exam' ? '读完这篇，下一篇' : '读完本章，下一章') : '读完这页，继续', h('span', { html: icon('next', 16) })));
    box.appendChild(actions);
  }

  function contextOf(el) {
    const sEl = el && el.closest('.s');
    return { t: sEl ? S.sentences[+sEl.dataset.s] : '', src: S.text.id, ch: S.ch };
  }

  function refreshWord(lemma) {
    if (!S) return;
    S.article.querySelectorAll('.w[data-l="' + CSS.escape(lemma) + '"]').forEach((el) => {
      const keep = el.classList.contains('active');
      el.className = classOf(lemma, lex.entry(lemma), el.dataset.n === '1') + (keep ? ' active' : '');
    });
    renderPageEnd();
    if (S.card && S.card.refresh) S.card.refresh();
  }
  function refreshAll() {
    if (!S) return;
    S.article.querySelectorAll('.w[data-l]').forEach((el) => {
      const keep = el.classList.contains('active');
      el.className = classOf(el.dataset.l, lex.entry(el.dataset.l), el.dataset.n === '1') + (keep ? ' active' : '');
    });
    renderPageEnd();
  }

  function nextPage() {
    const fresh = store.settings.autoKnown ? [...pageLemmas()].filter(([, el]) => el.classList.contains('hl')).map(([l]) => l) : [];
    fresh.forEach((l) => store.markKnown(l, true));
    if (fresh.length) store.flushWords();
    store.finishPage(S.text.id, S.ch, S.page, S.pageWords);
    if (S.page < S.pages.length - 1) { S.page++; renderPage(); return; }
    if (S.ch < S.text.chapters.length - 1) {
      store.setPosition(S.text.id, S.ch + 1, 0);
      location.hash = '#/read/' + S.text.id + '/' + (S.ch + 1);
      return;
    }
    const t = store.today();
    const body = h('div.done-box',
      h('p', '《' + (S.text.titleZh || S.text.title) + '》共 ' + ui.fmtNum(S.text.stats.words) + ' 词，你读完了。'),
      h('p.muted', '今天累计阅读 ' + ui.fmtNum(t.read) + ' 词，新增生词 ' + t.added + ' 个。生词会按记忆曲线出现在“复习”里。'));
    ui.modal({ title: '读完了', body, actions: [h('a.btn', { href: '#/review', onclick: ui.closeModals }, '去复习'), h('a.btn.primary', { href: '#/library', onclick: ui.closeModals }, '回书架')] });
  }
  function prevPage() {
    if (S.page > 0) { S.page--; renderPage(); return; }
    if (S.ch > 0) {
      const prevCh = S.ch - 1;
      const n = paginate(S.text.chapters[prevCh].blocks, store.settings.pageWords).length;
      store.setPosition(S.text.id, prevCh, n - 1);
      location.hash = '#/read/' + S.text.id + '/' + prevCh;
    }
  }

  // ---- 学习面板 -----------------------------------------------------------
  function onTextClick(e) {
    const el = e.target.closest('.w');
    if (!el || !S.article.contains(el) || el.closest('.page-end')) return;
    if (String(window.getSelection()).trim().length > 1) return;       // 正在划选文字
    showWord(el);
  }

  function showWord(el, scroll) {
    if (S.active) S.active.classList.remove('active');
    S.article.querySelectorAll('.s.active').forEach((x) => x.classList.remove('active'));
    S.active = el;
    el.classList.add('active');
    const sEl = el.closest('.s');
    if (sEl) sEl.classList.add('active');
    if (scroll) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const surface = el.textContent;
    const r = lex.lookup(surface);
    drawPanel(surface, r ? r.lemma : null, r, sEl ? S.sentences[+sEl.dataset.s] : '');
  }

  function drawPanel(surface, lemma, r, sentence) {
    const p = S.panel;
    p.textContent = '';
    p.classList.add('open');
    S.tr = null;
    p.appendChild(h('button.icon-btn.panel-x', { 'aria-label': '关闭', html: icon('close'), onclick: () => closePanel() }));
    const card = ui.wordCard(lemma || surface, {
      surface, via: r && r.lemma === lemma ? r.via : '', alts: r ? [r.lemma].concat(r.alts).filter((a) => a !== lemma) : [],
      context: { t: sentence, src: S.text.id, ch: S.ch },
      onchange: (l) => { refreshWord(l); },
      onalt: (a) => drawPanel(surface, a, r, sentence),
    });
    card.lemma = lemma || surface;
    S.card = card;
    p.appendChild(card);
    if (sentence) p.appendChild(sentenceBox(sentence, lemma));
    if (lemma) p.appendChild(h('p.kbd-hint', h('kbd', 'A'), ' 加入生词本 ', h('kbd', 'K'), ' 我认识 ', h('kbd', 'S'), ' 朗读 ', S.tr ? [h('kbd', 'T'), ' 译句 '] : null, h('kbd', '←'), h('kbd', '→'), ' 翻页'));
    p.scrollTop = 0;
    // 窄屏时面板是底部抽屉，别让它盖住正在看的词
    if (S.active && getComputedStyle(p).position === 'fixed') {
      const top = window.innerHeight - p.offsetHeight;
      const r = S.active.getBoundingClientRect();
      if (r.bottom > top - 16) window.scrollBy({ top: r.bottom - top + 56, behavior: 'smooth' });
    }
  }

  function sentenceBox(sentence, lemma) {
    const box = h('section.sent-box');
    const star = h('button.icon-btn.sm' + (store.hasSentence(sentence) ? '.on' : ''), { title: '收藏这个句子', 'aria-label': '收藏句子', html: icon('star', 16) });
    const points = RL.grammarDetect.detect(sentence);
    star.onclick = () => {
      const on = store.toggleSentence({ t: sentence, src: S.text.id, ch: S.ch, tags: [...new Set(points.map((x) => x.id))] });
      star.classList.toggle('on', on);
      ui.toast(on ? '已收藏，可在“生词本 → 句子”里查看' : '已取消收藏');
    };
    // 整句翻译：译文出现在句子下面；面板是可滚动的，译文被挡住时往下带一点
    const tr = RL.translate.widget(sentence, { onshow: (el) => {
      const p = S && S.panel;
      if (!p) return;
      const over = el.getBoundingClientRect().bottom - p.getBoundingClientRect().bottom;
      if (over > -12) p.scrollTop += over + 24;
    } });
    S.tr = tr;
    box.appendChild(h('div.sb-head', h('h4', '所在句子'), tr && tr.btn, ui.speakBtn(sentence, '朗读句子'), star));
    box.appendChild(h('p.sb-text', { lang: 'en', html: ui.markWord(sentence, lemma) }));
    if (tr) box.appendChild(tr.out);

    const chunks = RL.grammarDetect.chunk(sentence);
    if (chunks) {
      const det = h('details.sb-chunks', h('summary', '按意群切分（' + chunks.length + ' 块）'));
      const list = h('div.chunks', { lang: 'en' });
      chunks.forEach((c) => list.appendChild(h('div.chunk' + (c.sub ? '.sub' : ''), c.text)));
      det.appendChild(list);
      det.appendChild(h('p.muted.tiny', '缩进的是从句。先读顶格的主句，再把从句挂回去。'));
      box.appendChild(det);
    }

    if (points.length) {
      box.appendChild(h('h4.sb-sub', '这句话里的语法点'));
      const list = h('div.gpoints');
      points.forEach((pt) => {
        const lesson = RL.findLesson(pt.id);
        list.appendChild(h('button.gpoint', { disabled: !lesson, title: lesson ? '打开《' + lesson.title + '》' : '课程尚未加载', onclick: () => RL.views.grammar.openLesson(pt.id) },
          h('b', pt.label), pt.text ? h('span', { lang: 'en' }, pt.text) : null, lesson ? h('em', lesson.title + ' ›') : null));
      });
      box.appendChild(list);
      box.appendChild(h('p.muted.tiny', '语法点由规则自动识别，偶尔会误判，以课程讲解为准。'));
    }

    const others = [];
    lex.scan(sentence, (raw) => {
      const r = lex.lookup(raw);
      if (!r || r.lemma === lemma || others.some((o) => o.lemma === r.lemma)) return;
      const st = store.status(r.lemma, r.entry.level);
      if ((st === 'new' && lex.inTargets(r.entry, store.settings.targets)) || st === 'learning') others.push({ lemma: r.lemma, e: r.entry, raw });
    }, () => {});
    if (others.length) {
      box.appendChild(h('h4.sb-sub', '句中其他目标词'));
      const row = h('div.sb-others');
      others.slice(0, 10).forEach((o) => row.appendChild(h('button.pe-word.t-' + o.e.tier, {
        title: lex.shortDef(o.e, 40),
        onclick: () => {
          const sEl = S.active && S.active.closest('.s');
          const el = sEl && sEl.querySelector('.w[data-l="' + CSS.escape(o.lemma) + '"]');
          if (el) showWord(el); else drawPanel(o.raw, o.lemma, lex.lookup(o.raw), sentence);
        },
      }, o.lemma)));
      box.appendChild(row);
    }
    return box;
  }

  function closePanel(keepHint) {
    if (!S) return;
    if (S.active) S.active.classList.remove('active');
    S.article.querySelectorAll('.s.active').forEach((x) => x.classList.remove('active'));
    S.active = null;
    S.card = null;
    S.tr = null;
    const p = S.panel;
    p.classList.remove('open');
    p.textContent = '';
    const cfg = store.settings;
    const names = { cet4: '四级', cet6: '六级', ky: '考研' };
    p.appendChild(h('div.panel-hint',
      h('h4', '怎么读'),
      h('p', '点任意单词看释义、所在句子和语法点' + (cfg.trMode === 'off' ? '' : '，句子旁的“译”可以看整句译文') + '。带下划线的是你的目标词：'),
      h('ul.legend',
        h('li', h('span.w.hl.t-cet4', 'word'), ' 四级词'),
        h('li', h('span.w.hl.t-cet6', 'word'), ' 六级新增词'),
        h('li', h('span.w.hl.t-ky', 'word'), ' 考研新增词'),
        cfg.showBeyond ? h('li', h('span.w.hl.t-x', 'word'), ' 超纲词') : null,
        h('li', h('span.w.lrn.t-cet4', 'word'), ' 已加入生词本')),
      h('p.muted', '当前目标：' + cfg.targets.map((t) => names[t]).join('、') + '。读完一页，在页尾把词分成“认识”和“生词”。'),
      keepHint === true ? null : null));
  }

  // ---- 阅读设置 -----------------------------------------------------------
  function toggleSettings(anchor) {
    const old = document.querySelector('.rd-settings');
    if (old) { old.remove(); return; }
    const cfg = store.settings;
    const pop = h('div.rd-settings', { onclick: (e) => e.stopPropagation() });
    const seg = (label, key, options, after) => {
      const row = h('div.set-row', h('span', label));
      const g = h('div.seg');
      options.forEach(([val, text]) => g.appendChild(h('button' + (cfg[key] === val ? '.on' : ''), {
        onclick: (ev) => { store.setSetting(key, val); RL.applyAppearance(); [...g.children].forEach((b) => b.classList.remove('on')); ev.currentTarget.classList.add('on'); if (after) after(); },
      }, text)));
      row.appendChild(g);
      return row;
    };
    const repaginate = () => { const first = S.pages[S.page][0]; S.pages = paginate(S.text.chapters[S.ch].blocks, cfg.pageWords); S.page = Math.max(0, S.pages.findIndex((p) => p.includes(first))); renderPage(); };
    pop.appendChild(seg('字号', 'fontSize', [[17, '小'], [19, '中'], [21, '大'], [24, '特大']]));
    pop.appendChild(seg('行距', 'lineHeight', [[1.6, '紧'], [1.85, '适中'], [2.1, '松']]));
    pop.appendChild(seg('主题', 'theme', [['auto', '跟随系统'], ['light', '白'], ['sepia', '纸'], ['dark', '夜']]));
    pop.appendChild(seg('每页', 'pageWords', [[300, '300 词'], [500, '500 词'], [800, '800 词']], repaginate));
    const tg = h('div.set-row', h('span', '高亮'));
    const chips = h('div.seg.multi');
    [['cet4', '四级'], ['cet6', '六级'], ['ky', '考研']].forEach(([k, name]) => {
      const b = h('button' + (cfg.targets.includes(k) ? '.on' : ''), {
        onclick: () => {
          let t = cfg.targets.slice();
          if (t.includes(k)) t = t.filter((x) => x !== k); else t.push(k);
          if (!t.length) { ui.toast('至少保留一个目标词表'); return; }
          b.classList.toggle('on');
          store.setSetting('targets', t);
        },
      }, name);
      chips.appendChild(b);
    });
    const beyond = h('button' + (cfg.showBeyond ? '.on' : ''), { onclick: () => { beyond.classList.toggle('on'); store.setSetting('showBeyond', !cfg.showBeyond); closePanel(); } }, '超纲词');
    chips.appendChild(beyond);
    tg.appendChild(chips);
    pop.appendChild(tg);
    const auto = h('label.set-check', h('input', { type: 'checkbox', checked: cfg.autoKnown, onchange: (e) => store.setSetting('autoKnown', e.target.checked) }), '翻页时把没处理的高亮词自动记为“已掌握”');
    pop.appendChild(auto);
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    pop.style.top = r.bottom + 8 + 'px';
    pop.style.right = Math.max(8, window.innerWidth - r.right) + 'px';
    const off = () => { pop.remove(); document.removeEventListener('click', off); };
    setTimeout(() => document.addEventListener('click', off), 0);
  }

  RL.views = RL.views || {};
  RL.views.reader = { mount, unmount, paginate };
})();
