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

技能脚本不在上面那个路径时，`doctor` 会直接报「缺失」，其它命令会在起手时退出并提示。

## 导入 Zotero（照做即可）

1. Zotero → 文件 → 导入 → 选 `work\<批次>\zotero_import.ris` → 勾「将导入的条目放入新分类」
2. **导入前** `pdf/` 必须和 `.ris` 并排放好（附件按 .ris 所在目录解析，缺文件静默丢弃）
3. 导入后抽查：Pages 是真实页码、Call Number 是 `W` 号、附件有回形针
4. **不要**用 `{{ pages }}` 模板批量改名（会把文件名改成 `187-207` 这种页码）；要改名用 `{{ title truncate="80" }}`

详细说明与数据加工记录见 `D:\PaperSpace\work\README_导入指南.md`。
