/* 设置：左边分类、右边内容的对话框（窄屏上分类变成顶部一排） */
(function () {
  'use strict';
  const RL = (window.RL = window.RL || {});
  const { h, icon } = RL.ui;
  const ui = RL.ui;
  const store = RL.store;
  const acc = store.accounts;

  const TABS = [
    ['account', '账号', 'user'],
    ['study', '学习', 'target'],
    ['reading', '阅读', 'book'],
    ['voice', '朗读与翻译', 'speak'],
    ['data', '数据', 'cloud'],
    ['about', '关于', 'more'],
  ];
  const LIST_NAME = { cet4: '四级', cet6: '六级', ky: '考研' };
  const SITE = { github: 'https://github.com/Shi-Xuan304/longread', gitee: 'https://gitee.com/shixuan304/longread' };

  // 一行设置：左边名称（可带一句说明），右边控件
  const row = (label, control, note) => h('div.setting', h('div.set-l', h('b', label), note ? h('p', note) : null), h('div.set-r', control));
  function seg(options, current, onpick, multi) {
    const g = h('div.seg' + (multi ? '.multi' : ''));
    options.forEach(([val, text]) => g.appendChild(h('button' + ((multi ? current.includes(val) : current === val) ? '.on' : ''), { type: 'button', onclick: () => onpick(val) }, text)));
    return g;
  }
  const group = (title, ...rows) => h('section.set-group', title ? h('h3', title) : null, h('div.set-card', rows));

  let active = 'account';
  let paneEl = null;
  let navEl = null;

  function open(tab) {
    if (tab && TABS.some((t) => t[0] === tab)) active = tab;
    navEl = h('nav.set-nav');
    paneEl = h('div.set-pane');
    const body = h('div.set-wrap', navEl, paneEl);
    draw();
    ui.modal({ title: '设置', body, wide: true, noFocus: true, cls: 'settings-modal', onclose: () => { paneEl = null; } });
  }

  function draw() {
    if (!paneEl) return;
    navEl.textContent = '';
    TABS.forEach(([k, label, ic]) => navEl.appendChild(h('button' + (k === active ? '.on' : ''), { type: 'button', onclick: () => { active = k; draw(); } },
      h('span', { html: icon(ic, 17) }), label)));
    paneEl.textContent = '';
    ({ account, study, reading, voice, data, about })[active](paneEl);
  }
  const redraw = () => draw();
  store.on((t) => { if (paneEl && (t === 'accounts' || t === 'account' || t === 'data')) draw(); });
  setTimeout(() => RL.sync.on(() => { if (paneEl && active === 'account') draw(); }), 0);

  // ---- 账号 ---------------------------------------------------------------
  function account(pane) {
    const a = acc.active();
    const st = RL.sync.status;
    if (a.guest) {
      pane.appendChild(h('div.set-hero', ui.avatar(a, 52), h('div', h('b', '游客'), h('p', '学习记录只在这台设备上。创建账号后可以开启云同步，在手机和电脑之间接着学。')),
        h('div.row', h('button.btn.primary', { type: 'button', onclick: () => RL.account.createFlow({ promote: true }) }, '创建账号'),
          h('button.btn', { type: 'button', onclick: () => RL.account.loginFlow() }, '登录'))));
    } else {
      const name = h('input.inline-input', { type: 'text', value: a.name, maxlength: 24, spellcheck: 'false', 'aria-label': '名字' });
      name.addEventListener('change', async () => {
        const v = name.value.trim();
        if (!v) { name.value = a.name; return; }
        await acc.rename(a.id, v);
        ui.toast('已改名');
      });
      pane.appendChild(h('div.set-hero', ui.avatar(a, 52), h('div.grow', name, h('p', RL.account.statusLine(a)))));
      pane.appendChild(group('', row('密码', h('button.btn.small', { type: 'button', onclick: () => passwordFlow(a) }, a.pw ? '修改' : '设置'),
        a.pw ? '已设置。云端数据已加密。' : '没有设置。')));
    }

    // 云同步
    if (!a.guest) {
      if (a.cloud) {
        const err = ['error', 'locked', 'oldkey'].includes(st.state)
          ? h('div', h('p.set-err', st.error), st.detail ? h('p.muted.tiny.set-detail', st.detail) : null) : null;
        pane.appendChild(group('云同步',
          row('存放位置', h('a', { href: 'https://gitee.com/' + a.cloud.owner + '/' + a.cloud.repo, target: '_blank', rel: 'noopener' }, 'Gitee · ' + a.cloud.owner + '/' + a.cloud.repo)),
          row('状态', h('div.row',
            st.state === 'locked' ? h('button.btn.small.primary', { type: 'button', onclick: () => RL.account.unlockFlow() }, '输入密码')
              : st.state === 'oldkey' ? [
                h('button.btn.small' + (st.canOld ? '' : '.primary'), { type: 'button', onclick: () => overwriteFlow(a) }, '用本机数据覆盖'),
                st.canOld ? h('button.btn.small.primary', { type: 'button', onclick: () => RL.account.oldPasswordFlow() }, '输入旧密码') : null]
              : h('button.btn.small', { type: 'button', disabled: st.busy, onclick: () => RL.sync.now() }, h('span', { html: icon('sync', 14) }), st.busy ? '同步中…' : '立即同步')),
          RL.account.statusLine(a)),
          err,
          row('断开同步', h('button.btn.small', { type: 'button', onclick: () => disconnectFlow(a) }, '断开'), '这台设备不再同步，云端数据保留。')));
      } else {
        pane.appendChild(group('云同步', row('Gitee', h('button.btn.small.primary', { type: 'button', onclick: () => RL.account.connectFlow() }, '开启'), '数据存在你自己的 Gitee 私有仓库里。')));
      }
    }

    // 这台设备上的账号
    const list = h('div.acct-list');
    acc.list().forEach((x) => {
      const isMe = x.id === a.id;
      list.appendChild(h('div.acct-row' + (isMe ? '.on' : ''),
        ui.avatar(x, 30),
        h('div.grow', h('b', RL.account.displayName(x)), h('span', x.cloud ? '已开启同步' : x.guest ? '仅本机' : '未同步')),
        isMe ? h('span.tag', '当前') : h('button.btn.small', { type: 'button', onclick: () => RL.account.switchFlow(x) }, '切换')));
    });
    pane.appendChild(group('这台设备上的账号', list, h('div.set-actions',
      h('button.btn.small', { type: 'button', onclick: () => RL.account.addFlow() }, h('span', { html: icon('plus', 14) }), '添加账号'),
      a.guest ? null : h('button.btn.small.ghost', { type: 'button', onclick: () => RL.account.signOut(a) }, '退出登录'))));
  }

  // 旧密码想不起来时的退路：云端换成这台设备上的数据
  function overwriteFlow(a) {
    let close = null;
    close = ui.modal({
      title: '用本机数据覆盖云端',
      body: h('p', '云端 ' + a.name + ' 的数据会换成这台设备上的，用现在的密码加密。别的设备上还没同步上去的改动会丢掉。'),
      actions: [h('button.btn', { type: 'button', onclick: () => close() }, '取消'),
        h('button.btn.danger', { type: 'button', onclick: () => { close(); RL.sync.overwrite(); } }, '覆盖')],
    });
  }

  function passwordFlow(a) {
    const old = h('input', { type: 'password', autocomplete: 'current-password', placeholder: '原密码' });
    const nw = h('input', { type: 'password', autocomplete: 'new-password', placeholder: '新密码，留空表示取消密码' });
    const err = h('p.form-err', { hidden: true });
    let close = null;
    const go = h('button.btn.primary.wide', { type: 'button' }, '保存');
    go.addEventListener('click', async () => {
      if (nw.value && nw.value.length < 4) { err.textContent = '密码至少 4 位'; err.hidden = false; return; }
      try {
        await acc.setPassword(a.id, old.value, nw.value);
        close();
        ui.toast(nw.value ? '密码已更新' : '已取消密码');
        if (a.cloud) RL.sync.full();
      } catch (e) {
        err.textContent = e.message; err.hidden = false;
      }
    });
    if (!store.secure.available) { ui.toast('当前地址不安全（http），不能设置密码'); return; }
    close = ui.modal({
      body: h('div.acct-form', h('h2', a.pw ? '修改密码' : '设置密码'),
        a.pw ? h('label.field', h('span.f-label', '原密码'), old) : null,
        h('label.field', h('span.f-label', '新密码'), nw, h('span.f-note', '云端数据会用新密码重新加密。忘了密码就找不回云端数据。')), err, go),
      noFocus: true, cls: 'form-modal',
    });
  }

  function disconnectFlow(a) {
    let close = null;
    const del = h('input', { type: 'checkbox' });
    close = ui.modal({
      title: '断开同步',
      body: h('div', h('p', '这台设备上的数据保留，只是不再同步。'),
        h('label.set-check', del, '同时删除 Gitee 上这个账号的数据')),
      actions: [h('button.btn', { type: 'button', onclick: () => close() }, '取消'), h('button.btn.danger', { type: 'button', onclick: async (e) => {
        e.currentTarget.disabled = true;
        try {
          if (del.checked) await RL.sync.deleteRemote(a);
          await RL.sync.disconnect();
          close();
          ui.toast(del.checked ? '已断开并删除云端数据' : '已断开同步');
        } catch (err) {
          ui.toast(err.message || String(err), 5000);
          e.currentTarget.disabled = false;
        }
      } }, '断开')],
    });
  }

  // ---- 学习 ---------------------------------------------------------------
  function study(pane) {
    const cfg = store.settings;
    const set = (k, v) => { store.setSetting(k, v); redraw(); };
    pane.appendChild(group('词表',
      row('目标词表', seg(Object.keys(LIST_NAME).map((k) => [k, LIST_NAME[k]]), cfg.targets, (k) => {
        let t = cfg.targets.slice();
        if (t.includes(k)) t = t.filter((x) => x !== k); else t.push(k);
        if (!t.length) { ui.toast('至少保留一个'); return; }
        set('targets', t);
      }, true), '阅读时高亮这些词表里的词。'),
      row('起点', seg([[1, '初中'], [2, '高中'], [3, '四级'], [4, '六级']], cfg.baseline, (v) => set('baseline', v)), '起点以内的词当作认识，不高亮。')));

    const date = h('input', { type: 'date', value: cfg.examDate || '' });
    date.addEventListener('change', () => set('examDate', date.value));
    pane.appendChild(group('目标',
      row('每天阅读', seg([[500, '500 词'], [1000, '1000'], [1500, '1500'], [3000, '3000']], cfg.goalWords, (v) => set('goalWords', v))),
      row('每天学习', seg([[15, '15 分钟'], [30, '30'], [45, '45'], [60, '60']], cfg.goalMinutes, (v) => set('goalMinutes', v))),
      row('考试', seg([['', '不设'], ['cet4', '四级'], ['cet6', '六级'], ['ky', '考研']], cfg.exam, (v) => set('exam', v))),
      cfg.exam ? row('考试日期', date) : null));

    pane.appendChild(group('复习', row('每次最多', seg([[40, '40'], [80, '80'], [150, '150'], [400, '不限']], cfg.dailyCap, (v) => set('dailyCap', v)))));
  }

  // ---- 阅读 ---------------------------------------------------------------
  function reading(pane) {
    const cfg = store.settings;
    const set = (k, v) => { store.setSetting(k, v); RL.applyAppearance(); redraw(); };
    pane.appendChild(group('外观',
      row('主题', seg([['auto', '跟随系统'], ['light', '白'], ['sepia', '纸'], ['dark', '夜']], cfg.theme, (v) => set('theme', v))),
      row('字号', seg([[17, '小'], [19, '中'], [21, '大'], [24, '特大']], cfg.fontSize, (v) => set('fontSize', v))),
      row('行距', seg([[1.6, '紧'], [1.85, '适中'], [2.1, '松']], cfg.lineHeight, (v) => set('lineHeight', v))),
      row('每页', seg([[300, '300 词'], [500, '500'], [800, '800']], cfg.pageWords, (v) => set('pageWords', v)))));
    const chk = (k) => { const c = h('input.switch', { type: 'checkbox', checked: !!cfg[k] }); c.addEventListener('change', () => set(k, c.checked)); return c; };
    pane.appendChild(group('标注',
      row('标出超纲词', chk('showBeyond')),
      row('翻页时把没点过的高亮词记为认识', chk('autoKnown'))));
  }

  // ---- 朗读与翻译 ---------------------------------------------------------
  function voice(pane) {
    const cfg = store.settings;
    const set = (k, v) => { store.setSetting(k, v); redraw(); };
    const rows = [
      row('朗读', seg([['system', '系统语音'], ['online', '在线发音']], cfg.ttsMode, (v) => set('ttsMode', v)), cfg.ttsMode === 'online' ? '在线发音会把要读的内容发给有道词典。' : null),
      row('语速', seg([[0.8, '慢'], [0.95, '正常'], [1.1, '快']], cfg.ttsRate, (v) => { set('ttsRate', v); ui.speak('Reading is to the mind what exercise is to the body.'); })),
    ];
    if (window.speechSynthesis && cfg.ttsMode !== 'online') {
      const voices = window.speechSynthesis.getVoices().filter((v) => /^en[-_]/i.test(v.lang));
      if (voices.length) {
        const sel = h('select', { onchange: (e) => { store.setSetting('ttsVoice', e.target.value); ui.speak('This is how I sound.'); } }, h('option', { value: '' }, '自动'));
        voices.forEach((v) => sel.appendChild(h('option', { value: v.name, selected: v.name === cfg.ttsVoice }, v.name)));
        rows.push(row('语音', sel));
      } else {
        rows.push(row('语音', h('span.muted', '没有英语语音'), '可以改用在线发音。'));
      }
    }
    pane.appendChild(group('朗读', ...rows));

    const tr = RL.translate;
    const local = h('span.muted', '检查中…');
    tr.localStatus().then((s) => {
      local.textContent = '';
      if (s === 'available') local.appendChild(h('span.ok-text', '已就绪，可离线翻译'));
      else if (s === 'downloadable' || s === 'downloading') {
        const b = h('button.btn.small', { type: 'button' }, '下载');
        b.addEventListener('click', async () => {
          b.disabled = true;
          b.textContent = '下载中…';
          try { await tr.downloadLocal((p) => { b.textContent = Math.round(p * 100) + '%'; }); local.textContent = '已就绪，可离线翻译'; } catch (e) { b.disabled = false; b.textContent = '下载'; ui.toast(e.message || '下载失败'); }
        });
        local.appendChild(b);
      } else local.textContent = '这个浏览器不支持';
    });
    const email = h('input', { type: 'email', value: cfg.trEmail || '', placeholder: '可不填', autocomplete: 'off', spellcheck: 'false' });
    email.addEventListener('change', () => {
      const v = email.value.trim();
      if (v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { ui.toast('邮箱格式不对'); email.value = cfg.trEmail || ''; return; }
      store.setSetting('trEmail', v);
      ui.toast('已保存');
    });
    pane.appendChild(group('整句翻译',
      row('本机翻译', local, '新版 Chrome 自带，下载一次模型后不联网也能翻译。'),
      row('在线翻译', seg([['ask', '用时再问'], ['on', '开启'], ['off', '关闭']], cfg.trMode, (v) => set('trMode', v)), '用 MyMemory，只发送你点“译”的那一句。'),
      cfg.trMode !== 'off' ? row('额度邮箱', email, '填了每天可译 5 万字符，不填 5 千。') : null,
      tr.cacheSize() ? row('译文缓存', h('button.btn.small', { type: 'button', onclick: () => { tr.clearCache(); redraw(); } }, '清空 ' + ui.fmtNum(tr.cacheSize()) + ' 句')) : null));
  }

  // ---- 数据 ---------------------------------------------------------------
  function data(pane) {
    const offline = h('span.muted', '…');
    const showOffline = () => RL.offlineState().then((st) => {
      offline.textContent = '';
      offline.className = 'muted';
      if (!st) { offline.textContent = location.protocol === 'file:' ? '本地文件，不用联网' : '用 https 网址打开才能离线'; return; }
      const [have, all] = st.lexicon;
      if (!st.core) { offline.textContent = '正在缓存，保持联网'; return; }
      if (have >= all) { offline.textContent = '全部就绪'; offline.className = 'ok-text'; return; }
      const btn = h('button.btn.small', { type: 'button', onclick: async () => {
        btn.disabled = true;
        try {
          await RL.downloadLexicon((n, total) => { btn.textContent = n + ' / ' + total; });
          showOffline();
        } catch (e) {
          btn.disabled = false;
          btn.textContent = '重试';
          ui.toast('下载中断，检查网络后重试');
        }
      } }, '下载');
      offline.className = 'row';
      offline.append(h('span.muted', '词典 ' + have + ' / ' + all), btn);
    });
    showOffline();
    const usage = h('span.muted', '…');
    RL.kv.usage().then((u) => { usage.textContent = u ? fmtBytes(u.used) + (u.quota ? ' / ' + fmtBytes(u.quota) : '') : '未知'; });
    pane.appendChild(group('这台设备', row('离线使用', offline), row('占用空间', usage)));

    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
    file.addEventListener('change', () => {
      const f = file.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        let close = null;
        close = ui.modal({ title: '恢复备份', body: h('p', '备份会覆盖当前账号的全部学习记录。'),
          actions: [h('button.btn', { type: 'button', onclick: () => close() }, '取消'), h('button.btn.danger', { type: 'button', onclick: async () => {
            try { await store.importAll(reader.result); close(); ui.toast('已恢复'); } catch (err) { close(); ui.toast('恢复失败：' + err.message, 4000); }
          } }, '覆盖')] });
      };
      reader.readAsText(f);
      file.value = '';
    });
    const a = acc.active();
    pane.appendChild(group('当前账号',
      row('导出备份', h('button.btn.small', { type: 'button', onclick: () => {
        const blob = new Blob([store.exportAll()], { type: 'application/json' });
        const link = h('a', { href: URL.createObjectURL(blob), download: 'longread-' + (a.guest ? 'guest' : a.name) + '-' + store.dayKey() + '.json' });
        document.body.appendChild(link); link.click(); link.remove();
      } }, '导出')),
      row('恢复备份', h('span', h('button.btn.small', { type: 'button', onclick: () => file.click() }, '选择文件'), file)),
      row('清空学习记录', h('button.btn.small.danger', { type: 'button', onclick: () => {
        let close = null;
        close = ui.modal({ title: '清空学习记录', body: h('p', '会删除 ' + RL.account.displayName(a) + ' 的生词、进度、统计和导入的文章，无法恢复。开启了同步的话，其他设备上的也会被清空。'),
          actions: [h('button.btn', { type: 'button', onclick: () => close() }, '取消'), h('button.btn.danger', { type: 'button', onclick: async () => { await store.resetAll(); close(); } }, '清空')] });
      } }, '清空'))));
  }
  const fmtBytes = (n) => (n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.round(n / 1e3) + ' KB');

  // ---- 关于 ---------------------------------------------------------------
  function about(pane) {
    pane.appendChild(h('div.set-hero', h('div.brand-mark', '长读'), h('div', h('b', '长读 LongRead'), h('p', '在长文章里学四六级和考研词汇。'))));
    pane.appendChild(group('项目',
      row('代码', h('span.row', h('a', { href: SITE.github, target: '_blank', rel: 'noopener' }, 'GitHub'), h('a', { href: SITE.gitee, target: '_blank', rel: 'noopener' }, 'Gitee'))),
      row('快捷键', h('span.muted', '查词 Ctrl/⌘+K，设置 Ctrl/⌘+,'))));
    const lexicon = RL.lexicon && RL.lexicon.sources ? RL.lexicon.sources : [];
    const src = h('ul.src-list',
      h('li', h('a', { href: 'https://github.com/skywind3000/ECDICT', target: '_blank', rel: 'noopener' }, 'ECDICT'), ' 词库、中文释义、英式音标、考试标签（MIT）'),
      lexicon.map((x) => h('li', h('a', { href: x.url, target: '_blank', rel: 'noopener' }, x.name), ' ' + x.use + '（' + x.license + '）')),
      h('li', h('a', { href: 'https://www.gutenberg.org/', target: '_blank', rel: 'noopener' }, 'Project Gutenberg'), ' 小说与论著（公有领域）'),
      h('li', h('a', { href: 'https://newsinhealth.nih.gov/', target: '_blank', rel: 'noopener' }, 'NIH News in Health'), ' 健康科普（无版权限制）'),
      h('li', h('a', { href: 'https://en.wikipedia.org/', target: '_blank', rel: 'noopener' }, 'English Wikipedia'), ' 说明文节选（CC BY-SA 4.0）'),
      h('li', '名言：出自各家原著，英译多用公有领域旧译本'),
      h('li', '仿真阅读、语法课、名言的中文译文：自己写的'));
    pane.appendChild(group('素材来源', src));
    const texts = h('details.src-more', h('summary', '每篇读物的出处'));
    const ul = h('ul.src-list');
    ((window.RL_DATA && window.RL_DATA.texts) || []).forEach((t) => {
      ul.appendChild(h('li', t.url ? h('a', { href: t.url, target: '_blank', rel: 'noopener' }, t.title) : h('span', t.title), h('span.muted', ' ' + t.license)));
    });
    texts.appendChild(ul);
    pane.appendChild(texts);
  }

  RL.openSettings = open;
})();
