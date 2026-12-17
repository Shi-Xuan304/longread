#!/usr/bin/env python3
"""抓取并整理内置阅读素材，生成 data/texts.js。

用法:  python3 tools/build_texts.py            （需要先运行 build_dict.py 生成 data/dict.tsv）

素材来源（全部可自由使用）：
  * Project Gutenberg 公版书            —— 公有领域
  * NIH News in Health                  —— 美国国立卫生研究院，官方声明 “Our material is not copyrighted”
  * English Wikipedia                   —— CC BY-SA 4.0，节选，保留出处链接
  * reading-src/ 里的考试仿真阅读       —— 本项目原创（不是真题），一篇一个 json，格式见 tools/check_reading.py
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
READING_DIR = os.path.join(ROOT, "reading-src")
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
    # 第二批。新文章只往后面加：阅读进度是按章节序号记的，插到中间会让已有的进度对不上
    "2019/03/practicing-gratitude",
    "2019/03/skinny-fat",
    "2020/03/maintain-your-muscle",
    "2023/09/addressing-childhood-bullying",
    "2024/03/persistence-plastics",
    "2022/03/health-rural-america",
    "2024/09/tired-achy-eyes",
    "2019/09/preventing-falls",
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
        id="nih-health", kind="science", title="NIH News in Health: Selected Features", titleZh=f"NIH 健康科普{len(chapters)}篇",
        author="U.S. National Institutes of Health", year="2018–2025", license="无版权限制 · NIH News in Health",
        url="https://newsinhealth.nih.gov/",
        intro="美国国立卫生研究院面向大众的健康科普：睡眠、习惯、压力、社交媒体、感恩、饮食、运动、校园欺凌、塑料与健康……话题和文体最接近四六级阅读，句子短、用词规范，建议从这里起步。",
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
    # 第二批：考试阅读里反复出现的话题
    ("Vaccine", "疫苗", "疫苗怎么起作用、有哪些种类、围绕它有哪些争议。医学与公共卫生话题。"),
    ("Plastic pollution", "塑料污染", "塑料垃圾从哪里来、到哪里去、对生态和人有什么影响。环保话题的高频词都在这里。"),
    ("Sustainable development", "可持续发展", "“可持续发展”这个说法的来历、三个支柱和它受到的批评。政策类文章的背景知识。"),
    ("Mental health", "心理健康", "什么是心理健康，哪些因素影响它，社会如何看待和应对。"),
    ("E-commerce", "电子商务", "网上买卖的各种形式、发展过程和对零售业、就业的影响。经济类话题。"),
    ("Tourism", "旅游业", "旅游业的历史、类型和它给目的地带来的好处与代价。"),
    ("Cultural heritage", "文化遗产", "什么算文化遗产，为什么要保护，保护中有哪些两难。文化类话题。"),
    ("Water scarcity", "水资源短缺", "水为什么会不够用，哪些地方最严重，有哪些应对办法。资源与环境话题。"),
    ("Space exploration", "太空探索", "从第一颗人造卫星到深空探测：太空探索的历程、目的和争论。"),
    ("Privacy", "隐私", "隐私观念的由来、法律上的保护，以及数字时代的新问题。考研常考的法律与科技话题。"),
    ("Advertising", "广告", "广告的历史、手法和它对消费者与社会的影响。商业与媒体话题。"),
    ("Happiness", "幸福", "哲学、心理学和经济学分别怎样理解和衡量幸福。抽象词汇多，适合练议论文阅读。"),
]
WIKI_STOP = {"see also", "references", "notes", "further reading", "external links", "citations", "sources",
             "bibliography", "footnotes", "explanatory notes", "works cited", "general and cited references"}
WIKI_TARGET_WORDS = 2600
WIKI_MAX_WORDS = 3400


# 公式转成纯文本后只剩一串数学字母（𝐫、ℋ 之类），读不了，整行丢掉
MATH_RE = re.compile("[\U0001D400-\U0001D7FF\u210B\u2202\u2211\u222B]")


def wiki_page(title, target=WIKI_TARGET_WORDS, limit=WIKI_MAX_WORDS, skip=()):
    """取一个维基百科条目的纯文本，从头截到约 target 词（在二级标题处收尾，最多 limit 词）。
    skip 里列出的章节连同子章节整节跳过（比如全是公式推导的）；写成 "~标题" 则只跳过该标题下直属的正文、
    保留它的子章节。返回 (条目标题, blocks, 条目网址)。"""
    url = ("https://en.wikipedia.org/w/api.php?action=query&format=json&prop=extracts&explaintext=1"
           "&exsectionformat=wiki&redirects=1&titles=" + urllib.parse.quote(title))
    data = json.loads(fetch(url, "wikipedia/" + re.sub(r"[^A-Za-z0-9]+", "_", title).strip("_") + ".json"))
    page = next(iter(data["query"]["pages"].values()))
    if "extract" not in page:
        raise SystemExit(f"维基百科没有这个条目: {title!r}")
    blocks, words = [], 0
    skip_level, skip_intro = None, False          # 正在整节跳过的章节层级；是否正在跳过某个标题的直属正文
    for raw in page["extract"].split("\n"):
        line = raw.strip()
        if not line:
            continue
        m = re.fullmatch(r"(={2,})\s*(.+?)\s*\1", line)
        if m:
            level, name = len(m.group(1)), m.group(2)
            if name.lower() in WIKI_STOP:
                break
            if level == 2 and words >= target:
                break
            if skip_level is not None and level <= skip_level:
                skip_level = None
            if skip_level is None and name in skip:
                skip_level = level
            skip_intro = "~" + name in skip
            if skip_level is None:
                blocks.append("## " + name)
            continue
        if skip_level is not None or skip_intro or "displaystyle" in line or len(line) < 60 or MATH_RE.search(line):
            continue
        n = len(line.split())
        if words + n > limit:
            break
        blocks.append(tidy(line))
        words += n
    # 去掉没有正文的标题
    cleaned = [b for i, b in enumerate(blocks)
               if not (b.startswith("## ") and (i + 1 == len(blocks) or blocks[i + 1].startswith("## ")))]
    page_url = "https://en.wikipedia.org/wiki/" + urllib.parse.quote(page["title"].replace(" ", "_"))
    return page["title"], cleaned, page_url


def wiki_items():
    items = []
    for title, zh, intro in WIKI_ARTICLES:
        name, blocks, page_url = wiki_page(title)
        items.append(dict(
            id="wiki-" + re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-"), kind="science",
            title=name, titleZh=zh, author="Wikipedia contributors", year="",
            license="CC BY-SA 4.0 · 节选自英文维基百科", url=page_url, intro=intro,
            chapters=[dict(title=name, blocks=blocks)],
        ))
    return items


# 《三体》专题：小说英译本有版权，不能收录；这里用维基百科上关于它的条目
THREE_BODY = [
    ("The Three-Body Problem (novel)", "《三体》：小说介绍", ()),
    ("The Dark Forest", "《黑暗森林》：小说介绍", ()),
    ("Death's End", "《死神永生》：小说介绍", ()),
    ("Dark forest hypothesis", "黑暗森林假说", ()),
    ("Fermi paradox", "费米悖论", ()),
    ("Three-body problem", "三体问题（物理学）", ("~Mathematical description", "Solutions")),   # 公式推导和解法综述跳过，留下概念和历史
    ("Liu Cixin", "刘慈欣", ()),
]


def three_body_item():
    chapters = []
    for title, zh, skip in THREE_BODY:
        name, blocks, page_url = wiki_page(title, target=1800, limit=2400, skip=skip)
        chapters.append(dict(title=name, titleZh=zh, blocks=blocks, url=page_url))
    return dict(
        id="three-body", kind="science", title="The Three-Body Problem: A Reader's Companion", titleZh="《三体》专题",
        author="Wikipedia contributors", year="", license="CC BY-SA 4.0 · 节选自英文维基百科",
        url="https://en.wikipedia.org/wiki/The_Three-Body_Problem_(novel)",
        intro="用英文读《三体》的世界：三部曲各自的情节与评价、黑暗森林假说、费米悖论、物理学里真正的“三体问题”，还有刘慈欣本人。前三章含剧透。小说英译本受版权保护，没有收录；自己买的电子书可以用“导入”读。",
        chapters=chapters,
    )


# ----------------------------------------------------------------------------
# 考试仿真阅读：本项目原创的文章，带逐句参考译文和选择题
# ----------------------------------------------------------------------------
READING_SETS = [
    dict(dir="cet4", id="exam-cet4", level="cet4", words=(300, 400), asl=(13, 21), hard=(1.5, 6), rich=("cet4", 30),
         title="CET-4 Style Reading: High-Frequency Topics", titleZh="四级仿真阅读 · 高频话题",
         intro="仿四级“仔细阅读”写的原创文章：每篇三四百词、五道选择题，话题取自四级最常考的校园、消费、健康、科技与生活。每句都有参考译文，每题都有中文解析。不是真题。"),
    dict(dir="cet6", id="exam-cet6", level="cet6", words=(400, 500), asl=(17, 25), hard=(4, 10), rich=("cet6+ky", 9),
         title="CET-6 Style Reading: High-Frequency Topics", titleZh="六级仿真阅读 · 高频话题",
         intro="仿六级“仔细阅读”写的原创文章：每篇四五百词、五道选择题，话题集中在科技伦理、经济、教育政策与社会议题，句子更长、观点更绕。每句都有参考译文，每题都有中文解析。不是真题。"),
    dict(dir="ky", id="exam-ky", level="ky", words=(420, 540), asl=(20, 29), hard=(5, 12), rich=("cet6+ky", 12),
         title="Postgraduate Exam Style Reading: High-Frequency Topics", titleZh="考研仿真阅读 · 高频话题",
         intro="仿考研英语阅读 Part A 写的原创文章：外刊评论的写法，先摆现象、再辨观点、最后亮态度，长难句密集。每篇五道题，覆盖细节、推断、词义、态度、主旨。每句都有参考译文，每题都有中文解析。不是真题。"),
]
# words 词数范围；asl 平均句长；hard 六级以上词（六级、考研、超纲）占全部词的百分比；
# rich 每篇至少要有多少个不重复的目标词——文章是给人学词用的，词太浅就白读了。后三项只提醒，不拦构建
QUIZ_TYPES = ("细节", "推断", "主旨", "词义", "态度")

# 与 js/lex.js 的 splitSentences 保持一致：译文按句对应，所以两边的断句必须相同
SENT_ABBR = {"mr", "mrs", "ms", "dr", "st", "prof", "vs", "etc", "e.g", "i.e", "no", "jr", "sr", "mt", "col",
             "gen", "rev", "hon", "messrs", "vol", "fig", "co", "inc", "ltd", "u.s", "u.k", "ph.d", "a.m", "p.m", "cf", "ca", "viz"}
SENT_RE = re.compile(r"[.!?]+[\"”’')\]]*\s+")


def split_sentences(text):
    out, start = [], 0
    for m in SENT_RE.finditer(text):
        end = m.end()
        tail = re.search(r"(\S+)$", text[start : m.start()])
        last = re.sub(r"^[(\"“‘'\[]+", "", tail.group(1) if tail else "")
        if m.group(0)[0] == "." and (last.lower() in SENT_ABBR or re.fullmatch(r"[A-Z]", last)):
            continue
        if re.match(r"[a-z]", text[end : end + 1]):
            continue
        out.append(text[start:end])
        start = end
    if start < len(text):
        out.append(text[start:])
    return out


def clean_en(s):
    s = re.sub(r"\s+", " ", str(s)).strip()
    return re.sub(r"(?<=[A-Za-z])'(?=[A-Za-z])", "’", s)          # 撇号统一成弯的


def check_passage(data, spec):
    """检查一篇仿真阅读的结构，返回问题列表（空列表表示合格）。"""
    bad = []
    for key in ("title", "titleZh", "topic"):
        if not isinstance(data.get(key), str) or not data[key].strip():
            bad.append(f"缺少 {key}")
    paras = data.get("paragraphs")
    if not isinstance(paras, list) or not 3 <= len(paras) <= 8:
        return bad + ["paragraphs 应为 3–8 段"]
    words = 0
    for pi, para in enumerate(paras, 1):
        if not isinstance(para, list) or not para:
            bad.append(f"第 {pi} 段应是由 {{en, zh}} 组成的非空数组")
            continue
        sents = []
        for si, s in enumerate(para, 1):
            where = f"第 {pi} 段第 {si} 句"
            if not isinstance(s, dict) or not str(s.get("en", "")).strip() or not str(s.get("zh", "")).strip():
                bad.append(f"{where}：en 和 zh 都要有")
                continue
            en = clean_en(s["en"])
            if '"' in en:
                bad.append(f"{where}：英文里请用弯引号 “ ”，不要用直引号")
            if not re.search(r"[.!?][”’)]*$", en):
                bad.append(f"{where}：要以句号、问号或感叹号结尾：{en[-30:]!r}")
            if not re.search(r"[一-鿿]", s["zh"]):
                bad.append(f"{where}：zh 不是中文")
            sents.append(en)
            words += len(TOKEN_RE.findall(en))
        got = [x.strip() for x in split_sentences(" ".join(sents))]
        if got != sents:
            for a, b in zip(got, sents):
                if a != b:
                    bad.append(f"第 {pi} 段断句对不上——程序会断成 {a[:70]!r}，而你写的是 {b[:70]!r}。一个 en 里只能有一句话，句中不要有带句点的缩写")
                    break
            else:
                bad.append(f"第 {pi} 段断句数目对不上：程序断出 {len(got)} 句，你写了 {len(sents)} 句")
    lo, hi = spec["words"]
    if not lo <= words <= hi:
        bad.append(f"全文 {words} 词，应在 {lo}–{hi} 之间")
    quiz = data.get("quiz")
    if not isinstance(quiz, list) or len(quiz) != 5:
        return bad + ["quiz 应该正好 5 题"]
    for qi, q in enumerate(quiz, 1):
        if not isinstance(q, dict):
            bad.append(f"第 {qi} 题格式不对")
            continue
        opts = q.get("options")
        if not str(q.get("q", "")).strip():
            bad.append(f"第 {qi} 题缺少题干 q")
        if not isinstance(opts, list) or len(opts) != 4 or len({str(o).strip().lower() for o in opts}) != 4:
            bad.append(f"第 {qi} 题应有 4 个互不相同的选项")
        elif any(re.match(r"^[A-D][.)、]\s", str(o)) for o in opts):
            bad.append(f"第 {qi} 题的选项不要自带 A. B. 这样的编号")
        if q.get("answer") not in (0, 1, 2, 3):
            bad.append(f"第 {qi} 题的 answer 应是 0–3 的整数")
        if q.get("type") not in QUIZ_TYPES:
            bad.append(f"第 {qi} 题的 type 应是 {' / '.join(QUIZ_TYPES)} 之一")
        if len(str(q.get("explain", ""))) < 30 or not re.search(r"[一-鿿]", str(q.get("explain", ""))):
            bad.append(f"第 {qi} 题的 explain 要用中文写清楚定位和理由（至少 30 字）")
    if len({q.get("answer") for q in quiz if isinstance(q, dict)}) < 3:
        bad.append("5 道题的正确答案至少要分布在 3 个不同的选项位置上")
    return bad


def passage_chapter(data, n):
    """把一篇仿真阅读的源文件变成读物里的一章。"""
    blocks, pairs = [], []
    for para in data["paragraphs"]:
        ens = [clean_en(s["en"]) for s in para]
        blocks.append(" ".join(ens))
        pairs += [[en, re.sub(r"\s+", " ", s["zh"]).strip()] for en, s in zip(ens, para)]
    quiz = [dict(type=q["type"], q=clean_en(q["q"]), options=[clean_en(o) for o in q["options"]], answer=q["answer"], explain=q["explain"].strip())
            for q in data["quiz"]]
    return dict(title=f"{n}. {clean_en(data['title'])}", titleZh=data["titleZh"].strip(), topic=data["topic"].strip(),
                blocks=blocks, tr=pairs, quiz=quiz)


def reading_files(spec):
    folder = os.path.join(READING_DIR, spec["dir"])
    if not os.path.isdir(folder):
        return []
    return [os.path.join(folder, f) for f in sorted(os.listdir(folder)) if f.endswith(".json")]


def reading_items():
    items = []
    for spec in READING_SETS:
        chapters = []
        for path in reading_files(spec):
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
            bad = check_passage(data, spec)
            if bad:
                raise SystemExit(f"{os.path.relpath(path, ROOT)} 有问题：\n  " + "\n  ".join(bad))
            chapters.append(passage_chapter(data, len(chapters) + 1))
        if not chapters:
            continue
        items.append(dict(
            id=spec["id"], kind="exam", level=spec["level"], title=spec["title"], titleZh=spec["titleZh"],
            author="长读 LongRead 原创", year="2026", license="本项目原创 · 仿真题，非真题", url="",
            intro=spec["intro"], chapters=chapters,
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
    print("整理考试仿真阅读 …")
    items = reading_items()
    print("整理 NIH …")
    items.append(nih_item())
    print("整理 Wikipedia …")
    items += wiki_items()
    items.append(three_body_item())
    print("整理 Project Gutenberg …")
    items += gutenberg_items()
    for it in items:
        add_stats(it, lex)
    scores = sorted(it["stats"]["score"] for it in items)
    for it in items:
        s = it["stats"]["score"]
        if "level" not in it:                 # 仿真阅读的难度是指定的，其余按分数估算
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
