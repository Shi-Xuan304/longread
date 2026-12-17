#!/usr/bin/env python3
"""检查 reading-src/ 里的考试仿真阅读，并报告每篇的词数和难度。

用法:  python3 tools/check_reading.py                         检查全部
       python3 tools/check_reading.py reading-src/cet4/*.json  只检查指定文件
       python3 tools/check_reading.py --list cet6              列出某一层的词（cet4 / cet6 / ky），按词频从高到低，写文章时挑词用

源文件格式（一篇一个 json，放在 reading-src/cet4、cet6、ky 三个目录里，按文件名排序）：
{
  "title": "英文标题",
  "titleZh": "中文标题",
  "topic": "话题，两到六个字，如“校园生活”",
  "paragraphs": [                         3–8 段；每段是若干句，一个 en 只放一句话
    [ {"en": "One sentence.", "zh": "这一句的参考译文。"}, ... ],
    ...
  ],
  "quiz": [                               正好 5 题
    {"type": "细节 / 推断 / 主旨 / 词义 / 态度", "q": "英文题干", "options": ["四个", "英文", "选项", "不带编号"],
     "answer": 0, "explain": "中文解析：定位到第几段、为什么选它、干扰项错在哪"}
  ]
}
英文里的引号用弯引号 “ ”；句中不要出现带句点的缩写，否则程序断句会和你写的对不上。
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_texts as bt  # noqa: E402


def tier_words(blocks, lex):
    """返回 {层级: {词, ...}}，统计口径与 build_texts.add_stats 相同。"""
    out = {"cet4": set(), "cet6": set(), "ky": set(), "beyond": set(), "unknown": set()}
    for b in blocks:
        for m in bt.TOKEN_RE.finditer(b):
            w = m.group(0)
            low = bt.re.sub(r"'(s|d|ll|re|ve|m|t)$", "", w.lower().replace("’", "'"))
            lemma = lex.resolve(low)
            if lemma is None:
                if not w[0].isupper():
                    out["unknown"].add(low)
                continue
            t = lex.tier(lemma)
            if t in out and not w[0].isupper():
                out[t].add(lemma)
    return out


def list_tier(lex, tier, limit=900):
    words = sorted((w for w in lex.d if " " not in w and "-" not in w and w.isalpha() and lex.tier(w) == tier), key=lex.rank)
    print(f"# {tier} 这一层共 {len(words)} 个词，下面是最常用的 {min(limit, len(words))} 个")
    print(" ".join(words[:limit]))


def main():
    lex = bt.Lex(bt.DICT_TSV)
    if len(sys.argv) >= 3 and sys.argv[1] == "--list":
        return list_tier(lex, sys.argv[2])
    wanted = [os.path.abspath(a) for a in sys.argv[1:]]
    failed = total = 0
    for spec in bt.READING_SETS:
        files = [f for f in bt.reading_files(spec) if not wanted or f in wanted]
        if not files:
            continue
        rich_keys, rich_min = spec["rich"][0].split("+"), spec["rich"][1]
        rich_name = "、".join({"cet4": "四级词", "cet6": "六级词", "ky": "考研词"}[k] for k in rich_keys)
        print(f"== {spec['dir']}：词数 {spec['words'][0]}–{spec['words'][1]}，句均 {spec['asl'][0]}–{spec['asl'][1]} 词，"
              f"六级以上词占比 {spec['hard'][0]}–{spec['hard'][1]}%，不重复的{rich_name}至少 {rich_min} 个")
        answers = []
        for path in files:
            total += 1
            name = os.path.relpath(path, bt.ROOT)
            try:
                with open(path, encoding="utf-8") as f:
                    data = json.load(f)
            except (OSError, ValueError) as e:
                failed += 1
                print(f"✗ {name}\n    不是合法的 JSON：{e}")
                continue
            bad = bt.check_passage(data, spec)
            if bad:
                failed += 1
                print(f"✗ {name}\n    " + "\n    ".join(bad))
                continue
            ch = bt.passage_chapter(data, 1)
            item = dict(chapters=[ch])
            bt.add_stats(item, lex)
            st = item["stats"]
            tw = tier_words(ch["blocks"], lex)
            notes = []
            if not spec["asl"][0] <= st["asl"] <= spec["asl"][1]:
                notes.append(f"句均 {st['asl']} 词，偏离目标 {spec['asl'][0]}–{spec['asl'][1]}")
            if not spec["hard"][0] <= st["hard"] <= spec["hard"][1]:
                notes.append(f"六级以上词占 {st['hard']}%，偏离目标 {spec['hard'][0]}–{spec['hard'][1]}%")
            rich = sum(len(tw[k]) for k in rich_keys)
            if rich < rich_min:
                notes.append(f"不重复的{rich_name}只有 {rich} 个，至少要 {rich_min} 个——用词太浅")
            answers += [q["answer"] for q in ch["quiz"]]
            print(f"✓ {name}  {st['words']} 词 · 句均 {st['asl']} · 四级词 {len(tw['cet4'])} 个 · 六级词 {len(tw['cet6'])} 个 · "
                  f"考研词 {len(tw['ky'])} 个 · 六级以上占 {st['hard']}% · 答案 " + "".join("ABCD"[q["answer"]] for q in ch["quiz"]))
            for label, key in (("六级词", "cet6"), ("考研词", "ky"), ("超纲词", "beyond"), ("词库里没有", "unknown")):
                if tw[key]:
                    print(f"    {label}：{', '.join(sorted(tw[key]))}")
            for n in notes:
                print(f"    提醒：{n}")
        if answers:
            print("   本组答案分布：" + "  ".join(f"{'ABCD'[i]}={answers.count(i)}" for i in range(4)))
    if wanted and total < len(wanted):
        print("有文件不在 reading-src/cet4、cet6、ky 目录里，没有检查。")
    print(f"共检查 {total} 篇，{failed} 篇有问题。")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
