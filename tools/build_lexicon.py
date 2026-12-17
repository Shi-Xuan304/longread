#!/usr/bin/env python3
"""把几份开放许可的词典数据合并成离线英汉词典，供查词面板按需加载。

用法:  python3 tools/build_lexicon.py

词头是 data/dict.tsv（build_dict.py 生成）里的全部核心词，变形表用来匹配例句里的 went、taken 等。
数据源第一次运行时下载到 tools/cache/lexicon/，之后直接用缓存：
  ECDICT (MIT)                           完整中文释义、短语、英式音标
  Open English WordNet 2026 (CC BY 4.0)  英文释义、近义词、反义词
  ipa-dict en_US (MIT，源自 CMUdict)      美式音标
  Tatoeba (CC BY 2.0 FR)                 英汉对照例句；全部英文句子还用来统计短语常用度
  OpenCC TSCharacters.txt (Apache-2.0)   只用来识别繁体字，不进入输出

输出:
  data/lexicon/<a…z|0>.js   每个文件只有一句  RL_LEX("<k>",{词:词条,…});
  data/lexicon/VERSION      全部分片内容的 sha1 前 10 位
  data/LEXICON-SOURCES.txt  来源与许可
词条字段（空的省略）:
  p  [英音, 美音]                     z  中文释义行（ECDICT 完整释义）
  e  [[词性, 英文释义, [例句…]], …]    s  近义词     a  反义词
  x  [[英文例句, 中文], …]            ph [[短语, 中文], …]
"""
import bz2
import csv
import gzip
import hashlib
import heapq
import http.client
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict

csv.field_size_limit(10**9)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "tools", "cache", "lexicon")
OUT_DIR = os.path.join(ROOT, "data", "lexicon")
DICT_TSV = os.path.join(ROOT, "data", "dict.tsv")
SOURCES_TXT = os.path.join(ROOT, "data", "LEXICON-SOURCES.txt")
UA = "open-lexicon-build/1.0 (offline dictionary data build script; Python-urllib)"

ECDICT_COMMIT = "39cfb9672c0906b63569e0453c2e6abfb9ab182a"
IPA_DICT_COMMIT = "972cd67dd5f96bc5660e28070cde26e3928abcd7"
OPENCC_COMMIT = "5c764a5a886f46eb365656ed91a0410d7162fac6"
WN_FILE = "english-wordnet-2026.xml.gz"
SOURCES = {  # 缓存文件名: 下载地址
    "ecdict.csv": f"https://raw.githubusercontent.com/skywind3000/ECDICT/{ECDICT_COMMIT}/ecdict.csv",
    WN_FILE: f"https://github.com/globalwordnet/english-wordnet/releases/download/2026-edition/{WN_FILE}",
    "ipa-en_US.txt": f"https://raw.githubusercontent.com/open-dict-data/ipa-dict/{IPA_DICT_COMMIT}/data/en_US.txt",
    "eng_sentences.tsv.bz2": "https://downloads.tatoeba.org/exports/per_language/eng/eng_sentences.tsv.bz2",
    "cmn_sentences.tsv.bz2": "https://downloads.tatoeba.org/exports/per_language/cmn/cmn_sentences.tsv.bz2",
    "eng-cmn_links.tsv.bz2": "https://downloads.tatoeba.org/exports/per_language/eng/eng-cmn_links.tsv.bz2",
    "TSCharacters.txt": f"https://raw.githubusercontent.com/BYVoid/OpenCC/{OPENCC_COMMIT}"
                        "/data/dictionary/TSCharacters.txt",
}

SIZE_BUDGET = 16_000_000  # 全部分片加起来的字节数上限
MAX_Z_LINES, MAX_Z_CHARS = 12, 160
MAX_SENSES, MAX_SENSE_EX, MAX_SENSE_EX_CHARS = 8, 2, 140
MAX_SYN, MAX_ANT = 10, 6
MAX_X, MAX_X_CHARS = 4, 160
MAX_PH, MAX_PH_WORDS, MAX_PH_ZH = 10, 4, 48
COMMON_RANK = 20000
SAMPLE_WORDS = ("run", "abandon", "take", "the", "photosynthesis", "account")

# dict.tsv 的标签位（见 build_dict.py）：中考 1 高考 2 四级 4 六级 8 考研 16
IMPORTANT_BITS = 1 | 2 | 4 | 8 | 16
FUNC_WORDS = frozenset("a an the of to in on at by for with from up out off down over into about be "
                       "one's oneself sb sth somebody something".split())
PLACEHOLDERS = frozenset("sb sth somebody something".split())
POSSESSIVES = frozenset("my your his her its our their one's".split())
REFLEXIVES = frozenset("myself yourself himself herself itself ourselves yourselves themselves oneself".split())

# 例句过滤：HARD 出现就不用；SOFT 只在查的正是这个词时才用
HARD_BLOCK = frozenset("""
fuck fucks fucked fucking fucker fuckers motherfucker shit shits shitty bullshit bitch bitches bastard bastards
cunt cunts dick dicks dickhead cock cocks pussy asshole assholes arse arsehole whore whores slut sluts porn porno
pornographic pornography orgasm orgasms masturbate masturbating masturbation penis penises vagina vaginas
nigger niggers faggot faggots fag retard dildo horny boobs tits blowjob erection cum semen sexy rape raped rapes
raping rapist rapists molest molested molesting pedophile incest piss pissed pissing""".split())
SOFT_BLOCK = frozenset("""
sex sexual sexually naked nude kill kills killed killing killer killers murder murders murdered murderer murdering
suicide stab stabs stabbed stabbing behead beheaded decapitate decapitated torture tortured torturing corpse
corpses blood bloody massacre massacred slaughter slaughtered strangle strangled shoot shoots shooting shot gun
guns hanged damn damned hell""".split())
# 判断“近似重复”时忽略的词
STOP = frozenset("""
a an the i you he she it we they me him her us them my your his its our their this that these those is am are
was were be been being do does did have has had will would can could shall should may might must to of in on at
by for with from up out about into over and or but not no so if as than then there here what who whom which when
where why how all any some very just too also tom mary i'm you're he's she's it's we're they're i've you've
we've they've i'll you'll he'll she'll we'll they'll i'd you'd he'd she'd we'd they'd don't doesn't didn't
isn't aren't wasn't weren't can't couldn't won't wouldn't shouldn't haven't hasn't hadn't let's that's""".split())

