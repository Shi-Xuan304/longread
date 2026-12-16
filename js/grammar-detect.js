/* 句子语法点识别：基于规则的启发式判断，把阅读中的句子和语法课对应起来。
   没有做完整的句法分析，结果是“可能出现的语法点”，偶尔会误判。 */
(function () {
  'use strict';
  const RL = (window.RL = window.RL || {});
  const lex = RL.lex;

  const set = (s) => new Set(s.split(/\s+/).filter(Boolean));
  const BE = set('am is are was were be been being');
  const HAVE = set('have has had having');
  const MODAL = set('can could may might must shall should will would');
  const AUX = set('do does did have has had is are was were am can could will would shall should may might must');
  const MID_ADV = set('not never also always often already just still ever only even now then yet so well long once recently ' +
    'both all each generally usually largely widely commonly rarely seldom hardly barely merely simply thus therefore however');
  const PREP = set('in on at of to for with by from through during among about under over into upon within without between ' +
    'against towards toward beyond after before across around behind along despite');
  const PRON = set('i you he she it we they this that these those there one');
  const DET = set('the a an this that these those my your his her its our their some any no every each all both many much most few several such');
  const WH_VERBS = set('know wonder ask decide determine see tell understand explain show consider discover learn realize ' +
    'remember forget predict imagine examine question doubt matter depend');
  const REPORT = set('say think believe know show suggest find argue claim report note mean assume conclude demonstrate indicate ' +
    'reveal prove hope feel realize recognize estimate state explain imply predict agree ensure suppose observe discover learn ' +
    'notice acknowledge admit insist maintain hold warn remember see hear understand doubt expect propose recommend require ' +
    'demand add confirm announce declare mention fear imagine guess reckon contend assert emphasize stress deny complain ' +
    'promise reply answer request urge advise order tell teach remind convince persuade inform');
  const REPORT_ADJ = set('sure certain aware afraid confident convinced glad sorry surprised pleased happy worried proud');
  const MANDATIVE = set('suggest insist demand require recommend propose request urge order advise');
  const MANDATIVE_ADJ = set('essential important necessary vital imperative crucial desirable advisable urgent');
  const APPOS_NOUN = set('fact idea belief view notion evidence possibility conclusion claim hope doubt news suggestion theory ' +
    'hypothesis assumption argument impression feeling sense principle proof conviction opinion knowledge realization ' +
    'recognition likelihood chance risk concern fear rumor rumour message finding findings observation proposition premise ' +
    'assertion assurance guarantee sign indication implication requirement condition understanding thought discovery ' +
    'probability certainty statement announcement warning');
  const PLACE_NOUN = set('place area situation situations case cases point stage world country countries city cities society ' +
    'societies environment room house region regions field position conditions circumstances system culture cultures ' +
    'community communities school schools home market workplace location site town village state states');
  const TIME_NOUN = set('time times day days year years moment period age era century decade night morning season occasion ' +
    'occasions point week month');
  const PP_SAME = set('put cut set read come become run let hit hurt shut cost spread overcome beat');
  const STATIVE_PP = set('interested tired excited worried surprised pleased married concerned gone done born');
  const POSTMOD_PP = set('based known called named associated related compared involved used made given taken written ' +
    'published designed developed required needed caused produced found shown described proposed located conducted ' +
    'collected obtained provided defined considered termed held built created observed left spent seen heard raised ' +
    'driven led shared generated linked connected intended aimed expected reported funded supported affected exposed');
  const NOT_PARTICIPLE = set('including according regarding concerning during following king thing something nothing ' +
    'anything everything morning evening spring string bring ring sing');
  const NOUNY_ING = set('building meaning feeling training understanding being beginning ending setting painting meeting ' +
    'warning wedding ceiling clothing housing');
  const TO_PREP_HEAD = set('forward used accustomed contribute contributes contributed object objects objected devoted ' +
    'dedicated committed lead leads led addition view key approach approaches opposed prior due');

  const DISCOURSE = {
    however: '转折', nevertheless: '转折', nonetheless: '转折', yet: '', instead: '转折', conversely: '对比',
    therefore: '因果', thus: '因果', hence: '因果', consequently: '因果', accordingly: '因果',
    moreover: '递进', furthermore: '递进', besides: '', likewise: '类比', similarly: '类比',
    meanwhile: '时间', subsequently: '时间', otherwise: '否则', indeed: '强调', admittedly: '让步',
  };
  const DISCOURSE_PHRASES = [
    ['on the other hand', '对比'], ['on the contrary', '转折'], ['by contrast', '对比'], ['in contrast', '对比'],
    ['as a result', '因果'], ['as a consequence', '因果'], ['in addition', '递进'], ['what is more', '递进'],
    ['for example', '举例'], ['for instance', '举例'], ['in other words', '换言之'], ['that is to say', '换言之'],
    ['in fact', '强调'], ['in short', '总结'], ['in conclusion', '总结'], ['to sum up', '总结'], ['after all', '强调'],
    ['above all', '强调'], ['in particular', '强调'], ['even so', '转折'], ['at the same time', '并列'],
  ];
  const SUBORD_PHRASES = [
    ['even though', '让步状语从句', 'adverbial-clauses'], ['even if', '让步状语从句', 'adverbial-clauses'],
    ['as long as', '条件状语从句', 'adverbial-clauses'], ['so long as', '条件状语从句', 'adverbial-clauses'],
    ['as soon as', '时间状语从句', 'adverbial-clauses'], ['in case', '条件状语从句', 'adverbial-clauses'],
    ['so that', '目的/结果状语从句', 'adverbial-clauses'], ['in order that', '目的状语从句', 'adverbial-clauses'],
    ['provided that', '条件状语从句', 'adverbial-clauses'], ['now that', '原因状语从句', 'adverbial-clauses'],
    ['in that', '原因状语从句', 'adverbial-clauses'], ['given that', '原因/条件状语从句', 'adverbial-clauses'],
    ['by the time', '时间状语从句', 'adverbial-clauses'], ['no matter', '让步状语从句', 'adverbial-clauses'],
    ['for fear that', '目的状语从句', 'adverbial-clauses'], ['on condition that', '条件状语从句', 'adverbial-clauses'],
    ['as if', '方式状语从句', 'adverbial-clauses'], ['as though', '方式状语从句', 'adverbial-clauses'],
  ];
  const SUBORD = {
    although: '让步状语从句', though: '让步状语从句', whereas: '对比（让步）状语从句', while: '状语从句（时间/让步/对比）',
    because: '原因状语从句', since: '状语从句（原因/时间）', unless: '条件状语从句', until: '时间状语从句',
    till: '时间状语从句', once: '状语从句（一旦）', if: '条件状语从句', whenever: '时间状语从句',
    wherever: '地点状语从句', lest: '目的状语从句', whatever: '让步状语从句 / 名词性从句', whoever: '让步状语从句 / 名词性从句',
  };

  function isPP(w) {
    if (PP_SAME.has(w)) return true;
    const cands = lex.formsOf(w);
    for (const c of cands) if (c[1].includes('d')) return true;
    const e = lex.entry(w);
    if (e && e.ex[1] && e.ex[1].includes('d')) return true;
    if (w.length > 4 && w.endsWith('ed')) {
      const r = lex.resolve(w);
      return !!r && r.lemma !== w && lex.posOf(r.lemma).has('v');
    }
    return false;
  }
  function isIng(w) {
    if (w.length < 5 || !w.endsWith('ing') || NOT_PARTICIPLE.has(w)) return false;
    const cands = lex.formsOf(w);
    for (const c of cands) if (c[1].includes('i')) return true;
    const e = lex.entry(w);
    if (e && e.ex[1] && e.ex[1].includes('i')) return true;
    const r = lex.resolve(w);
    return !!r && r.lemma !== w && lex.posOf(r.lemma).has('v');
  }
  const lemmaOf = (w) => { const r = lex.resolve(w); return r ? r.lemma : w; };
  const anyLemma = (w, group) => group.has(w) || group.has(lemmaOf(w)) || lex.formsOf(w).some((c) => group.has(c[0]));
  const isAdj = (w) => lex.posOf(w).has('a');
  const isNoun = (w) => { const r = lex.resolve(w); return !!r && lex.posOf(r.lemma).has('n'); };
  const isVerb = (w) => lex.posOf(w).has('v');
  const isAdv = (w) => MID_ADV.has(w) || (w.length > 4 && w.endsWith('ly'));
  const isComparative = (w) => w === 'more' || w === 'less' || w === 'fewer' || w === 'better' || w === 'worse' ||
    w === 'further' || lex.formsOf(w).some((c) => c[1].includes('r'));

  function tokenize(sentence) {
    const toks = [];
    let gap = '';
    lex.scan(sentence, (raw, start) => {
      let w = raw.toLowerCase().replace(/[’‘]/g, "'");
      const end = start + raw.length;
      const m = /^(.+?)'(re|ve|ll|m)$/.exec(w);
      if (m) {
        toks.push({ w: m[1], pre: gap, start, end });
        toks.push({ w: { re: 'are', ve: 'have', ll: 'will', m: 'am' }[m[2]], pre: '', start, end });
      } else {
        const neg = /^(.+?)n't$/.exec(w);
        if (neg) {
          const base = w === "can't" ? 'can' : w === "won't" ? 'will' : w === "shan't" ? 'shall' : neg[1];
          toks.push({ w: base, pre: gap, start, end });
          toks.push({ w: 'not', pre: '', start, end });
        } else {
          toks.push({ w: w.replace(/'s$|'$/, ''), pre: gap, start, end });
        }
      }
      gap = '';
    }, (g) => { gap += g; });
    return toks;
  }

  function detect(sentence) {
    const T = tokenize(sentence);
    const n = T.length;
    const found = [];
    const seen = new Set();
    const W = (i) => (i >= 0 && i < n ? T[i].w : '');
    const comma = (i) => i > 0 && i < n && /[,;:—–(]/.test(T[i].pre);
    const lower = ' ' + T.map((t) => t.w).join(' ') + ' ';
    const isQuestion = /\?["”’']*\s*$/.test(sentence);
    const add = (id, label, from, to, pri) => {
      const key = id + '|' + label;
      if (seen.has(key)) return;
      seen.add(key);
      let text = '';
      if (from != null && from >= 0 && from < n) {
        to = Math.min(n - 1, to == null ? from : to);
        text = sentence.slice(T[from].start, T[to].end);
        if (text.length > 60) text = text.slice(0, 58) + '…';
      }
      found.push({ id, label, text, pri: pri || 5 });
    };
    const skipAdv = (i) => { let k = 0; while (i < n && k < 2 && isAdv(T[i].w)) { i++; k++; } return i; };
    const indexOf = (word, from, to) => { for (let i = from; i < Math.min(n, to); i++) if (T[i].w === word) return i; return -1; };
    const used = new Set();      // 已经归入某个谓语结构的助动词位置

    // ---- 谓语动词结构：情态 / 完成 / 被动 / 进行 -------------------------
    for (let i = 0; i < n; i++) {
      const w = T[i].w;
      if (MODAL.has(w)) {
        const j = skipAdv(i + 1);
        if (W(j) === 'have') {
          let k = skipAdv(j + 1);
          const k0 = k;
          if (W(k) === 'been') k = skipAdv(k + 1);
          if (isPP(W(k)) || isIng(W(k)) || W(k0) === 'been') {
            used.add(j);
            const past = w === 'would' || w === 'could' || w === 'might' || w === 'should';
            add('modal-verbs', '情态动词 + have done' + (past ? '（对过去的推测，或与过去事实相反）' : '（对过去的推测）'), i, Math.min(k, n - 1), 2);
            if (w === 'will' || w === 'shall') add('tenses-perfect', '将来完成时：will have done', i, Math.min(k, n - 1), 4);
          }
        } else if (W(j) === 'be') {
          const k = skipAdv(j + 1);
          if (isPP(W(k)) && !STATIVE_PP.has(W(k))) {
            used.add(j);
            add('passive-voice', '情态动词的被动：' + w + ' be done', i, k, 4);
          }
        }
        continue;
      }
      if (HAVE.has(w) && !used.has(i)) {
        if (W(i + 1) === 'to' || (w === 'had' && W(i + 1) === 'better')) continue;
        const j = skipAdv(i + 1);
        let label = null, end = j;
        if (W(j) === 'been') {
          const k = skipAdv(j + 1);
          used.add(j);
          if (isPP(W(k)) && !STATIVE_PP.has(W(k))) { add('passive-voice', '完成时的被动：have been done', i, k, 4); end = k; }
          else if (isIng(W(k))) { add('tenses-perfect', '完成进行时：have been doing', i, k, 4); continue; }
          label = true;
        } else if (isPP(W(j)) && j < n) {
          label = true;
        }
        if (label) {
          if (w === 'having') add('participles', '分词的完成式：having done', i, end, 3);
          else if (W(i - 1) !== 'to') add('tenses-perfect', w === 'had' ? '过去完成时：had done' : '现在完成时：have / has done', i, end, 5);
        }
        continue;
      }
      if (BE.has(w) && !used.has(i)) {
        const j = skipAdv(i + 1);
        const x = W(j);
        if (x === 'being' && isPP(W(skipAdv(j + 1)))) {
          add('passive-voice', '进行时的被动：be being done', i, skipAdv(j + 1), 4);
        } else if (x === 'going' && W(j + 1) === 'to') {
          add('tenses-simple-progressive', '将来时：be going to do', i, j + 2, 7);
        } else if (x === 'used' && W(j + 1) === 'to' && isIng(W(j + 2))) {
          add('gerund', 'be used to doing（习惯于，to 是介词）', i, j + 2, 3);
        } else if (isPP(x) && !STATIVE_PP.has(x)) {
          if (REPORT.has(lemmaOf(x)) && W(j + 1) === 'to') add('passive-voice', '“sb / sth is said to do”句型', i, j + 1, 3);
          else if (w === 'be' && W(i - 1) === 'to') add('infinitive', '不定式的被动：to be done', i - 1, j, 4);
          else add('passive-voice', '被动语态：be + 过去分词', i, j, 5);
        } else if (isIng(x) && !NOUNY_ING.has(x) && !isAdj(x)) {
          add('tenses-simple-progressive', '进行时：be + doing', i, j, 8);
        }
      }
    }

    // ---- 虚拟语气 ---------------------------------------------------------
    const hasWould = /\b(would|could|might)\b/.test(lower);
    const ifAt = indexOf('if', 0, n);
    if (ifAt >= 0 && hasWould) {
      const seg = T.slice(ifAt, Math.min(n, ifAt + 14)).map((t) => t.w);
      const hadPP = seg.some((x, k) => x === 'had' && isPP(seg[skipRel(seg, k + 1)] || ''));
      if (seg.includes('were') || hadPP) add('subjunctive', '虚拟条件句：if … were / had done …, would …', ifAt, Math.min(n - 1, ifAt + 5), 1);
    }
    function skipRel(seg, k) { let c = 0; while (k < seg.length && c < 2 && isAdv(seg[k])) { k++; c++; } return k; }
    if (/^(had|were|should)$/.test(W(0)) && !isQuestion && (PRON.has(W(1)) || DET.has(W(1)) || isNoun(W(1))) && /\b(would|could|might|should)\b/.test(lower.slice(W(0).length + 2))) {
      add('subjunctive', '省略 if 的虚拟倒装：Had / Were / Should + 主语', 0, 2, 1);
    }
    for (let i = 0; i < n; i++) {
      const w = T[i].w;
      if ((w === 'wish' || w === 'wishes' || w === 'wished') && T.slice(i + 1, i + 7).some((t) => /^(were|had|would|could)$/.test(t.w))) {
        add('subjunctive', 'wish 后的虚拟语气', i, Math.min(n - 1, i + 4), 1);
      }
      if (w === 'if' && W(i + 1) === 'only') add('subjunctive', 'if only（要是……就好了）', i, i + 1, 1);
      if (w === 'but' && W(i + 1) === 'for' && hasWould) add('subjunctive', 'but for（要不是）：含蓄虚拟条件', i, i + 1, 1);
      if (w === 'would' && W(i + 1) === 'rather') add('subjunctive', 'would rather（宁愿）', i, i + 1, 3);
      if (w === 'had' && W(i + 1) === 'better') add('modal-verbs', 'had better do（最好）', i, i + 1, 4);
      if (w === 'used' && W(i + 1) === 'to' && !BE.has(W(i - 1)) && !isIng(W(i + 2)) && isVerb(W(i + 2))) add('modal-verbs', 'used to do（过去常常）', i, i + 2, 4);
      if ((w === 'as' && (W(i + 1) === 'if' || W(i + 1) === 'though')) && T.slice(i + 2, i + 7).some((t) => t.w === 'were' || t.w === 'had')) {
        add('subjunctive', 'as if / as though 后的虚拟语气', i, i + 1, 2);
      }
      const itIsTime = (/^(is|was)$/.test(W(i - 1)) && W(i - 2) === 'it') || (/^(high|about)$/.test(W(i - 1)) && /^(is|was)$/.test(W(i - 2)) && W(i - 3) === 'it');
      if (w === 'time' && itIsTime && (W(i + 1) === 'that' || PRON.has(W(i + 1)) || DET.has(W(i + 1)))) {
        add('subjunctive', 'It is (high) time (that) + 过去式', Math.max(0, i - 3), i, 2);
      }
      if (w === 'that' && i > 0) {
        const head = lemmaOf(W(i - 1));
        if (anyLemma(W(i - 1), MANDATIVE)) {
          add('subjunctive', '表建议、要求的词 + that + (should) 动词原形', i - 1, i, 2);
        }
      }
    }

    // ---- 倒装 -------------------------------------------------------------
    if (!isQuestion && n > 3) {
      const w0 = W(0), w1 = W(1), w2 = W(2);
      if (/^(never|seldom|rarely|hardly|scarcely|barely|little|nor|neither)$/.test(w0) && AUX.has(w1)) {
        add('inversion', '否定词位于句首引起的部分倒装', 0, 2, 1);
      } else if (w0 === 'not' && w1 === 'only' && AUX.has(w2)) {
        add('inversion', 'Not only 位于句首引起的部分倒装', 0, 3, 1);
      } else if (w0 === 'not' && w1 === 'until') {
        add('inversion', 'Not until 位于句首，主句部分倒装', 0, 1, 1);
      } else if (w0 === 'no' && w1 === 'sooner') {
        add('inversion', 'No sooner had … than（一……就）', 0, 2, 1);
      } else if (w0 === 'only' && /^(when|if|by|then|after|in|through|with|recently|later|once|because|at|under)$/.test(w1) && T.slice(2).some((t, k) => AUX.has(t.w) && (PRON.has(W(k + 3)) || DET.has(W(k + 3))))) {
        add('inversion', 'Only + 状语位于句首，主句部分倒装', 0, 1, 1);
      } else if (/^(under no circumstances|by no means|in no way|at no time|on no account|in no case)\b/.test(lower.trim())) {
        add('inversion', '含否定意义的短语位于句首引起的部分倒装', 0, 3, 1);
      } else if (w0 === 'so' && (isAdj(w1) || isAdv(w1)) && AUX.has(w2)) {
        add('inversion', 'So + 形容词/副词位于句首的倒装（so … that）', 0, 2, 1);
      } else if ((w1 === 'as' || w1 === 'though') && (isAdj(w0) || isAdv(w0)) && (PRON.has(w2) || DET.has(w2)) && comma(indexOfComma(3))) {
        add('inversion', 'as / though 引导的让步状语从句倒装', 0, 2, 1);
      } else if (w0 === 'there' && /^(is|are|was|were|exists?|existed|remains?|remained|lies?|lay|stands?|stood|seems?|appears?|comes?|came|has|have|had|will|may|might|must|can|could|would|should)$/.test(w1)) {
        add('basic-patterns', 'there be 句型（存在句）', 0, 1, 8);
      }
    }
    function indexOfComma(from) { for (let i = from; i < Math.min(n, from + 8); i++) if (comma(i)) return i; return -1; }
    for (let i = 1; i < n - 1; i++) {
      if ((T[i].w === 'nor' || T[i].w === 'neither') && comma(i) && AUX.has(W(i + 1))) add('inversion', 'nor / neither + 助动词 + 主语（也不）', i, i + 2, 1);
    }

    // ---- it：强调句 / 形式主语 / 形式宾语 ---------------------------------
    for (let i = 0; i < n - 3; i++) {
      if (T[i].w !== 'it' || !/^(is|was|seems?|seemed|appears?|appeared|remains?|becomes?|became)$/.test(W(i + 1))) continue;
      if (i > 0 && !comma(i) && !/^(that|and|but|because|if|although|though|when|while|since|so|for|yet)$/.test(W(i - 1))) continue;
      let j = i + 2;
      while (j < n && (isAdv(W(j)) && W(j) !== 'not' && W(j) !== 'only')) j++;
      const x = W(j);
      const thatAt = (() => { for (let k = j + 1; k < Math.min(n, j + 22); k++) if (T[k].w === 'that' || T[k].w === 'who') return k; return -1; })();
      const toAt = indexOf('to', j + 1, j + 7);
      if (x === 'not' && W(j + 1) === 'until' && thatAt > 0) {
        add('emphasis', '强调句：It was not until … that …', i, j + 1, 1);
      } else if (thatAt === j + 1 && (isPP(x) && REPORT.has(lemmaOf(x)))) {
        add('passive-voice', 'It is said / believed that …（据说，it 作形式主语）', i, thatAt, 2);
      } else if (thatAt === j + 1 && (isAdj(x) || isPP(x) || /^(likely|unlikely|clear|true|possible|obvious|evident|certain|apparent)$/.test(x))) {
        add('pronouns-it', 'it 作形式主语：It is + 形容词 + that 从句', i, thatAt, 2);
        if (MANDATIVE_ADJ.has(x)) add('subjunctive', 'It is important / necessary that + (should) 动词原形', i, thatAt, 2);
      } else if (thatAt > j + 1 && /^(is|was)$/.test(W(i + 1)) && !isAdj(x) && !isPP(x)) {
        add('emphasis', '强调句：It is / was … that / who …（可能）', i, thatAt, 2);
      } else if (toAt > 0 && (isAdj(x) || isAdv(x)) && isVerb(W(toAt + 1))) {
        add('pronouns-it', 'it 作形式主语：It is + 形容词 + (for sb) to do', i, toAt + 1, 3);
      }
    }
    for (let i = 0; i < n - 3; i++) {
      if (W(i + 1) === 'it' && /^(find|make|think|consider|believe|feel|deem)$/.test(lemmaOf(T[i].w)) && isAdj(W(i + 2)) && /^(to|that|for)$/.test(W(i + 3))) {
        add('pronouns-it', 'it 作形式宾语：find / make it + 形容词 + to do / that', i, i + 3, 2);
      }
    }
    if (!isQuestion) {
      for (let i = 1; i < n - 1; i++) {
        if (/^(do|does|did)$/.test(T[i].w) && isVerb(W(i + 1)) && !isAdv(W(i + 1)) && !/^(not|n't|so|it|this|that|what|the)$/.test(W(i + 1)) &&
            (PRON.has(W(i - 1)) || isNoun(W(i - 1))) && !/^(what|how|why|when|where|who|which|whom|nor|neither|than|as|so)$/.test(W(i - 1)) &&
            !/\b(what|how|why|when|where|who|which|nor|neither|never|seldom|rarely|only|than)\b/.test(' ' + T.slice(Math.max(0, i - 6), i).map((t) => t.w).join(' ') + ' ')) {
          add('emphasis', 'do / does / did + 动词原形：强调谓语（可能）', i, i + 1, 4);
          break;
        }
      }
    }

    // ---- 从句：关系词 / that / what / whether ------------------------------
    for (let i = 0; i < n; i++) {
      const w = T[i].w;
      const prev = W(i - 1);
      if (w === 'which' || w === 'who' || w === 'whom' || w === 'whose') {
        if (i === 0) { if (!isQuestion) add('noun-clauses', w + ' 引导的名词性从句', 0, 0, 4); continue; }
        if (PREP.has(prev) && w !== 'who') {
          if (prev === 'of' && /^(most|some|many|all|both|none|each|one|two|three|several|few|much|half|any|either|neither)$/.test(W(i - 2))) {
            add('attributive-clause', '“数量词 + of which / whom”引导的定语从句', i - 2, i, 2);
          } else {
            add('attributive-clause', '“介词 + which / whom”引导的定语从句', i - 1, i, 2);
          }
        } else if (comma(i) && w === 'which') {
          add('attributive-clause', '非限制性定语从句：, which …', i, Math.min(n - 1, i + 2), 2);
        } else if (WH_VERBS.has(lemmaOf(prev)) && !isNoun(prev)) {
          add('noun-clauses', w + ' 引导的宾语从句', i - 1, i, 3);
        } else {
          add('attributive-clause', '定语从句：' + w, i - 1, Math.min(n - 1, i + 2), 3);
        }
      } else if (w === 'that' && i > 0) {
        const head = lemmaOf(prev);
        if (prev === 'so' || prev === 'such' || prev === 'now' || prev === 'in' || prev === 'provided' || prev === 'given' || prev === 'order' || prev === 'fear' && W(i - 2) === 'for') continue;
        if (isPP(prev) && BE.has(W(i - 2)) && W(i - 3) === 'it') continue;
        if (APPOS_NOUN.has(prev)) add('noun-clauses', '同位语从句：' + prev + ' that …', i - 1, Math.min(n - 1, i + 2), 2);
        else if (anyLemma(prev, REPORT) && !(isNoun(prev) && DET.has(W(i - 2)))) add('noun-clauses', '宾语从句：' + prev + ' that …', i - 1, Math.min(n - 1, i + 2), 4);
        else if (REPORT_ADJ.has(prev)) add('noun-clauses', '形容词后的宾语从句：' + prev + ' that …', i - 1, i, 4);
        else if (/^(is|was|be|are|were)$/.test(prev) && !W(i - 2).match(/^(it|this|that)$/)) add('noun-clauses', '表语从句：… is that …', i - 1, Math.min(n - 1, i + 2), 3);
        else if (isNoun(prev) && !DET.has(prev) && !comma(i) && i + 1 < n && !/^(is|was|of)$/.test(W(i + 1)) || /^(all|everything|anything|nothing|something|those|one|ones)$/.test(prev)) {
          add('attributive-clause', '定语从句：that（可能）', i - 1, Math.min(n - 1, i + 2), 4);
        }
      } else if (w === 'what' && !isQuestion) {
        add('noun-clauses', i === 0 ? '主语从句：What … + 谓语' : 'what 引导的名词性从句（= the thing that）', i, Math.min(n - 1, i + 2), 3);
      } else if (w === 'whether') {
        add('noun-clauses', 'whether 引导的从句（是否 / 无论）', i, Math.min(n - 1, i + 2), 3);
      } else if (w === 'where' || w === 'when' || w === 'why') {
        if (i === 0 && isQuestion) continue;
        if (w === 'why' && (prev === 'reason' || prev === 'reasons')) add('attributive-clause', '定语从句：the reason why …', i - 1, i, 3);
        else if (w === 'why' && i > 0) add('noun-clauses', 'why 引导的名词性从句', i, Math.min(n - 1, i + 2), 4);
        else if (w === 'where' && i > 0 && (PLACE_NOUN.has(prev) || (isNoun(prev) && !comma(i) && !WH_VERBS.has(lemmaOf(prev))))) add('attributive-clause', '定语从句：关系副词 where（= in / at which）', i - 1, Math.min(n - 1, i + 2), 3);
        else if (w === 'when' && i > 0 && TIME_NOUN.has(prev) && !comma(i)) add('attributive-clause', '定语从句：关系副词 when', i - 1, Math.min(n - 1, i + 2), 3);
        else if (w === 'when' && (isIng(W(i + 1)) || (isPP(W(i + 1)) && !PRON.has(W(i + 1)) && !DET.has(W(i + 1))))) add('ellipsis-substitution', '状语从句的省略：when ' + W(i + 1), i, i + 1, 3);
        else if (w === 'when') add('adverbial-clauses', '时间状语从句：when', i, Math.min(n - 1, i + 2), 6);
        else if (w === 'where') add('adverbial-clauses', 'where 引导的从句（地点状语 / 名词性从句）', i, Math.min(n - 1, i + 2), 6);
      } else if (w === 'how' && i > 0 && !isQuestion) {
        add('noun-clauses', 'how 引导的名词性从句', i, Math.min(n - 1, i + 2), 5);
      }
    }

    // ---- 状语从句连接词 ---------------------------------------------------
    const phraseHit = new Set();
    SUBORD_PHRASES.forEach(([ph, label, id]) => {
      const at = lower.indexOf(' ' + ph + ' ');
      if (at >= 0) { add(id, label + '：' + ph, null, null, 4); ph.split(' ').forEach((x) => phraseHit.add(x + '@' + ph)); }
    });
    for (let i = 0; i < n; i++) {
      const w = T[i].w;
      if (!SUBORD[w]) continue;
      if (w === 'if' && (W(i - 1) === 'as' || W(i - 1) === 'even' || W(i + 1) === 'only')) continue;
      if (w === 'though' && (W(i - 1) === 'as' || W(i - 1) === 'even')) continue;
      if (w === 'once' && (W(i - 1) === 'at' || W(i + 1) === 'again' || W(i + 1) === 'more' || W(i + 1) === 'upon' || !(PRON.has(W(i + 1)) || DET.has(W(i + 1)) || isIng(W(i + 1)) || isPP(W(i + 1))))) continue;
      if (w === 'since' && /^\d/.test(sentence.slice(T[i].end).trim())) continue;
      if (w === 'until' && W(i - 1) === 'not') continue;
      const nx = W(i + 1);
      if (/^(when|while|if|although|though|once|unless|until)$/.test(w) && nx && (isIng(nx) || (isPP(nx) && !PRON.has(nx)) || /^(necessary|possible|any|so|not|ever)$/.test(nx))) {
        add('ellipsis-substitution', '状语从句的省略：' + w + ' ' + nx, i, i + 1, 3);
        continue;
      }
      add('adverbial-clauses', SUBORD[w] + '：' + w, i, Math.min(n - 1, i + 2), 5);
    }
    for (let i = 0; i < n - 2; i++) {
      if ((T[i].w === 'so' && (isAdj(W(i + 1)) || isAdv(W(i + 1)) || /^(many|much|few|little)$/.test(W(i + 1)))) || T[i].w === 'such') {
        const t = indexOf('that', i + 1, i + 9);
        if (t > i + 1) add('adverbial-clauses', '结果状语从句：' + T[i].w + ' … that', i, t, 4);
      }
    }

    // ---- 非谓语动词 -------------------------------------------------------
    for (let i = 0; i < n; i++) {
      const w = T[i].w;
      const prev = W(i - 1);
      const nx = W(i + 1);
      if (w === 'to' && nx) {
        if (prev === 'order' && W(i - 2) === 'in') add('infinitive', 'in order to do：目的状语', i - 2, i + 1, 4);
        else if (prev === 'as' && W(i - 2) === 'so') add('infinitive', 'so as to do：目的状语', i - 2, i + 1, 4);
        else if (prev === 'only' && comma(i - 1) && isVerb(nx)) add('infinitive', 'only to do：出乎意料的结果', i - 1, i + 1, 3);
        else if (prev === 'enough' && isVerb(nx)) add('infinitive', 'enough to do', i - 1, i + 1, 5);
        else if (nx === 'have' && isPP(W(skipAdv(i + 2)))) add('infinitive', '不定式的完成式：to have done', i, skipAdv(i + 2), 3);
        else if (i === 0 && isVerb(nx) && !isIng(nx)) add('infinitive', '不定式短语位于句首（表目的，或作主语）', 0, Math.min(n - 1, 2), 4);
        else if (isIng(nx) && TO_PREP_HEAD.has(prev)) add('gerund', 'to 是介词，后接动名词：' + prev + ' to doing', i - 1, i + 1, 3);
        else if (isVerb(nx) && !isIng(nx) && indexOf('too', Math.max(0, i - 5), i) >= 0) add('infinitive', 'too … to do（太……以至于不能）', indexOf('too', Math.max(0, i - 5), i), i + 1, 3);
        continue;
      }
      if (w === 'with' && i + 3 < n) {
        for (let k = i + 2; k <= Math.min(n - 1, i + 4); k++) {
          if ((isIng(W(k)) && !NOUNY_ING.has(W(k)) || (isPP(W(k)) && W(k).length > 3 && !isNoun(W(k)))) && isNoun(W(k - 1)) && !PREP.has(W(k - 1)) && !DET.has(W(k))) {
            if (i === 0 || comma(i)) add('participles', 'with 复合结构：with + 名词 + 分词', i, k, 3);
            break;
          }
        }
      }
      if (isIng(w) && !NOUNY_ING.has(w) && !used.has(i)) {
        const afterBe = BE.has(prev) || (isAdv(prev) && BE.has(W(i - 2)));
        if (afterBe) continue;
        if (i === 0) {
          const c = indexOfComma(1);
          if (w === 'having') continue;
          if (c > 0) add('participles', '现在分词短语作状语（位于句首）', 0, Math.min(n - 1, 2), 3);
          else add('gerund', '动名词（短语）作主语（可能）', 0, Math.min(n - 1, 2), 4);
        } else if (comma(i) && !PREP.has(prev)) {
          add('participles', '现在分词短语作状语（伴随 / 结果）', i, Math.min(n - 1, i + 2), 3);
        } else if (PREP.has(prev) && prev !== 'to' && prev !== 'during') {
          add('gerund', '介词 + 动名词：' + prev + ' doing', i - 1, i, 6);
        } else if (/^(when|while|if|although|though|once|unless|until|before|after)$/.test(prev)) {
          if (prev === 'before' || prev === 'after') add('gerund', '介词 + 动名词：' + prev + ' doing', i - 1, i, 6);
        } else if (isNoun(prev) && !DET.has(prev) && !MODAL.has(prev) && !comma(i) && (DET.has(nx) || PREP.has(nx) || isNoun(nx))) {
          add('participles', '现在分词作后置定语（可能）', i - 1, Math.min(n - 1, i + 1), 6);
        }
        continue;
      }
      if (isPP(w) && !used.has(i) && !BE.has(prev) && !HAVE.has(prev) && !(isAdv(prev) && (BE.has(W(i - 2)) || HAVE.has(W(i - 2))))) {
        if (i === 0 && w.length > 3 && !PRON.has(w) && !DET.has(w) && (PREP.has(nx) || nx === 'as' || comma(1)) && indexOfComma(1) > 0) {
          add('participles', '过去分词短语作状语（位于句首）', 0, Math.min(n - 1, 2), 3);
        } else if (i > 0 && isNoun(prev) && !DET.has(prev) && (nx === 'by' || (POSTMOD_PP.has(w) && (PREP.has(nx) || nx === 'as')))) {
          add('participles', '过去分词作后置定语：名词 + done + 介词短语', i - 1, Math.min(n - 1, i + 1), 4);
        }
      }
    }

    // ---- 比较结构 ---------------------------------------------------------
    for (let i = 0; i < n; i++) {
      const w = T[i].w;
      if (w === 'than') {
        if (W(i - 1) === 'rather') { add('adjectives-adverbs-comparison', 'rather than（而不是）', i - 1, i, 5); continue; }
        if ((W(i - 1) === 'more' || W(i - 1) === 'less') && /^(no|not)$/.test(W(i - 2))) { add('adjectives-adverbs-comparison', W(i - 2) + ' ' + W(i - 1) + ' than（注意 no 与 not 的区别）', i - 2, i, 3); continue; }
        let from = i - 1;
        for (let k = i - 1; k >= Math.max(0, i - 6); k--) if (isComparative(T[k].w)) { from = k; break; }
        if (from > 0 && /^(times|twice)$/.test(W(from - 1))) add('adjectives-adverbs-comparison', '倍数表达：… times + 比较级 + than', from - 1, i, 3);
        else add('adjectives-adverbs-comparison', '比较级 … than', from, i, 5);
      } else if (w === 'as' && i + 2 < n) {
        const second = W(i + 2) === 'as' ? i + 2 : W(i + 3) === 'as' ? i + 3 : -1;
        if (second < 0 || /^(well|soon|long|far|if|though|such)$/.test(W(i + 1))) continue;
        if (!(isAdj(W(i + 1)) || isAdv(W(i + 1)) || /^(much|many|little|few)$/.test(W(i + 1)))) continue;
        if (/^(times|twice|half)$/.test(W(i - 1))) add('adjectives-adverbs-comparison', '倍数表达：… times as … as', i - 1, second, 3);
        else add('adjectives-adverbs-comparison', '同级比较：as … as', i, second, 5);
      } else if (w === 'the' && isComparative(W(i + 1)) && (i === 0 || comma(i))) {
        for (let k = i + 2; k < n - 1; k++) {
          if (T[k].w === 'the' && comma(k) && isComparative(W(k + 1))) { add('adjectives-adverbs-comparison', 'the + 比较级 …, the + 比较级 …（越……越……）', i, k + 1, 2); break; }
        }
      }
    }

    // ---- 并列与逻辑连接词 -------------------------------------------------
    if (/ not only /.test(lower) && / but /.test(lower) && W(0) !== 'not') add('long-sentences', '并列结构：not only … but (also) …', null, null, 5);
    if (/ either /.test(lower) && / or /.test(lower)) add('long-sentences', '并列结构：either … or …', null, null, 6);
    if (/ neither /.test(lower) && / nor /.test(lower)) add('long-sentences', '并列结构：neither … nor …', null, null, 6);
    if (/ not so much /.test(lower) && / as /.test(lower)) add('adjectives-adverbs-comparison', 'not so much A as B（与其说 A 不如说 B）', null, null, 2);
    let marks = 0;
    DISCOURSE_PHRASES.forEach(([ph, rel]) => {
      if (marks < 2 && lower.includes(' ' + ph + ' ')) { add('discourse-markers', '逻辑连接词：' + ph + '（' + rel + '）', null, null, 7); marks++; }
    });
    for (let i = 0; i < n && marks < 2; i++) {
      const rel = DISCOURSE[T[i].w];
      if (!rel) continue;
      if (T[i].w === 'instead' && W(i + 1) === 'of') continue;
      add('discourse-markers', '逻辑连接词：' + T[i].w + '（' + rel + '）', i, i, 7);
      marks++;
    }

    if (n >= 35) add('long-sentences', '长难句（' + n + ' 词）：先找谓语，再切分从句', null, null, 9);

    found.sort((a, b) => a.pri - b.pri);
    return found.slice(0, 9);
  }

  // 把长句按标点和从句引导词粗略切成意群，帮助看清结构
  const BREAK_BEFORE = set('which who whom whose because although though whereas while unless until whether if when where since');
  function chunk(sentence) {
    const T = tokenize(sentence);
    if (T.length < 14) return null;
    const cuts = [0];
    for (let i = 1; i < T.length; i++) {
      const hardBreak = /[,;:—–]/.test(T[i].pre);
      const w = T[i].w;
      let soft = BREAK_BEFORE.has(w) && !PREP.has(T[i - 1].w);
      if (PREP.has(w) && i + 1 < T.length && /^(which|whom|whose)$/.test(T[i + 1].w)) soft = true;
      if (w === 'that' && (anyLemma(T[i - 1].w, REPORT) || APPOS_NOUN.has(T[i - 1].w))) soft = true;
      if ((w === 'and' || w === 'but' || w === 'or') && hardBreak) soft = true;
      if ((hardBreak || soft) && T[i].start !== T[cuts[cuts.length - 1]].start) cuts.push(i);
    }
    if (cuts.length < 3) return null;
    const out = [];
    for (let c = 0; c < cuts.length; c++) {
      const from = T[cuts[c]].start;
      const to = c + 1 < cuts.length ? T[cuts[c + 1]].start : sentence.length;
      const text = sentence.slice(from, to).trim();
      if (!text) continue;
      const first = T[cuts[c]].w;
      const second = cuts[c] + 1 < T.length ? T[cuts[c] + 1].w : '';
      const marker = BREAK_BEFORE.has(first) || first === 'that' || first === 'what' || first === 'how' || first === 'why' ||
        (PREP.has(first) && /^(which|whom|whose)$/.test(second));
      out.push({ text, sub: marker });
    }
    // 把过短的碎片并到前一块
    const merged = [];
    out.forEach((c) => {
      const prev = merged[merged.length - 1];
      if (prev && c.text.split(/\s+/).length <= 2 && !c.sub) prev.text += ' ' + c.text;
      else merged.push(c);
    });
    return merged.length >= 3 ? merged : null;
  }

  RL.grammarDetect = { detect, chunk, tokenize };
})();
