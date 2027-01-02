# DSHPlot LTS 工作区

这个目录包含本地构建的 WebPlotDigitizer 5.4（取数引擎）和 DSHPlot LTS 插件壳 `dshplot/`。
只用 Codex 时不需要 `dshplot/` 或 DSH。

## 取数任务

**结果优先**：先把可用的 CSV、overlay、WPD 工程和 `checks.json` 交付出来，再迭代精度。允许标准化近似，不要求一次完美；不要停在无止境的像素分析或中间脚本里。无法从图上读出的误差棒端点，在结果里明确列为缺失，不要编造。

**标注可读**：每个轴要有名字，数据集名要能看出图号、物种/处理和 mean/upper，点位要用 `label` 写清年份或物候阶段（例如 `projects/inbox-20261227/96YWEUYR_fig2.tar.gz`：`Fig2a Kobresia pygmaea eT`，点的 label 是 `Green up`、`Flowering` 等）。条形图的 x 轴用真实年份或分组值标定，不要留成无意义的 0–8。

**默认走简化流程**：`tools/dshplot-flow.py` 的 `prep` → AI 只填 `recipe.json` → `finish`，说明见 `command.md` 的「简化流程」。一条命令链会完成导出/图包、坐标轴、框、柱心排除带、spec、WPD 取数、工程、CSV 和自动校验；AI 不再手写整份 spec。`prep --image` 可直接给已导出的单张图片或整个导出文件夹（例如 `zotero-figures/00_Inbox/<item-key>`），工作目录默认建在图片所在文件夹的 `digitized/<图片名>` 下。

只在简化流程报错或遇到复杂图（白色空心柱、多面板、图例压在数据上）时，才改用完整流程：同样用 `prep` 生成取数目录，手工写 `spec.json`，再用 `finish --from-spec` 取数、存工程和校验。

两条流程都能读误差棒：简化流程在 `recipe.json` 的顶层或系列里加 `error_bars`，完整流程在 `spec.json` 的数据集里加 `errorBars`，含义相同，详见 `command.md` 的「误差棒（两条流程通用）」。不需要误差棒时不要加；需要时默认 `directions: "auto"`，只读图上实际画出的须，并把 upper/lower 端点生成普通 WPD 数据集（`<系列>_upper`、`<系列>_lower` 等），可在 WPD 里直接点选核对。不计算误差幅值。

1. 先读 `WebPlotDigitizer/.agents/skills/digitize/SKILL.md` 和同目录的 `reference.md`，按其中流程执行。CLI 是 `WebPlotDigitizer/scripts/digitize/cli.js`。
2. 日常用 `tools/dshplot-flow.py`（`prep`/`finish`）取数；`finish` 会把工程按来源目录保存到 `projects\<集合>\<文献>\<图名>.tar.gz`（如 `projects\00_Inbox\VADBP69S\图5.tar.gz`），可用 `--project-relpath` 改写。直接运行 `WebPlotDigitizer/` 下的 CLI 时加 `--projects-dir <DSHPlot 绝对路径>/projects`，这样 DSHPlot LTS 服务（端口见插件配置，本机为 18081、默认 18080）能看到；WPD 的项目列表和保存都支持 `projects` 下的多级子目录。
3. 图片来自 `zotero-figures/<文献Key>/<标签>.png`，或用 CLI 的 `prepare` 从 PDF 渲染。不要凭缩略预览估数；每个点都要用 overlay 复核。
4. spec、results、overlay 放在 `digitized/`。不要把 Zotero PDF、论文图片、`projects/` 工程、`.venv` 或 `node_modules` 提交进 git。
5. 口径不明确时先问用户。误差棒只在 recipe/spec 明确配置 `error_bars`/`errorBars` 时提取，不默认对每张图猜测；不取显著性标注和拟合回归线。
6. 不要修改 Zotero 条目、PDF 或原论文；不要静默覆盖已有的 WPD 工程。
7. **输出从简，节约中间数据**：不要为每张图写 `SUMMARY.md`/`README.md`；`finish` 默认只留一份含误差棒数据集的 CSV、WPD 工程、overlay、checks、results 和取数所需的 spec/recipe，不额外保留裁剪图、分析脚本或临时浏览器目录。批量结果最多写一份总表；没有被要求复核的中间文件不要生成。

## 表格截图

`zotero-figures/<Key>` 里的表格截图（标签是 表1 / 表2，或图上是行列网格）不是坐标图，不走 DSHPlot LTS。加载 `table-ocr` skill（`~/.dsh/skills/table-ocr/SKILL.md`）：用 ocr 插件的 `rich_layout_recognition` 读版式 → 放大原图逐格核对 → 在该表格图片所在目录、用同名主文件名输出 CSV 与 XLSX（如 `表1.png` 旁放 `表1.csv`、`表1.xlsx`）。柱状图、折线图等坐标图仍按上面的取数流程处理。

## 环境

- Node ≥20 + pnpm；`WebPlotDigitizer/` 里需要完整依赖（含 dev，`pnpm install --force`）。
- Python 3.12 + uv；在本目录 `uv sync`。`.venv` 不能跨机拷。
- uv 边界：只在本目录的 DSHPlot LTS 项目里跑，不要 `--project` 指向 PaperSpace 根下的其它项目（`ZB-paperpipe`、`python_attempt`、`python_extract`）或别的工作区。`uv run` 报 `Could not acquire lock` 或 os error 5 时，先试 `uv run --no-cache ...`，仍失败就用本目录 `.venv\Scripts\python.exe`，不要改指别区缓存。
- Chrome 或 Playwright Chromium；Zotero 本地 API 用于导出批注。
- `tools/zotero-export.py` 自动找 node：`NODE`（兼容 `DSH_NODE`）→ PATH → DSH 自带运行时；`WPD_ROOT` 默认取脚本上一级的 `WebPlotDigitizer`。
- 导出 Zotero 图片批注：`uv run python tools/zotero-export.py --item-key <Key> --out zotero-figures/<Key> --scale 4`。在 Zotero 里改了选框后重跑会自动重导变化的批注。
- 评审：DSH 里用 DSHPlot LTS 按钮（按插件配置的端口打开，本机为 18081、默认 18080）；没有 DSH 时在 `WebPlotDigitizer/` 里运行 `node server.js --port 8080 --projects-dir <DSHPlot 绝对路径>/projects --allow-project-writes`。
- DSHPlot LTS 按钮（对话输入区那个）的文字、背景配色写死在 `dshplot/client.js` 的 `.dshplot-trigger` 规则里，不读 DSH 主题变量；以后改按钮样式先看 `dshplot/README.md` 的「按钮配色：固定，不跟随 DSH 外观」，别改回 `var(--dsw-...)`。

完整迁移说明见 `NOTEBOOK_SETUP.md`；WPD 本地改动见 `WebPlotDigitizer/LOCAL_CHANGES.md`。本地用户手册源文件是 `WebPlotDigitizer/docs/manual.md`，修改后运行 `uv run python tools/build-manual.py` 重新生成 `docs/index.html`。
