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
    const A = RL.account;
    if (a.guest) {
      pane.appendChild(h('div.set-hero', ui.avatar(a, 52), h('div', h('b', '游客'), h('p', '记录只存在这台设备上')),
        h('div.row', h('button.btn.primary', { type: 'button', onclick: () => A.createFlow({ promote: true }) }, '创建账号'),
          h('button.btn', { type: 'button', onclick: () => A.loginFlow() }, '登录'))));
    } else {
      pane.appendChild(h('div.set-hero', ui.avatar(a, 52),
        h('div.grow',
          h('div.hero-name', h('b', a.name), h('button.icon-btn.sm', { type: 'button', 'aria-label': '改名字和颜色', title: '改名字和颜色', html: icon('pen', 16), onclick: () => A.profileFlow(a) })),
          h('p' + (A.inTrouble(a) ? '.warn-text' : ''), A.statusLine(a)))));
      pane.appendChild(group('', row('密码', h('div.row', h('span.muted', a.pw ? '已设置' : '未设置'),
        h('button.btn.small', { type: 'button', onclick: () => passwordFlow(a) }, a.pw ? '修改' : '设置')))));
    }

    // 云同步
    if (!a.guest) {
      if (a.cloud) {
        const err = A.inTrouble(a)
          ? h('div', h('p.set-err', st.error), st.detail ? h('details.set-detail', h('summary', '详情'), h('p', st.detail)) : null) : null;
        const syncBtn = (primary) => h('button.btn.small' + (primary ? '.primary' : ''), { type: 'button', disabled: st.busy, onclick: () => RL.sync.now() },
          h('span', { html: icon('sync', 14) }), st.busy ? '同步中…' : '立即同步');
        let acts;
        if (st.state === 'locked') acts = h('button.btn.small.primary', { type: 'button', onclick: () => A.unlockFlow() }, '输入密码');
        else if (st.state === 'oldkey') {
          acts = [h('button.btn.small' + (st.canOld ? '' : '.primary'), { type: 'button', onclick: () => overwriteFlow(a) }, '用本机数据覆盖'),
            st.canOld ? h('button.btn.small.primary', { type: 'button', onclick: () => A.oldPasswordFlow() }, '输入旧密码') : null];
        } else if (A.tokenBad()) acts = [syncBtn(false), h('button.btn.small.primary', { type: 'button', onclick: () => A.tokenFlow() }, '更换令牌')];
        else acts = syncBtn(false);
        pane.appendChild(group('云同步',
          row('存放位置', h('a', { href: 'https://gitee.com/' + a.cloud.owner + '/' + a.cloud.repo, target: '_blank', rel: 'noopener' }, 'Gitee · ' + a.cloud.owner + '/' + a.cloud.repo)),
          row('状态', h('div.row', acts), A.statusLine(a)),
          err,
          row('断开同步', h('button.btn.small', { type: 'button', onclick: () => disconnectFlow(a) }, '断开'))));
      } else {
        pane.appendChild(group('云同步', row('同步到 Gitee', h('button.btn.small.primary', { type: 'button', onclick: () => A.connectFlow() }, '开启'))));
      }
    }

    // 这台设备上的账号。不是当前的可以切换，也可以从这台设备上移除
    const list = h('div.acct-list');
    acc.list().forEach((x) => {
      const isMe = x.id === a.id;
      list.appendChild(h('div.acct-row' + (isMe ? '.on' : ''),
        ui.avatar(x, 30),
        h('div.grow', h('b', A.displayName(x), x.pw ? h('span.acct-lock', { html: icon('lock', 12) }) : null), h('span', x.cloud ? '已开启同步' : '只在本机')),
        isMe ? h('span.tag', '当前') : [
          h('button.btn.small', { type: 'button', onclick: () => A.switchFlow(x) }, '切换'),
          h('button.icon-btn.sm.acct-del', { type: 'button', 'aria-label': '移除 ' + A.displayName(x), title: '从这台设备移除', html: icon('trash', 16), onclick: () => A.removeFlow(x) })]));
    });
    pane.appendChild(group('这台设备上的账号', list, h('div.set-actions',
      h('button.btn.small', { type: 'button', onclick: () => A.addFlow() }, h('span', { html: icon('plus', 14) }), '添加账号'),
      a.guest ? null : h('button.btn.small.ghost', { type: 'button', onclick: () => A.signOut(a) }, '退出登录'))));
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

  // 设置、修改或取消密码。取消密码要点下面的链接切过去，不再靠“新密码留空”
  function passwordFlow(a) {
    if (!store.secure.available) { ui.toast('当前地址不安全（http），不能设置密码'); return; }
    const old = ui.pwInput({ autocomplete: 'current-password', placeholder: '原密码' });
    const nw = ui.pwInput({ autocomplete: 'new-password', placeholder: '至少 4 位' });
    const err = h('p.form-err', { hidden: true });
    const fail = (msg) => { err.textContent = msg; err.hidden = false; };
    const title = h('h2', a.pw ? '修改密码' : '设置密码');
    const newField = h('label.field', h('span.f-label', '新密码'), nw.wrap, h('span.f-note', '忘了密码就找不回云端数据'));
    const dropNote = h('p.f-lead', { hidden: true }, a.cloud ? '云端的数据会改成不加密的。' : '切换到这个账号时不用再输入密码。');
    const go = h('button.btn.primary.wide', { type: 'button' }, '保存');
    let removing = false;
    const toggle = a.pw ? h('button.linkish.center-link', { type: 'button' }, '不再使用密码') : null;
    if (toggle) {
      toggle.addEventListener('click', () => {
        removing = !removing;
        newField.hidden = removing;
        dropNote.hidden = !removing;
        title.textContent = removing ? '取消密码' : '修改密码';
        go.textContent = removing ? '取消密码' : '保存';
        go.className = 'btn wide ' + (removing ? 'danger' : 'primary');
        toggle.textContent = removing ? '改用新密码' : '不再使用密码';
        err.hidden = true;
        old.focus();
      });
    }
    let close = null;
    const save = async () => {
      const next = removing ? '' : nw.value;
      if (!removing && next.length < 4) { fail('密码至少 4 位'); nw.focus(); return; }
      if (go.disabled) return;
      go.disabled = true;
      try {
        await acc.setPassword(a.id, old.value, next);
        close();
        ui.toast(next ? '密码已更新' : '已取消密码');
        if (a.cloud) RL.sync.full();
      } catch (e) {
        fail(e.message || String(e));
        if (a.pw) old.select();
      } finally {
        go.disabled = false;
      }
    };
    go.addEventListener('click', save);
    [old, nw].forEach((el) => el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } }));
    close = ui.modal({
      body: h('div.acct-form', title, dropNote,
        a.pw ? h('label.field', h('span.f-label', '原密码'), old.wrap) : null,
        newField, err, go, toggle),
      noFocus: true, cls: 'form-modal',
    });
    setTimeout(() => (a.pw ? old : nw).focus(), 30);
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
      row('高亮哪些词', seg(Object.keys(LIST_NAME).map((k) => [k, LIST_NAME[k]]), cfg.targets, (k) => {
        let t = cfg.targets.slice();
        if (t.includes(k)) t = t.filter((x) => x !== k); else t.push(k);
        if (!t.length) { ui.toast('至少保留一个'); return; }
        set('targets', t);
      }, true)),
      row('已经认识', seg([[1, '初中'], [2, '高中'], [3, '四级'], [4, '六级']], cfg.baseline, (v) => set('baseline', v)))));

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
