/* 应用入口：外观、路由、导航、首次使用引导 */
(function () {
  'use strict';
  const RL = window.RL;
  const { h, icon } = RL.ui;
  const ui = RL.ui;
  const store = RL.store;

  const NAV = [
    ['library', '书架', 'book'],
    ['review', '复习', 'cards'],
    ['words', '生词本', 'list'],
    ['grammar', '语法', 'grammar'],
    ['me', '我的', 'user'],
  ];
  const ROUTES = { library: 'library', read: 'reader', review: 'review', words: 'words', grammar: 'grammar', me: 'me' };
  let current = null;

  RL.applyAppearance = function () {
    const cfg = store.settings;
    const root = document.documentElement;
    const dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = cfg.theme === 'auto' ? (dark ? 'dark' : 'light') : cfg.theme;
    root.style.setProperty('--read-size', cfg.fontSize + 'px');
    root.style.setProperty('--read-lh', cfg.lineHeight);
    // 手机浏览器的地址栏、状态栏跟着主题变色
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = getComputedStyle(root).getPropertyValue('--bg').trim() || '#f5f5f7';
  };
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', RL.applyAppearance);
  }

  RL.updateBadge = function () {
    const n = store.dueCount();
    document.querySelectorAll('.nav-badge').forEach((el) => { el.textContent = n > 99 ? '99+' : n; el.hidden = !n; });
  };

  function buildNav() {
    const nav = document.getElementById('nav');
    nav.appendChild(h('a.brand', { href: '#/library' }, h('b', '长读'), h('span', 'LongRead')));
    const links = h('div.nav-links');
    NAV.forEach(([route, label, ic]) => {
      links.appendChild(h('a', { href: '#/' + route, dataset: { route } }, h('span', { html: icon(ic, 20) }), h('span.nav-label', label),
        route === 'review' ? h('i.nav-badge', { hidden: true }) : null));
    });
    nav.appendChild(links);
    nav.appendChild(h('p.nav-foot', '在长阅读里', h('br'), '学四六级考研单词'));
  }

  function route() {
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    const name = ROUTES[parts[0]] ? parts[0] : 'library';
    const view = RL.views[ROUTES[name]];
    const root = document.getElementById('view');
    if (current && current.unmount) current.unmount();
    ui.closeModals();
    root.textContent = '';
    root.className = 'view view-' + name;
    document.body.classList.toggle('reading', name === 'read');
    document.querySelectorAll('#nav a[data-route]').forEach((a) => a.classList.toggle('on', a.dataset.route === (name === 'read' ? 'library' : name)));
    current = view;
    const text = name === 'read' && RL.findText ? RL.findText(parts[1]) : null;
    const label = text ? text.titleZh || text.title : (NAV.find((n) => n[0] === name) || [])[1];
    document.title = (label ? label + ' · ' : '') + '长读 LongRead';
    try {
      view.mount(root, parts.slice(1));
    } catch (err) {
      console.error(err);
      root.appendChild(h('div.empty', h('h2', '页面出错了'), h('p.muted', String(err && err.message || err)), h('a.btn', { href: '#/library' }, '回到书架')));
    }
    if (name !== 'read') window.scrollTo(0, 0);
    RL.updateBadge();
  }

  function onboarding() {
    const pick = { targets: ['cet4'], baseline: 1 };
    const targets = h('div.ob-options');
    [['cet4', '大学英语四级', '约 3,800 词'], ['cet6', '大学英语六级', '约 5,400 词'], ['ky', '考研英语', '约 4,800 词']].forEach(([k, name, note]) => {
      const b = h('button.ob-opt' + (pick.targets.includes(k) ? '.on' : ''), { onclick: () => {
        if (pick.targets.includes(k)) { if (pick.targets.length > 1) pick.targets = pick.targets.filter((x) => x !== k); } else pick.targets.push(k);
        [...targets.children].forEach((c, i) => c.classList.toggle('on', pick.targets.includes(['cet4', 'cet6', 'ky'][i])));
      } }, h('b', name), h('span', note));
      targets.appendChild(b);
    });
    const base = h('div.ob-options');
    [[1, '初中词汇', '高中及以上的词都标出来'], [2, '高中词汇', '只标高考范围以外的词'], [3, '四级词汇', '已过四级，备考六级或考研'], [4, '六级词汇', '已过六级，备考考研']].forEach(([v, name, note]) => {
      base.appendChild(h('button.ob-opt' + (pick.baseline === v ? '.on' : ''), { onclick: (e) => {
        pick.baseline = v;
        [...base.children].forEach((c) => c.classList.remove('on'));
        e.currentTarget.classList.add('on');
      } }, h('b', name), h('span', note)));
    });
    const body = h('div.onboard',
      h('p.lead', '长读把四六级和考研词汇标在真实的长文章里。你读文章，点生词，它们就进入生词本并按记忆曲线安排复习；句子里的语法点可以直接跳到对应的语法课。'),
      h('h3', '你在准备哪个考试？', h('span.muted', '（可多选）')), targets,
      h('h3', '哪些词你已经基本认识？'), base,
      h('p.muted.tiny', '起点以内的词不会高亮。之后随时可以在“我的”里调整。'));
    let close;
    const go = h('button.btn.primary', { onclick: () => {
      store.setSetting('targets', pick.targets);
      store.setSetting('baseline', pick.baseline);
      store.setSetting('onboarded', true);
      close();
      route();
    } }, '开始阅读');
    close = ui.modal({ title: '欢迎使用长读', body, actions: [go], sticky: true, noFocus: true });
  }

  // 离线支持（sw.js）只在正式网址（https）上启用。本机调试时不启用，免得改了文件还拿到存下来的旧版
  const canOffline = 'serviceWorker' in navigator && 'caches' in window && location.protocol === 'https:';
  if (canOffline) window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
  // 返回 null（这里用不了）/ 'ready'（全部文件已存到这台设备）/ 'pending'（还在存）
  RL.offlineState = async function () {
    if (!canOffline) return null;
    try {
      const saved = await (await caches.open('longread')).match(new URL('index.html', location.href.split('#')[0]).href);
      return saved ? 'ready' : 'pending';
    } catch (e) {
      return null;
    }
  };

  function start() {
    RL.applyAppearance();
    buildNav();
    window.addEventListener('hashchange', route);
    store.on((type) => { if (type === 'word' || type === 'words') RL.updateBadge(); });
    route();
    if (!store.settings.onboarded) onboarding();
  }

  if (!window.RL_DATA || !window.RL_DATA.dict) {
    document.getElementById('view').innerHTML = '<div class="empty"><h2>缺少词库数据</h2><p class="muted">没有找到 data/dict.js。请按 README 的说明运行 tools/build_dict.py 生成词库。</p></div>';
  } else {
    start();
  }
})();
