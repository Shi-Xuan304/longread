/* 账号：左下角的账号按钮和菜单、首次打开的欢迎页、创建 / 登录 / 切换 / 退出，以及开启云同步 */
(function () {
  'use strict';
  const RL = (window.RL = window.RL || {});
  const { h, icon } = RL.ui;
  const ui = RL.ui;
  const store = RL.store;
  const acc = store.accounts;

  const TOKEN_PAGE = 'https://gitee.com/profile/personal_access_tokens';
  const LISTS = [['cet4', '大学英语四级', '约 3,800 词'], ['cet6', '大学英语六级', '约 5,400 词'], ['ky', '考研英语', '约 4,800 词']];
  const BASES = [[1, '初中词汇', '高中以上的词都标出来'], [2, '高中词汇', '只标高考范围以外的'], [3, '四级词汇', '已过四级'], [4, '六级词汇', '已过六级']];

  // ---- 状态文字 -----------------------------------------------------------
  function ago(ts) {
    const d = Date.now() - ts;
    if (d < 60000) return '刚刚';
    if (d < 3600000) return Math.round(d / 60000) + ' 分钟前';
    if (d < 86400000) return Math.round(d / 3600000) + ' 小时前';
    const t = new Date(ts);
    return (t.getMonth() + 1) + ' 月 ' + t.getDate() + ' 日';
  }
  function statusLine(a) {
    if (!a || a.guest) return '只保存在本机';
    if (!a.cloud) return '未开启同步';
    const s = RL.sync.status;
    if (s.busy) return '正在同步…';
    if (s.state === 'offline') return '离线，联网后自动同步';
    if (s.state === 'locked') return '需要输入密码';
    if (s.state === 'oldkey') return s.canOld ? '需要旧密码' : '云端数据解不开';
    if (s.state === 'error') return '同步出错';
    return s.last ? '已同步 · ' + ago(s.last) : '已开启同步';
  }
  const displayName = (a) => (!a ? '' : a.guest ? '游客' : a.name);

  // ---- 左下角的账号按钮 ---------------------------------------------------
  const buttons = new Set();
  function drawButton(btn) {
    const a = acc.active();
    btn.textContent = '';
    btn.appendChild(ui.avatar(a, 30));
    btn.appendChild(h('span.acct-text', h('b', displayName(a)), h('span', statusLine(a))));
    btn.appendChild(h('span.acct-more', { html: icon('more', 16) }));
    const s = RL.sync.status;
    btn.classList.toggle('warn', !!(a && a.cloud && ['error', 'locked', 'oldkey'].includes(s.state)));
    btn.title = s.error || '';
  }
  function button() {
    const btn = h('button.acct-btn', { type: 'button', 'aria-label': '账号与设置', onclick: () => menu(btn) });
    drawButton(btn);
    buttons.add(btn);
    return btn;
  }
  function mobileButton() {
    const btn = h('button.m-avatar', { type: 'button', 'aria-label': '账号与设置', onclick: () => menu(btn) });
    btn.appendChild(ui.avatar(acc.active(), 32));
    return btn;
  }
  function refreshButtons() { buttons.forEach((b) => { if (b.isConnected) drawButton(b); else buttons.delete(b); }); }
  store.on((t) => { if (t === 'accounts' || t === 'account') refreshButtons(); });
  setInterval(refreshButtons, 60000);
  RL.sync && RL.sync.on && setTimeout(() => RL.sync.on(refreshButtons), 0);

  // ---- 账号菜单 -----------------------------------------------------------
  function menu(anchor) {
    const a = acc.active();
    const box = h('div.acct-menu');
    box.appendChild(h('div.am-head', ui.avatar(a, 38), h('div', h('b', displayName(a)), h('span', statusLine(a)))));
    const items = h('div.am-items');
    const narrow = window.matchMedia('(max-width: 820px)').matches;
    items.appendChild(ui.menuItem('gear', '设置', () => RL.openSettings(), narrow ? null : /Mac/.test(navigator.platform) ? '⌘,' : 'Ctrl+,'));
    if (narrow) items.appendChild(ui.menuItem('chart', '学习进度', () => { location.hash = '#/progress'; }));
    if (a.guest) {
      items.appendChild(ui.menuItem('plus', '创建账号', () => createFlow({ promote: true })));
      items.appendChild(ui.menuItem('cloud', '登录已有账号', () => loginFlow()));
    } else if (a.cloud) {
      items.appendChild(ui.menuItem('sync', '立即同步', () => RL.sync.now()));
    } else {
      items.appendChild(ui.menuItem('cloud', '开启云同步', () => connectFlow()));
    }
    box.appendChild(items);
    // 游客上面已经有“创建账号”“登录已有账号”，这里只在有别的账号时列出来
    const others = acc.list().filter((x) => x.id !== a.id);
    if (others.length || !a.guest) {
      const sw = h('div.am-items');
      if (others.length) sw.appendChild(h('div.am-sub', '切换账号'));
      others.forEach((x) => sw.appendChild(h('button.menu-item.am-acct', { type: 'button', onclick: () => { ui.closePopovers(); switchFlow(x); } },
        ui.avatar(x, 22), h('span.mi-label', displayName(x)), x.pw ? h('span.mi-extra', { html: icon('lock', 13) }) : null)));
      if (!a.guest) sw.appendChild(ui.menuItem('users', '添加账号', () => addFlow()));
      box.appendChild(sw);
    }
    if (!a.guest) {
      const out = h('div.am-items');
      out.appendChild(ui.menuItem('logout', '退出登录', () => signOut(a)));
      box.appendChild(out);
    }
    ui.popover(anchor, box, { title: '账号', cls: 'acct-pop' });
  }

  // ---- 公用的小表单 -------------------------------------------------------
  function field(label, input, note) {
    return h('label.field', h('span.f-label', label), input, note ? h('span.f-note', note) : null);
  }
  const textInput = (attrs) => h('input', Object.assign({ type: 'text', autocomplete: 'off', spellcheck: 'false' }, attrs));
  function busyButton(btn, fn) {
    return async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      const old = btn.textContent;
      btn.textContent = '请稍候…';
      try { await fn(); } finally { btn.disabled = false; btn.textContent = old; }
    };
  }
  const errLine = () => h('p.form-err', { hidden: true });
  const showErr = (el, msg) => { el.textContent = msg; el.hidden = !msg; };

  // ---- 学习目标（新账号、游客第一次用） ----------------------------------
  function goalsStep(body, done) {
    const pick = { targets: store.settings.targets.slice(), baseline: store.settings.baseline };
    const targets = h('div.ob-options');
    LISTS.forEach(([k, name, note]) => targets.appendChild(h('button.ob-opt' + (pick.targets.includes(k) ? '.on' : ''), { type: 'button', onclick: (e) => {
      if (pick.targets.includes(k)) { if (pick.targets.length > 1) pick.targets = pick.targets.filter((x) => x !== k); } else pick.targets.push(k);
      e.currentTarget.classList.toggle('on', pick.targets.includes(k));
    } }, h('b', name), h('span', note))));
    const base = h('div.ob-options');
    BASES.forEach(([v, name, note]) => base.appendChild(h('button.ob-opt' + (pick.baseline === v ? '.on' : ''), { type: 'button', onclick: (e) => {
      pick.baseline = v;
      [...base.children].forEach((c) => c.classList.remove('on'));
      e.currentTarget.classList.add('on');
    } }, h('b', name), h('span', note))));
    body.textContent = '';
    body.appendChild(h('div.onboard',
      h('h3', '在准备哪个考试？'), targets,
      h('h3', '哪些词已经认识？'), base,
      h('div.ob-foot', h('button.btn.primary', { type: 'button', onclick: () => {
        store.setSetting('targets', pick.targets);
        store.setSetting('baseline', pick.baseline);
        store.setSetting('onboarded', true);
        done();
      } }, '开始'))));
  }

  // ---- 欢迎页 -------------------------------------------------------------
  let welcoming = false;
  function welcome() {
    if (welcoming) return;
    welcoming = true;
    const a = acc.active();
    const body = h('div.welcome');
    let close = null;
    const finish = () => { welcoming = false; if (close) close(); RL.rerender && RL.rerender(); };
    const fresh = a.guest && !Object.keys(store.state.words).length && !Object.keys(store.state.progress).length;
    if (!a.guest || !fresh) {
      goalsStep(body, finish);
    } else {
      body.appendChild(h('div.wl-brand', '长读'));
      body.appendChild(h('p.wl-sub', '在长文章里学四六级和考研词汇'));
      body.appendChild(h('div.wl-actions',
        h('button.btn.primary.wide', { type: 'button', onclick: () => createForm(body, { promote: true }, () => goalsStep(body, finish)) }, '创建账号'),
        h('button.btn.wide', { type: 'button', onclick: () => loginForm(body, { guestId: a.id }, finish) }, '登录已有账号'),
        h('button.linkish', { type: 'button', onclick: () => goalsStep(body, finish) }, '先用游客身份')));
    }
    close = ui.modal({ body, sticky: true, noFocus: true, cls: 'welcome-modal' });
  }

  // ---- 创建账号 -----------------------------------------------------------
  function createForm(body, opts, done) {
    const name = textInput({ maxlength: 24, placeholder: '比如：小林' });
    const pw = h('input', { type: 'password', autocomplete: 'new-password', placeholder: '可以不设' });
    const err = errLine();
    const go = h('button.btn.primary.wide', { type: 'submit' }, opts.promote ? '创建' : '创建并切换');
    const form = h('form.acct-form',
      h('h2', '创建账号'),
      field('名字', name),
      store.secure.available ? field('密码', pw, '设了密码，切换到这个账号要输入；云端数据会加密，忘了就找不回来。') : null,
      err, go);
    form.addEventListener('submit', (e) => { e.preventDefault(); });
    go.addEventListener('click', busyButton(go, async () => {
      const n = name.value.trim();
      if (!n) { showErr(err, '请填一个名字'); name.focus(); return; }
      if (pw.value && pw.value.length < 4) { showErr(err, '密码至少 4 位'); pw.focus(); return; }
      try {
        if (opts.promote) {
          await acc.promote(n, pw.value);
          done();
        } else {
          const a = await acc.create({ name: n, password: pw.value });
          done();
          await acc.switchTo(a.id, pw.value);
        }
      } catch (e2) {
        showErr(err, e2.message || String(e2));
      }
    }));
    body.textContent = '';
    body.appendChild(form);
    setTimeout(() => name.focus(), 30);
  }
  function createFlow(opts) {
    const body = h('div');
    let close = null;
    createForm(body, opts || {}, () => { if (close) close(); ui.toast('账号已创建'); });
    close = ui.modal({ body, noFocus: true, cls: 'form-modal' });
  }

  // ---- 登录（通过 Gitee 同步找回账号） ------------------------------------
  function tokenSteps() {
    return h('ol.steps',
      h('li', '打开 Gitee 的', h('a', { href: TOKEN_PAGE, target: '_blank', rel: 'noopener' }, '私人令牌页面'), '，点“生成新令牌”。'),
      h('li', '描述随便填，权限勾选 projects，提交。'),
      h('li', '复制生成的令牌，粘贴到下面。'));
  }

  function loginForm(body, opts, done) {
    const token = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: '粘贴 Gitee 私人令牌' });
    const err = errLine();
    const next = h('button.btn.primary.wide', { type: 'button' }, '下一步');
    const fileInput = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
    body.textContent = '';
    body.appendChild(h('div.acct-form',
      h('h2', '登录'),
      h('p.f-lead', '账号数据存在你自己的 Gitee 私有仓库里。'),
      tokenSteps(),
      field('令牌', token),
      err, next,
      h('button.linkish.center-link', { type: 'button', onclick: () => fileInput.click() }, '用备份文件恢复'), fileInput));
    setTimeout(() => token.focus(), 30);

    fileInput.addEventListener('change', () => {
      const f = fileInput.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const parsed = store.parseBackup(reader.result);
          const a = await acc.create({ name: parsed.name || '恢复的账号', data: parsed.data });
          await acc.switchTo(a.id);
          if (opts.guestId) await dropIfEmpty(opts.guestId);
          done();
          ui.toast('已从备份恢复');
        } catch (e) {
          showErr(err, '恢复失败：' + (e.message || e));
        }
      };
      reader.readAsText(f);
    });

    next.addEventListener('click', busyButton(next, async () => {
      if (!token.value.trim()) { showErr(err, '请先粘贴令牌'); return; }
      let found;
      try {
        found = await RL.sync.discover(token.value, false);
      } catch (e) {
        showErr(err, e.message || String(e));
        return;
      }
      if (!found.accounts.length) {
        showErr(err, 'Gitee 账号 ' + found.login + ' 下还没有长读的同步数据。先在原来的设备上开启云同步，或者直接创建新账号。');
        return;
      }
      pickAccount(body, found, opts, done);
    }));
  }

  function pickAccount(body, found, opts, done) {
    body.textContent = '';
    const list = h('div.pick-list');
    found.accounts.forEach((ra) => list.appendChild(h('button.pick', { type: 'button', onclick: () => enterAccount(body, found, ra, opts, done) },
      ui.avatar(ra, 34), h('span.pick-name', ra.name), ra.pw ? h('span.pick-lock', { html: icon('lock', 14) }) : null)));
    body.appendChild(h('div.acct-form', h('h2', '选择账号'), h('p.f-lead', 'Gitee：' + found.name), list));
  }

  function enterAccount(body, found, ra, opts, done) {
    const pw = h('input', { type: 'password', autocomplete: 'current-password', placeholder: '密码' });
    const err = errLine();
    const go = h('button.btn.primary.wide', { type: 'button' }, '登录');
    const run = busyButton(go, async () => {
      try {
        await RL.sync.login(found, ra, pw.value);
        if (opts.guestId) await dropIfEmpty(opts.guestId);
        done();
        ui.toast('已登录 ' + ra.name);
      } catch (e) {
        showErr(err, e.message || String(e));
      }
    });
    go.addEventListener('click', run);
    if (!ra.pw) { body.textContent = ''; body.appendChild(h('div.acct-form', h('h2', ra.name), h('p.f-lead', '正在下载学习记录…'), err)); run(); return; }
    pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
    body.textContent = '';
    body.appendChild(h('div.acct-form', h('div.pick-head', ui.avatar(ra, 44), h('h2', ra.name)), field('密码', pw), err, go));
    setTimeout(() => pw.focus(), 30);
  }

  // 第一次打开就登录时，那个自动建的空游客账号用不上，删掉
  async function dropIfEmpty(id) {
    const g = acc.find(id);
    if (g && g.guest && acc.active().id !== id) await acc.remove(id);
  }

  function loginFlow() {
    const body = h('div');
    let close = null;
    loginForm(body, {}, () => { if (close) close(); });
    close = ui.modal({ body, noFocus: true, cls: 'form-modal' });
  }

  function addFlow() {
    let close = null;
    const body = h('div.acct-form',
      h('h2', '添加账号'),
      h('button.btn.primary.wide', { type: 'button', onclick: () => { close(); createFlow({}); } }, '创建新账号'),
      h('button.btn.wide', { type: 'button', onclick: () => { close(); loginFlow(); } }, '登录已有账号'));
    close = ui.modal({ body, noFocus: true, cls: 'form-modal' });
  }

  // ---- 切换账号 -----------------------------------------------------------
  function switchFlow(a) {
    if (!a.pw) { acc.switchTo(a.id).catch((e) => ui.toast(e.message)); return; }
    const pw = h('input', { type: 'password', autocomplete: 'current-password', placeholder: '密码' });
    const err = errLine();
    const go = h('button.btn.primary.wide', { type: 'button' }, '进入');
    let close = null;
    const run = busyButton(go, async () => {
      try { await acc.switchTo(a.id, pw.value); close(); } catch (e) { showErr(err, e.message || String(e)); pw.select(); }
    });
    go.addEventListener('click', run);
    pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
    close = ui.modal({ body: h('div.acct-form', h('div.pick-head', ui.avatar(a, 44), h('h2', a.name)), field('密码', pw), err, go), noFocus: true, cls: 'form-modal' });
    setTimeout(() => pw.focus(), 30);
  }

  // 重新输入密码（同步提示需要密码时）
  function unlockFlow() {
    const a = acc.active();
    const pw = h('input', { type: 'password', autocomplete: 'current-password', placeholder: '密码' });
    const err = errLine();
    const go = h('button.btn.primary.wide', { type: 'button' }, '确定');
    let close = null;
    const run = busyButton(go, async () => {
      if (!(await acc.unlock(a.id, pw.value))) { showErr(err, '密码不对'); pw.select(); return; }
      close();
      RL.sync.now();
    });
    go.addEventListener('click', run);
    pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
    close = ui.modal({ body: h('div.acct-form', h('h2', '输入密码'), h('p.f-lead', '同步 ' + a.name + ' 的加密数据需要密码。'), field('密码', pw), err, go), noFocus: true, cls: 'form-modal' });
    setTimeout(() => pw.focus(), 30);
  }

  // 云端还有改密码之前的旧数据：输入旧密码解开，再用现在的密码重新加密
  function oldPasswordFlow() {
    const pw = h('input', { type: 'password', autocomplete: 'off', placeholder: '以前的密码' });
    const err = errLine();
    const go = h('button.btn.primary.wide', { type: 'button' }, '确定');
    let close = null;
    const run = busyButton(go, async () => {
      const r = await RL.sync.oldPassword(pw.value);
      if (r === 'none') { showErr(err, '没有找到旧密码的记录，只能用本机数据覆盖云端'); return; }
      if (r === 'still') { showErr(err, '旧密码对了，但云端还有数据解不开。只在这台设备上用过的话，用本机数据覆盖就行。'); return; }
      if (r === 'error') { showErr(err, RL.sync.status.error || '同步出错'); return; }
      if (!r) { showErr(err, '旧密码不对'); pw.select(); return; }
      close();
      ui.toast('已解开，同步恢复正常');
    });
    go.addEventListener('click', run);
    pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); });
    close = ui.modal({ body: h('div.acct-form', h('h2', '输入旧密码'), h('p.f-lead', '云端有数据是用改之前的密码加密的。解开以后会换成现在的密码重新加密。'), field('旧密码', pw), err, go), noFocus: true, cls: 'form-modal' });
    setTimeout(() => pw.focus(), 30);
  }

  // ---- 退出登录 -----------------------------------------------------------
  function signOut(a) {
    let close = null;
    const download = () => {
      const blob = new Blob([store.exportAll()], { type: 'application/json' });
      const link = h('a', { href: URL.createObjectURL(blob), download: 'longread-' + (a.name || 'backup') + '-' + store.dayKey() + '.json' });
      document.body.appendChild(link); link.click(); link.remove();
    };
    const go = h('button.btn.danger', { type: 'button' }, '退出登录');
    go.addEventListener('click', busyButton(go, async () => {
      if (a.cloud) { try { await RL.sync.now(); } catch (e) { /* 尽力而为 */ } }
      await acc.remove(a.id);
      close();
      ui.toast('已退出 ' + a.name);
    }));
    const msg = a.cloud
      ? '这台设备上 ' + a.name + ' 的数据会被清除，云端的还在，以后可以再登录。'
      : a.name + ' 没有开启同步，退出后这台设备上的记录就没有了。建议先导出备份。';
    close = ui.modal({
      title: '退出登录',
      body: h('p', msg),
      actions: [h('button.btn', { type: 'button', onclick: () => close() }, '取消'), a.cloud ? null : h('button.btn', { type: 'button', onclick: download }, '导出备份'), go],
    });
  }

  // ---- 开启云同步 ---------------------------------------------------------
  function connectFlow() {
    const a = acc.active();
    if (a.guest) { createFlow({ promote: true }); return; }
    const token = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: '粘贴 Gitee 私人令牌' });
    const err = errLine();
    const go = h('button.btn.primary.wide', { type: 'button' }, '开启同步');
    let close = null;
    go.addEventListener('click', busyButton(go, async () => {
      if (!token.value.trim()) { showErr(err, '请先粘贴令牌'); return; }
      try {
        const found = await RL.sync.connect(token.value);
        close();
        ui.toast('同步已开启，数据存在 Gitee 仓库 ' + found.login + '/' + RL.sync.REPO);
      } catch (e) {
        showErr(err, e.message || String(e));
      }
    }));
    close = ui.modal({
      body: h('div.acct-form', h('h2', '开启云同步'),
        h('p.f-lead', '数据会存到你 Gitee 上的私有仓库 ' + RL.sync.REPO + '（没有就自动建一个）。在另一台设备上用同一个令牌登录，就能接着学。'),
        tokenSteps(), field('令牌', token, '令牌只保存在这台设备上。'), err, go),
      noFocus: true, cls: 'form-modal',
    });
    setTimeout(() => token.focus(), 30);
  }

  RL.account = { button, mobileButton, menu, welcome, createFlow, loginFlow, addFlow, switchFlow, unlockFlow, oldPasswordFlow, signOut, connectFlow, statusLine, displayName, ago };
})();
