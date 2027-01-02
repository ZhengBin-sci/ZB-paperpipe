# DSHPlot LTS

DSH 插件：基于 [WebPlotDigitizer](https://github.com/automeris-io/WebPlotDigitizer)（v5.4.0）源代码定制开发。它在 DSH 进程内启动 WPD 自带的 `server.js`，只监听本机回环地址（默认 `127.0.0.1:18080`，端口由 `cordis.patch.yml` 的 `port` 配置），把指定路径下的 `projects/` 配置为服务器项目文件夹，并在对话输入区提供 **DSHPlot LTS** 入口按钮。它主要供 AI 调用 WPD 工具提取图表数据，也可人工点击按钮打开 WPD 界面，查看工程和取数结果以复核、回溯。

## 使用

1. 点击对话输入区下方的 **DSHPlot LTS** 按钮，客户端向宿主插件（DSH 上的 `/dshplot/config`）取启动页的绝对地址，浏览器打开 `http://127.0.0.1:<port>/dshplot-start/`（页面在 `WebPlotDigitizer/dshplot-start/`）；再点启动页上的「Access WPD →」进入同端口的 WPD 中文界面（界面语言可在 WPD 菜单里切换）。启动图片设置入口在 WPD 的「帮助 → 启动图片设置」里。
2. 载入图表图片或 PDF，完成坐标轴校准与取点。
3. 选择「文件 → 保存项目 → 保存到服务器」；工程（`.tar.gz`）写入仓库根下的 `projects` 目录。项目名可以带文件夹和中文，例如 `00_Inbox\VADBP69S\图5`，会保存成 `projects\00_Inbox\VADBP69S\图5.tar.gz`；取数流程 `finish` 会自动按图片来源生成这种层级路径。之后可在「文件 → 从服务器加载项目」的折叠文件夹树里重新打开、继续编辑；平铺的旧工程仍兼容。也可以照常下载工程文件到本机磁盘。界面顶部工具栏下方会显示当前项目名和 `projects/...` 路径，保存成功或切换项目后立即更新。

服务只监听本机回环地址；写入使用 WPD 自带的同源校验。插件在 `cordis.patch.yml` 的 `port` 指定的端口起 WPD 服务，按钮从 DSH 的 `/dshplot/config` 读取实际启动页地址（绝对 HTTP 地址，兼容桌面版的 `dsh-app://` 页面），会自动跟随配置的端口，不依赖额外的独立进程。换端口时只需改配置里的 `port`（或在 profile 里覆盖），不用改 `dshplot/client.js`。

`/dshplot/config` 注册在 DSH 的 `webServer` 服务上，所以 `dshplot/index.js` 导出了 `inject = ['webServer']`（与 DSH 内置 Web 插件相同）。缺这个声明时 `apply` 阶段 `ctx.get('webServer')` 为空，路由挂不上，按钮取不到地址；改完服务端插件代码需要重启 DSH 才生效。

DSHPlot LTS 是独立插件，与 WebPlotDigitizer 项目没有隶属或背书关系。插件图标与按钮采用原创的深蓝渐变取点徽标（白色坐标轴、浅蓝曲线与取点准星），不使用 WPD 的官方图标与品牌色。

## 按钮配色：固定，不跟随 DSH 外观

对话输入区的 DSHPlot LTS 按钮（`.dshplot-trigger`）配色写死在 `client.js` 的样式模板里，不读取 DSH 的主题变量。DSH 的皮肤会改写 `--dsw-alias-label-primary` 等变量（有的外观把它变成黄褐色），还有全局的 `a:hover` 着色规则。按钮原先用 `color: var(--dsw-alias-label-primary)`，一换外观字色就跟着变黄，所以固定了下来。

现在的取值：文字和图标线条 `#1b4f72`，背景浅蓝渐变 `#dce9f3 → #eef5fa`（hover、active 各深一档），边框 `rgba(31, 107, 168, 0.28)`。文字颜色带 `!important`，用来压过皮肤的 `a:hover`，不要删。背景和边框也换成了不透明的固定值，这样深色外观下深蓝字仍然看得清；只固定字色而保留原来的半透明背景，暗色底上会看不清。

以后要调整按钮配色，改 `client.js` 里 `.dshplot-trigger` 的那几条规则（文字、背景、边框、hover、active），不要改回 `var(--dsw-...)` 主题变量。`.dshplot-badge` 的白色和曲线浅蓝 `#8fd6f3` 本来就是固定值。插件以 `link:` 方式装在 profile 里（`~/.dsh/profiles/desktop/package.json`），改的就是这个目录下的文件；DSH 的客户端 HMR 会在 `client.js` 改动后自动重载，没立刻变色就刷新一下窗口。

## 本地 WPD 改动：复制数据集

左侧数据集面板在「重命名数据集」下方有一个「复制数据集」按钮（上游 WPD 没有这个功能）。它会把当前数据集的全部点、显示颜色、坐标轴、点元数据、点编组和自动提取设置复制一份，副本名是“原名 copy”（重名时继续加序号），并自动选中副本。复制两份后把点挪到误差棒上下限，就能用数据集当作误差棒来编辑。

实现位于 `WebPlotDigitizer/javascript/controllers/datasetManagement.js`（`duplicateDataset`）和 `WebPlotDigitizer/templates/_tree.html`，中文翻译加在 `locale/zh_CN/LC_MESSAGES/messages.po`，并已重新构建 `wpd.min.js` 与 HTML。以后如果更新 WPD 上游代码，这三处改动需要重新合并。

## 目录

- `WebPlotDigitizer/`：WPD 源码与构建产物（AGPL-3.0，保留其原始 LICENSE）。
- `projects/`：DSHPlot LTS 保存的工程文件（由 WPD 的 Save to Server 或 `dshplot-flow.py finish` 写入），支持任意层子目录。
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
plugin_manager action=install_bundle target=<DSHPlot 路径>\dshplot
```

安装后重启或重组 profile 即可生效；入口按钮由 Client 插件注入 `conversation.composer.dock` slot。

## 许可

WebPlotDigitizer 为 GNU AGPL v3 软件，版权归 Ankit Rohatgi 所有；源码和 LICENSE 保留在 `WebPlotDigitizer/` 目录中。本插件仅以本地使用为目的包装其自带服务器接口。
