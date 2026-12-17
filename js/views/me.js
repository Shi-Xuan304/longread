/* 我的：学习统计、词表进度、设置、数据备份、素材来源 */
(function () {
  'use strict';
  const RL = (window.RL = window.RL || {});
  const { h } = RL.ui;
  const ui = RL.ui;
  const lex = RL.lex;
  const store = RL.store;

  const LIST_NAME = { cet4: '四级', cet6: '六级', ky: '考研' };
  const BASELINES = [[1, '初中词汇'], [2, '高中词汇'], [3, '四级词汇'], [4, '六级词汇']];

  function segRow(label, hint, options, current, onpick) {
    const g = h('div.seg');
    options.forEach(([val, text]) => g.appendChild(h('button' + (current === val ? '.on' : ''), { onclick: () => onpick(val) }, text)));
    return h('div.setting', h('div', h('b', label), hint ? h('p.muted.tiny', hint) : null), g);
  }

  function mount(root) {
    const draw = () => { root.textContent = ''; render(root, draw); };
    draw();
  }

  function render(root, rerender) {
    const cfg = store.settings;
    const daily = store.state.daily;
    const counts = store.counts();
    let totalRead = 0, totalReviewed = 0;
    for (const k in daily) { totalRead += daily[k].read || 0; totalReviewed += daily[k].reviewed || 0; }

    const quizzes = Object.keys(store.state.quiz).map((k) => store.state.quiz[k]);
    const quizStat = quizzes.length ? Math.round((quizzes.reduce((n, q) => n + q.score, 0) / quizzes.reduce((n, q) => n + q.total, 0)) * 100) + '%' : '—';

    root.appendChild(h('header.page-head', h('h1', '我的')));

    // ---- 概况 ----
    const stat = (n, label) => h('div.stat', h('b', n), h('span', label));
    root.appendChild(h('section.panel',
      h('h2', '学习概况'),
      h('div.stats', stat(ui.fmtNum(totalRead), '累计阅读词数'), stat(counts.learning, '生词本'), stat(counts.known, '亲手标记已掌握'), stat(ui.fmtNum(totalReviewed), '累计复习次数'), stat(quizStat, '读后练习正确率'), stat(store.streak(), '连续学习天数')),
      activityChart(daily)));

    // ---- 词表进度 ----
    const lists = lex.examLists();
    const prog = h('section.panel', h('h2', '词表进度'));
    Object.keys(LIST_NAME).forEach((k) => {
      let known = 0, learning = 0;
      lists[k].forEach((w) => { const st = store.status(w, lex.entry(w).level); if (st === 'learning') learning++; else if (st !== 'new') known++; });
      const total = lists[k].length;
      prog.appendChild(h('a.lp', { href: '#/words/lists/' + k },
        h('div.lp-head', h('b', LIST_NAME[k] + '词汇'), h('span.muted', '已掌握 ' + ui.fmtNum(known) + ' · 学习中 ' + learning + ' · 共 ' + ui.fmtNum(total))),
        h('div.listprog', h('i.k', { style: { width: (known / total) * 100 + '%' } }), h('i.l', { style: { width: (learning / total) * 100 + '%' } })),
        h('span.lp-pct', Math.round((known / total) * 100) + '%')));
    });
    prog.appendChild(h('p.muted.tiny', '“已掌握”包含按起点推定掌握的基础词。词表依据 ECDICT 的考试大纲标注。'));
    root.appendChild(prog);

    // ---- 设置 ----
    const set = h('section.panel', h('h2', '学习设置'));
    const targets = h('div.seg.multi');
    Object.keys(LIST_NAME).forEach((k) => targets.appendChild(h('button' + (cfg.targets.includes(k) ? '.on' : ''), { onclick: () => {
      let t = cfg.targets.slice();
      if (t.includes(k)) t = t.filter((x) => x !== k); else t.push(k);
      if (!t.length) { ui.toast('至少保留一个目标词表'); return; }
      store.setSetting('targets', t);
      rerender();
    } }, LIST_NAME[k])));
    set.appendChild(h('div.setting', h('div', h('b', '目标词表'), h('p.muted.tiny', '阅读时高亮哪些词表里的词，可多选。')), targets));
    set.appendChild(segRow('我的起点', '起点以内的词默认视为已掌握，不再高亮。选高了会漏掉生词，拿不准就选低一档。', BASELINES, cfg.baseline, (v) => { store.setSetting('baseline', v); rerender(); }));
    set.appendChild(segRow('每日复习上限', '一次最多复习多少个到期的词。', [[40, '40'], [80, '80'], [150, '150'], [400, '不限']], cfg.dailyCap, (v) => { store.setSetting('dailyCap', v); rerender(); }));
    set.appendChild(segRow('主题', null, [['auto', '跟随系统'], ['light', '白'], ['sepia', '纸'], ['dark', '夜']], cfg.theme, (v) => { store.setSetting('theme', v); RL.applyAppearance(); rerender(); }));
    set.appendChild(segRow('朗读方式', '系统语音完全离线。在线发音音质更自然，但每次朗读会把单词或句子发送到有道词典（dict.youdao.com）。',
      [['system', '系统语音'], ['online', '在线发音']], cfg.ttsMode, (v) => { store.setSetting('ttsMode', v); rerender(); }));
    set.appendChild(segRow('朗读语速', null, [[0.8, '慢'], [0.95, '正常'], [1.1, '快']], cfg.ttsRate, (v) => { store.setSetting('ttsRate', v); ui.speak('Reading is to the mind what exercise is to the body.'); rerender(); }));
    if (window.speechSynthesis && cfg.ttsMode !== 'online') {
      const voices = window.speechSynthesis.getVoices().filter((v) => /^en[-_]/i.test(v.lang));
      if (voices.length) {
        const sel = h('select', { onchange: (e) => { store.setSetting('ttsVoice', e.target.value); ui.speak('This is how I sound.'); } }, h('option', { value: '' }, '自动选择'));
        voices.forEach((v) => sel.appendChild(h('option', { value: v.name, selected: v.name === cfg.ttsVoice }, v.name + '（' + v.lang + '）')));
        set.appendChild(h('div.setting', h('div', h('b', '朗读语音'), h('p.muted.tiny', '使用系统自带的英语语音。')), sel));
      } else {
        set.appendChild(h('div.setting', h('div', h('b', '朗读语音'), h('p.muted.tiny', '这个浏览器里没有检测到英语语音。可以把上面的“朗读方式”改成在线发音；或在 Linux 上安装 speech-dispatcher 与 espeak-ng，或换用 Chrome / Edge。'))));
      }
    }
    // 整句翻译：全应用唯一会把正文发到网上的功能，所以说明写清楚
    const tr = RL.translate;
    set.appendChild(segRow('整句翻译', '开启后，点句子旁的“译”，会把那一句英文发送到 ' + tr.PROVIDER.name + '（' + tr.PROVIDER.host + '）换取机器译文；译过的句子存在这台设备上，再看不用联网。仿真阅读自带参考译文，不联网也不受这个开关影响；选“关闭”后，其他读物不再显示“译”按钮。',
      [['ask', '用时再问'], ['on', '开启'], ['off', '关闭']], cfg.trMode, (v) => { store.setSetting('trMode', v); rerender(); }));
    if (cfg.trMode !== 'off') {
      const email = h('input', { type: 'email', value: cfg.trEmail || '', placeholder: '可不填', autocomplete: 'off', spellcheck: 'false', 'aria-label': '用于提高翻译额度的邮箱' });
      email.addEventListener('change', () => {
        const v = email.value.trim();
        if (v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { ui.toast('邮箱格式不对，没有保存'); email.value = cfg.trEmail || ''; return; }
        store.setSetting('trEmail', v);
        ui.toast(v ? '已保存，之后的翻译请求会带上这个邮箱' : '已清除，之后的翻译请求不再带邮箱');
      });
      set.appendChild(h('div.setting', h('div', h('b', '翻译额度'), h('p.muted.tiny', '可选。不填每天能译约 5,000 个字符（三四十句）；填一个邮箱可提高到 50,000。这个邮箱会随每次翻译请求发给 ' + tr.PROVIDER.name + '，对方的说明是“出问题时用来联系你”。')), email));
    }
    if (tr.cacheSize()) {
      set.appendChild(h('div.setting', h('div', h('b', '译文缓存'), h('p.muted.tiny', '这台设备上存了 ' + ui.fmtNum(tr.cacheSize()) + ' 句译文，最多保留 1,500 句。清空后再看这些句子需要重新联网翻译。')),
        h('button.btn.small', { onclick: () => { tr.clearCache(); ui.toast('已清空译文缓存'); rerender(); } }, '清空')));
    }
    root.appendChild(set);

    // ---- 数据 ----
    const file = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' }, onchange: () => {
      const f = file.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        const close = ui.modal({ title: '导入备份', body: h('p', '导入会覆盖这台设备上现有的全部学习记录（生词、进度、设置）。确定继续吗？'),
          actions: [h('button.btn', { onclick: () => close() }, '取消'), h('button.btn.danger', { onclick: () => {
            try { store.importAll(reader.result); location.reload(); } catch (err) { close(); ui.toast('导入失败：' + err.message, 4000); }
          } }, '覆盖并导入')] });
      };
      reader.readAsText(f);
    } });
    // 离线使用的状态（只有在线上版里才有）
    const offline = h('p.offline-state', { hidden: true });
    RL.offlineState().then((st) => {
      if (!st) return;
      offline.hidden = false;
      offline.textContent = st === 'ready'
        ? '离线使用：已经准备好。以后没有网络、或者网站一时连不上，也能照常打开这个页面。手机上建议把它“添加到主屏幕”。'
        : '离线使用：正在把程序存到这台设备上，保持联网，过一会儿刷新这一页再看。';
      offline.classList.toggle('ok', st === 'ready');
    });
    root.appendChild(h('section.panel',
      h('h2', '数据'),
      offline,
      h('p.muted', '所有学习记录都保存在这台设备的浏览器里，不会上传（只有你点“译”或用在线发音时，才会把那一句话发给对应的服务）。换浏览器、换电脑或清除浏览数据前，请先导出备份。'),
      h('div.row',
        h('button.btn', { onclick: () => {
          const blob = new Blob([store.exportAll()], { type: 'application/json' });
          const a = h('a', { href: URL.createObjectURL(blob), download: 'longread-backup-' + store.dayKey() + '.json' });
          document.body.appendChild(a); a.click(); a.remove();
        } }, '导出备份'),
        h('button.btn', { onclick: () => file.click() }, '导入备份'), file,
        h('button.btn.danger', { onclick: () => {
          const close = ui.modal({ title: '清空全部数据', body: h('p', '这会删除生词本、阅读进度、复习记录、导入的文章和所有设置，且无法恢复。'),
            actions: [h('button.btn', { onclick: () => close() }, '取消'), h('button.btn.danger', { onclick: () => { store.resetAll(); location.hash = ''; location.reload(); } }, '全部清空')] });
        } }, '清空全部数据'))));

    // ---- 素材来源 ----
    const src = h('section.panel.sources', h('h2', '素材来源'));
    src.appendChild(h('p', '词典与考试标签：', h('a', { href: 'https://github.com/skywind3000/ECDICT', target: '_blank', rel: 'noopener' }, 'ECDICT'), '（MIT 许可），本应用收录其中 ' + ui.fmtNum(lex.size) + ' 个常用词条。'));
    src.appendChild(h('p', '内置读物：'));
    const ul = h('ul');
    ((window.RL_DATA && window.RL_DATA.texts) || []).forEach((t) => {
      ul.appendChild(h('li', t.url ? h('a', { href: t.url, target: '_blank', rel: 'noopener' }, t.title) : h('span', t.title), t.author ? ' — ' + t.author : '', h('span.muted', '（' + t.license + '）')));
    });
    src.appendChild(ul);
    src.appendChild(h('p.muted.tiny', '维基百科条目为节选，依 CC BY-SA 4.0 许可使用，原文及作者列表见各条目链接。语法课程和三组仿真阅读（文章、译文、题目）为本应用原创内容，不是真题。'));
    root.appendChild(src);
  }

  function activityChart(daily) {
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const ts = Date.now() - i * store.DAY;
      const k = store.dayKey(ts);
      const d = new Date(ts);
      days.push({ k, label: (d.getMonth() + 1) + '/' + d.getDate(), read: (daily[k] && daily[k].read) || 0, added: (daily[k] && daily[k].added) || 0 });
    }
    const max = Math.max(500, ...days.map((d) => d.read));
    const chart = h('div.chart', { role: 'img', 'aria-label': '最近 14 天每天阅读的词数' });
    days.forEach((d) => chart.appendChild(h('div.bar-col', { title: d.k + '：阅读 ' + d.read + ' 词，新增生词 ' + d.added + ' 个' },
      h('span.bar-num', d.read ? (d.read >= 1000 ? (d.read / 1000).toFixed(1) + 'k' : d.read) : ''),
      h('i', { style: { height: Math.max(d.read ? 4 : 0, (d.read / max) * 100) + '%' } }),
      h('span.bar-label', d.label))));
    return h('div.chart-wrap', h('div.muted.tiny', '最近 14 天每日阅读词数'), chart);
  }

  RL.views = RL.views || {};
  RL.views.me = { mount };
})();
