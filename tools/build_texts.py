#!/usr/bin/env python3
"""抓取并整理内置阅读素材，生成 data/texts.js。

用法:  python3 tools/build_texts.py            （需要先运行 build_dict.py 生成 data/dict.tsv）

素材来源（全部可自由使用）：
  * Project Gutenberg 公版书            —— 公有领域
  * NIH News in Health                  —— 美国国立卫生研究院，官方声明 “Our material is not copyrighted”
  * English Wikipedia                   —— CC BY-SA 4.0，节选，保留出处链接
下载的原始文件缓存在 tools/cache/，删掉后重新运行会再次下载。
"""
import html
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "tools", "cache")
OUT_JS = os.path.join(ROOT, "data", "texts.js")
DICT_TSV = os.path.join(ROOT, "data", "dict.tsv")
UA = "LongReadVocab/1.0 (offline study app builder)"


# ----------------------------------------------------------------------------
# 下载与缓存
# ----------------------------------------------------------------------------
def fetch(url, cache_name):
    path = os.path.join(CACHE, cache_name)
    if os.path.exists(path) and os.path.getsize(path) > 0:
        with open(path, encoding="utf-8") as f:
            return f.read()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    print("  下载", url)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=120) as resp:
        data = resp.read().decode("utf-8", errors="replace")
    with open(path, "w", encoding="utf-8") as f:
        f.write(data)
    time.sleep(1)
    return data


# ----------------------------------------------------------------------------
# 文本清洗
# ----------------------------------------------------------------------------
def tidy(s):
    s = s.replace("﻿", "")
    s = re.sub(r"\[(?:Footnote )?\d+\]", "", s)          # 脚注标记
    s = re.sub(r"\[Illustration[^\]]*\]", "", s)
    s = re.sub(r"(?<![A-Za-z0-9])_([^_\n]+?)_(?![A-Za-z0-9])", r"\1", s)   # _斜体_
    s = re.sub(r"(?<![A-Za-z0-9])_|_(?![A-Za-z0-9])", "", s)                # 跨段落的孤立下划线
    s = s.replace("--", "—")
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"\s+([,.;:!?])", r"\1", s)
    return s


def paragraphs(lines):
    """把按空行分段的硬换行文本合并成段落列表。"""
    out, buf = [], []
    for ln in lines + [""]:
        ln = ln.strip()
        if ln:
            buf.append(ln)
        elif buf:
            p = tidy(" ".join(buf))
            buf = []
            if p and not re.fullmatch(r"[\s*·.\-—]+", p):
                out.append(p)
    return out


def gutenberg_lines(book_id):
    raw = fetch(f"https://www.gutenberg.org/cache/epub/{book_id}/pg{book_id}.txt", f"gutenberg/pg{book_id}.txt")
    lines = raw.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    start = next(i for i, ln in enumerate(lines) if ln.startswith("*** START OF"))
    end = next(i for i, ln in enumerate(lines) if ln.startswith("*** END OF"))
    return lines[start + 1 : end]


def cut(lines, start, end=None, which="last"):
    """取出 start 行（整行精确匹配，去首尾空白）之后、end 行之前的内容。"""
    stripped = [ln.strip() for ln in lines]
    hits = [i for i, ln in enumerate(stripped) if ln == start]
    if not hits:
        raise SystemExit(f"找不到起始行: {start!r}")
    i = hits[-1] if which == "last" else hits[0]
    if end is None:
        return lines[i + 1 :]
    for j in range(i + 1, len(stripped)):
        if stripped[j] == end:
            return lines[i + 1 : j]
    raise SystemExit(f"找不到结束行: {end!r}")


def as_blocks(paras, drop_first=0, subheads=None):
    blocks = []
    for p in paras[drop_first:]:
        if re.fullmatch(r"[IVX]{1,4}\.", p) or (subheads and subheads(p)):
            blocks.append("## " + p.rstrip("."))
        else:
            blocks.append(p)
    return blocks


