#!/usr/bin/env python3
"""把 ECDICT (https://github.com/skywind3000/ECDICT, MIT) 的 ecdict.csv 压缩成应用使用的词库。

用法:  python3 tools/build_dict.py /path/to/ecdict.csv

输出:
  data/dict.js   window.RL_DATA.dict  = 每行 "词\t音标\t释义\t标签位\t柯林斯星级\t词频排名\t词形变化"
                 window.RL_DATA.forms = 每行 "变形\t原形:类型|原形:类型"
  data/dict.tsv  同样的词库（供 build_texts.py 统计难度用，不被网页加载）
"""
import csv
import json
import os
import re
import sys

csv.field_size_limit(10**9)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_JS = os.path.join(ROOT, "data", "dict.js")
OUT_TSV = os.path.join(ROOT, "data", "dict.tsv")

TAG_BITS = {"zk": 1, "gk": 2, "cet4": 4, "cet6": 8, "ky": 16, "toefl": 32, "ielts": 64, "gre": 128}
EXAM_MASK = 4 | 8 | 16
MAX_RANK = 45000
WORD_RE = re.compile(r"^[A-Za-z]+(?:[-'][A-Za-z]+)*$")
LINE_SEP = "¦"  # 释义内部的换行符

# ECDICT 的音标用了一些非标准字符，这里换成标准 IPA
PHON_MAP = str.maketrans({"ә": "ə", "є": "ɛ", "ɑ": "ɑ", "ʒ": "ʒ", "ŋ": "ŋ", "ɡ": "g"})


# ECDICT 的两处疏漏，手工补上：
# be 的变形里只列了 was，were 自己又因为没有词频数据没被收进来，于是文章里的 were 一个都查不到；
# 另外几个是英式或不太常用的过去式、过去分词
EXTRA_FORMS = {"were": ("be", "p"), "borne": ("bear", "d"), "dreamt": ("dream", "dp"), "gotten": ("get", "d"),
               "leant": ("lean", "dp"), "learnt": ("learn", "dp")}
# 没有任何考试标签、却是初中就学的词：标成中考词，免得被当成超纲词
BASIC_WORDS = ("cannot",)


def to_int(x):
    try:
        return int(x)
    except (TypeError, ValueError):
        return 0


def clean_translation(raw):
    lines = [s.strip() for s in raw.replace("\r", "").replace("\\n", "\n").split("\n")]
    lines = [s for s in lines if s]
    core = [s for s in lines if not s.startswith("[")]
    extra = [s for s in lines if s.startswith("[") and not s.startswith("[网络]")]
    picked = (core or lines)[:5]
    if len(picked) < 3:
        picked += extra[: 3 - len(picked)]
    out = []
    total = 0
    for s in picked:
        s = s.replace("\t", " ").replace(LINE_SEP, "|")
        if len(s) > 110:
            cut = s[:110]
            k = max(cut.rfind("，"), cut.rfind(","), cut.rfind("；"), cut.rfind(";"))
            s = (cut[:k] if k > 40 else cut) + "…"
        if total + len(s) > 260 and out:
            break
        out.append(s)
        total += len(s)
    return LINE_SEP.join(out)


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    src = sys.argv[1]
    entries = {}
    with open(src, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            word = row["word"].strip()
            if not WORD_RE.match(word) or len(word) > 28:
                continue
            trans = row["translation"].strip()
            if not trans:
                continue
            bits = 0
            for t in row["tag"].split():
                bits |= TAG_BITS.get(t, 0)
            frq, bnc = to_int(row["frq"]), to_int(row["bnc"])
            collins = to_int(row["collins"])
            keep = bits or collins or row["oxford"] or 0 < frq <= MAX_RANK or 0 < bnc <= MAX_RANK
            if not keep:
                continue
            rank = frq or bnc
            if frq and bnc:
                rank = min(frq, bnc) if bits & EXAM_MASK else frq
            key = word.lower()
            rec = {
                "w": key,
                "orig": word,
                "ph": row["phonetic"].strip().translate(PHON_MAP).replace("\t", " "),
                "tr": clean_translation(trans),
                "bits": bits,
                "col": collins,
                "rank": rank,
                "ex": row["exchange"].strip(),
            }
            old = entries.get(key)
            if old is not None:
                # 大小写冲突（March / march）：优先小写写法，其次保留有标签、词频更高的
                old_score = (old["orig"] == key, old["bits"] != 0, -(old["rank"] or 10**9))
                new_score = (word == key, bits != 0, -(rank or 10**9))
                if new_score <= old_score:
                    continue
            entries[key] = rec

    # 变形 -> 原形。来源一：原形词条里列出的变形；来源二：变形词条里的 0:原形
    forms = {}

    def add_form(form, lemma, types):
        form = form.lower()
        if not form or form == lemma or not WORD_RE.match(form):
            return
        slot = forms.setdefault(form, {})
        slot[lemma] = "".join(sorted(set(slot.get(lemma, "") + types)))

    for key, rec in entries.items():
        parts = dict(p.split(":", 1) for p in rec["ex"].split("/") if ":" in p)
        lemma_of = parts.get("0", "").lower()
        if lemma_of and lemma_of != key and lemma_of in entries:
            add_form(key, lemma_of, parts.get("1", ""))
        for t in "pdi3rts":
            if t in parts:
                add_form(parts[t], key, t)

    for form, (lemma, types) in EXTRA_FORMS.items():
        if lemma in entries and form not in entries:
            add_form(form, lemma, types)
    for w in BASIC_WORDS:
        if w in entries:
            entries[w]["bits"] |= TAG_BITS["zk"]

    rows = sorted(entries.values(), key=lambda r: r["w"])
    dict_lines = [
        "\t".join([r["w"], r["ph"], r["tr"], str(r["bits"]), str(r["col"]), str(r["rank"]), r["ex"]])
        for r in rows
    ]
    form_lines = [
        f + "\t" + "|".join(f"{lemma}:{types}" for lemma, types in sorted(m.items()))
        for f, m in sorted(forms.items())
    ]

    os.makedirs(os.path.dirname(OUT_JS), exist_ok=True)
    with open(OUT_TSV, "w", encoding="utf-8") as f:
        f.write("\n".join(dict_lines))
        f.write("\n#FORMS\n")
        f.write("\n".join(form_lines))
    with open(OUT_JS, "w", encoding="utf-8") as f:
        f.write("// 由 tools/build_dict.py 从 ECDICT (MIT License, skywind3000/ECDICT) 生成，请勿手工修改\n")
        f.write("window.RL_DATA = window.RL_DATA || {};\n")
        f.write("window.RL_DATA.dict = " + json.dumps("\n".join(dict_lines), ensure_ascii=False) + ";\n")
        f.write("window.RL_DATA.forms = " + json.dumps("\n".join(form_lines), ensure_ascii=False) + ";\n")

    n4 = sum(1 for r in rows if r["bits"] & 4)
    n6 = sum(1 for r in rows if r["bits"] & 8)
    nk = sum(1 for r in rows if r["bits"] & 16)
    print(f"词条 {len(rows)}  变形 {len(forms)}  四级 {n4}  六级 {n6}  考研 {nk}")
    print(f"dict.js {os.path.getsize(OUT_JS) / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
