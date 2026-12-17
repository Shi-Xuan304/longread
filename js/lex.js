/* 词典、词形还原、分句与分词。数据来自 data/dict.js（ECDICT）。 */
(function () {
  'use strict';
  const RL = (window.RL = window.RL || {});
  const DATA = window.RL_DATA || {};

  const BIT = { zk: 1, gk: 2, cet4: 4, cet6: 8, ky: 16, toefl: 32, ielts: 64, gre: 128 };
  const EXAM_BITS = 4 | 8 | 16;
  const TAG_LABEL = { zk: '中考', gk: '高考', cet4: '四级', cet6: '六级', ky: '考研', toefl: '托福', ielts: '雅思', gre: 'GRE' };
  const FORM_LABEL = { p: '过去式', d: '过去分词', i: '现在分词', 3: '第三人称单数', r: '比较级', t: '最高级', s: '复数' };
  const MODALS = new Set(['can', 'could', 'may', 'might', 'must', 'shall', 'should', 'will', 'would']);

  const lines = new Map();     // word -> 原始行
  const forms = new Map();     // 变形 -> [[lemma, types], ...]
  const parsed = new Map();
  const resolved = new Map();

  (function init() {
    const dict = DATA.dict || '';
    let i = 0;
    while (i < dict.length) {
      let j = dict.indexOf('\n', i);
      if (j < 0) j = dict.length;
      lines.set(dict.slice(i, dict.indexOf('\t', i)), dict.slice(i, j));
      i = j + 1;
    }
    const f = DATA.forms || '';
    i = 0;
    while (i < f.length) {
      let j = f.indexOf('\n', i);
      if (j < 0) j = f.length;
      const t = f.indexOf('\t', i);
      forms.set(f.slice(i, t), f.slice(t + 1, j).split('|').map((x) => x.split(':')));
      i = j + 1;
    }
  })();

  function entry(word) {
    let e = parsed.get(word);
    if (e !== undefined) return e;
    const line = lines.get(word);
    if (!line) {
      parsed.set(word, null);
      return null;
    }
    const p = line.split('\t');
    const ex = {};
    if (p[6]) p[6].split('/').forEach((kv) => { const k = kv.indexOf(':'); if (k > 0) ex[kv.slice(0, k)] = kv.slice(k + 1); });
    const bits = +p[3];
    const defs = p[2] ? p[2].split('¦') : [];
    // 词典把 can 的“装罐”、will 的“意志”排在最前面；情态动词最常用的是助动词义，挪到第一行
    if (MODALS.has(p[0])) {
      const k = defs.findIndex((d) => /^aux\./.test(d));
      if (k > 0) defs.unshift(defs.splice(k, 1)[0]);
    }
    e = {
      w: p[0], ph: p[1], defs, bits, collins: +p[4], rank: +p[5] || 0, ex,
      level: 6,
      tier: bits & 4 ? 'cet4' : bits & 8 ? 'cet6' : bits & 16 ? 'ky' : 'x',
    };
    // 起点判断用的“等级”：初中 1 < 高中 2 < 四级 3 < 六级 4 < 考研 5 < 超纲 6
    if (bits & 1) e.level = 1;
    else if (bits & 2) e.level = 2;
    else if (bits & 4) e.level = 3;
    else if (bits & 8) e.level = 4;
    else if (bits & 16) e.level = 5;
    else if (!(bits & 224) && e.rank && e.rank <= 5000) e.level = 2;   // 没有任何考试标签的高频词（如 okay、internet）不算超纲
    parsed.set(word, e);
    return e;
  }

  const rankOf = (w) => { const e = entry(w); return e && e.rank ? e.rank : 99999; };

  const SUFFIX_RULES = [['ies', 'y'], ['es', ''], ['s', ''], ['ed', ''], ['ed', 'e'], ['ing', ''], ['ing', 'e'],
    ['ly', ''], ['er', ''], ['est', ''], ['ise', 'ize'], ['ised', 'ize'], ['ising', 'ize'], ['isation', 'ization'],
    ['our', 'or'], ['ness', '']];

  // 把文中的词形还原成词典词条。返回 {lemma, entry, via, alts} 或 null
  function resolve(w) {
    let r = resolved.get(w);
    if (r !== undefined) return r;
    r = null;
    const e = entry(w);
    const cands = (forms.get(w) || []).filter((c) => entry(c[0]));
    let lemma = null;
    if (e && e.bits & EXAM_BITS) {
      lemma = w;
      // found / thought / saw 这类词：如果作为不规则过去式的原形更常见，就归到原形
      for (const [l, t] of cands) {
        if ((t.includes('p') || t.includes('d')) && rankOf(l) < rankOf(lemma)) lemma = l;
      }
    } else {
      const options = cands.map((c) => c[0]);
      if (e && !(e.ex[0] && cands.length)) options.push(w);
      if (options.length) lemma = options.reduce((a, b) => (rankOf(b) < rankOf(a) ? b : a));
      else if (e) lemma = w;
    }
    if (!lemma) {
      for (const [suf, rep] of SUFFIX_RULES) {
        if (w.endsWith(suf) && w.length - suf.length >= 3) {
          const c = w.slice(0, w.length - suf.length) + rep;
          if (entry(c)) { lemma = c; break; }
        }
      }
    }
    if (lemma) {
      const via = lemma === w ? '' : (cands.find((c) => c[0] === lemma) || [0, ''])[1];
      const alts = [];
      if (e && lemma !== w) alts.push(w);
      cands.forEach((c) => { if (c[0] !== lemma && !alts.includes(c[0])) alts.push(c[0]); });
      r = { lemma, entry: entry(lemma), via, alts };
    }
    resolved.set(w, r);
    return r;
  }

  const CONTRACTIONS = { "can't": 'can', "won't": 'will', "shan't": 'shall', "ain't": 'be', "let's": 'let', "o'clock": "o'clock" };
  // 文中出现的写法 -> 查词用的小写形式
  function normalize(text) {
    let w = text.toLowerCase().replace(/[’‘]/g, "'");
    if (CONTRACTIONS[w]) return CONTRACTIONS[w];
    const m = /^(.+?)(n't|'s|'d|'ll|'re|'ve|'m|')$/.exec(w);
    if (m && (lines.has(m[1]) || forms.has(m[1]))) return m[1];
    return lines.has(w) || !m ? w : m[1];
  }
  function lookup(text) { return resolve(normalize(text)); }

  function tagsOf(bits) {
    return Object.keys(BIT).filter((k) => bits & BIT[k]);
  }
  function posOf(word) {
    const e = entry(word);
    const set = new Set();
    if (!e) return set;
    e.defs.forEach((d) => {
      const m = /^([a-z]+)\./.exec(d);
      if (!m) return;
      const p = m[1];
      set.add(p === 'vt' || p === 'vi' || p === 'aux' ? 'v' : p === 'adj' ? 'a' : p === 'ad' ? 'adv' : p);
    });
    return set;
  }
  function shortDef(e, max) {
    if (!e || !e.defs.length) return '';
    let s = e.defs.filter((d) => !/的(过去式|过去分词|现在分词|复数|第三人称)/.test(d)).slice(0, 2).join('；') || e.defs[0];
    max = max || 46;
    return s.length > max ? s.slice(0, max) + '…' : s;
  }

  // ---- 分句 ---------------------------------------------------------------
  const ABBR = new Set(['mr', 'mrs', 'ms', 'dr', 'st', 'prof', 'vs', 'etc', 'e.g', 'i.e', 'no', 'jr', 'sr', 'mt', 'col',
    'gen', 'rev', 'hon', 'messrs', 'vol', 'fig', 'co', 'inc', 'ltd', 'u.s', 'u.k', 'ph.d', 'a.m', 'p.m', 'cf', 'ca', 'viz']);
  function splitSentences(text) {
    const out = [];
    const re = /[.!?]+["”’')\]]*\s+/g;
    let start = 0, m;
    while ((m = re.exec(text))) {
      const end = m.index + m[0].length;
      const last = (/(\S+)$/.exec(text.slice(start, m.index)) || [0, ''])[1].replace(/^[("“‘'\[]+/, '');
      const next = text.charAt(end);
      if (m[0].charAt(0) === '.' && (ABBR.has(last.toLowerCase()) || /^[A-Z]$/.test(last))) continue;
      if (/[a-z]/.test(next)) continue;            // “What?” he asked. —— 引语后接小写，不断句
      out.push(text.slice(start, end));
      start = end;
    }
    if (start < text.length) out.push(text.slice(start));
    return out;
  }

  // ---- 分词 ---------------------------------------------------------------
  const WORD_RE = /[A-Za-z]+(?:['’][A-Za-z]+)*(?:-[A-Za-z]+(?:['’][A-Za-z]+)*)*/g;
  // 回调 onWord(text, start) / onGap(text)。带连字符的词如果词典里没有整体条目，就拆开
  function scan(text, onWord, onGap) {
    WORD_RE.lastIndex = 0;
    let pos = 0, m;
    while ((m = WORD_RE.exec(text))) {
      if (m.index > pos) onGap(text.slice(pos, m.index));
      const tok = m[0];
      if (tok.includes('-') && !lines.has(tok.toLowerCase())) {
        let off = m.index;
        tok.split('-').forEach((part, i) => {
          if (i) onGap('-');
          onWord(part, off + (i ? 1 : 0));
          off += part.length + (i ? 1 : 0);
        });
      } else {
        onWord(tok, m.index);
      }
      pos = m.index + tok.length;
    }
    if (pos < text.length) onGap(text.slice(pos));
  }
  function words(text) {
    const out = [];
    scan(text, (w) => out.push(w), () => {});
    return out;
  }

  // 按考试列出词表（按词频排序），首次调用时建立
  let listCache = null;
  function examLists() {
    if (listCache) return listCache;
    listCache = { cet4: [], cet6: [], ky: [] };
    lines.forEach((line, w) => {
      const p3 = line.split('\t', 4)[3];
      const bits = +p3;
      if (!(bits & EXAM_BITS)) return;
      if (bits & 4) listCache.cet4.push(w);
      if (bits & 8) listCache.cet6.push(w);
      if (bits & 16) listCache.ky.push(w);
    });
    for (const k in listCache) listCache[k].sort((a, b) => rankOf(a) - rankOf(b));
    return listCache;
  }

  // 前缀联想：常用词排前面，差不多常用时短的在前，词组靠后
  function prefixSearch(q, limit) {
    q = q.toLowerCase();
    if (!q) return [];
    const out = [];
    lines.forEach((line, w) => {
      if (!w.startsWith(q)) return;
      const rank = +line.split('\t', 6)[5] || 99999;
      out.push([rank + (w.length - q.length) * 40 + (/[-' ]/.test(w) ? 20000 : 0), w]);
    });
    out.sort((a, b) => a[0] - b[0]);
    return out.slice(0, limit || 30).map((x) => x[1]);
  }

  // 用中文意思反查英文：释义里出现这个词的都算，正好是其中一个义项的排前面，再按考试词、词频排
  function searchZh(q, limit) {
    q = String(q).trim();
    if (!q) return [];
    const sep = '\\s,，;；.。¦()（）\\[\\]<>、';
    const exactRe = new RegExp('(^|[' + sep + '])' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[' + sep + '])');
    const hits = [];
    lines.forEach((line, w) => {
      const t1 = line.indexOf('\t'), t2 = line.indexOf('\t', t1 + 1), t3 = line.indexOf('\t', t2 + 1);
      const defs = line.slice(t2 + 1, t3);
      if (defs.indexOf(q) < 0) return;
      const bits = +line.slice(t3 + 1, line.indexOf('\t', t3 + 1));
      const score = (exactRe.test(defs) ? 0 : 50000) + defs.indexOf(q) * 300 + rankOf(w) / 8 - (bits & EXAM_BITS ? 3000 : 0) + (/[-']/.test(w) ? 8000 : 0);
      hits.push([score, w]);
    });
    hits.sort((a, b) => a[0] - b[0]);
    return hits.slice(0, limit || 20).map((x) => x[1]);
  }

  RL.lex = {
    BIT, EXAM_BITS, TAG_LABEL, FORM_LABEL, searchZh,
    size: lines.size,
    has: (w) => lines.has(w),
    entry, resolve, lookup, normalize, tagsOf, posOf, shortDef, rankOf,
    formsOf: (w) => forms.get(w) || [],
    splitSentences, scan, words, examLists, prefixSearch,
    inTargets(e, targets) {
      for (const t of targets) if (e.bits & BIT[t]) return true;
      return false;
    },
  };
})();
