/* 导入自己的文章、真题和书：把纯文本、Word 文档（.docx）或未加密的 EPUB 变成“章节 + 段落”，
   真题里的题目、选项和答案会认出来，变成可以直接做的练习。
   全部在浏览器里完成，文件不会离开这台设备。 */
(function () {
  'use strict';
  const RL = (window.RL = window.RL || {});
  const lex = RL.lex;

  const clean = (s) => String(s).replace(/\s+/g, ' ').trim();
  const countWords = (blocks) => blocks.reduce((n, b) => n + (b.startsWith('## ') ? 0 : lex.words(b).length), 0);

  // ---- 文本文件的编码 -----------------------------------------------------
  function decodeText(buf) {
    const bytes = new Uint8Array(buf);
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (e) {
      // 不是 UTF-8：高位字节很多的多半是中文编码，否则按西欧编码读（弯引号、破折号才不会变乱码）
      let high = 0;
      const n = Math.min(bytes.length, 200000);
      for (let i = 0; i < n; i++) if (bytes[i] > 0x7f) high++;
      return new TextDecoder(high / Math.max(1, n) > 0.05 ? 'gb18030' : 'windows-1252').decode(bytes);
    }
  }

  // ---- 真题里的题目、选项、答案长什么样 -----------------------------------
  const Q_START = /^\s*(\d{1,3})\s*[.．、)）]\s*(\S[\s\S]*)$/;                    // “46. What does the author …”
  const OPT_START = /^[\[(（【]?[A-D][\])）】.．、]\s*\S/;                          // 一行以 “[A]” “A)” “A.” 开头
  const OPT_MARK = /(?:^|\s)[\[(（【]?([A-D])[\])）】.．、]\s*/g;
  const EXAM_NOTE = /^Questions?\s+\d+\s*(?:to|and|[-–—~])\s*\d+\s+(?:are|is)\s+based\s+on/i;   // 四六级每篇前面的那句说明，不属于正文

  // 把一道题的文字拆成题干和四个选项；不像一道题就返回 null
  function splitOptions(seg) {
    const marks = [];
    OPT_MARK.lastIndex = 0;
    let m;
    while (marks.length < 4 && (m = OPT_MARK.exec(seg))) {
      if (m[1] === 'ABCD'[marks.length]) marks.push({ at: m.index, end: OPT_MARK.lastIndex });
    }
    if (marks.length < 4) return null;
    const stem = clean(seg.slice(0, marks[0].at));
    const options = marks.map((mk, i) => clean(seg.slice(mk.end, i < 3 ? marks[i + 1].at : seg.length)));
    return stem && options.every(Boolean) ? { stem, options } : null;
  }
  function questionOf(p) {
    const m = Q_START.exec(p);
    const q = m && splitOptions(m[2]);
    return q ? { n: +m[1], stem: q.stem, options: q.options } : null;
  }

  // 一行是不是答案：返回 {pairs: [[题号, 字母], ...], seq: [字母, ...]} 或 null。
  // 认 “46-50 ADCBB”“46.A 47.D”，以及带“答案 / Answers / Key”字样的 “答案：A D C B B”
  function answersOf(p) {
    const pairs = [];
    let rest = p.replace(/(\d{1,3})\s*[-–—~～至到]\s*(\d{1,3})\s*[:：.．]?\s*((?:[A-D][\s,，、;；]*)+)(?![A-Za-z])/g, (all, from, to, letters) => {
      (letters.match(/[A-D]/g) || []).forEach((ch, k) => pairs.push([+from + k, ch]));
      return ' ';
    });
    rest = rest.replace(/(\d{1,3})\s*[.．、:：)）]?\s*([A-D])(?![A-Za-z])/g, (all, n, ch) => { pairs.push([+n, ch]); return ' '; });
    const labelled = /答案|answers?\b|\bkeys?\b/i.test(p);
    let seq = [];
    if (labelled && !pairs.length) {
      const body = rest.replace(/参考答案|答案|answers?|keys?/gi, ' ');
      if (/^[\sA-D,，、;；:：.()（）]*$/.test(body)) seq = body.match(/[A-D]/g) || [];
    }
    const leftover = rest.replace(/参考答案|答案|answers?|keys?|text|passage|part|section|[\s\d:：,，、;；.()（）~-]/gi, '');
    if (!(pairs.length || seq.length) || leftover.length > 6) return null;
    return { pairs, seq };
  }

  // ---- 纯文本：分段、找章节标题 -------------------------------------------
  function paragraphsOf(raw) {
    const text = String(raw).replace(/\r\n?/g, '\n').replace(/[\u00a0\u3000]/g, ' ').replace(/[\u200b\ufeff]/g, '');
    const rawLines = text.split('\n');
    const lines = rawLines.map((l) => l.trim()).filter(Boolean);
    let paras;
    const long = lines.filter((l) => l.length > 160).length;
    if (long >= 3 && long >= lines.length * 0.02) {
      paras = lines.map(clean);                         // 有不少很长的行：一行就是一段
    } else {
      // 按固定宽度折行的文本：靠空行分段。从 PDF 里复制出来的往往连空行都没有，这时靠两条线索找段落的结尾：
      // 一是下一行有首行缩进；二是这一行以句末标点结束，而且明明还放得下下一行的第一个词却换了行
      const special = (t) => Q_START.test(t) || OPT_START.test(t) || EXAM_NOTE.test(t) || !!answersOf(t) || !!(headingOf(t) || {}).exam;
      const prose = lines.filter((l) => !special(l));                  // 题目、选项、答案本来就短，不参与估计行宽
      const widths = prose.map((l) => l.length).sort((x, y) => x - y);
      const full = widths[Math.floor(widths.length * 0.9)] || 0;
      const noBlank = rawLines.length - lines.length < Math.max(2, lines.length * 0.04);
      const indented = rawLines.filter((l) => /^(?: {2,}|\t)\S/.test(l)).length;
      const useIndent = noBlank && indented >= 2 && indented <= lines.length * 0.4;
      // “放得下却换了行”的门槛：等宽折行的文本（每一行都顶到同一个宽度）可以卡得很准；
      // 比例字体的 PDF 每行字符数本来就有起伏，只能保守些，宁可漏掉个别分段也不乱拆
      const firstWord = (i) => (rawLines[i] || '').trim().split(' ')[0];
      const reach = rawLines.map((l, i) => (l.trim() ? l.trim().length + 1 + firstWord(i + 1).length : 0));
      const maxLen = widths[widths.length - 1] || 0;
      const fixedWidth = rawLines.filter((l, i) => l.trim() && !special(l.trim()) && reach[i] <= maxLen).length <= prose.length * 0.3;
      const limit = fixedWidth ? maxLen : full * 0.9;
      paras = [];
      let cur = '';
      const flush = () => { if (cur) paras.push(clean(cur)); cur = ''; };
      rawLines.forEach((line, i) => {
        const t = line.trim();
        if (!t) { flush(); return; }
        const own = special(t) && !OPT_START.test(t);          // 题目、真题的篇标题、答案各自另起一段
        if (own || (useIndent && /^(?: {2,}|\t)/.test(line))) flush();
        cur += (cur ? ' ' : '') + t;
        if (own && !Q_START.test(t)) { flush(); return; }
        if (!noBlank || useIndent || !/[.!?。？！”"’)\]]$/.test(t)) return;
        if (reach[i] <= limit) flush();
      });
      flush();
    }
    // 选项单独成行的，并回它的题目里
    const out = [];
    paras.forEach((p) => {
      const last = out.length - 1;
      if (last >= 0 && OPT_START.test(p) && Q_START.test(out[last]) && !questionOf(out[last])) out[last] += ' ' + p;
      else out.push(p);
    });
    return out;
  }

  const NUM_WORDS = new Set(('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen ' +
    'eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred first second third fourth fifth sixth seventh eighth ninth tenth').split(' '));
  const isRoman = (s) => /^(?=[ivxlc])(?:c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/i.test(s);
  const isNumber = (s) => /^\d{1,3}$/.test(s) || isRoman(s) || s.toLowerCase().split(/[- ]/).every((w) => NUM_WORDS.has(w));

  // 这一段是不是章节标题？是的话返回 {name, bare}，bare 表示只有编号、没有名字
  function headingOf(p) {
    if (p.length > 90) return null;
    let m;
    if ((m = /^(?:text|passage)\s+(\S+?)[.:：]?$/i.exec(p)) && isNumber(m[1])) return { name: p.replace(/[.:：]$/, ''), bare: true, exam: true };   // 真题里的 Text 1 / Passage One
    if ((m = /^(?:chapter|part|book|section|volume)\s+(\S+)\s*(.*)$/i.exec(p))) {
      const num = m[1].replace(/[.:,—–-]+$/, '');
      if (!isNumber(num)) return null;
      let rest = m[2].replace(/^[.:—–-]+\s*/, '');
      const next = rest.split(' ')[0].toLowerCase();
      if (NUM_WORDS.has(next) && NUM_WORDS.has(num.toLowerCase())) rest = rest.slice(next.length).trim();      // “Chapter Twenty One”
      return { name: p, bare: !rest };
    }
    if (/^(prologue|epilogue|introduction|preface|foreword|afterword|postscript|interlude|acknowledge?ments|about the author|author[’']s note|translator[’']s (note|postscript))\b/i.test(p) &&
      p.split(' ').length <= 8 && !/[.!?]$/.test(p)) return { name: p, bare: false };
    if (/^\d{1,3}[.)]?$/.test(p)) return { name: p.replace(/[.)]$/, ''), bare: true };
    if (/^[IVXLC]{1,7}\.?$/.test(p) && p !== 'I' && isRoman(p.replace(/\.$/, ''))) return { name: p.replace(/\.$/, ''), bare: true };
    if ((m = /^\d{1,3}[.)]?\s+(\S.*)$/.exec(p)) && /^[A-Z“"‘']/.test(m[1]) && !/[.!?,;:]$/.test(p) && m[1].split(' ').length <= 9) return { name: p, bare: false };
    if ((m = /^([IVXLC]{1,7})\.\s+(\S.*)$/.exec(p)) && isRoman(m[1]) && !/[.!?,;:]$/.test(p) && m[2].split(' ').length <= 9 && (m[1] !== 'I' || m[2] === m[2].toUpperCase())) return { name: p, bare: false };
    if (/^第\s*[0-9一二三四五六七八九十百零两]+\s*[章节回部卷篇]/.test(p) && p.length <= 40) return { name: p, bare: false };
    return null;
  }
  const looksLikeTitle = (p) => p.length <= 70 && p.split(' ').length <= 10 && !/[.!?,;:]$/.test(p) && /[A-Za-z一-鿿]/.test(p);

  // 没有可用的章节标题时，按词数切成差不多大的几部分
  function evenParts(title, paras) {
    const total = countWords(paras);
    if (total <= 6000) return [{ title, blocks: paras }];
    const out = [];
    let cur = [], n = 0;
    paras.forEach((p) => {
      cur.push(p);
      n += lex.words(p).length;
      if (n >= 3000) { out.push({ title: '第 ' + (out.length + 1) + ' 部分', blocks: cur }); cur = []; n = 0; }
    });
    if (cur.length) {
      if (n < 600 && out.length) out[out.length - 1].blocks.push(...cur);
      else out.push({ title: '第 ' + (out.length + 1) + ' 部分', blocks: cur });
    }
    return out;
  }

  /* 把每章里的题目和答案从正文里分出来。答案齐全的题目变成 chapter.quiz（阅读器里可以直接做）；
     没有答案的题目留在正文后面当普通文字，一个字都不丢。返回认出来的题目数 */
  function attachQuizzes(chapters) {
    const found = chapters.map((ch) => {
      const body = [], questions = [], keys = [];
      ch.blocks.forEach((p) => {
        if (EXAM_NOTE.test(p)) return;
        const q = questionOf(p);
        if (q) { questions.push(Object.assign(q, { raw: p })); return; }
        const k = questions.length || !body.length ? answersOf(p) : null;      // 答案只会出现在题目后面，或者单独成一章
        if (k) keys.push(Object.assign(k, { raw: p }));
        else if (questions.length) questions[questions.length - 1].tail = (questions[questions.length - 1].tail || []).concat(p);
        else body.push(p);
      });
      return { ch, body, questions, keys };
    });
    // 答案表：先用本章里的，没有再用全文的；同一个题号对应两个不同答案（几套题并在一起）就不敢用
    const tableOf = (keys) => {
      const map = new Map(), clash = new Set();
      keys.forEach((k) => k.pairs.forEach(([n, letter]) => { if (map.has(n) && map.get(n) !== letter) clash.add(n); map.set(n, letter); }));
      clash.forEach((n) => map.delete(n));
      return map;
    };
    const allKeys = found.reduce((all, f) => all.concat(f.keys), []);
    const globalTable = tableOf(allKeys);
    const globalSeq = allKeys.reduce((all, k) => all.concat(k.seq), []);
    const totalQuestions = found.reduce((n, f) => n + f.questions.length, 0);
    let order = 0, made = 0;
    found.forEach((f) => {
      const { ch, body, questions, keys } = f;
      const local = tableOf(keys);
      const localSeq = keys.reduce((all, k) => all.concat(k.seq), []);
      const answers = questions.map((q, i) => {
        const letter = local.get(q.n) || (localSeq.length === questions.length ? localSeq[i] : null) || globalTable.get(q.n) ||
          (globalSeq.length === totalQuestions ? globalSeq[order + i] : null);
        return letter ? 'ABCD'.indexOf(letter) : -1;
      });
      order += questions.length;
      ch.blocks = body;
      if (questions.length && answers.every((x) => x >= 0)) {
        ch.quiz = questions.map((q, i) => ({ q: q.stem, options: q.options, answer: answers[i], explain: '' }));
        made += questions.length;
      } else if (questions.length) {
        ch.blocks = body.concat(['## Questions'], questions.reduce((all, q) => all.concat(q.raw, q.tail || []), []), keys.map((k) => k.raw));
      } else if (keys.length) {
        ch.blocks = body.concat(keys.map((k) => k.raw));
      }
    });
    return made;
  }

  function chaptersFromParagraphs(title, paras) {
    const total = countWords(paras);
    const heads = [];
    paras.forEach((p, i) => { const hd = questionOf(p) ? null : headingOf(p); if (hd) heads.push({ i, hd }); });
    const exam = heads.filter((x) => x.hd.exam).length >= 2;           // 真题：Text 1、Text 2 …… 每篇只有几百词
    let chapters = null;
    if (heads.length >= 2 && (total > 2500 || exam)) {
      const out = [];
      let pendingName = '', emptyRun = 0;
      const min = exam ? 25 : 40;
      if (heads[0].i > 0 && countWords(paras.slice(0, heads[0].i)) >= min) out.push({ title: '开头', blocks: paras.slice(0, heads[0].i) });
      heads.forEach(({ i, hd }, k) => {
        const end = k + 1 < heads.length ? heads[k + 1].i : paras.length;
        let name = hd.name, from = i + 1;
        if (hd.bare && !hd.exam && from < end && looksLikeTitle(paras[from]) && !headingOf(paras[from])) { name += ' · ' + paras[from]; from++; }
        const blocks = paras.slice(from, end);
        // “Part One” 后面紧跟 “Chapter 1” 时，这个空壳的名字并进下一章
        if (countWords(blocks) < min) { pendingName = ++emptyRun === 1 ? name : ''; return; }      // 连着几个空壳是目录页，名字不往后带
        out.push({ title: pendingName && !hd.exam ? pendingName + ' · ' + name : name, blocks });
        pendingName = '';
        emptyRun = 0;
      });
      // 平均每章太短，多半是把编号列表或页码当成了标题，这种不算
      if (out.length >= 2 && (exam || total / out.length >= 350)) chapters = out;
    }
    if (!chapters) chapters = evenParts(title, paras);
    attachQuizzes(chapters);
    return chapters.filter((c) => c.blocks.length);
  }
  const chaptersFromText = (title, raw) => chaptersFromParagraphs(title, paragraphsOf(raw));

  // ---- EPUB：一个 zip 包，里面是 XHTML ------------------------------------
  function unzip(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf), td = new TextDecoder();
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('这个文件打不开，可能已损坏，或者不是它的扩展名所说的格式。');
    const files = new Map();
    let off = dv.getUint32(eocd + 16, true);
    for (let k = dv.getUint16(eocd + 10, true); k > 0 && off + 46 <= buf.byteLength && dv.getUint32(off, true) === 0x02014b50; k--) {
      const nlen = dv.getUint16(off + 28, true);
      files.set(td.decode(u8.subarray(off + 46, off + 46 + nlen)), { method: dv.getUint16(off + 10, true), size: dv.getUint32(off + 20, true), at: dv.getUint32(off + 42, true) });
      off += 46 + nlen + dv.getUint16(off + 30, true) + dv.getUint16(off + 32, true);
    }
    async function bytes(name) {
      const f = files.get(name);
      if (!f) return null;
      const start = f.at + 30 + dv.getUint16(f.at + 26, true) + dv.getUint16(f.at + 28, true);
      const data = u8.subarray(start, start + f.size);
      if (f.method === 0) return data;
      if (f.method !== 8) throw new Error('这个文件用了不支持的压缩方式。');
      if (typeof DecompressionStream === 'undefined') throw new Error('这个浏览器太旧，读不了这种文件。请换用新版的 Chrome、Edge、Firefox 或 Safari。');
      return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    }
    return { has: (name) => files.has(name), text: async (name) => { const b = await bytes(name); return b ? td.decode(b) : null; } };
  }

  const xml = (s) => new DOMParser().parseFromString(s, 'application/xml');
  const byTag = (doc, tag) => [...doc.getElementsByTagName('*')].filter((e) => e.localName === tag);
  function joinPath(base, href) {
    const parts = (base + decodeURIComponent(String(href).split('#')[0])).split('/');
    const out = [];
    parts.forEach((p) => { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); });
    return out.join('/');
  }

  const BLOCKS = 'p,h1,h2,h3,h4,h5,h6,li,blockquote,div,pre,td,dd,dt';
  // 一个 XHTML 文件 → {title, blocks}
  function blocksOfDocument(src, bookTitle) {
    let doc = new DOMParser().parseFromString(src, 'application/xhtml+xml');
    if (doc.getElementsByTagName('parsererror').length) {
      doc = new DOMParser().parseFromString(src.replace(/<(title|script|style)\b[^>]*\/>/gi, ''), 'text/html');
    }
    const body = doc.getElementsByTagName('body')[0] || doc.documentElement;
    body.querySelectorAll('script,style,nav,sup,rt,rp,svg,figure,table').forEach((e) => e.remove());
    // 源文件里的换行只是排版，<br> 才是真的换行：先把 <br> 换成一个正文里不会出现的记号
    const BR = '\u2028';
    body.querySelectorAll('br').forEach((e) => e.replaceWith(doc.createTextNode(BR)));
    const blocks = [];
    let title = '';
    body.querySelectorAll(BLOCKS).forEach((el) => {
      if (el.querySelector(BLOCKS)) return;                    // 只取最里层的块
      const parts = el.textContent.split(BR).map(clean).filter(Boolean);
      if (!parts.length) return;
      if (!/^h[1-6]$/i.test(el.localName)) { blocks.push(...parts); return; }
      const text = parts.join(' · ');                          // <h2>Chapter I<br/>The Cyclone</h2>
      if (text === bookTitle && !blocks.length) return;        // 每个文件开头重复一遍的书名
      if (!title && !blocks.length) title = text;
      else blocks.push(text.length <= 120 ? '## ' + text : text);
    });
    if (!blocks.length) body.textContent.split(BR).map(clean).filter(Boolean).forEach((t) => blocks.push(t));   // 正文直接写在 body 里
    // “Chapter 3” 单独一个标题、章名是紧跟着的另一个标题：并成一个
    const hd = title && headingOf(title);
    if (hd && hd.bare && blocks.length && blocks[0].startsWith('## ')) title += ' · ' + blocks.shift().slice(3);
    return { title, blocks: blocks.filter((b, i) => !(b.startsWith('## ') && (i + 1 === blocks.length || blocks[i + 1].startsWith('## ')))) };
  }

  async function readEpub(buf) {
    const zip = unzip(buf);
    const container = await zip.text('META-INF/container.xml');
    if (!container) throw new Error('这不是一个有效的 EPUB 文件。');
    const DRM = '这本 EPUB 加了版权保护（DRM），内容是加密的，读不出来。只能导入没有加密的 EPUB。';
    if (zip.has('META-INF/rights.xml')) throw new Error(DRM);
    const rootfile = byTag(xml(container), 'rootfile')[0];
    const opfPath = rootfile && rootfile.getAttribute('full-path');
    const opfSrc = opfPath && (await zip.text(opfPath));
    if (!opfSrc) throw new Error('EPUB 里找不到目录文件，可能已损坏。');
    const opf = xml(opfSrc);
    const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
    const meta = (tag) => { const e = byTag(opf, tag)[0]; return e ? clean(e.textContent) : ''; };
    const items = {};
    byTag(opf, 'item').forEach((e) => { items[e.getAttribute('id')] = { href: e.getAttribute('href') || '', type: e.getAttribute('media-type') || '' }; });
    const spine = byTag(opf, 'itemref').map((e) => items[e.getAttribute('idref')]).filter((it) => it && /html/i.test(it.type + it.href));
    const locked = new Set();
    const enc = await zip.text('META-INF/encryption.xml');
    if (enc) byTag(xml(enc), 'CipherReference').forEach((e) => locked.add(joinPath('', e.getAttribute('URI') || '')));

    const bookTitle = meta('title');
    let chapters = [];
    for (const it of spine) {
      const path = joinPath(base, it.href);
      if (locked.has(path)) throw new Error(DRM);
      const src = await zip.text(path);
      if (!src) continue;
      const part = blocksOfDocument(src, bookTitle);
      if (countWords(part.blocks) < 40) continue;              // 封面、版权页、空白页
      chapters.push({ title: part.title, blocks: part.blocks });
    }
    if (!chapters.length) throw new Error('这本 EPUB 里没有读到英文正文。');
    // 整本书只有一个大文件的，按纯文本的办法再找一次章节
    if (chapters.length === 1) chapters = chaptersFromParagraphs(bookTitle || '正文', chapters[0].blocks.map((b) => b.replace(/^## /, '')));
    chapters.forEach((c, i) => { if (!c.title) c.title = '第 ' + (i + 1) + ' 节'; });
    return { title: bookTitle, author: meta('creator'), chapters };
  }

  // ---- Word 文档（.docx）：也是一个 zip 包，正文在 word/document.xml 里 ---------
  async function readDocx(buf) {
    const src = await unzip(buf).text('word/document.xml');
    if (!src) throw new Error('这不是一个有效的 Word 文档。只支持 .docx，老式的 .doc 请先在 Word 里另存为 .docx。');
    const lines = [];
    byTag(xml(src), 'p').forEach((p) => {
      let text = '';
      (function walk(node) {
        node.childNodes.forEach((c) => {
          if (c.nodeType !== 1) return;
          if (c.localName === 't') text += c.textContent;
          else if (c.localName === 'tab') text += ' ';
          else if (c.localName === 'br' || c.localName === 'cr') text += '\n';
          else if (c.localName !== 'p' && c.localName !== 'del' && c.localName !== 'instrText') walk(c);
        });
      })(p);
      lines.push(text);
    });
    // Word 里一个自然段就是一行，交给纯文本那一套去分段、分篇、找题目
    return paragraphsOf(lines.join('\n'));
  }

  const quizCount = (chapters) => chapters.reduce((n, c) => n + (c.quiz ? c.quiz.length : 0), 0);

  RL.importer = { decodeText, paragraphsOf, headingOf, chaptersFromText, chaptersFromParagraphs, readEpub, readDocx, countWords, quizCount, questionOf, answersOf };
})();