TOKEN_RE = re.compile(r"[a-z]+(?:'[a-z]+)*")
WORD_CASE_RE = re.compile(r"[A-Za-z]+(?:['’][A-Za-z]+)*")
HYPHEN_RE = re.compile(r"[a-z]+(?:-[a-z]+)+")
CJK_RE = re.compile(r"[一-鿿]")
LATIN_RE = re.compile(r"[A-Za-z]")
PH_WORD_RE = re.compile(r"^(?:[a-z]+|one's)$")


# ---------------------------------------------------------------- 下载

def fetch(name):
    """把 SOURCES[name] 下载进缓存（只下载一次，断了能续传），返回本地路径。"""
    url = SOURCES[name]
    path = os.path.join(CACHE, name)
    if os.path.exists(path) and os.path.getsize(path) > 0:
        return path
    os.makedirs(CACHE, exist_ok=True)
    part = path + ".part"
    err = None
    for attempt in range(1, 9):
        have = os.path.getsize(part) if os.path.exists(part) else 0
        headers = {"User-Agent": UA}
        if have:
            headers["Range"] = f"bytes={have}-"
        try:
            print(f"  下载 {url}" + (f"（从 {have} 字节续传）" if have else ""), flush=True)
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=60) as resp:
                resumed = have and resp.status == 206
                expected = resp.headers.get("Content-Length")
                got = 0
                with open(part, "ab" if resumed else "wb") as f:
                    while True:
                        chunk = resp.read(1 << 20)
                        if not chunk:
                            break
                        f.write(chunk)
                        got += len(chunk)
                if expected is not None and got != int(expected):
                    raise OSError(f"只收到 {got} / {expected} 字节")
            os.replace(part, path)
            return path
        except urllib.error.HTTPError as e:
            if e.code == 416 and have:  # .part 其实已经下完了
                os.replace(part, path)
                return path
            err = e
        except (urllib.error.URLError, OSError, http.client.HTTPException) as e:
            err = e
        print(f"  下载失败（{err}），第 {attempt} 次重试", file=sys.stderr, flush=True)
        time.sleep(min(60, 3 * attempt))
    sys.exit(f"无法下载 {url}")


# ---------------------------------------------------------------- 通用小工具

def to_int(x):
    try:
        return int(x)
    except (TypeError, ValueError):
        return 0


def clip(s, n):
    """截到 n 个字符以内；尽量在分隔符处断开，末尾加省略号。"""
    if len(s) <= n:
        return s
    cut = s[: n - 1]
    k = max(cut.rfind(c) for c in "，,；;、 ")
    if k >= n // 2:
        cut = cut[:k]
    return cut.rstrip(" ，,；;、") + "…"


def dedupe(items, key=lambda x: x):
    seen, out = set(), []
    for it in items:
        k = key(it)
        if k not in seen:
            seen.add(k)
            out.append(it)
    return out


def tokens_of(text):
    """英文句子的词（小写，保留 don't 这类撇号）；另附带连字符复合词和去掉 's 的所有格。"""
    low = text.lower().replace("’", "'")
    toks = TOKEN_RE.findall(low)
    extra = HYPHEN_RE.findall(low)
    extra += [t[:-2] for t in toks if t.endswith("'s")]
    return toks, extra


def shard_key(word):
    c = word[0]
    return c if "a" <= c <= "z" else "0"


# ---------------------------------------------------------------- 核心词表

def load_core():
    heads = {}  # 词 -> (标签位, 词频排名)
    pairs = []  # (变形, 原形)
    with open(DICT_TSV, encoding="utf-8") as f:
        in_forms = False
        for line in f:
            line = line.rstrip("\n")
            if line == "#FORMS":
                in_forms = True
                continue
            if not line:
                continue
            cols = line.split("\t")
            if in_forms:
                for item in cols[1].split("|"):
                    pairs.append((cols[0], item.partition(":")[0]))
            else:
                cols += [""] * (7 - len(cols))
                heads[cols[0]] = (to_int(cols[3]), to_int(cols[5]))
                for part in cols[6].split("/"):
                    k, _, v = part.partition(":")
                    if k in ("p", "d", "i", "3", "r", "t", "s") and v:
                        pairs.append((v.lower(), cols[0]))
    forms = defaultdict(set)  # 原形 -> 变形
    lemmas_of = defaultdict(set)  # 变形 -> 原形
    for form, lemma in pairs:
        if lemma in heads and form and form != lemma:
            forms[lemma].add(form)
            lemmas_of[form].add(lemma)
    return heads, forms, lemmas_of


# ---------------------------------------------------------------- ECDICT

def split_zh_lines(raw):
    raw = raw.replace("\\r", "").replace("\r", "").replace("\\n", "\n")
    return [s for s in (x.replace("\t", " ").strip() for x in raw.split("\n")) if s]


ZH_HEAD_RE = re.compile(r"^\s*(?:\[[^\]]*\]\s*)?(?:[a-z]+\.\s*(?:&\s*)?)*")
ZH_PAREN_RE = re.compile(r"[（(][^）)]*[）)]|<[^>]*>|\[[^\]]*\]")
ZH_SPLIT_RE = re.compile(r"[,，;；、/…·\s]+")


def zh_glosses(lines):
    """从中文释义行里拆出单个译词（“vt. 放弃, 抛弃” → 放弃、抛弃），用来判断例句译文对不对得上词义。"""
    out = set()
    for line in lines:
        for part in ZH_SPLIT_RE.split(ZH_PAREN_RE.sub("", ZH_HEAD_RE.sub("", line))):
            part = part.strip("。.!！?？\"'“”‘’")
            if not part or len(part) > 6 or not all(CJK_RE.match(c) for c in part):
                continue
            out.add(part)
            if len(part) >= 3 and part[-1] in "的地":
                out.add(part[:-1])
            if len(part) >= 3 and part[0] == "使":
                out.add(part[1:])
    return out


