# python-paper

把 `D:\PaperSpace` 下三张筛选表跑成可导入 Zotero 的 **RIS + PDF**，外加一份「待人工获取」合并清单。

底层用 `zotero-pdf-intake` 技能脚本（`intake.py`）干活；这里只做两件事：
把常用参数固定成命令，把三批串起来。代码每个文件 50~80 行，从上往下读完就能改。

## 快速开始

```powershell
cd D:\PaperSpace\python_paper
uv sync                          # 装 openpyxl 到 .venv
uv run python-paper doctor       # 先自检：skill 在不在、三批成果有多少
```

以后每条命令都是 `uv run python-paper <命令>`，不需要手动激活 venv、不需要记长参数。

## 命令表

| 命令 | 作用 | 联网 |
|---|---|---|
| `doctor` | 自检：venv / openpyxl / 技能脚本 / 三批条数与 PDF 数 | 否 |
| `search --file q.txt` | 第 ⓪ 步：布尔检索式 → OpenAlex 候选表（`--strict` 再本地复核） | 是 |
| `inspect <表.xlsx> --work <目录>` | 读表、猜列（建库第一步） | 是 |
| `meta` | 三批补元数据（OpenAlex + Crossref + Unpaywall），可续跑 | 是 |
| `pdf` | 三批级联抓全文（慢，建议后台跑） | 是 |
| `adopt` | 认领 `pdf-add/` 里手工下载的 PDF，按内容改名成 `pdf/<W号>.pdf` | 否 |
| `build` | `ris → verify → report`（出 RIS、校验、写报告） | 否 |
| `aggregate` | 汇总统计 md + 合并待人工清单 xlsx | 否 |
| `check-pdfs` | PDF 体检：`%PDF` 头 / `%%EOF` 尾 / 大小 / 记账一致性 | 否 |
| `audit` | 元数据完整性抽查（缺哪些字段、PDF 覆盖、失败分类） | 否 |
| `patch-meta` | 一次性数据手术（见下） | 否 |
| `intake ...` | 逃生舱：参数原样转给技能脚本 | 看参数 |

通用参数：

- `--batches accept_part2` —— 只跑某一批（默认 `all`；可用逗号写多个）
- `--work-root D:\其他目录\work` —— 换产出根目录
- `--dry-run` —— 只打印将执行的命令，不真跑（`build/meta/pdf/adopt/patch-meta` 支持）

## 典型流程

```powershell
# 1. 新表进来：先 inspect 确认列没猜错，再 meta
uv run python-paper inspect "D:\PaperSpace\Accept part2.xlsx" --work D:\PaperSpace\work\accept_part2
uv run python-paper meta --work-root D:\PaperSpace\work

# 2. 抓全文（几分钟到半小时，放后台）
uv run python-paper pdf

# 3. 手工下载的 PDF 丢进 work\<批次>\pdf-add\，先看会认成谁，再改名
uv run python-paper adopt --check
uv run python-paper adopt

# 4. 出最终产物 + 导出统计
uv run python-paper build
uv run python-paper aggregate
uv run python-paper check-pdfs
```

顺序铁律：**pdf/adopt → build → aggregate**。
`report` 读的是 `ris` 写出的 `metadata_master.csv`，跳过 `ris` 会看到上一轮的旧数字。

## 出错时看到什么

任何异常都收成一行中文提示，不甩 Python 堆栈：

```
[x] 请求失败：https://api.openalex.org/works?filter=...&api_key=***
    api_key 被拒：确认 key 有效（环境变量 OPENALEX_API_KEY 或 openalex.key 文件），或先删掉它走匿名额度
    HTTP Error 401: Unauthorized
```

- 退出码 1、消息在 **stdout**（走 stderr 会被 PowerShell 包成满屏红字 `NativeCommandError`）；
- URL 里的 `api_key` 一律打成 `***`；
- 想看完整堆栈：`$env:PAPER_DEBUG="1"` 再跑一次。

## 第 ⓪ 步：布尔检索（search）

把 Web of Science 风格的 `TS = (...)` 翻成 OpenAlex 过滤器，先出候选表再进库。

```powershell
# 检索式写进 txt（PowerShell 直接传字符串会被空格拆开，见下面的坑）
uv run python-paper search --file .\query.txt --types review --strict
```

