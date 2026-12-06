# ZB-paperpipe（中文速查）

把一张**筛选表**变成**能导入 Zotero 的文献库**：补元数据、抓 OA 全文、出 RIS、出待人工清单。
配合「布尔检索 → 候选清单」用于系统性综述的第 ⓪ 步。

English README: [README.md](README.md)

## 三步上手

```powershell
uv tool install zb-paperpipe
$env:PAPER_ROOT  = "D:\myreview"          # 数据根：筛选表、work/、paperpipe.toml 都在这
$env:PAPER_EMAIL = "you@example.org"      # 必填，Crossref/OpenAlex/Unpaywall 的 polite pool
zb-paperpipe doctor
```

## 一批就是一个 `[[batch]]`

```toml
# D:\myreview\paperpipe.toml
[[batch]]
name  = "screen1"
label = "第一轮筛选表"
sheet = "screen1.xlsx"        # 相对数据根
tag_cols = "eligibility code" # 可选：写进 RIS 的 KW
```

```powershell
zb-paperpipe inspect "screen1.xlsx" --work "work\screen1"
zb-paperpipe meta   --batches screen1
zb-paperpipe pdf    --batches screen1     # 慢，放后台
zb-paperpipe adopt                        # 手工下载的 PDF 丢进 work\screen1\pdf-add\
zb-paperpipe build  --batches screen1     # ris -> verify -> report，离线秒级
zb-paperpipe aggregate                    # 合并待人工清单
```

顺序永远是 **pdf/adopt → build → aggregate**：报告读的是 `metadata_master.csv`，
而它是 `build` 写的；抓完 PDF 不重跑 `build`，报告就会停在上一轮的数字。

`待人工获取.xlsx` 每轮都会被重写，所以自己在表里加的 `Note` 列会被搬进
`work\<批次>\notes.csv` 再写回去：要么直接在 Excel 里写备注，要么改 `notes.csv`
（`id,note` 两列，它是权威）。**谁最后被改就听谁的**——csv 比表新时，`build`
跳过读表，直接按 csv 重写这一列；在 csv 里删掉一行，下一轮就会把表里那格清空。
这一列的样式跟表头/正文列一致（蓝底表头、顶端对齐自动换行、宽 32），
也包含在表头的筛选范围内。

## 检索（第 ⓪ 步）

```powershell
zb-paperpipe search --file .\query.txt --types review --strict
```

`--file` 里写 WoS 风格的 `TS = (...)`，支持 `AND` / `OR` / 词组加引号。
OpenAlex 的 `search` 覆盖全文索引，所以**必须加 `--strict`**：它会把「词只在全文里」
和「没有摘要无法自证」的条目分开标注，而不是假装它们都相关。

## 导入 Zotero

1. `pdf/` 要和 `zotero_import.ris` **同级**（`L1` 是相对路径，文件不在就静默丢附件）。
2. Zotero → 文件 → 导入 → 选 `.ris` → 放进新分类。
3. 抽三条核对：`Pages` 是真实页码、`Call Number` 是编号、回形针有 PDF。
4. 批量改名用 `{{ callNumber suffix=" - " }}{{ year }}`，**别用 `{{ pages }}`**。

## 可选项

| 变量 | 作用 |
|---|---|
| `OPENALEX_API_KEY` / `OPENALEX_KEY_FILE` | 独立 OpenAlex 额度；不设就走按 IP 共享的匿名额度 |
| `PAPER_WORK` | 产出目录，默认 `<PAPER_ROOT>\work` |
| `PAPER_CONFIG` | 批次配置文件，默认 `<PAPER_ROOT>\paperpipe.toml` |
| `INTAKE_SCRIPT` | 换用别的 intake 引擎（默认用包里自带的） |

key 只从环境变量或文件读，不进仓库、不进日志，报错 URL 里的 `api_key` 会打码。
本项目与 Zotero 官方无关。