# ----------------------------------------------------------------------------
# 各来源
# ----------------------------------------------------------------------------
def gutenberg_items():
    items = []
    PD = "公有领域 · Project Gutenberg"

    def gurl(i):
        return f"https://www.gutenberg.org/ebooks/{i}"

    # --- O. Henry -----------------------------------------------------------
    magi = paragraphs(gutenberg_lines(7256))
    four = gutenberg_lines(2776)
    lamp = gutenberg_lines(3707)
    items.append(dict(
        id="ohenry-stories", kind="story", title="O. Henry: Four Short Stories", titleZh="欧·亨利短篇四则",
        author="O. Henry", year="1905–1907", license=PD, url=gurl(2776),
        intro="《麦琪的礼物》《最后一片叶子》《警察与赞美诗》《二十年后》——结尾反转的经典短篇，课本常客。用词偏文学，生词密度高，适合精读。",
        chapters=[
            dict(title="The Gift of the Magi", blocks=as_blocks(magi, drop_first=2)),
            dict(title="The Last Leaf", blocks=as_blocks(paragraphs(cut(lamp, "THE LAST LEAF", "THE COUNT AND THE WEDDING GUEST")))),
            dict(title="The Cop and the Anthem", blocks=as_blocks(paragraphs(cut(four, "THE COP AND THE ANTHEM", "AN ADJUSTMENT OF NATURE")))),
            dict(title="After Twenty Years", blocks=as_blocks(paragraphs(cut(four, "AFTER TWENTY YEARS", "LOST ON DRESS PARADE")))),
        ],
    ))

    # --- Jack London ---------------------------------------------------------
    lost = gutenberg_lines(2429)
    items.append(dict(
        id="london-fire", kind="story", title="To Build a Fire", titleZh="生火",
        author="Jack London", year="1908", license=PD, url=gurl(2429),
        intro="零下七十五度的育空荒原，一个人和一条狗。句子短促有力，叙事清晰，是练习连续长阅读的好材料。",
        chapters=[dict(title="To Build a Fire", blocks=as_blocks(paragraphs(cut(lost, "TO BUILD A FIRE", "THAT SPOT"))))],
    ))

    # --- Sherlock Holmes -----------------------------------------------------
    holmes = gutenberg_lines(1661)
    items.append(dict(
        id="holmes", kind="story", title="The Adventures of Sherlock Holmes (Selections)", titleZh="福尔摩斯探案集（选三篇）",
        author="Arthur Conan Doyle", year="1892", license=PD, url=gurl(1661),
        intro="《波希米亚丑闻》《红发会》《斑点带子案》。每篇八九千词，情节推着你往下读，对话多、句式规范，六级水平可以顺畅读完。",
        chapters=[
            dict(title="A Scandal in Bohemia", blocks=as_blocks(paragraphs(cut(holmes, "I. A SCANDAL IN BOHEMIA", "II. THE RED-HEADED LEAGUE")))),
            dict(title="The Red-Headed League", blocks=as_blocks(paragraphs(cut(holmes, "II. THE RED-HEADED LEAGUE", "III. A CASE OF IDENTITY")))),
            dict(title="The Adventure of the Speckled Band", blocks=as_blocks(paragraphs(cut(holmes, "VIII. THE ADVENTURE OF THE SPECKLED BAND", "IX. THE ADVENTURE OF THE ENGINEER’S THUMB")))),
        ],
    ))

    # --- Wizard of Oz（全书） ------------------------------------------------
    oz = gutenberg_lines(55)
    oz_s = [ln.strip() for ln in oz]
    heads = [i for i, ln in enumerate(oz_s) if re.fullmatch(r"Chapter [IVXL]+", ln)]
    heads = [i for i in heads if i + 1 < len(oz_s) and oz_s[i + 1]]          # 正文里的章标题紧跟着章名
    chapters = []
    for n, i in enumerate(heads):
        j = heads[n + 1] if n + 1 < len(heads) else len(oz)
        chapters.append(dict(title=f"{n + 1}. {oz_s[i + 1]}", blocks=as_blocks(paragraphs(oz[i + 2 : j]))))
    items.append(dict(
        id="wizard-of-oz", kind="book", title="The Wonderful Wizard of Oz", titleZh="绿野仙踪（全书）",
        author="L. Frank Baum", year="1900", license=PD, url=gurl(55),
        intro="全书二十四章、约四万词。语言浅白，四级起步就能整本读下来——先用它养成“一口气读几千词”的习惯。",
        chapters=chapters,
    ))

    # --- Helen Keller --------------------------------------------------------
    keller = gutenberg_lines(2397)
    ks = [ln.strip() for ln in keller]
    kh = [i for i, ln in enumerate(ks) if re.fullmatch(r"CHAPTER [IVXL]+", ln)]
    chapters = []
    for n in range(7):
        chapters.append(dict(title=f"Chapter {n + 1}", blocks=as_blocks(paragraphs(keller[kh[n] + 1 : kh[n + 1]]))))
    items.append(dict(
        id="keller", kind="book", title="The Story of My Life (Chapters 1–7)", titleZh="我的生活（前七章）",
        author="Helen Keller", year="1903", license=PD, url=gurl(2397),
        intro="海伦·凯勒自述童年：失明失聪、莎莉文老师到来、在井边第一次懂得 “water”。文笔优美而不艰深，描写性词汇丰富。",
        chapters=chapters,
    ))

    # --- Bertrand Russell ----------------------------------------------------
    russell = gutenberg_lines(5827)
    items.append(dict(
        id="russell", kind="essay", title="The Problems of Philosophy (Two Chapters)", titleZh="哲学问题（选两章）",
        author="Bertrand Russell", year="1912", license=PD, url=gurl(5827),
        intro="罗素的文章是考研英语公认的范本：论证严密、长句清晰。选首章《现象与实在》和末章《哲学的价值》。",
        chapters=[
            dict(title="Appearance and Reality", blocks=as_blocks(paragraphs(cut(russell, "CHAPTER I. APPEARANCE AND REALITY", "CHAPTER II. THE EXISTENCE OF MATTER")))),
            dict(title="The Value of Philosophy", blocks=as_blocks(paragraphs(cut(russell, "CHAPTER XV. THE VALUE OF PHILOSOPHY", "BIBLIOGRAPHICAL NOTE")))),
        ],
    ))

    # --- William James -------------------------------------------------------
    james = gutenberg_lines(16287)
    items.append(dict(
        id="james-habit", kind="essay", title="The Laws of Habit", titleZh="习惯的法则",
        author="William James", year="1899", license=PD, url=gurl(16287),
        intro="心理学之父谈习惯如何塑造人。选自《与教师谈心理学》，讲稿体，议论文结构分明，心理学、教育类词汇集中。",
        chapters=[dict(title="The Laws of Habit", blocks=as_blocks(paragraphs(cut(james, "VIII. THE LAWS OF HABIT", "IX. THE ASSOCIATION OF IDEAS"))))],
    ))

    # --- John Dewey ----------------------------------------------------------
    dewey = gutenberg_lines(852)
    items.append(dict(
        id="dewey-education", kind="essay", title="Education as a Necessity of Life", titleZh="教育是生活的需要",
        author="John Dewey", year="1916", license=PD, url=gurl(852),
        intro="杜威《民主主义与教育》第一章。教育类话题是四六级和考研的常客，这一章抽象名词密集，适合练习读学术议论文。",
        chapters=[dict(title="Education as a Necessity of Life", blocks=as_blocks(paragraphs(cut(dewey, "Chapter One: Education as a Necessity of Life", "Chapter Two: Education as a Social Function"))))],
    ))

    # --- Charles Darwin ------------------------------------------------------
    darwin = gutenberg_lines(1228)
    items.append(dict(
        id="darwin-struggle", kind="essay", title="Struggle for Existence", titleZh="生存斗争",
        author="Charles Darwin", year="1859", license=PD, url=gurl(1228),
        intro="《物种起源》第三章。科学论述文的源头之作：先下定义、再举例、层层推进。句子长，生物与环境类词汇多。",
        chapters=[dict(title="Struggle for Existence", blocks=as_blocks(paragraphs(cut(darwin, "CHAPTER III.", "CHAPTER IV.")), drop_first=2))],
    ))

    # --- John Stuart Mill ----------------------------------------------------
    mill = gutenberg_lines(34901)
    items.append(dict(
        id="mill-liberty", kind="essay", title="On Liberty: Introductory", titleZh="论自由·引论",
        author="John Stuart Mill", year="1859", license=PD, url=gurl(34901),
        intro="密尔《论自由》第一章。一句话常常五六十词，从句层层嵌套——练长难句的硬骨头，配合“长难句分析方法”一课使用。",
        chapters=[dict(title="Introductory", blocks=as_blocks(paragraphs(cut(mill, "CHAPTER I.", "CHAPTER II.")), drop_first=1))],
    ))
    return items


