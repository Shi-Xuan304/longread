/* 存储底层：IndexedDB 里一张键值表。打不开时（个别浏览器的无痕模式）退回 localStorage。
   所有方法都返回 Promise。 */
(function () {
  'use strict';
  const RL = (window.RL = window.RL || {});
  const DB_NAME = 'longread';
  const TABLE = 'kv';
  const LS = 'rlkv:';
  let db = null;

  function open() {
    return new Promise((resolve) => {
      let settled = false;
      const done = (v) => { if (!settled) { settled = true; resolve(v); } };
      if (!window.indexedDB) return done(null);
      let req;
      try {
        req = indexedDB.open(DB_NAME, 1);
      } catch (e) {
        return done(null);
      }
      req.onupgradeneeded = () => { req.result.createObjectStore(TABLE); };
      req.onsuccess = () => {
        if (settled) { req.result.close(); return; }
        req.result.onversionchange = () => req.result.close();
        done(req.result);
      };
      req.onerror = () => done(null);
      req.onblocked = () => done(null);
      setTimeout(() => done(null), 5000);
    });
  }

  const ready = open().then((d) => { db = d; return d ? 'idb' : 'ls'; });

  function run(mode, fn) {
    return new Promise((resolve, reject) => {
      const t = db.transaction(TABLE, mode);
      const req = fn(t.objectStore(TABLE));
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('写入被中止'));
    });
  }

  const ls = {
    get(k) {
      try { const r = localStorage.getItem(LS + k); return r == null ? undefined : JSON.parse(r); } catch (e) { return undefined; }
    },
    set(k, v) { localStorage.setItem(LS + k, JSON.stringify(v)); },
    del(k) { localStorage.removeItem(LS + k); },
    keys(prefix) { return Object.keys(localStorage).filter((k) => k.startsWith(LS + prefix)).map((k) => k.slice(LS.length)); },
  };

  RL.kv = {
    ready,
    get kind() { return db ? 'idb' : 'ls'; },
    async get(key) {
      await ready;
      return db ? run('readonly', (s) => s.get(key)) : ls.get(key);
    },
    async set(key, value) {
      await ready;
      if (db) return run('readwrite', (s) => s.put(value, key));
      ls.set(key, value);
    },
    async del(key) {
      await ready;
      if (db) return run('readwrite', (s) => s.delete(key));
      ls.del(key);
    },
    async keys(prefix) {
      await ready;
      if (!db) return ls.keys(prefix || '');
      const all = await run('readonly', (s) => s.getAllKeys());
      return prefix ? all.filter((k) => String(k).startsWith(prefix)) : all;
    },
    // 一次写多条，要么都写进去，要么都不写
    async setMany(entries) {
      await ready;
      if (!db) { entries.forEach(([k, v]) => ls.set(k, v)); return; }
      return run('readwrite', (s) => { entries.forEach(([k, v]) => s.put(v, k)); return null; });
    },
    async delMany(keys) {
      await ready;
      if (!db) { keys.forEach((k) => ls.del(k)); return; }
      return run('readwrite', (s) => { keys.forEach((k) => s.delete(k)); return null; });
    },
    // 浏览器给这个网站的空间：{used, quota}，单位字节；拿不到时返回 null
    async usage() {
      try {
        if (navigator.storage && navigator.storage.estimate) {
          const e = await navigator.storage.estimate();
          return { used: e.usage || 0, quota: e.quota || 0 };
        }
      } catch (e) { /* 忽略 */ }
      return null;
    },
  };
})();
