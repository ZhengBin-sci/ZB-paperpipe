# DSHPlot 工作区

这个目录包含本地构建的 WebPlotDigitizer 5.4（取数引擎）和 DSHPlot 插件壳 `dshplot/`。
只用 Codex 时不需要 `dshplot/` 或 DSH。

## 取数任务

**默认走简化流程**：`tools/dshplot-flow.py` 的 `prep` → AI 只填 `recipe.json` → `finish`，说明见 `command.md` 的「简化流程」。一条命令链会完成导出/图包、坐标轴、框、柱心排除带、spec、WPD 取数、工程、CSV 和自动校验；AI 不再手写整份 spec。

只在简化流程报错或遇到复杂图（白色空心柱、多面板、图例压在数据上）时，才回退到旧流程：

1. 先读 `WebPlotDigitizer/.agents/skills/digitize/SKILL.md` 和同目录的 `reference.md`，按其中流程执行。CLI 是 `WebPlotDigitizer/scripts/digitize/cli.js`。
2. 在 `WebPlotDigitizer/` 目录下运行 CLI。要输出 WPD 工程时加 `--projects-dir <DSHPlot 绝对路径>/projects`，这样 18080 上的 DSHPlot 能看到。
3. 图片来自 `zotero-figures/<文献Key>/<标签>.png`，或用 CLI 的 `prepare` 从 PDF 渲染。不要凭缩略预览估数；每个点都要用 overlay 复核。
4. spec、results、overlay 放在 `digitized/`。不要把 Zotero PDF、论文图片、`projects/` 工程、`.venv` 或 `node_modules` 提交进 git。
5. 口径不明确时先问用户。默认只自动提取均值；误差线、显著性标注由用户处理（除非任务另有说明）；拟合回归线默认不取。
6. 不要修改 Zotero 条目、PDF 或原论文；不要静默覆盖已有的 WPD 工程。

## 环境

- Node ≥20 + pnpm；`WebPlotDigitizer/` 里需要完整依赖（含 dev，`pnpm install --force`）。
- Python 3.12 + uv；在本目录 `uv sync`。`.venv` 不能跨机拷。
- Chrome 或 Playwright Chromium；Zotero 本地 API 用于导出批注。
- `tools/zotero-export.py` 自动找 node：`NODE`（兼容 `DSH_NODE`）→ PATH → DSH 自带运行时；`WPD_ROOT` 默认取脚本上一级的 `WebPlotDigitizer`。
- 导出 Zotero 图片批注：`uv run python tools/zotero-export.py --item-key <Key> --out zotero-figures/<Key> --scale 4`。在 Zotero 里改了选框后重跑会自动重导变化的批注。
- 评审：DSH 里用 DSHPlot 按钮（18080）；没有 DSH 时在 `WebPlotDigitizer/` 里运行 `node server.js --port 8080 --projects-dir <DSHPlot 绝对路径>/projects --allow-project-writes`。

完整迁移说明见 `NOTEBOOK_SETUP.md`；WPD 本地改动见 `WebPlotDigitizer/LOCAL_CHANGES.md`。本地用户手册源文件是 `WebPlotDigitizer/docs/manual.md`，修改后运行 `uv run python tools/build-manual.py` 重新生成 `docs/index.html`。