NIH_ARTICLES = [
    "2021/04/good-sleep-good-health",
    "2018/03/creating-healthy-habits",
    "2022/04/nurture-your-resilience",
    "2022/09/healthy-social-media-habits",
    "2018/02/power-pets",
    "2018/04/building-social-bonds",
    "2024/07/buffering-childhood-stress",
    "2018/01/sound-health",
    "2021/06/mindfulness-your-health",
    "2025/01/working-out-stay-sharp",
]


def strip_tags(s):
    s = re.sub(r"<(script|style)\b.*?</\1>", "", s, flags=re.S)
    s = re.sub(r"<[^>]+>", "", s)
    return tidy(html.unescape(s))


def nih_item():
    chapters = []
    for slug in NIH_ARTICLES:
        page = fetch(f"https://newsinhealth.nih.gov/{slug}", "nih/" + slug.replace("/", "_") + ".html")
        i = page.find("<h1")
        j = page.find('<aside class="sidebar-second', i)
        if j < 0:
            j = page.find("views-field-field-sidebar-box", i)
        seg = page[i:j]
        title = strip_tags(re.search(r"<h1.*?</h1>", seg, re.S).group(0))
        sub = re.search(r'<p class="subtitle">(.*?)</p>', seg, re.S)
        k = seg.find("page-tools")
        body = seg[k:] if k > 0 else seg
        blocks = []
        if sub:
            blocks.append("## " + strip_tags(sub.group(1)))
        for m in re.finditer(r"<(p|h2|h3)\b[^>]*>(.*?)</\1>", body, re.S):
            text = strip_tags(m.group(2))
            if len(text) < 2:
                continue
            blocks.append(("## " if m.group(1) != "p" else "") + text)
        if sum(len(b.split()) for b in blocks) < 300:
            raise SystemExit(f"NIH 文章解析结果过短: {slug}")
        chapters.append(dict(title=title, blocks=blocks, url=f"https://newsinhealth.nih.gov/{slug}"))
    return dict(
        id="nih-health", kind="science", title="NIH News in Health: Ten Features", titleZh="NIH 健康科普十篇",
        author="U.S. National Institutes of Health", year="2018–2025", license="无版权限制 · NIH News in Health",
        url="https://newsinhealth.nih.gov/",
        intro="美国国立卫生研究院面向大众的健康科普：睡眠、习惯、压力、社交媒体、音乐与大脑……话题和文体最接近四六级阅读，句子短、用词规范，建议从这里起步。",
        chapters=chapters,
    )


