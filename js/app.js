/* 应用入口：启动、路由、侧边栏、快捷键、学习计时 */
(function () {
  'use strict';
  const RL = window.RL;
  const { h, icon } = RL.ui;
  const ui = RL.ui;
  const store = RL.store;

  const NAV = [
    ['library', '书架', 'book'],
    ['dict', '词典', 'search'],
    ['review', '复习', 'cards'],
    ['words', '生词本', 'list'],
    ['grammar', '语法', 'grammar'],
    ['progress', '进度', 'chart'],
  ];
  const ROUTES = { library: 'library', read: 'reader', review: 'review', words: 'words', grammar: 'grammar', dict: 'dict', progress: 'progress' };
  const LEARNING = new Set(['read', 'review', 'grammar', 'dict', 'words']);   // 停留在这些页面才计入学习时长
  let current = null;
  let routeName = 'library';

  RL.applyAppearance = function () {
    const cfg = store.settings;
    const root = document.documentElement;
    const dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = cfg.theme === 'auto' ? (dark ? 'dark' : 'light') : cfg.theme;
    root.style.setProperty('--read-size', cfg.fontSize + 'px');
    root.style.setProperty('--read-lh', cfg.lineHeight);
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

  // ---- 侧边栏 -------------------------------------------------------------
  let recentBox = null;
  function buildNav() {
    const nav = document.getElementById('nav');
    nav.textContent = '';
    nav.appendChild(h('div.nav-top',
      h('a.brand', { href: '#/library' }, '长读'),
      h('button.nav-search', { type: 'button', title: '查词（Ctrl+K）', onclick: () => RL.lookup.open() },
        h('span', { html: icon('search', 15) }), h('span', '查词'), h('kbd', /Mac/.test(navigator.platform) ? '⌘K' : 'Ctrl K'))));
    const links = h('div.nav-links');
    NAV.forEach(([r, label, ic]) => {
      links.appendChild(h('a', { href: '#/' + r, dataset: { route: r } }, h('span.nav-ico', { html: icon(ic, 19) }), h('span.nav-label', label),
        r === 'review' ? h('i.nav-badge', { hidden: true }) : null));
    });
    nav.appendChild(links);
    recentBox = h('div.nav-recent');
    nav.appendChild(recentBox);
    nav.appendChild(RL.account.button());
    drawRecent();
  }

  // 最近在读：点一下直接回到上次的位置
  function drawRecent() {
    if (!recentBox) return;
    recentBox.textContent = '';
    const items = [];
    RL.allTexts().forEach((t) => { const p = store.progressOf(t.id); if (p && p.at) items.push({ t, p }); });
    items.sort((a, b) => b.p.at - a.p.at);
    if (!items.length) return;
    recentBox.appendChild(h('div.nav-sub', '最近在读'));
    items.slice(0, 5).forEach(({ t, p }) => {
      const pct = Math.min(100, Math.round((store.wordsReadIn(t.id) / Math.max(1, t.stats.words)) * 100));
      recentBox.appendChild(h('a.recent', { href: '#/read/' + t.id + '/' + p.ch, title: t.title },
        h('span.ring', { style: { '--p': pct } }),
        h('span.recent-t', t.titleZh || t.title)));
    });
  }

  // ---- 路由 ---------------------------------------------------------------
  function parse() {
    return location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  }
  function route() {
    let parts = parse();
    if (parts[0] === 'me') { location.replace('#/progress'); return; }
    if (parts[0] === 'settings') {
      const tab = parts[1];
      history.replaceState(null, '', '#/library');
      parts = ['library'];
      setTimeout(() => RL.openSettings(tab), 0);
    }
    const name = ROUTES[parts[0]] ? parts[0] : 'library';
    const view = RL.views[ROUTES[name]];
    const root = document.getElementById('view');
    if (current && current.unmount) current.unmount();
    ui.closeModals();
    ui.closePopovers();
    root.textContent = '';
    root.className = 'view view-' + name;
    routeName = name;
    document.body.classList.toggle('reading', name === 'read');
    document.querySelectorAll('#nav a[data-route]').forEach((a) => a.classList.toggle('on', a.dataset.route === (name === 'read' ? 'library' : name)));
    current = view;
    const text = name === 'read' && RL.findText ? RL.findText(parts[1]) : null;
    const label = text ? text.titleZh || text.title : (NAV.find((n) => n[0] === name) || [])[1];
    document.title = (label ? label + ' · ' : '') + '长读';
    try {
      view.mount(root, parts.slice(1));
    } catch (err) {
      console.error(err);
      root.appendChild(h('div.empty', h('h2', '页面出错了'), h('p.muted', String((err && err.message) || err)), h('a.btn', { href: '#/library' }, '回到书架')));
    }
    if (name !== 'read') window.scrollTo(0, 0);
    RL.updateBadge();
    drawRecent();
  }
  RL.rerender = () => { if (routeName !== 'read') route(); };

  // ---- 学习计时 -----------------------------------------------------------
  // 页面在前台、停留在学习页面、最近 90 秒内有操作，才算在学习。每 15 秒记一次
  let lastActive = Date.now();
  ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach((ev) => window.addEventListener(ev, () => { lastActive = Date.now(); }, { passive: true, capture: true }));
  function tick() {
    if (document.visibilityState !== 'visible' || !LEARNING.has(routeName) || Date.now() - lastActive > 90000) return;
    store.addStudySeconds(15);
  }

  // ---- 快捷键 -------------------------------------------------------------
  document.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); RL.lookup.open(); return; }
    if (mod && e.key === ',') { e.preventDefault(); RL.openSettings(); return; }
    const typing = e.target.closest && e.target.closest('input, textarea, select, [contenteditable]');
    if (!typing && !mod && e.key === '/' && !document.querySelector('.modal-wrap')) { e.preventDefault(); RL.lookup.open(); }
  });

  // ---- 离线支持（只在 https 的正式网址上启用） -----------------------------
  const canOffline = 'serviceWorker' in navigator && 'caches' in window && location.protocol === 'https:';
  if (canOffline) window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
  // 离线状态：null（这里用不了）/ {core: bool, lexicon: [已存, 总数]}
  RL.offlineState = async function () {
    if (!canOffline) return null;
    try {
      const cache = await caches.open('longread');
      const base = location.href.split('#')[0].replace(/[^/]*$/, '');
      const core = !!(await cache.match(base + 'index.html'));
      const keys = (await cache.keys()).map((r) => r.url);
      const shards = RL.lexicon ? RL.lexicon.files() : [];
      const have = shards.filter((f) => keys.includes(base + f)).length;
      return { core, lexicon: [have, shards.length] };
    } catch (e) {
      return null;
    }
  };
  // 手动把完整词典存进离线缓存（后台也会自动补，这里给设置页的按钮用）
  RL.downloadLexicon = async function (onProgress) {
    const cache = await caches.open('longread');
    const base = location.href.split('#')[0].replace(/[^/]*$/, '');
    const files = RL.lexicon.files();
    for (let i = 0; i < files.length; i++) {
      const url = base + files[i];
      if (!(await cache.match(url))) {
        const res = await fetch(url);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        await cache.put(url, res);
      }
      if (onProgress) onProgress(i + 1, files.length);
    }
  };

  // ---- 启动 ---------------------------------------------------------------
  async function start() {
    try {
      await store.init();
    } catch (e) {
      console.error(e);
      document.getElementById('view').appendChild(h('div.empty', h('h2', '读取学习记录时出错'), h('p.muted', String((e && e.message) || e))));
      return;
    }
    RL.applyAppearance();
    buildNav();
    window.addEventListener('hashchange', route);
    store.on((type) => {
      if (type === 'word' || type === 'words' || type === 'data') RL.updateBadge();
      if (type === 'account') { RL.applyAppearance(); buildNav(); route(); if (!store.settings.onboarded) RL.account.welcome(); }
      if (type === 'data') { drawRecent(); RL.rerender(); }
      if (type === 'change' && routeName !== 'read') drawRecent();
    });
    RL.sync.start();
    setInterval(tick, 15000);
    route();
    if (!store.settings.onboarded) RL.account.welcome();
  }

  if (!window.RL_DATA || !window.RL_DATA.dict) {
    document.getElementById('view').innerHTML = '<div class="empty"><h2>缺少词库数据</h2><p class="muted">没有找到 data/dict.js，请按 README 运行 tools/build_dict.py。</p></div>';
  } else {
    start();
  }
})();
