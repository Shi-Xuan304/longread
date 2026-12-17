/* 进度：学习时长、学过的词、每日目标、考试倒计时、学习日历、词表进度、记忆状态 */
(function () {
  'use strict';
  const RL = (window.RL = window.RL || {});
  const { h } = RL.ui;
  const ui = RL.ui;
  const lex = RL.lex;
  const store = RL.store;

  const LIST_NAME = { cet4: '四级', cet6: '六级', ky: '考研' };
  let metric = 'secs';

  const fmtMin = (secs) => {
    const m = Math.round(secs / 60);
    return m < 60 ? m + ' 分钟' : (m / 60).toFixed(m < 600 ? 1 : 0).replace(/\.0$/, '') + ' 小时';
  };
  const big = (value, unit) => h('b.big', value, unit ? h('small', unit) : null);

  function mount(root) {
    const draw = () => { root.textContent = ''; render(root, draw); };
    draw();
  }

  function listStats() {
    const lists = lex.examLists();
    const out = {};
    Object.keys(LIST_NAME).forEach((k) => {
      let known = 0, learning = 0;
      lists[k].forEach((w) => { const st = store.status(w, lex.entry(w).level); if (st === 'learning') learning++; else if (st !== 'new') known++; });
      out[k] = { known, learning, total: lists[k].length };
    });
    return out;
  }

  function render(root, rerender) {
    const cfg = store.settings;
    const total = store.totals();
    const today = store.today();
    const counts = store.counts();
    const lists = listStats();
    root.appendChild(ui.pageHead('进度'));

    // ---- 总量 ----
    root.appendChild(h('section.pg-cards',
      h('div.pg-card', h('span', '学习时长'), big(fmtMin(total.secs).split(' ')[0], fmtMin(total.secs).split(' ')[1]), h('em', '今天 ' + fmtMin(today.secs))),
      h('div.pg-card', h('span', '学过的词'), big(ui.fmtNum(counts.learned), '个'), h('em', '在学 ' + counts.learning + ' · 掌握 ' + counts.known)),
      h('div.pg-card', h('span', '阅读'), big(ui.fmtNum(total.read), '词'), h('em', '今天 ' + ui.fmtNum(today.read))),
      h('div.pg-card', h('span', '连续学习'), big(store.streak(), '天'), h('em', '最长 ' + store.longestStreak() + ' 天 · 共 ' + total.days + ' 天'))));

    // ---- 今天 ----
    const due = store.dueCount();
    const bar = (label, val, goal, text) => {
      const pct = Math.min(100, Math.round((val / Math.max(1, goal)) * 100));
      return h('div.goal', h('div.goal-top', h('span', label), h('b', text)), h('div.goal-bar' + (pct >= 100 ? '.done' : ''), h('i', { style: { width: pct + '%' } })));
    };
    root.appendChild(h('section.panel',
      h('div.panel-head', h('h2', '今天'), h('button.linkish', { type: 'button', onclick: () => RL.openSettings('study') }, '调整目标')),
      h('div.goals',
        bar('阅读', today.read, cfg.goalWords, ui.fmtNum(today.read) + ' / ' + ui.fmtNum(cfg.goalWords) + ' 词'),
        bar('学习', today.secs / 60, cfg.goalMinutes, Math.round(today.secs / 60) + ' / ' + cfg.goalMinutes + ' 分钟'),
        h('div.goal', h('div.goal-top', h('span', '复习'), h('b', due ? due + ' 个待复习' : '已清空')),
          due ? h('a.btn.small.primary', { href: '#/review' }, '去复习') : h('div.goal-bar.done', h('i', { style: { width: '100%' } }))))));

    // ---- 考试倒计时 ----
    if (cfg.exam && cfg.examDate) {
      const days = Math.ceil((new Date(cfg.examDate + 'T09:00:00') - Date.now()) / store.DAY);
      const l = lists[cfg.exam];
      const left = l.total - l.known - l.learning;
      root.appendChild(h('section.panel.exam',
        h('div.exam-days', big(Math.max(0, days), '天'), h('span', '距' + LIST_NAME[cfg.exam] + '考试')),
        h('div.exam-info',
          h('p', LIST_NAME[cfg.exam] + '词表还有 ', h('b', ui.fmtNum(left)), ' 个没学过'),
          days > 0 ? h('p', '每天学 ', h('b', Math.ceil(left / days)), ' 个新词可以在考前学完') : h('p', '考试日期已过，可以在设置里改'))));
    }

    // ---- 学习日历 ----
    root.appendChild(h('section.panel', h('div.panel-head', h('h2', '学习日历')), heatmap()));

    // ---- 最近两周 ----
    const tabs = [['secs', '时长'], ['read', '阅读'], ['added', '新词'], ['reviewed', '复习']];
    const seg = h('div.seg', tabs.map(([k, t]) => h('button' + (metric === k ? '.on' : ''), { type: 'button', onclick: () => { metric = k; rerender(); } }, t)));
    root.appendChild(h('section.panel', h('div.panel-head', h('h2', '最近两周'), seg), twoWeeks()));

    // ---- 词表 ----
    const prog = h('section.panel', h('div.panel-head', h('h2', '词表'), h('span.muted.tiny', '含起点以内默认认识的词')));
    Object.keys(LIST_NAME).forEach((k) => {
      const s = lists[k];
      prog.appendChild(h('a.lp', { href: '#/words/lists/' + k },
        h('div.lp-head', h('b', LIST_NAME[k]), h('span.muted', '掌握 ' + ui.fmtNum(s.known) + ' · 在学 ' + s.learning + ' · 共 ' + ui.fmtNum(s.total))),
        h('div.listprog', h('i.k', { style: { width: (s.known / s.total) * 100 + '%' } }), h('i.l', { style: { width: (s.learning / s.total) * 100 + '%' } })),
        h('span.lp-pct', Math.round((s.known / s.total) * 100) + '%')));
    });
    root.appendChild(prog);

    // ---- 记忆 ----
    root.appendChild(memory());

    // ---- 阅读与练习 ----
    root.appendChild(practice());
  }

  // 最近 18 周，一格一天
  function heatmap() {
    const all = store.daily();
    const weeks = 18;
    const end = new Date();
    end.setHours(12, 0, 0, 0);
    const start = new Date(end.getTime() - ((weeks - 1) * 7 + ((end.getDay() + 6) % 7)) * store.DAY);
    const grid = h('div.heat', { role: 'img', 'aria-label': '最近 18 周每天的学习时长' });
    const months = h('div.heat-months');
    let lastMonth = -1;
    for (let w = 0; w < weeks; w++) {
      const col = h('div.heat-col');
      for (let d = 0; d < 7; d++) {
        const t = new Date(start.getTime() + (w * 7 + d) * store.DAY);
        if (t > end) { col.appendChild(h('i.void')); continue; }
        const k = store.dayKey(t.getTime());
        const day = all[k];
        const min = day ? (day.secs || 0) / 60 : 0;
        const lv = min <= 0 ? (day && (day.read || day.reviewed) ? 1 : 0) : min < 10 ? 1 : min < 25 ? 2 : min < 50 ? 3 : 4;
        col.appendChild(h('i.l' + lv, { title: (t.getMonth() + 1) + '/' + t.getDate() + '：' + (min ? Math.round(min) + ' 分钟' : '没有学习') + (day && day.read ? '，读 ' + day.read + ' 词' : '') }));
        if (d === 0 && t.getMonth() !== lastMonth) { lastMonth = t.getMonth(); months.appendChild(h('span', { style: { gridColumn: (w + 1) + ' / span 3' } }, (t.getMonth() + 1) + '月')); }
      }
      grid.appendChild(col);
    }
    return h('div.heat-wrap', months, grid, h('div.heat-legend', h('span', '少'), [0, 1, 2, 3, 4].map((i) => h('i.l' + i)), h('span', '多')));
  }

  function twoWeeks() {
    const all = store.daily();
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const ts = Date.now() - i * store.DAY;
      const d = new Date(ts);
      const v = (all[store.dayKey(ts)] || {})[metric] || 0;
      days.push({ label: (d.getMonth() + 1) + '/' + d.getDate(), v: metric === 'secs' ? Math.round(v / 60) : v });
    }
    const max = Math.max(metric === 'secs' ? 30 : metric === 'read' ? 500 : 10, ...days.map((d) => d.v));
    const unit = { secs: '分钟', read: '词', added: '个', reviewed: '次' }[metric];
    const chart = h('div.chart');
    days.forEach((d) => chart.appendChild(h('div.bar-col', { title: d.label + '：' + d.v + ' ' + unit },
      h('span.bar-num', d.v ? (d.v >= 1000 ? (d.v / 1000).toFixed(1) + 'k' : d.v) : ''),
      h('i', { style: { height: Math.max(d.v ? 4 : 0, (d.v / max) * 100) + '%' } }),
      h('span.bar-label', d.label))));
    return chart;
  }

  // 生词的记忆状态，以及未来 7 天每天要复习多少
  function memory() {
    const words = store.state.words;
    const stages = { fresh: 0, mid: 0, firm: 0 };
    const forecast = new Array(7).fill(0);
    const base = new Date();
    base.setHours(23, 59, 59, 999);
    Object.keys(words).forEach((l) => {
      const w = words[l];
      if (w.d || w.s !== 'l') return;
      const ivl = w.ivl || 0;
      stages[ivl < 3 ? 'fresh' : ivl < 21 ? 'mid' : 'firm']++;
      const day = Math.max(0, Math.ceil((w.due - base.getTime()) / store.DAY));
      if (day < 7) forecast[day]++;
    });
    const n = stages.fresh + stages.mid + stages.firm;
    const panel = h('section.panel', h('div.panel-head', h('h2', '记忆')));
    if (!n) { panel.appendChild(h('p.muted', '生词本还是空的。')); return panel; }
    panel.appendChild(h('div.mem-bar',
      h('i.fresh', { style: { flex: stages.fresh || 0.0001 } }), h('i.mid', { style: { flex: stages.mid || 0.0001 } }), h('i.firm', { style: { flex: stages.firm || 0.0001 } })));
    panel.appendChild(h('div.mem-legend',
      h('span', h('i.fresh'), '刚学 ' + stages.fresh), h('span', h('i.mid'), '巩固中 ' + stages.mid), h('span', h('i.firm'), '记牢了 ' + stages.firm)));
    const max = Math.max(5, ...forecast);
    const names = ['今天', '明天', '后天'];
    const chart = h('div.chart.chart-7');
    forecast.forEach((v, i) => {
      const d = new Date(Date.now() + i * store.DAY);
      chart.appendChild(h('div.bar-col', { title: v + ' 个' }, h('span.bar-num', v || ''), h('i', { style: { height: Math.max(v ? 4 : 0, (v / max) * 100) + '%' } }), h('span.bar-label', names[i] || (d.getMonth() + 1) + '/' + d.getDate())));
    });
    panel.appendChild(h('h4.pg-sub', '接下来 7 天要复习'));
    panel.appendChild(chart);
    return panel;
  }

  function practice() {
    const texts = RL.allTexts();
    let started = 0, finished = 0;
    texts.forEach((t) => {
      const read = store.wordsReadIn(t.id);
      if (!read) return;
      started++;
      if (read >= t.stats.words * 0.95) finished++;
    });
    const quizzes = Object.keys(store.state.quiz).map((k) => store.state.quiz[k]).filter((q) => !q.d);
    const right = quizzes.reduce((n, q) => n + q.score, 0), all = quizzes.reduce((n, q) => n + q.total, 0);
    const lessons = (window.RL_DATA && window.RL_DATA.grammar) || [];
    const read = lessons.filter((l) => store.lessonState(l.id).read).length;
    const tested = lessons.map((l) => store.lessonState(l.id)).filter((s) => s.total);
    const avg = tested.length ? Math.round((tested.reduce((n, s) => n + s.score / s.total, 0) / tested.length) * 100) : null;
    const cell = (label, value, sub) => h('div.pg-mini', h('span', label), h('b', value), sub ? h('em', sub) : null);
    return h('section.panel', h('div.panel-head', h('h2', '阅读与练习')),
      h('div.pg-minis',
        cell('读过的读物', started + ' 部', '读完 ' + finished + ' 部'),
        cell('读后练习', all ? Math.round((right / all) * 100) + '%' : '—', all ? '做了 ' + quizzes.length + ' 篇' : '还没做'),
        cell('语法课', read + ' / ' + lessons.length, avg == null ? '还没做测验' : '测验平均 ' + avg + '%'),
        cell('收藏的句子', store.state.sentences.length + ' 句')));
  }

  RL.views = RL.views || {};
  RL.views.progress = { mount };
})();