WIKI_ARTICLES = [
    ("Sleep", "睡眠", "睡眠的生理机制、功能与睡眠不足的后果。健康话题，术语有重复出现的规律。"),
    ("Procrastination", "拖延", "为什么明知后果还要拖？心理学研究怎么解释、怎么应对。"),
    ("Social media", "社交媒体", "社交媒体的发展、使用方式与社会影响。科技与社会类阅读的高频话题。"),
    ("Remote work", "远程办公", "远程办公的兴起、利弊与对组织和个人的影响。职场话题。"),
    ("Urbanization", "城市化", "人口为何向城市集中，带来哪些经济、环境与社会后果。"),
    ("Critical thinking", "批判性思维", "什么是批判性思维，它的历史、构成和在教育中的位置。"),
    ("Memory", "记忆", "感觉记忆、短时记忆、长时记忆——认知心理学入门，学术词汇密集。"),
    ("Language acquisition", "语言习得", "儿童如何学会语言？各派理论之争。语言学话题，抽象词汇多。"),
    ("Renewable energy", "可再生能源", "太阳能、风能、水电的现状与前景。能源与环境类必读话题。"),
    ("Climate change", "气候变化", "气候变化的成因、影响与应对。环境话题的核心词汇都在这里。"),
    ("Biodiversity", "生物多样性", "生物多样性的含义、分布、价值与面临的威胁。"),
    ("Globalization", "全球化", "全球化的历史进程与经济、文化、政治层面的影响。"),
    ("Industrial Revolution", "工业革命", "工业革命如何从英国开始、改变了什么。历史与经济话题。"),
    ("Behavioral economics", "行为经济学", "人并不总是理性的：行为经济学的核心概念与发展。经济类阅读练手。"),
    ("Scientific method", "科学方法", "假说、实验、证伪——科学如何获得可靠知识。考研科学哲学类文章的背景知识。"),
    ("Artificial intelligence", "人工智能", "人工智能的目标、技术与应用。科技话题，术语多。"),
]
WIKI_STOP = {"see also", "references", "notes", "further reading", "external links", "citations", "sources",
             "bibliography", "footnotes", "explanatory notes", "works cited", "general and cited references"}
