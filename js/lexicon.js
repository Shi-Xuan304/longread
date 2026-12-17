/* 完整词典数据（data/lexicon/），按首字母分成 27 份，用到哪份才加载哪份。
   每份文件是 RL_LEX("a", {...}) 这样一条语句，直接双击 index.html 打开时也能用。
   词条字段：p [英音, 美音]  z 中文释义  e 英文释义 [[词性, 释义, [例句]]]  s 同义词  a 反义词
            x 双语例句 [[英, 中]]  ph 词组 [[词组, 中文]] */
(function () {
  'use strict';
  const RL = (window.RL = window.RL || {});
  const KEYS = 'abcdefghijklmnopqrstuvwxyz0'.split('');
  const meta = document.querySelector('meta[name="lexicon-version"]');
  const V = meta ? meta.content : '';
  const shards = {};
  const loading = {};

  window.RL_LEX = function (k, data) { shards[k] = data; };

  const keyOf = (w) => { const c = String(w).charAt(0).toLowerCase(); return c >= 'a' && c <= 'z' ? c : '0'; };
  const file = (k) => 'data/lexicon/' + k + '.js' + (V ? '?v=' + V : '');

  function load(k) {
    if (shards[k]) return Promise.resolve(shards[k]);
    if (!loading[k]) {
      loading[k] = new Promise((resolve) => {
        const s = document.createElement('script');
        s.src = file(k);
        s.async = true;
        s.onload = () => resolve(shards[k] || null);
        s.onerror = () => { delete loading[k]; resolve(null); };
        document.head.appendChild(s);
      });
    }
    return loading[k];
  }

  RL.lexicon = {
    async get(word) {
      const d = await load(keyOf(word));
      return d ? d[String(word).toLowerCase()] || null : null;
    },
    peek(word) { const d = shards[keyOf(word)]; return d ? d[String(word).toLowerCase()] || null : null; },
    load,
    files: () => KEYS.map(file),
    sources: [
      { name: 'Open English WordNet', url: 'https://github.com/globalwordnet/english-wordnet', use: '英文释义、同义词', license: 'CC BY 4.0' },
      { name: 'ipa-dict', url: 'https://github.com/open-dict-data/ipa-dict', use: '美式音标', license: 'MIT' },
      { name: 'Tatoeba', url: 'https://tatoeba.org/', use: '双语例句', license: 'CC BY 2.0 FR' },
    ],
  };
})();