| 参数 | 作用 |
|---|---|
| `--types` | OpenAlex 类型，默认 `article\|review`（等于排除 preprint）；`--types review` 只要综述 |
| `--since` / `--until` | 日期窗口 `YYYY-MM-DD` |
| `--limit` | 最多抓多少条（默认 5000） |
| `--out` | 输出目录，默认 `work/search-<检索式 slug>` |
| `--keep-repository` | 保留挂在 arXiv/机构库的记录（默认剔掉） |
| `--strict` | **本地复核**：只留标题或摘要里真能看到检索词的，另存 `search_results_strict.csv` |
| `--dry-run` | 只打印翻译后的过滤器，不取数 |

产出：`search_results.csv`（全字段，含摘要）、`search_results_strict.csv`（`--strict` 时）、
`records.json`（和流水线同构，可直接当 `records.json` 用）、`search_spec.json`（漏斗记账）、
`search_summary.md`（年份/期刊/被引 Top + 复核明细）。

**为什么要 `--strict`**：OpenAlex 的 `search` 除了标题和摘要，还吃**全文索引**，会出现
「词不在摘要里却命中」（本项目 15 条 review 里 11 条如此，其中 2 条摘要为空）。
`--strict` 按「每个词的词形都在标题/摘要里出现（不要求相邻）」复核，理由会逐条写进报告，
所以剔掉的东西你随时能翻回来。

**PowerShell 的坑**：`python-paper search 'TS = ("a") AND ("b")'` 会被拆成多个参数
（`unrecognized arguments`）；要么整串用双引号再转义，要么老老实实 `--file`。

## 三批的固定参数

写在 `src/python_paper/config.py` 的 `BATCHES` 里，改配置不用改代码：

| 批次 | 目录 | 额外 RIS 参数 |
|---|---|---|
| Accept part1（86） | `work\accept_part1` | 无（该表没有 eligibility 列） |
| Accept part2（46） | `work\accept_part2` | `--tag-cols "eligibility code" --tag-prefix screening` |
| no-stats（75） | `work\no_stats` | 同上 |

三批共用的「房规」（`config.RIS_BASE`）：

- `--id-extra`：Pages 放**真实页码**，编号 `Wxxxx` 进 **Call Number**，Extra 里再留一份 `ID:`
- `--no-meta-tags`：不写 `openalex` / `oa:*` / `pdf:ok` 记账标签，也不写关键词（最多一条 `screening:*`）

## 目录结构

```
python_paper/
├── pyproject.toml              # 依赖只有 openpyxl；入口 python-paper
├── README.md
├── src/python_paper/
│   ├── cli.py                  # 命令定义（argparse，一条命令几行）
│   ├── config.py               # 路径 / 三批配置 / 房规参数 —— 要改先看这里
│   └── code/                   # 每个命令一个「薄」文件
│       ├── intake.py           # 调技能脚本的唯一入口（子进程 + tee 日志）
│       ├── doctor.py           # 环境自检
│       ├── meta.py             # 三批补元数据
│       ├── pdf.py              # 三批抓全文 + adopt
│       ├── build.py            # ris → verify → report
│       ├── aggregate.py        # 统计 md + 合并清单 xlsx
│       ├── check_pdfs.py       # PDF 体检
│       ├── audit.py            # 元数据完整性
│       ├── patch_meta.py       # 数据手术逻辑
│       └── patch_data.py       # 5 条 crossref 兜底数据（纯数据）
└── .venv/                      # uv 管的虚拟环境
```

**「薄」的约定**：没有类、没有框架、没有配置层套娃。每个 `code/*.py` 只有一个
`run(args)`（或 `adopt(args)`），从上往下读就是执行顺序；要改行为，改 `config.py`
或对应文件里的几行常量即可。

数据都在 `work/` 下（不进这个项目，也不进 git）：

```
work/
├── accept_part1/  accept_part2/  no_stats/
│   ├── zotero_import.ris  pdf\  metadata_master.csv   ← 导入三件套
│   ├── records.json  raw_metadata.json  pdf_log.json  ← 续跑用
│   ├── 待人工获取.xlsx  .csv  校验结果.md  报告.md
│   └── pdf-add\                                  ← 手工下载的 PDF 放这
├── 待人工获取_合并.xlsx  汇总_stats.md          ← aggregate 的产物
└── title_backfill_audit.csv  crossref_fallback_audit.csv   ← patch-meta 的审计
```