WIKI_TARGET_WORDS = 2600
WIKI_MAX_WORDS = 3400


def wiki_items():
    items = []
    for title, zh, intro in WIKI_ARTICLES:
        url = ("https://en.wikipedia.org/w/api.php?action=query&format=json&prop=extracts&explaintext=1"
               "&exsectionformat=wiki&redirects=1&titles=" + urllib.parse.quote(title))
        data = json.loads(fetch(url, "wikipedia/" + title.replace(" ", "_") + ".json"))
        page = next(iter(data["query"]["pages"].values()))
        blocks, words, section_start, stop = [], 0, 0, False
        for raw in page["extract"].split("\n"):
            line = raw.strip()
            if not line:
                continue
            m = re.fullmatch(r"(={2,})\s*(.+?)\s*\1", line)
            if m:
                if m.group(2).lower() in WIKI_STOP:
                    break
                if len(m.group(1)) == 2:
                    if words >= WIKI_TARGET_WORDS:
                        break
                    section_start = len(blocks)
                blocks.append("## " + m.group(2))
                continue
            if "displaystyle" in line or len(line) < 60:
                continue
            n = len(line.split())
            if words + n > WIKI_MAX_WORDS:
                stop = True
                break
            blocks.append(tidy(line))
            words += n
        # 去掉没有正文的标题
        cleaned = []
        for idx, b in enumerate(blocks):
            if b.startswith("## ") and (idx + 1 == len(blocks) or blocks[idx + 1].startswith("## ")):
                continue
            cleaned.append(b)
        page_url = "https://en.wikipedia.org/wiki/" + urllib.parse.quote(page["title"].replace(" ", "_"))
        items.append(dict(
            id="wiki-" + re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-"), kind="science",
            title=page["title"], titleZh=zh, author="Wikipedia contributors", year="",
            license="CC BY-SA 4.0 · 节选自英文维基百科", url=page_url, intro=intro,
            chapters=[dict(title=page["title"], blocks=cleaned)],
        ))
    return items


# ----------------------------------------------------------------------------
# 难度统计（与 js/dict.js 的 resolve 逻辑保持一致）
# ----------------------------------------------------------------------------
class Lex:
    def __init__(self, path):
        self.d, self.f = {}, {}
        section = 0
        with open(path, encoding="utf-8") as fh:
            for ln in fh:
                ln = ln.rstrip("\n")
                if ln == "#FORMS":
                    section = 1
                    continue
                p = ln.split("\t")
                if section == 0:
                    self.d[p[0]] = (int(p[3]), int(p[5]) or 99999, p[6])
                else:
                    self.f[p[0]] = [tuple(x.split(":")) for x in p[1].split("|")]

    def rank(self, w):
        return self.d[w][1] if w in self.d else 99999

    def resolve(self, w):
        e = self.d.get(w)
        cands = [(l, t) for l, t in self.f.get(w, []) if l in self.d]
        if e and e[0] & 28:
            best = None
            for l, t in cands:
                if ("p" in t or "d" in t) and self.rank(l) < self.rank(best or w):
                    best = l
            return best or w
        options = [l for l, _ in cands]
        if e and not (e[2].startswith("0:") and cands):
            options.append(w)
        if options:
            return min(options, key=self.rank)
        if e:
            return w
        for suf, rep in (("'s", ""), ("’s", ""), ("ies", "y"), ("es", ""), ("s", ""), ("ed", ""), ("ed", "e"),
                         ("ing", ""), ("ing", "e"), ("ly", ""), ("er", ""), ("est", "")):
            if w.endswith(suf) and len(w) - len(suf) >= 3:
                c = w[: len(w) - len(suf)] + rep
                if c in self.d:
                    return c
        return None

    def tier(self, lemma):
        bits = self.d[lemma][0]
        if bits & 1:
            return "base"
        if bits & 4:
            return "cet4"
        if bits & 8:
            return "cet6"
        if bits & 16:
            return "ky"
        if bits & 2:
            return "base"
        if not bits & 224 and self.d[lemma][1] <= 5000:
            return "base"                     # 没有考试标签的高频词不算超纲
        return "beyond"


