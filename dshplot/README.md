# DSHPlot

DSH 插件：基于 [WebPlotDigitizer](https://github.com/automeris-io/WebPlotDigitizer)（v5.4.0）源代码定制开发。它在 DSH 进程内启动 WPD 自带的 `server.js`，只监听 `127.0.0.1:18080`，把指定路径下的 `projects/` 配置为服务器项目文件夹，并在对话输入区提供 **DSHPlot** 入口按钮。它主要供 AI 调用 WPD 工具提取图表数据，也可人工点击按钮打开 WPD 界面，查看工程和取数结果以复核、回溯。

## 使用

1. 点击对话输入区下方的 **DSHPlot** 按钮，浏览器在新标签页打开 `http://127.0.0.1:18080/index.zh_CN.html`（中文界面，可在 WPD 菜单里切换语言）。
2. 载入图表图片或 PDF，完成坐标轴校准与取点。
3. 选择「文件 → 保存项目 → 保存到服务器」；工程（`.tar.gz`）直接写入 `D:\PaperSpace\DSHPlot\projects`，之后可在「文件 → 从服务器加载项目」里重新打开并继续编辑。也可以照常下载工程文件到本机磁盘。

服务只监听本机回环地址；写入使用 WPD 自带的同源校验。若要换端口，需要同时改 `cordis.patch.yml` 里的 `port` 和 `dshplot/client.js` 里的按钮地址。

DSHPlot 是独立插件，与 WebPlotDigitizer 项目没有隶属或背书关系。插件图标与按钮采用原创的深蓝渐变取点徽标（白色坐标轴、浅蓝曲线与取点准星），不使用 WPD 的官方图标与品牌色。

## 本地 WPD 改动：复制数据集

左侧数据集面板在「重命名数据集」下方有一个「复制数据集」按钮（上游 WPD 没有这个功能）。它会把当前数据集的全部点、显示颜色、坐标轴、点元数据、点编组和自动提取设置复制一份，副本名是“原名 copy”（重名时继续加序号），并自动选中副本。复制两份后把点挪到误差棒上下限，就能用数据集当作误差棒来编辑。

实现位于 `WebPlotDigitizer/javascript/controllers/datasetManagement.js`（`duplicateDataset`）和 `WebPlotDigitizer/templates/_tree.html`，中文翻译加在 `locale/zh_CN/LC_MESSAGES/messages.po`，并已重新构建 `wpd.min.js` 与 HTML。以后如果更新 WPD 上游代码，这三处改动需要重新合并。

## 目录

- `WebPlotDigitizer/`：WPD 源码与构建产物（AGPL-3.0，保留其原始 LICENSE）。
- `projects/`：DSHPlot 保存的工程文件（由 WPD 的 Save to Server 写入）。
- `dshplot/`：本插件包（DSH bundle）。
- `tools/`：WPD 构建辅助脚本。

## 构建 WPD

在 `DSHPlot/` 目录下：

```bash
# node 依赖（用 DSH 自带 pnpm，在 WebPlotDigitizer/ 内）
node <pnpm.mjs> install

# Python 构建依赖（uv 管理，jinja2 + babel）
uv sync
```

WPD 的 `build.sh` 需要 `python3`、`pybabel` 和 `node`。本机通过 `tools/build-wpd.sh` 设置 PATH（uv 生成的 `.venv/Scripts` 与 `tools/bin/python3` 垫片）后执行：

```bash
bash tools/build-wpd.sh
```

该脚本会运行 WPD 的 `build.sh`（合并 JS、翻译、渲染 HTML、写 projects/index.json）并生成 `wpd.min.js`。

## 安装与启用

在 DSH 中把本地插件目录安装为 bundle：

```
plugin_manager action=install_bundle target=D:\PaperSpace\DSHPlot\dshplot
```

安装后重启或重组 profile 即可生效；入口按钮由 Client 插件注入 `conversation.composer.dock` slot。

## 许可

WebPlotDigitizer 为 GNU AGPL v3 软件，版权归 Ankit Rohatgi 所有；源码和 LICENSE 保留在 `WebPlotDigitizer/` 目录中。本插件仅以本地使用为目的包装其自带服务器接口。