## patch-meta 做了什么（只跑一次就够，幂等）

1. **Accept part1 没有 title 列** → 用 `raw_metadata.json` 里的 Crossref 标题回填 `records.json`（86 条）
2. **Crossref 查不到的 5 条** → 注入最小 `crossref` 块（数据在 `code/patch_data.py`，人工核过卷期页作者）

改之前自动备份 `records.json.bak` / `raw_metadata.json.bak`（已存在不覆盖）。
想复核：看 `work\title_backfill_audit.csv` 与 `work\crossref_fallback_audit.csv`。

## 换机器 / 换目录

路径都能用环境变量覆盖，不用改源码：

| 变量 | 默认值 |
|---|---|
| `PAPER_ROOT` | `D:\PaperSpace` |
| `PAPER_WORK` | `<PAPER_ROOT>\work` |
| `INTAKE_SCRIPT` | `C:\Users\Administrator\.dsh\skills\zotero-pdf-intake\scripts\intake.py` |
| `PAPER_EMAIL` | `jinbinz.zafu@vip.163.com`（OpenAlex / Unpaywall 的 polite-pool） |
| `OPENALEX_API_KEY` | 空 = 用按 IP 共享的匿名额度；填了 = 用你自己的日额度 |

技能脚本不在上面那个路径时，`doctor` 会直接报「缺失」，其它命令会在起手时退出并提示。

### OpenAlex API key（可选，但建议）

匿名请求的额度是**按出口 IP 共享**的，校园网/办公室这种环境很容易被别人跑满，之后连续 429
（本项目 75 条那轮就撞过）。key 有三处来源，优先级从高到低：

| 来源 | 写法 |
|---|---|
| 环境变量 | `$env:OPENALEX_API_KEY = "..."` |
| 文件（推荐） | `D:\PaperSpace\openalex.key` |
| 文件（备用位置） | `%USERPROFILE%\.openalex_api_key`，或 `OPENALEX_KEY_FILE` 指向的任意文件 |

**密钥文件格式**：UTF-8 纯文本，一行就够，只放 key 本身：

```
xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

也接受 `OPENALEX_API_KEY=xxxx` 这种赋值写法。空行、`#` 注释行、首尾空白、引号、BOM 都会被忽略
（所以从网页复制粘贴通常不用手改）。多行时取第一行非空内容。

放 `D:\PaperSpace\openalex.key` 的原因：它**在 git 仓库外**（仓库是 `python_paper\`），
就算误提交也不会被带上；`.gitignore` 另外还挡了 `*.key` / `.env` 兜底。

```powershell
# 建文件（PowerShell 5.1 的 -Encoding UTF8 会带 BOM，代码已兼容）
Set-Content -Path "D:\PaperSpace\openalex.key" -Value "你的key" -Encoding UTF8 -NoNewline
# 顺手收紧权限：只有你自己能读
icacls "D:\PaperSpace\openalex.key" /inheritance:r /grant:r "$env:USERNAME:(R)"

uv run python-paper doctor      # 会显示「已配置（文件 D:\PaperSpace\openalex.key，独立日额度）」
```

`doctor` / `search` / `meta` 都会报告**来源**（环境变量还是哪个文件），但**从不打印 key 本身**；
网络请求报错时 URL 里的 `api_key` 也会被打成 `***`。`meta` 会把这个 key 转发给技能子进程，
所以 `intake.py` 只需要认环境变量，不必知道文件在哪。`build` / `aggregate` 不走网络，不用管。

## 导入 Zotero（照做即可）

1. Zotero → 文件 → 导入 → 选 `work\<批次>\zotero_import.ris` → 勾「将导入的条目放入新分类」
2. **导入前** `pdf/` 必须和 `.ris` 并排放好（附件按 .ris 所在目录解析，缺文件静默丢弃）
3. 导入后抽查：Pages 是真实页码、Call Number 是 `W` 号、附件有回形针
4. **不要**用 `{{ pages }}` 模板批量改名（会把文件名改成 `187-207` 这种页码）；要改名用 `{{ title truncate="80" }}`

详细说明与数据加工记录见 `D:\PaperSpace\work\README_导入指南.md`。