TOKEN_RE = re.compile(r"[A-Za-z]+(?:['’][A-Za-z]+)*")


def add_stats(item, lex):
    tokens = sents = 0
    uniq = {"cet4": set(), "cet6": set(), "ky": set(), "beyond": set()}
    hard_tokens = 0
    for ch in item["chapters"]:
        ch_words = 0
        for b in ch["blocks"]:
            if b.startswith("## "):
                continue
            sents += max(1, len(re.findall(r"[.!?]+[\"”’)]*(?:\s|$)", b)))
            for m in TOKEN_RE.finditer(b):
                w = m.group(0)
                ch_words += 1
                low = w.lower().replace("’", "'")
                low = re.sub(r"'(s|d|ll|re|ve|m|t)$", "", low)
                lemma = lex.resolve(low)
                if lemma is None:
                    continue                      # 专有名词、未收录词不计入难度
                t = lex.tier(lemma)
                if t != "base":
                    uniq[t].add(lemma)
                if t in ("cet6", "ky", "beyond") and not w[0].isupper():
                    hard_tokens += 1
        ch["words"] = ch_words
        tokens += ch_words
    asl = tokens / max(1, sents)
    hard = hard_tokens / max(1, tokens)
    score = hard * 100 * 2.2 + asl * 0.55
    item["stats"] = dict(
        words=tokens, cet4=len(uniq["cet4"]), cet6=len(uniq["cet6"]), ky=len(uniq["ky"]), beyond=len(uniq["beyond"]),
        asl=round(asl, 1), hard=round(hard * 100, 1), score=round(score, 1),
    )


def main():
    if not os.path.exists(DICT_TSV):
        sys.exit("请先运行 tools/build_dict.py 生成 data/dict.tsv")
    lex = Lex(DICT_TSV)
    print("整理 NIH …")
    items = [nih_item()]
    print("整理 Wikipedia …")
    items += wiki_items()
    print("整理 Project Gutenberg …")
    items += gutenberg_items()
    for it in items:
        add_stats(it, lex)
    scores = sorted(it["stats"]["score"] for it in items)
    for it in items:
        s = it["stats"]["score"]
        it["level"] = "cet4" if s < 20 else "cet6" if s < 28 else "ky" if s < 36 else "hard"
        st = it["stats"]
        print(f"  {it['level']:5} score={st['score']:5} words={st['words']:6} asl={st['asl']:5} hard%={st['hard']:5} "
              f"4/6/k/x={st['cet4']}/{st['cet6']}/{st['ky']}/{st['beyond']}  {it['id']}")
    with open(OUT_JS, "w", encoding="utf-8") as f:
        f.write("// 由 tools/build_texts.py 生成，请勿手工修改\n")
        f.write("window.RL_DATA = window.RL_DATA || {};\n")
        f.write("window.RL_DATA.texts = " + json.dumps(items, ensure_ascii=False, separators=(",", ":")) + ";\n")
    total = sum(it["stats"]["words"] for it in items)
    print(f"共 {len(items)} 部作品、{sum(len(i['chapters']) for i in items)} 章、{total} 词 → {OUT_JS} "
          f"({os.path.getsize(OUT_JS) / 1e6:.2f} MB)")


if __name__ == "__main__":
    main()
