# 长读 LongRead

在长篇英文里背四六级和考研单词的网页。文章里的考试词按词表划线，点一下看释义，加进生词本后按间隔复习，复习时看的是当初读到它的那句原文。

网址：<https://shi-xuan304.github.io/longread/>

手机和电脑都能开。打开过一次以后程序和词典会存在本机，断网也能用，最好添加到主屏幕。

## 账号和同步

不登录就是游客，记录只存在当前浏览器里。

要在手机和电脑之间同步，先创建账号（电脑上点左下角，手机上点右上角的头像），再开启云同步。同步用的是你自己 Gitee 账号下的私有仓库 `longread-sync`，没有的话程序会自己建，数据不经过其他服务器。

1. 到 Gitee 的 [私人令牌](https://gitee.com/profile/personal_access_tokens) 页面生成一个令牌，权限勾上 projects
2. 在应用里粘贴令牌
3. 在另一台设备上选“登录已有账号”，粘贴同一个令牌

账号设了密码的话，上传前会先加密，仓库里只有密文。密码忘了找不回来。

同一台设备上可以有好几个账号，各自的生词、进度和设置互不影响。

## 国内访问

github.io 在国内时好时坏。Gitee 在 2024 年停了 Pages 服务，Gitee 上的仓库只放代码，打不开网页。现在的办法：

- 趁能连上时打开一次，之后离线用
- 在电脑上运行 `./start.sh lan`，手机连同一个 Wi-Fi 访问
- 同步走 Gitee 的接口，在国内没问题

## 本机运行

```bash
./start.sh        # 只有本机能打开，http://127.0.0.1:8765/
./start.sh lan    # 同一个 Wi-Fi 里的手机也能打开
```

直接双击 `index.html` 也行，但和上面的方式是两套记录。

## 功能

- 书架：43 部读物，有考试仿真阅读、科普、小说和整本书、论著，可以按难度和类型筛选。顶上每天一句中英对照的名言
- 考试仿真阅读：四级、六级、考研各 18 篇，按真题的篇幅和题型写的，不是真题。每篇 5 道题，带译文和解析
- 导入：粘贴文字，或者选 txt、docx、epub。真题可以连题目和答案一起导入，导入后能直接做题
- 阅读：四级词绿色，六级橙色，考研紫色。点词看释义和例句，所在句子可以看语法点、按意群切分、翻译
- 词典：Ctrl/⌘+K 随时查，英文和中文都能查，有英美音标、英文释义、双语例句、同义词
- 复习：间隔重复，1 天、3 天、一周这样往后排
- 生词本、26 课语法、学习进度（总学习时长、学过多少词、学习日历）

阅读时：A 加生词本，K 认识，S 朗读，T 翻译这句，← → 翻页。复习时：空格翻面，1 到 4 打分。

## 限制

- 整句翻译：仿真阅读用自带译文。其他文章要联网，用的是 MyMemory，只发送你点的那一句；新版 Chrome 可以下载本机翻译模型，之后不联网也能译
- 语法点是按规则认出来的，有漏有错
- 记录存在浏览器里，清浏览数据会丢。没开同步的话，记得在设置里导出备份
- 真题和《三体》英译本有版权，仓库里没有，自己有的可以导入

## 目录

```
index.html      入口
sw.js           离线缓存
css/ js/        样式和程序，js/views/ 是各个页面
data/           词库、读物、语法课、名言，data/lexicon/ 是完整词典
grammar-src/    语法课源文件
reading-src/    仿真阅读源文件
tools/          生成数据的脚本
```

## 重新生成数据

```bash
python3 tools/build_dict.py /path/to/ecdict.csv   # 词库，需要 ECDICT 的 ecdict.csv
python3 tools/build_lexicon.py                    # 完整词典，源数据会下载到 tools/cache/
python3 tools/build_texts.py                      # 读物
python3 tools/check_reading.py                    # 改了 reading-src 后先检查
python3 tools/build_grammar.py                    # 语法课
```

改了 `js/`、`css/` 或 `data/` 下的文件后，要把 `index.html` 里对应的 `?v=` 加一，不然浏览器会继续用旧的。完整词典的版本号写在 `index.html` 的 `lexicon-version` 里。

## 素材来源

| 内容 | 来源 | 许可 |
|---|---|---|
| 词库、中文释义、英式音标、考试标签 | [ECDICT](https://github.com/skywind3000/ECDICT) | MIT，见 `data/ECDICT-LICENSE.txt` |
| 英文释义、同义词 | [Open English WordNet](https://github.com/globalwordnet/english-wordnet) | CC BY 4.0 |
| 美式音标 | [ipa-dict](https://github.com/open-dict-data/ipa-dict) | MIT |
| 双语例句 | [Tatoeba](https://tatoeba.org/) | CC BY 2.0 FR |
| 小说、名著、论著 | [Project Gutenberg](https://www.gutenberg.org/) | 公有领域 |
| 健康科普 | [NIH News in Health](https://newsinhealth.nih.gov/) | 无版权限制 |
| 科普说明文、《三体》专题（节选） | [English Wikipedia](https://en.wikipedia.org/) | CC BY-SA 4.0 |
| 名言 | 出处写在每一条里，`data/quotes.js` 带原文链接 | 公有领域；英译多为公有领域旧译本，中文译文是自己翻的 |
| 仿真阅读、语法课 | 自己写的 | |

完整词典各部分的出处和改动见 `data/LEXICON-SOURCES.txt`。每篇读物的出处在应用的设置 → 关于里。
