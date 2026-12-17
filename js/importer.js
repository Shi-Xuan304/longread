/* 导入自己的文章和书：把纯文本或未加密的 EPUB 变成“章节 + 段落”。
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

  // ---- 纯文本：分段、找章节标题 -------------------------------------------
  function paragraphsOf(raw) {
    const text = String(raw).replace(/\r\n?/g, '\n').replace(/[ 　]/g, ' ').replace(/[​﻿]/g, '');
    const lines = text.split('\n').filter((l) => l.trim());
    // 有不少很长的行：一行就是一段。否则是按固定宽度折行的文本，用空行分段
    const long = lines.filter((l) => l.length > 160).length;
    if (long >= 3 && long >= lines.length * 0.02) return lines.map(clean);
    const paras = text.split(/\n\s*\n/).map(clean).filter(Boolean);
    return paras.length < 3 && lines.length > 3 ? lines.map(clean) : paras;
  }

  const NUM_WORDS = new Set(('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen ' +
    'eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred first second third fourth fifth sixth seventh eighth ninth tenth').split(' '));
  const isRoman = (s) => /^(?=[ivxlc])(?:c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/i.test(s);
  const isNumber = (s) => /^\d{1,3}$/.test(s) || isRoman(s) || s.toLowerCase().split(/[- ]/).every((w) => NUM_WORDS.has(w));

  // 这一段是不是章节标题？是的话返回 {name, bare}，bare 表示只有编号、没有名字
  function headingOf(p) {
    if (p.length > 90) return null;
    let m;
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

  function chaptersFromParagraphs(title, paras) {
    const total = countWords(paras);
    const heads = [];
    if (total > 2500) paras.forEach((p, i) => { const hd = headingOf(p); if (hd) heads.push({ i, hd }); });
    if (heads.length >= 2) {
      const out = [];
      const add = (name, blocks) => { if (countWords(blocks) >= 40) out.push({ title: name, blocks }); else if (out.length === 0 && blocks.length) pendingName = name; };
      let pendingName = '';
      if (heads[0].i > 0) add('开头', paras.slice(0, heads[0].i));
      heads.forEach(({ i, hd }, k) => {
        const end = k + 1 < heads.length ? heads[k + 1].i : paras.length;
        let name = hd.name, from = i + 1;
        if (hd.bare && from < end && looksLikeTitle(paras[from]) && !headingOf(paras[from])) { name += ' · ' + paras[from]; from++; }
        const blocks = paras.slice(from, end);
        // “Part One” 后面紧跟 “Chapter 1” 时，这个空壳的名字并进下一章
        if (countWords(blocks) < 40) { pendingName = name; return; }
        out.push({ title: pendingName && pendingName !== '开头' ? pendingName + ' · ' + name : name, blocks });
        pendingName = '';
      });
      // 平均每章太短，多半是把编号列表或页码当成了标题，这种不算
      if (out.length >= 2 && countWords(paras) / out.length >= 350) return out;
    }
    return evenParts(title, paras);
  }
  const chaptersFromText = (title, raw) => chaptersFromParagraphs(title, paragraphsOf(raw));

  // ---- EPUB：一个 zip 包，里面是 XHTML ------------------------------------
  function unzip(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf), td = new TextDecoder();
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('这不是一个有效的 EPUB 文件。');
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
      if (f.method !== 8) throw new Error('这个 EPUB 用了不支持的压缩方式。');
      if (typeof DecompressionStream === 'undefined') throw new Error('这个浏览器太旧，读不了 EPUB。请换用新版的 Chrome、Edge、Firefox 或 Safari。');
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

  RL.importer = { decodeText, paragraphsOf, headingOf, chaptersFromText, readEpub, countWords };
})();
