# UninoPlot

UninoPlot 是基于 **WebPlotDigitizer（WPD）5.4** 源代码定制开发的本地图表取数平台。它依托运行 DSH 的本机，将指定路径下的 `projects/` 设为 WPD 服务器的项目文件夹；主要供 AI 调用 WPD 工具提取图表数据，也可通过 UninoPlot 按钮人工打开 WPD 界面，查看工程和取数结果以复核、回溯。

> **来源声明**：UninoPlot 基于 [WebPlotDigitizer 5.4](https://github.com/automeris-io/WebPlotDigitizer)（作者 Ankit Rohatgi / Automeris LLC）构建，是独立的本地集成和界面定制，**不是 WebPlotDigitizer 官方版本**，也不代表其背书。取数算法和界面基础来自 WPD；WPD 源码、许可证和本地修改记录都随本目录提供。

本目录位于仓库 `ZB-paperpipe` 的 `DSHPlot` 分支。

## 快速开始

```bash
git clone -b DSHPlot https://github.com/ZhengBin-sci/ZB-paperpipe.git DSHPlot
cd DSHPlot
```

- Node ≥20 + pnpm：在 `WebPlotDigitizer/` 里执行 `pnpm install --force`（需要完整依赖，含 `@playwright/test`）。
- Python 3.12 + uv：在当前目录执行 `uv sync`。
- 仓库里已经带有构建好的 WPD 页面和 `wpd.min.js`，克隆后不需要先重建；只有改了 WPD 源码才需要执行 `bash tools/build-wpd.sh`。
- 浏览器：Chrome 或 Playwright Chromium。
- Zotero 本地 API 用于导出图片批注。
- 在 DSH 中安装 `dshplot/` 插件即可；插件默认按仓库内的相对位置查找 `WebPlotDigitizer/` 和 `projects/`，不用改路径（`NOTEBOOK_SETUP.md` 里有安装与验收细节）。
- 安装完成后，DSH 对话输入区下方会出现 **UninoPlot** 按钮，打开本地 WPD。

使用说明见 [WebPlotDigitizer/docs/manual.md](WebPlotDigitizer/docs/manual.md)，对应的本地页面是 `WebPlotDigitizer/docs/index.html`，在 WPD 中通过“用户手册”按钮打开。

界面提供 **默认配色（海蓝）、Claude、羊皮纸、森林、暮色、蔷薇** 6 套配色，可在启动页下方或 WPD 顶部工具条的调色板菜单中切换。

## 目录

- `dshplot/`：DSH 插件包（按钮 + 启动本地 WPD 服务）。
- `windows/`：Windows 便携版的 Electron 壳与打包脚本；完整构建与发布流程见 [windows/BUILD.md](windows/BUILD.md)。
- `WebPlotDigitizer/`：WebPlotDigitizer 5.4 源码和构建产物，含本地修改（见 `LOCAL_CHANGES.md`）。
- `tools/`：WPD 构建、Zotero 批注导出、简化取数入口（`dshplot-flow.py`）、本地用户手册生成脚本。
- `projects/`：本机 WPD 工程目录，支持按集合/文献/图名分层（如 `projects/00_Inbox/VADBP69S/图5.tar.gz`）；工程文件不提交到仓库。
- `AGENTS.md`：Codex/agent 工作区说明。
- `NOTEBOOK_SETUP.md`：迁移、环境安装与验收说明。

## 数据

Zotero PDF、论文图片、导出的工程和 `digitized/` 工作目录都留在本机，并由 `.gitignore` 排除，不随仓库分发。不要把出版社的 PDF 或论文图表提交到 GitHub。

## 许可边界

- `WebPlotDigitizer/` 目录及其中的 WPD 衍生文件：**GNU Affero General Public License v3.0**。完整源码和许可证在 `WebPlotDigitizer/` 下，本地修改记录在 `WebPlotDigitizer/LOCAL_CHANGES.md`。
- `dshplot/`、`tools/`、本 README、`NOTEBOOK_SETUP.md`、`AGENTS.md` 以及 `WebPlotDigitizer/` 之外的本地包装代码和文档：按仓库根目录的 **MIT** 许可证提供（见仓库根 `LICENSE`）。
- 如果合并分发这些目录，请同时遵守两份许可证；派生作品如何适用应以许可证原文和必要的专业意见为准。
- UninoPlot 与 WebPlotDigitizer 项目没有隶属或官方背书关系。

更完整的第三方声明见 [NOTICE.md](NOTICE.md)。

## 致谢

感谢 **Ankit Rohatgi**、**Automeris LLC** 以及所有为 WebPlotDigitizer 贡献代码、测试、文档和反馈的人。
