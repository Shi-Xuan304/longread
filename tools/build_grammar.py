#!/usr/bin/env python3
"""把 grammar-src/*.json 里的语法课打包成 data/grammar.js，并做结构检查。

用法:  python3 tools/build_grammar.py
课程顺序由下面的 ORDER 决定；改课程内容只需编辑 grammar-src 里对应的 json 再运行本脚本。
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "grammar-src")
OUT = os.path.join(ROOT, "data", "grammar.js")

ORDER = [
    # 英语基础
    "parts-of-speech", "sentence-elements", "basic-patterns", "word-formation", "phonetics",
    # 词法
    "nouns-articles", "pronouns-it", "prepositions", "adjectives-adverbs-comparison",
    # 动词
    "tenses-simple-progressive", "tenses-perfect", "passive-voice", "modal-verbs", "subjunctive",
    # 非谓语动词
    "infinitive", "gerund", "participles",
    # 从句与句法
    "noun-clauses", "attributive-clause", "adverbial-clauses", "inversion", "emphasis", "agreement",
    "ellipsis-substitution",
    # 阅读实战
    "long-sentences", "discourse-markers",
]
GROUPS = {"英语基础", "词法", "动词", "非谓语动词", "从句与句法", "阅读实战"}
LEVELS = {"基础", "核心", "进阶"}


def check(lesson, name):
    problems = []
    for key in ("id", "title", "group", "level", "summary", "sections", "examTips", "quiz"):
        if key not in lesson:
            problems.append(f"缺少字段 {key}")
    if problems:
        return problems
    if lesson["id"] != name:
        problems.append(f"id “{lesson['id']}” 与文件名不一致")
    if lesson["group"] not in GROUPS:
        problems.append(f"未知分组 {lesson['group']}")
    if lesson["level"] not in LEVELS:
        problems.append(f"未知级别 {lesson['level']}")
    for i, sec in enumerate(lesson["sections"]):
        where = f"第 {i + 1} 节"
        if not sec.get("heading") or "body" not in sec:
            problems.append(f"{where} 缺少 heading 或 body")
        table = sec.get("table")
        if table:
            width = len(table["head"])
            for r in table["rows"]:
                if len(r) != width:
                    problems.append(f"{where} 表格列数不一致: {r}")
        for ex in sec.get("examples", []):
            if not ex.get("en") or not ex.get("zh"):
                problems.append(f"{where} 例句缺少 en 或 zh")
            if ex.get("en", "").count("[[") != ex.get("en", "").count("]]"):
                problems.append(f"{where} 例句的 [[ ]] 不成对: {ex['en']}")
            if re.search(r"\[\[[^\]]*\[\[", ex.get("en", "")):
                problems.append(f"{where} 例句的 [[ ]] 嵌套: {ex['en']}")
    for i, q in enumerate(lesson["quiz"]):
        if len(q.get("options", [])) != 4 or not (0 <= q.get("answer", -1) < 4) or not q.get("explain"):
            problems.append(f"测验第 {i + 1} 题结构不对")
        elif len(set(q["options"])) != 4:
            problems.append(f"测验第 {i + 1} 题有重复选项")
    return problems


def main():
    lessons, bad = [], False
    files = {f[:-5] for f in os.listdir(SRC) if f.endswith(".json")}
    for name in ORDER:
        if name not in files:
            print(f"  （缺）{name}")
            continue
        with open(os.path.join(SRC, name + ".json"), encoding="utf-8") as f:
            try:
                lesson = json.load(f)
            except json.JSONDecodeError as e:
                print(f"  ✗ {name}: JSON 语法错误 {e}")
                bad = True
                continue
        problems = check(lesson, name)
        if problems:
            bad = True
            print(f"  ✗ {name}:")
            for p in problems:
                print("      " + p)
        else:
            n_ex = sum(len(s.get("examples", [])) for s in lesson["sections"])
            print(f"  ✓ {name:32} {len(lesson['sections'])} 节 {n_ex:2} 例句 {len(lesson['quiz'])} 题  {lesson['title']}")
        lessons.append(lesson)
    extra = files - set(ORDER)
    if extra:
        print("  未列入 ORDER、已忽略:", ", ".join(sorted(extra)))
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("// 由 tools/build_grammar.py 从 grammar-src/ 生成，请勿手工修改\n")
        f.write("window.RL_DATA = window.RL_DATA || {};\n")
        f.write("window.RL_DATA.grammar = " + json.dumps(lessons, ensure_ascii=False, separators=(",", ":")) + ";\n")
    print(f"共 {len(lessons)} 课 → {OUT} ({os.path.getsize(OUT) / 1e3:.0f} KB)")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