def load_ecdict(heads):
    """返回 {词头: 中文释义行}、{词头: 原始音标}、短语列表 [(短语, 词列表, 中文, 是否有标签/词频)]。"""
    z, z_exact, phon = {}, set(), {}
    phrases, seen_phrases = [], set()
    with open(fetch("ecdict.csv"), newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            word = r["word"].strip()
            trans = r["translation"]
            if not trans or not trans.strip():
                continue
            key = word.lower()
            if key in heads:
                if key in z_exact or (key in z and word != key):
                    continue  # 大小写不同的重复条目：优先全小写写法，否则用第一条
                lines = dedupe(clip(s, MAX_Z_CHARS) for s in split_zh_lines(trans))[:MAX_Z_LINES]
                if lines:
                    z[key] = lines
                    phon[key] = r["phonetic"]
                    if word == key:
                        z_exact.add(key)
            elif " " in word and word == key:
                words = word.split()
                phrase = " ".join(words)
                if (len(words) > MAX_PH_WORDS or phrase in seen_phrases
                        or not all(PH_WORD_RE.match(w) and (w in heads or w in FUNC_WORDS) for w in words)
                        or all(w in FUNC_WORDS for w in words)):
                    continue
                lines = split_zh_lines(trans)
                if not lines:
                    continue
                seen_phrases.add(phrase)
                flagged = bool(r["tag"].strip() or to_int(r["collins"]) or to_int(r["oxford"])
                               or to_int(r["frq"]) or to_int(r["bnc"]))
                phrases.append((phrase, words, clip(lines[0], MAX_PH_ZH), flagged))
    return z, phon, phrases


# ---------------------------------------------------------------- WordNet

WN_POS = {"n": "n", "v": "v", "a": "adj", "s": "adj", "r": "adv"}


def load_wordnet(heads):
    groups = defaultdict(list)  # 词头 -> [(lemma, 词性, [(sense id, synset id)])]
    entry_lemma, sense_lemma, antonyms = {}, {}, {}
    synsets, needed, mwe = {}, set(), set()
    with gzip.open(fetch(WN_FILE), "rb") as f:
        for _, el in ET.iterparse(f, events=("end",)):
            if el.tag == "LexicalEntry":
                lem = el.find("Lemma")
                lemma = lem.get("writtenForm")
                pos = WN_POS.get(lem.get("partOfSpeech"))
                entry_lemma[el.get("id")] = lemma
                low = lemma.lower()
                if " " in low:
                    mwe.add(low)
                senses = []
                for s in el.findall("Sense"):
                    sid, syn = s.get("id"), s.get("synset")
                    sense_lemma[sid] = lemma
                    senses.append((sid, syn))
                    if low in heads:
                        ants = [x.get("target") for x in s.findall("SenseRelation")
                                if x.get("relType") == "antonym"]
                        if ants:
                            antonyms[sid] = ants
                if low in heads and pos and senses:
                    groups[low].append((lemma, pos, senses))
                    needed.update(syn for _, syn in senses)
                el.clear()
            elif el.tag == "Synset":
                sid = el.get("id")
                if sid in needed:
                    d = el.find("Definition")
                    gloss = " ".join((d.text or "").split()) if d is not None else ""
                    exs = [" ".join(e.text.split()) for e in el.findall("Example") if e.text]
                    synsets[sid] = (el.get("members", "").split(), gloss, exs)
                el.clear()
    return groups, entry_lemma, sense_lemma, antonyms, synsets, mwe


def pick_order(weights, sizes, guaranteed):
    """义项名额的分配顺序（组下标序列）：guaranteed 的组先各得一个，其余按 权重/(已得+1) 依次分（D'Hondt）。"""
    alloc = [0] * len(weights)
    order = []
    for i, g in enumerate(guaranteed):
        if g and sizes[i]:
            alloc[i] = 1
            order.append(i)
    for _ in range(sum(sizes) - len(order)):
        best, best_q = None, -1.0
        for i, w in enumerate(weights):
            if alloc[i] < sizes[i] and w / (alloc[i] + 1) > best_q:
                best, best_q = i, w / (alloc[i] + 1)
        alloc[best] += 1
        order.append(best)
    return order


def rank_penalty(heads, word):
    r = heads.get(word, (0, 0))[1]
    if not r:
        return 8
    return 0 if r <= 3000 else 1 if r <= 8000 else 2 if r <= 15000 else 4 if r <= 25000 else 8


def select_senses(egroups, n):
    """egroups = (分配顺序, [[[词性, 释义, 例句], …], …])；取前 n 个名额，按组输出，组内保持 WordNet 顺序。"""
    order, groups = egroups
    counts = Counter(order[:n])
    return [s for gi, senses in enumerate(groups) for s in senses[:counts[gi]]]


def build_wordnet_part(h, wn, word_forms, heads):
    """返回 (义项组, 近义词, 反义词)。义项组见 select_senses；每个义项带最多 MAX_SENSE_EX 条
    含本词（或其变形）的 WordNet 例句，最后按预算再裁。"""
    groups_raw, entry_lemma, sense_lemma, antonyms, synsets, _ = wn
    groups = groups_raw.get(h)
    if not groups:
        return [], [], []
    # 有小写写法就只用小写的：大写写法多是元素符号（In、He）、缩写（DO、PM）、机构（State、Energy）、
    # 宗教用语（Light、Word），March、May 这类月份中文释义里已经有了。只有大写写法时（English、Monday）
    # 才用大写的，而且只认 English / ENGLISH 这种整齐的写法，MArch（建筑学硕士）这类不算。
    lower = [g for g in groups if g[0] == h]
    plain = [g for g in groups if g[0] in (h.capitalize(), h.upper(), h.title())]
    groups = lower or plain or groups
    # 每个词性一组（OEWN 按读音把 lead、tear 这类词拆成几组），按义项数（近似常用度）排；
    # 义项数不到最多那组 1/10 的组（take 的名词义）不保证名额，免得挤掉主要义项
    order = sorted(range(len(groups)),
                   key=lambda i: (-len(groups[i][2]), "n v adj adv".split().index(groups[i][1])))
    groups = [groups[i] for i in order]
    weights = [float(len(g[2])) for g in groups]
    top = max(weights)
    guaranteed = [w >= top / 10 for w in weights]
    porder = pick_order(weights, [len(g[2]) for g in groups], guaranteed)
    taken = [0] * len(groups)
    sense_seq = []  # 全部义项按分配顺序排，近义词、反义词也按这个顺序取
    for gi in porder:
        sense_seq.append(groups[gi][2][taken[gi]])
        taken[gi] += 1

    egroups = []
    for g in groups:
        lemma, pos, senses = g
        lst = []
        for k, (sid, syn) in enumerate(senses):
            if k >= MAX_SENSES or syn not in synsets:
                continue
            _, gloss, exs = synsets[syn]
            good = []
            for ex in exs:
                ex = ex.strip().strip('"“”').strip()
                if not ex or len(ex) > MAX_SENSE_EX_CHARS:
                    continue
                toks, extra = tokens_of(ex)
                if word_forms.isdisjoint(toks) and word_forms.isdisjoint(extra):
                    continue
                good.append(ex)
                if len(good) == MAX_SENSE_EX:
                    break
            if gloss:
                lst.append([pos, gloss, good])
        egroups.append(lst)

    # 近义词：核心词里的单词优先，其次小写的其他写法，大写的最后；同一档里按义项先后、再按常用度排
    syn_cands = []
    for i, (sid, syn) in enumerate(sense_seq):
        if syn not in synsets:
            continue
        for member in synsets[syn][0]:
            lemma = entry_lemma.get(member)
            if not lemma:
                continue
            low = lemma.lower()
            if low in word_forms or low in HARD_BLOCK:
                continue
            if lemma != low and " " in low and low.split()[0] not in heads:
                continue  # Crataegus laevigata 这类学名
            tier = 0 if (lemma == low and " " not in low and low in heads) else (1 if lemma == low else 2)
            syn_cands.append((tier, i + rank_penalty(heads, low), len(syn_cands), lemma))
    syns = dedupe((x[3] for x in sorted(syn_cands)), key=str.lower)[:MAX_SYN]

    ants = []
    for sid, _ in sense_seq:
        for t in antonyms.get(sid, ()):
            lemma = sense_lemma.get(t)
            if lemma and lemma.lower() not in word_forms and lemma.lower() not in HARD_BLOCK:
                ants.append(lemma)
    ants = dedupe(ants, key=str.lower)[:MAX_ANT]
    egroups = (porder, egroups) if any(egroups) else []
    return egroups, syns, ants


# ---------------------------------------------------------------- 音标

STRESS = "ˈˌ"
VOWEL_CHARS = set("aeiouæɑɒɔəɛɜɝɚɪʊʌɐ")

# ECDICT 的 phonetic 是旧式英音（teik、'tʃainә、bә:d），还带着老字体编码留下的错字：
# ^ 是 g（god [^ɔd]），一串反斜杠是 ɜ（bert [b\\\\:t]），不在元音前的 j 是 ʊ（okay [әj'kei]），
# ' , . 是主、次重音，: 是长音，ә/є 是西里尔字母。下面统一成现在国内教材用的牛津式写法。
UK_CHARS = str.maketrans({"ә": "ə", "є": "e", "ε": "e", "ɛ": "e", "ɡ": "g", "^": "g", "'": "ˈ", "’": "ˈ",
                          "ˊ": "ˈ", ":": "ː", "：": "ː", "ɝ": "ɜ", "ɚ": "ə", "c": "k", "（": "(", "）": ")"})
UK_VOWELS = set("aeiouyæɑɒɔəɜʌɪʊ")
UK_ALT_SPLIT_RE = re.compile(r"[;；]|[.,]\s+|,(?=[-ˈ])")  # lead [li:d. led]、rory ['rɔ:ri,'rәjri]
UK_NOTE_RE = re.compile(r"\((?!r\))[^)]*\)")  # (for n.)、(?@) 这类注释；(r) 保留
UK_OK_RE = re.compile(r"^[a-zæɑɒɔəɜʌɪʊʃʒθðŋˈˌː.,()-]+$")
UK_LONG = {"a": "ɑ", "ɒ": "ɔ", "ə": "ɜ"}  # a: → ɑː，ɒ: → ɔː，ə: → ɜː
UK_DIPH = {"ei": "eɪ", "eɪ": "eɪ", "ai": "aɪ", "aɪ": "aɪ", "au": "aʊ", "aʊ": "aʊ", "ɔi": "ɔɪ", "ɔɪ": "ɔɪ",
           "ɒi": "ɔɪ", "ɒɪ": "ɔɪ", "əu": "əʊ", "əʊ": "əʊ", "ou": "əʊ", "oʊ": "əʊ", "iə": "ɪə", "ɪə": "ɪə",
           "uə": "ʊə", "ʊə": "ʊə", "eə": "eə"}


def _modern_uk(s):
    """旧式写法换成新式：ei→eɪ，ai→aɪ，əu→əʊ，i→ɪ，u→ʊ，ɔ→ɒ，ə:→ɜː……
    词尾和元音前的 i、u 保留（happy /ˈhæpi/、actual /ˈæktjuəl/）；非重读音节里的 iə、uə 是两个音
    （obviously /ˈɒbviəsli/），重读的才是双元音（idea /aɪˈdɪə/）。"""
    pending = not any(c in STRESS for c in s)  # 没标重音的单音节词：第一个元音算重读
    out, i, n = [], 0, len(s)
    while i < n:
        c = s[i]
        if c in STRESS:
            pending = True
            out.append(c)
            i += 1
            continue
        if c not in UK_VOWELS:
            out.append(c)
            i += 1
            continue
        stressed, pending = pending, False
        if i + 1 < n and s[i + 1] == "ː":
            out.append(UK_LONG.get(c, c) + "ː")
            i += 2
            continue
        two = s[i:i + 2]
        if two in UK_DIPH:
            out.append(c + "ə" if two in ("iə", "uə") and not stressed else UK_DIPH[two])
            i += 2
            continue
        j = i + 1
        while j < n and s[j] in STRESS:
            j += 1
        before_vowel_or_end = j >= n or s[j] in UK_VOWELS
        if c == "i":
            c = "i" if before_vowel_or_end else "ɪ"
        elif c == "u":
            c = "u" if before_vowel_or_end else "ʊ"
        elif c == "ɔ":
            c = "ɒ"
        elif c == "ɜ":
            c = "ɜː"
        out.append(c)
        i += 1
    return "".join(out)


def uk_from_ecdict(raw):
    """ECDICT phonetic → 最多两个英音（多音词如 lead [li:d. led]）。"""
    raw = re.sub(r"\\+", "ɜ", raw or "").translate(UK_CHARS)
    raw = UK_NOTE_RE.sub("", raw)
    out = []
    for alt in UK_ALT_SPLIT_RE.split(raw):
        alt = re.sub(r"[\s\[\]]", "", alt).rstrip(".,")  # 开头的 , . 是次重音，留着
        if alt.endswith("-") and "," in alt:  # æ'ni:sθәtaiz,ә'nes- ：逗号后面是半截的另一种读法
            alt = alt.rsplit(",", 1)[0].rstrip(".,")
        alt = re.sub(r"j(?![aeiouyæɑɒɔəɜʌɪʊ])", "ʊ", alt)
        if (not alt or alt[0] == "-" or alt[-1] == "-" or not UK_OK_RE.match(alt)
                or not any(c in UK_VOWELS for c in alt)):
            continue
        out.append(_modern_uk(re.sub(r"[.,]", "ˌ", alt.replace("-", ""))))
    return ", ".join(dedupe(out)[:2])


def us_variant(v):
    """ipa-dict 的美音来自 CMUdict：ɹ→r，ɫ→l，重读的 ə→ʌ（run /rʌn/），非重读的 ɝ→ɚ；
    单音节词不标重音（和英音、和一般词典一致）。"""
    v = v.strip().strip("/").replace(" ", "").replace("ɹ", "r").replace("ɫ", "l").replace("ɡ", "g")
    out, pending = [], False
    for ch in v:
        if ch in STRESS:
            pending = True
        elif ch in VOWEL_CHARS:
            if pending:
                if ch == "ə":
                    ch = "ʌ"
                pending = False
            elif ch == "ɝ":
                ch = "ɚ"
        out.append(ch)
    s = "".join(out)
    if len(US_SYLLABLE_RE.findall(s)) == 1:
        s = s.replace("ˈ", "").replace("ˌ", "")
    return s


US_SYLLABLE_RE = re.compile(r"aʊ|aɪ|eɪ|oʊ|ɔɪ|[aeiouæɑɒɔəɛɜɝɚɪʊʌ]")  # hayek /ˈheɪɪk/ 是两个音节


def _cmp_form(s):
    s = s.replace("ː", "").replace("r", "").replace("ɝ", "ɜ").replace("ɚ", "ə").replace("ɒ", "ɑ")
    return s.replace("əʊ", "oʊ").replace("ɛ", "e")


def _edit(a, b):
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def load_ipa(heads, uk_phonetic):
    """英音来自 ECDICT 的 phonetic（uk_phonetic: {词头: 原始音标}），美音来自 ipa-dict 的 en_US。"""
    us_raw = {}
    with open(fetch("ipa-en_US.txt"), encoding="utf-8") as f:
        for line in f:
            w, _, ipa = line.rstrip("\n").partition("\t")
            w = w.strip().lower()
            if w in heads and ipa and w not in us_raw:
                us_raw[w] = [x for x in ipa.split(",") if x.strip().strip("/")]
    out = {}
    for w in heads:
        uk = uk_from_ecdict(uk_phonetic.get(w, ""))
        us_vs = dedupe(us_variant(v) for v in us_raw.get(w, []))
        if len(us_vs) > 1 and uk and "," not in uk:
            ref = _cmp_form(uk)  # 几个美音里取最接近英音的那个（the 取 /ðə/ 而不是 /ˈðə/）
            us = min(us_vs, key=lambda v: (_edit(_cmp_form(v), ref), us_vs.index(v)))
        else:
            us = ", ".join(us_vs[:2])  # 英音本身就有两个（lead、record 这类多音词）或没有英音时给两个
        if uk or us:
            out[w] = [uk, us]
    return out


# ---------------------------------------------------------------- Tatoeba

def load_trad_only():
    """OpenCC 繁→简表里，不会出现在简体里的字。"""
    keys, values = {}, set()
    with open(fetch("TSCharacters.txt"), encoding="utf-8") as f:
        for line in f:
            if line.startswith("#") or "\t" not in line:
                continue
            k, _, v = line.rstrip("\n").partition("\t")
            vals = v.split()
            keys[k] = vals
            values.update(vals)
    trad = {k for k, vals in keys.items() if k not in vals and k not in values}
    to_simp = {k: keys[k][0] for k in trad if keys[k]}
    return trad, to_simp


def make_phrase_index(phrases, forms):
    """短语按前两个位置建索引，用来在全部英文句子里数出现次数（动词可变形：ran away 也算 run away）。"""
    index = defaultdict(list)
    slots_of = []
    for i, (phrase, words, _, _) in enumerate(phrases):
        slots = []
        for w in words:
            if w in PLACEHOLDERS:
                slots.append(None)
            elif w == "one's":
                slots.append(POSSESSIVES)
            elif w == "oneself":
                slots.append(REFLEXIVES)
            elif w in FUNC_WORDS and w != "be":
                slots.append(frozenset((w,)))
            else:
                slots.append(frozenset({w} | forms.get(w, set())))
        slots_of.append(slots)
        if slots[0] is None:
            continue
        for t0 in slots[0]:
            for t1 in (slots[1] if slots[1] is not None else ("*",)):
                index[(t0, t1)].append(i)
    return index, slots_of


def count_phrases(toks, index, slots_of, counts):
    found = set()
    n = len(toks)
    for i in range(n - 1):
        t0 = toks[i]
        for key in ((t0, toks[i + 1]), (t0, "*")):
            for pi in index.get(key, ()):
                if pi in found:
                    continue
                slots = slots_of[pi]
                if i + len(slots) > n:
                    continue
                if all(s is None or toks[i + j] in s for j, s in enumerate(slots[2:], 2)):
                    found.add(pi)
    for pi in found:
        counts[pi] += 1


def load_tatoeba(phrases, forms):
    """返回 (英文句子 {id: 文本}, 链接 {英文 id: [中文 id]}, 中文句子 {id: 文本}, 短语出现次数)。"""
    links = defaultdict(list)
    with bz2.open(fetch("eng-cmn_links.tsv.bz2"), "rt", encoding="utf-8") as f:
        for line in f:
            a, _, b = line.rstrip("\n").partition("\t")
            if a.isdigit() and b.isdigit():
                links[int(a)].append(int(b))
    cmn_ids = {x for v in links.values() for x in v}
    cmn = {}
    with bz2.open(fetch("cmn_sentences.tsv.bz2"), "rt", encoding="utf-8") as f:
        for line in f:
            parts = line.rstrip("\n").split("\t", 2)
            if len(parts) == 3 and parts[0].isdigit() and int(parts[0]) in cmn_ids:
                cmn[int(parts[0])] = parts[2].strip()
    index, slots_of = make_phrase_index(phrases, forms)
    counts = Counter()
    eng = {}
    with bz2.open(fetch("eng_sentences.tsv.bz2"), "rt", encoding="utf-8") as f:
        for line in f:
            parts = line.rstrip("\n").split("\t", 2)
            if len(parts) != 3 or not parts[0].isdigit():
                continue
            sid, text = int(parts[0]), parts[2].strip()
            toks = TOKEN_RE.findall(text.lower().replace("’", "'"))
            count_phrases(toks, index, slots_of, counts)
            if sid in links:
                eng[sid] = text
    return eng, links, cmn, counts


class ExampleBank:
    """Tatoeba 英汉句对：给每个核心词挑最多 4 条例句。"""

    def __init__(self, eng, links, cmn, heads, forms, lemmas_of, trad_only, to_simp):
        self.heads, self.forms = heads, forms
        rank_of = {}
        for w, (_, rank) in heads.items():
            if rank:
                rank_of[w] = rank
        for f_, lemmas in lemmas_of.items():
            r = min((heads[l][1] for l in lemmas if heads[l][1]), default=0)
            if r and (f_ not in rank_of or r < rank_of[f_]):
                rank_of[f_] = r
        self.rank_of = rank_of
        self.sents = []  # (英文, 中文, 繁体?, 静态分, 实词集合, 句中大写的词, 句首的词)
        self.cands = defaultdict(list)  # 词头 -> [(句子序号, 匹配到的写法)]
        self.cap_mid, self.lower_cnt = Counter(), Counter()  # 每个词在句中大写 / 小写出现的次数
        for eid in sorted(eng):
            text = eng[eid]
            if len(text) > MAX_X_CHARS:
                continue
            zh_opts = []
            for cid in links[eid]:
                zh = cmn.get(cid)
                if not zh or not CJK_RE.search(zh):
                    continue
                trad = any(ch in trad_only for ch in zh)
                zh_opts.append((trad, bool(LATIN_RE.search(zh)), cid, zh))
            if not zh_opts:
                continue
            trad, _, _, zh = min(zh_opts)
            if trad:  # 只有繁体译文时按 OpenCC 字表转成简体
                zh = "".join(to_simp.get(ch, ch) for ch in zh)
            toks, extra = tokens_of(text)
            if not toks:
                continue
            tokset = set(toks)
            if not HARD_BLOCK.isdisjoint(tokset):
                continue
            soft = tokset & SOFT_BLOCK
            # 句中（不在句首）大写的词多半是人名、地名、书名：Hamlet、Tom、China
            words = [w.replace("’", "'") for w in WORD_CASE_RE.findall(text)]
            caps, lows = set(), set()
            for k, w in enumerate(words):
                low = w.lower()
                if w[0].isupper():
                    if k and low not in ("i", "i'm", "i've", "i'll", "i'd"):
                        caps.update((low, low[:-2]) if low.endswith("'s") else (low,))
                else:
                    lows.update((low, low[:-2]) if low.endswith("'s") else (low,))
            caps -= lows
            self.cap_mid.update(caps)
            self.lower_cnt.update(lows)
            first = words[0].lower() if words else ""
            first = first[:-2] if first.endswith("'s") else first  # Tom's …
            idx = len(self.sents)
            self.sents.append((text, zh, trad, self._score(text, toks, zh), frozenset(tokset - STOP),
                               frozenset(caps), first))
            matched = {}
            for t in toks + extra:
                if t in heads:
                    matched.setdefault(t, t)
                for lemma in lemmas_of.get(t, ()):
                    matched.setdefault(lemma, t)
            for h, form in matched.items():
                if soft and not soft <= ({h} | forms.get(h, set())):
                    continue
                self.cands[h].append((idx, form))

    def _common(self, t):
        if "'" in t:
            if t.endswith("n't"):
                t = {"ca": "can", "wo": "will", "sha": "shall"}.get(t[:-3], t[:-3])
            else:
                t = t.split("'")[0]
        r = self.rank_of.get(t, 0)
        return 0 < r <= COMMON_RANK

    def _score(self, text, toks, zh):
        n = len(toks)
        s = -0.6 * (6 - n) if n < 6 else (-0.4 * (n - 18) if n > 18 else 0.0)
        s -= 0.03 * abs(n - 10)
        common = sum(1 for t in toks if self._common(t))
        s += 3.0 * common / n - 0.4 * (n - common)
        if LATIN_RE.search(zh):
            s -= 0.6
        if not (text[0].isupper() or text[0] in "\"'“‘0123456789") or text[-1] not in ".!?\"'”’…":
            s -= 0.8
        if any(c.isdigit() for c in text):
            s -= 0.2
        return s

    def pick(self, h, glosses=(), limit=MAX_X):
        """挑例句：短而常用的句子优先；译文里出现词典译词（glosses）的优先，并尽量让几条例句
        对应不同的译词（take → 吃药 / 花时间 / 带人……）、不同的词形，内容不重复。"""
        cands = self.cands.get(h)
        if not cands:
            return []
        pool = []
        for i, form in cands:
            text, zh, trad, score, content, caps, first = self.sents[i]
            gl = frozenset(g for g in glosses if g in zh)
            # 用作专名的（He played Hamlet）只有译文对得上词典释义时才用（I live in China → 中国，算数）；
            # 句首看不出大小写，常被当专名用的词（Tom、Frank）在句首也按专名处理
            cm = self.cap_mid[form]
            proper = form in caps or (form == first and cm and cm >= 0.2 * self.lower_cnt[form])
            if proper and not gl:
                continue
            pool.append((score + (0.3 if form == h else 0.0) + (0.8 if gl else 0.0), i, form, gl, trad))
        if any(not p[4] for p in pool):  # 有简体译文就不用繁体转来的
            pool = [p for p in pool if not p[4]]
        pool = heapq.nlargest(300, pool, key=lambda t: (t[0], -t[1]))
        word_forms = {h} | self.forms.get(h, set())
        chosen, used_forms, used_zh, used_gl = [], Counter(), set(), set()
        while len(chosen) < limit:
            best = None
            for score, i, form, gl, _ in pool:
                if i in chosen:
                    continue
                zh, content = self.sents[i][1], self.sents[i][4]
                if zh in used_zh:
                    continue
                c = content - word_forms
                if any(_similar(c, self.sents[j][4] - word_forms) for j in chosen):
                    continue
                adj = score - 0.5 * used_forms[form]
                if gl:  # 跑 / 奔跑 / 跑步 算同一个意思
                    new = any(not any(u in g or g in u for u in used_gl) for g in gl)
                    adj += 0.6 if new else -0.6
                if best is None or adj > best[0]:
                    best = (adj, i, form, gl)
            if best is None:
                break
            _, i, form, gl = best
            chosen.append(i)
            used_forms[form] += 1
            used_zh.add(self.sents[i][1])
            used_gl |= gl
        return [[self.sents[i][0], self.sents[i][1]] for i in chosen]


def _similar(a, b):
    if not a and not b:
        return True
    return len(a & b) / len(a | b) >= 0.5


# ---------------------------------------------------------------- 短语

DOMAIN_RE = re.compile(r"^\[[^\]]{1,8}\]")
ARTICLE_RE = re.compile(r"^(?:a|an|the) (?=\S+ \S)")


def attach_phrases(phrases, counts, mwe):
    """短语挂到第一个、第二个实词下。排序：有标签/柯林斯/牛津/词频的在前；其次是“用得着”的
    （在 Tatoeba 全部英文句子里出现过 2 次以上，或是 WordNet 词条），按出现次数；再按词数、字母。
    ECDICT 里大量带 [计][化][医][经]… 领域标记、又从没在语料里出现过的专业术语（以及 [网络] 释义）不收，
    否则 run 下面排在最前的会是 alternating run、bus run 这类词。
    只差 sb/sth 占位词或开头冠词的（take sth off / take off，a heart attack / heart attack）合并成一条。"""
    groups = defaultdict(list)
    for i, (phrase, words, zh, flagged) in enumerate(phrases):
        n = counts.get(i, 0)
        attested = n >= 2 or (phrase in mwe and not zh.startswith("[网络]"))
        if not (flagged or attested or not DOMAIN_RE.match(zh)):
            continue
        key = (not flagged, not attested, -n, len(words), phrase)
        norm = " ".join(w for w in words if w not in PLACEHOLDERS)
        norm = ARTICLE_RE.sub("", norm) if " " in norm else phrase
        groups[norm].append((key, phrase, words, zh))
    per_word = defaultdict(list)
    for norm, members in groups.items():
        best_key = min(m[0] for m in members)
        _, phrase, words, zh = next((m for m in members if m[1] == norm), min(members))
        for w in dedupe(w for w in words if w not in FUNC_WORDS)[:2]:
            per_word[w].append((best_key, phrase, zh))
    out = {}
    for w, lst in per_word.items():
        lst.sort()
        out[w] = [[p, zh] for _, p, zh in lst[:MAX_PH]]
    return out


# ---------------------------------------------------------------- 组装与预算

# 超出预算时逐级往下裁，只裁例句和义项。每级给三档词各一组
#   (英文义项数, 前几个义项带英文例句, 每个义项几条英文例句, 双语例句数)
# A = 中考/高考/四六级/考研词或词频前 1 万，B = 词频前 2 万或托福/雅思/GRE 词，C = 其余。
# 先裁 WordNet 的英文例句（双语例句对中国学生更有用），再裁冷僻词的义项和例句，最后才动 A 档；
# A 档先减义项（WordNet 靠后的义项多半很偏），双语例句留到最后。
LEVELS = [
    {"A": (8, 8, 2, 4), "B": (8, 8, 2, 4), "C": (8, 8, 2, 4)},
    {"A": (8, 8, 1, 4), "B": (8, 8, 1, 4), "C": (8, 8, 1, 4)},
    {"A": (8, 4, 1, 4), "B": (8, 2, 1, 4), "C": (8, 1, 1, 4)},
    {"A": (8, 3, 1, 4), "B": (8, 1, 1, 4), "C": (6, 0, 0, 3)},
    {"A": (8, 2, 1, 4), "B": (6, 0, 0, 3), "C": (5, 0, 0, 2)},
    {"A": (8, 1, 1, 4), "B": (6, 0, 0, 3), "C": (4, 0, 0, 2)},
    {"A": (8, 0, 0, 4), "B": (5, 0, 0, 2), "C": (4, 0, 0, 2)},
    {"A": (7, 0, 0, 4), "B": (5, 0, 0, 2), "C": (3, 0, 0, 1)},
    {"A": (6, 0, 0, 4), "B": (4, 0, 0, 2), "C": (3, 0, 0, 1)},
    {"A": (5, 0, 0, 4), "B": (4, 0, 0, 2), "C": (3, 0, 0, 1)},
    {"A": (5, 0, 0, 3), "B": (4, 0, 0, 2), "C": (3, 0, 0, 1)},
    {"A": (5, 0, 0, 3), "B": (3, 0, 0, 1), "C": (2, 0, 0, 1)},
    {"A": (4, 0, 0, 3), "B": (3, 0, 0, 1), "C": (2, 0, 0, 1)},
    {"A": (4, 0, 0, 3), "B": (2, 0, 0, 1), "C": (2, 0, 0, 1)},
    {"A": (4, 0, 0, 3), "B": (2, 0, 0, 1), "C": (1, 0, 0, 1)},
    {"A": (4, 0, 0, 2), "B": (2, 0, 0, 1), "C": (1, 0, 0, 1)},
    {"A": (3, 0, 0, 2), "B": (2, 0, 0, 1), "C": (1, 0, 0, 0)},
]


def word_tier(heads, w):
    bits, rank = heads[w]
    if bits & IMPORTANT_BITS or 0 < rank <= 10000:
        return "A"
    if 0 < rank <= COMMON_RANK or bits & (32 | 64 | 128):
        return "B"
    return "C"


def trim_entry(full, cfg):
    senses, ex_senses, ex_per, nx = cfg
    ent = {}
    for k, v in full.items():
        if k == "e":  # 这里还是义项组，按本级的义项数重新分配
            v = [[pos, gloss, exs[:ex_per] if i < ex_senses else []]
                 for i, (pos, gloss, exs) in enumerate(select_senses(v, senses))]
        elif k == "x":
            v = v[:nx]
        if v:
            ent[k] = v
    return ent


def key_sizes(entries):
    sizes = Counter()
    for ent in entries.values():
        for k, v in ent.items():
            sizes[k] += len(json.dumps(v, ensure_ascii=False, separators=(",", ":")).encode("utf-8")) + len(k) + 4
    return dict(sizes)


def render_shards(entries):
    shards = defaultdict(dict)
    for w in sorted(entries):
        shards[shard_key(w)][w] = entries[w]
    out = {}
    for k in [chr(c) for c in range(ord("a"), ord("z") + 1)] + ["0"]:
        body = json.dumps(shards.get(k, {}), ensure_ascii=False, separators=(",", ":"))
        out[k] = f'RL_LEX("{k}",{body});\n'
    return out


CMUDICT_LICENSE = """\
Copyright (C) 1993-2015 Carnegie Mellon University. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

1. Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.
   The contents of this file are deemed to be source code.

2. Redistributions in binary form must reproduce the above copyright
   notice, this list of conditions and the following disclaimer in
   the documentation and/or other materials provided with the
   distribution.

This work was supported in part by funding from the Defense Advanced
Research Projects Agency, the Office of Naval Research and the National
Science Foundation of the United States of America, and by member
companies of the Carnegie Mellon Sphinx Speech Consortium. We acknowledge
the contributions of many volunteers to the expansion and improvement of
this dictionary.

THIS SOFTWARE IS PROVIDED BY CARNEGIE MELLON UNIVERSITY ``AS IS'' AND
ANY EXPRESSED OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO,
THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
PURPOSE ARE DISCLAIMED.  IN NO EVENT SHALL CARNEGIE MELLON UNIVERSITY
NOR ITS EMPLOYEES BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
"""


def write_sources_txt():
    text = f"""长读 LongRead 离线词典（data/lexicon/）的数据来源与许可
These files were built by tools/build_lexicon.py from the openly licensed sources below.
Entries were selected, merged, truncated and reformatted (IPA notation normalised); the content is otherwise unchanged.

ECDICT (Chinese definitions, phrases, British phonetics) — MIT License, Copyright (c) Linwei
  https://github.com/skywind3000/ECDICT  (commit {ECDICT_COMMIT[:12]})
  ECDICT: see data/ECDICT-LICENSE.txt

Open English Wordnet 2026 (English definitions, synonyms, antonyms) — CC BY 4.0
  © The Open English WordNet Team, https://github.com/globalwordnet/english-wordnet  https://en-word.net/
  License: https://creativecommons.org/licenses/by/4.0/
  Derived from Princeton WordNet 3.0, © Princeton University, WordNet License: https://wordnet.princeton.edu/license-and-commercial-use

ipa-dict, en_US list only (American IPA) — MIT License, Copyright (c) 2016 dohliam
  https://github.com/open-dict-data/ipa-dict  (commit {IPA_DICT_COMMIT[:12]})
  en_US is based on cmudict-ipa (MIT, https://github.com/lingz/cmudict-ipa), which is derived from the
  CMU Pronouncing Dictionary (https://github.com/cmusphinx/cmudict); its license follows at the end of this file.

Tatoeba (English–Chinese example sentences) — CC BY 2.0 FR
  https://tatoeba.org  (exports from https://downloads.tatoeba.org/exports/)
  License: https://creativecommons.org/licenses/by/2.0/fr/
  Sentences by the Tatoeba contributors; each sentence and its authors can be found by searching tatoeba.org.

OpenCC TSCharacters.txt — Apache License 2.0, https://github.com/BYVoid/OpenCC
  Used at build time only, to prefer Simplified Chinese translations (and to convert the few
  Traditional-only ones); not redistributed.

---- CMU Pronouncing Dictionary license ----
{CMUDICT_LICENSE}"""
    with open(SOURCES_TXT, "w", encoding="utf-8") as f:
        f.write(text)


def main():
    t0 = time.time()

    def step(msg):
        print(f"[{time.time() - t0:5.1f}s] {msg}", flush=True)

    for name in SOURCES:
        fetch(name)
    step("读取核心词表")
    heads, forms, lemmas_of = load_core()
    step(f"  核心词 {len(heads)}，变形 {len(lemmas_of)}；读取 ECDICT")
    z, phon, phrases = load_ecdict(heads)
    step(f"  中文释义 {len(z)}，候选短语 {len(phrases)}；读取 WordNet")
    wn = load_wordnet(heads)
    step(f"  WordNet 覆盖词头 {len(wn[0])}；读取音标")
    ipa = load_ipa(heads, phon)
    step(f"  有音标 {len(ipa)}；读取 Tatoeba（同时统计短语常用度）")
    eng, links, cmn, counts = load_tatoeba(phrases, forms)
    trad_only, to_simp = load_trad_only()
    step(f"  英文句子（有中文译文）{len(eng)}，中文 {len(cmn)}，出现过的短语 {len(counts)}；整理例句")
    bank = ExampleBank(eng, links, cmn, heads, forms, lemmas_of, trad_only, to_simp)
    step(f"  可用句对 {len(bank.sents)}，有候选例句的词 {len(bank.cands)}；整理短语")
    ph = attach_phrases(phrases, counts, wn[5])
    step("组装词条")

    full = {}
    for h in heads:
        word_forms = {h} | forms.get(h, set())
        e, s, a = build_wordnet_part(h, wn, word_forms, heads)
        ent = {}
        if h in ipa:
            ent["p"] = ipa[h]
        if z.get(h):
            ent["z"] = z[h]
        if e:
            ent["e"] = e
        if s:
            ent["s"] = s
        if a:
            ent["a"] = a
        x = bank.pick(h, zh_glosses(z.get(h, ())))
        if x:
            ent["x"] = x
        if ph.get(h):
            ent["ph"] = ph[h]
        if ent:
            full[h] = ent

    tiers = {w: word_tier(heads, w) for w in full}
    untrimmed = {w: trim_entry(ent, LEVELS[0][tiers[w]]) for w, ent in full.items()}
    print("  各字段大小（未裁剪）: " + "  ".join(f"{k} {v / 1e6:.2f}MB" for k, v in key_sizes(untrimmed).items()))
    for level, cfg in enumerate(LEVELS):
        entries = {w: trim_entry(ent, cfg[tiers[w]]) for w, ent in full.items()}
        shards = render_shards(entries)
        total = sum(len(s.encode("utf-8")) for s in shards.values())
        step(f"  预算等级 {level} {cfg}: 共 {total / 1e6:.2f} MB")
        if total <= SIZE_BUDGET:
            break
    else:
        sys.exit("裁到最后一级仍超出预算")

    os.makedirs(OUT_DIR, exist_ok=True)
    sha = hashlib.sha1()
    for k, text in shards.items():
        data = text.encode("utf-8")
        sha.update(data)
        with open(os.path.join(OUT_DIR, f"{k}.js"), "wb") as f:
            f.write(data)
    version = sha.hexdigest()[:10]
    with open(os.path.join(OUT_DIR, "VERSION"), "w", encoding="utf-8") as f:
        f.write(version + "\n")
    write_sources_txt()

    print()
    print(f"词条 {len(entries)} / 核心词 {len(heads)}，预算等级 {level}，VERSION {version}")
    for key in ("p", "z", "e", "s", "a", "x", "ph"):
        print(f"  含 {key:2}: {sum(1 for v in entries.values() if key in v):6}")
    n_uk = sum(1 for v in entries.values() if v.get("p", ["", ""])[0])
    n_us = sum(1 for v in entries.values() if v.get("p", ["", ""])[1])
    print(f"  英音 {n_uk}（{n_uk / len(heads):.1%}），美音 {n_us}（{n_us / len(heads):.1%}）")
    sizes = {k: len(s.encode("utf-8")) for k, s in shards.items()}
    print(f"总大小 {sum(sizes.values()):,} 字节（{sum(sizes.values()) / 1e6:.2f} MB）")
    print("  " + "  ".join(f"{k}:{v / 1e3:.0f}K" for k, v in sizes.items()))
    for w in SAMPLE_WORDS:
        print(f"\n== {w}")
        print(json.dumps(entries.get(w), ensure_ascii=False, indent=1))
    step("完成")


if __name__ == "__main__":
    main()
