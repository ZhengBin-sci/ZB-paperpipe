# DSHPlot LTS 迁移与安装须知

更新：2026-12-16（本机实测）。DSHPlot LTS 分两层：

- `WebPlotDigitizer/`：取数引擎（5.4.0，含本机改动）——取数 CLI、WPD 界面都在这里。
- `dshplot/`：DSH 插件壳，只负责在 DSH 里自动起 WPD 服务、加 DSHPlot LTS 按钮。

## 0. 先按场景选依赖

| 场景 | 需要 |
| --- | --- |
| 只在 DSH 里点按钮用 WPD | DSH；`dshplot/` + `WebPlotDigitizer/` 构建产物与运行依赖 |
| 让 agent 取数 / 导出 Zotero 批注（DSH 或 Codex） | 上面这些，再加 `.venv`（Pillow）、WPD 完整 dev 依赖、Chrome/Playwright Chromium、Zotero 本地 API 与本地 PDF |
| 给只用 Codex 的同事 | `WebPlotDigitizer/` + `tools/` + `projects/`（可选）+ `pyproject.toml`/`uv.lock`；**不需要** `dshplot/` 和 DSH |

仓库可以克隆到任意目录；插件默认按自身位置查找仓库里的 `WebPlotDigitizer/` 和 `projects/`，正常安装不需要改路径。

## 1. 拷贝前：哪些不能拷

目录用途：

```text
DSHPlot/
  dshplot/                 DSH 插件包
  WebPlotDigitizer/        已构建好的 WPD（含本地“复制数据集”改动和 docs/ 用户手册）
  projects/                WPD 工程，也是 DSHPlot LTS 的默认保存目录
  tools/                   重建 WPD、Zotero 批注导出脚本
  zotero-figures/          已导出的批注图片（可选）
  digitized/               agent 取数工作目录（可选，git-ignored）
  pyproject.toml, uv.lock  Python 环境定义
  AGENTS.md                Codex/agent 的工作区入口说明
  NOTEBOOK_SETUP.md        本文件
```

**不要拷**：

- `.venv/`：本机 Python 环境，换机不能直接用；
- `WebPlotDigitizer/node_modules/`：本机用 pnpm 装的，里面有指向绝对路径的 junction，换机可能缺样式或加载失败；
- `WebPlotDigitizer/.git/`（运行不需要）。

## 2. 重建环境（DSH 或 Codex 都适用）

### 2.1 WPD 的 Node 依赖

需要 Node ≥20 和 pnpm。DSH 机器可直接用自带运行时：

```powershell
$node = "$env:USERPROFILE\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
$pnpm = "$env:USERPROFILE\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.cjs"
```

没有 DSH 的电脑自己装 Node 和 pnpm，下面命令里的 `& $node $pnpm` 换成 `pnpm`。

```powershell
cd <DSHPlot 路径>\WebPlotDigitizer
& $node $pnpm install --force
Test-Path .\node_modules\@playwright\test\package.json   # 应为 True
```

要点：

- **必须装完整依赖（含 dev）**。`npm install --omit=dev` / `pnpm install --prod` 只够 DSHPlot LTS 按钮打开 WPD，**不够** agent 取数和 Zotero 批注导出：`scripts/digitize/cli.js` 需要 `@playwright/test`。
- 普通 `pnpm install` 可能误报 “Already up to date” 却不补链接；本机实测要用 `--force`。
- 这一步会联网（`tarballjs` 是 Git 依赖，机器上要有 Git），也会使用 pnpm 的 content-addressable store（本机在 `D:\.pnpm-store`）。
- 浏览器：Chrome 或 Playwright Chromium 二选一，本机两者都有。CLI 先试 Chromium，失败会回退到 Chrome。

### 2.2 Python 环境

在 `DSHPlot/` 下：

```powershell
uv sync
uv run python -c "import PIL; print(PIL.__version__)"
```

`.venv` 不能跨机拷，必须本机重建；Zotero 导出脚本需要 Pillow。

### 2.3 Zotero 准备

- Zotero 保持运行，设置里允许本地 API（默认 `127.0.0.1:23119`）；
- 论文 PDF 附件在本地 Zotero 数据目录（`<dataDir>\storage\<附件Key>\<文件名>.pdf`）；
- 导出脚本会从 Zotero profile 的 `prefs.js` 自动找数据目录，找不到就设 `ZOTERO_DATA_DIR`；
- 导出脚本自动找 node：优先 `NODE`（兼容旧变量 `DSH_NODE`），其次 PATH 上的 node，DSH 机器可退回自带运行时。`WPD_ROOT` 默认是脚本上一级的 `WebPlotDigitizer`，可显式覆盖。

## 3. DSH 插件安装与配置

先看 DSH 版本：插件 `engines.dsh` 是 `^0.4.0-rc.1`（0.4.x）。版本不在范围内先检查兼容性，不要硬装。

默认不需要改 `dshplot\cordis.patch.yml`：插件会从自身位置找到仓库根下的 `WebPlotDigitizer/` 和 `projects/`。只有把 WPD 或工程目录放到别处时，才需要覆盖配置（把尖括号内容换成实际绝对路径）：

```yaml
- insert:
    - id: dshplot
      name: dshplot
      config:
        wpDir: '<WebPlotDigitizer 的绝对路径>'
        projectsDir: '<projects 的绝对路径>'
        port: 18080
        allowProjectWrites: true
```

换端口时只需改配置里的 `port`（或在本机 profile 里覆盖）：按钮通过 DSH 上的 `/dshplot/config` 读取插件实际配置的启动页地址，端口自动跟随，不用改 `dshplot\client.js`。

安装方式二选一：

- DSH 的「插件 / Plugins」页 → 添加本地插件 → 选 `...\DSHPlot\dshplot`（不是 `WebPlotDigitizer`）；
- 或让 agent 用 `plugin_manager` 的 `install_bundle` 安装该目录。

不要手工改 profile 的 `package.json` / `cordis.patch.yml`。返回 `application: applied` 后刷新 DSH；按钮没出现再重启一次。

## 4. DSH 侧验收

1. 打开 `http://127.0.0.1:18080/index.zh_CN.html` 应看到 WPD 中文界面；
2. `http://127.0.0.1:18080/api/config` 返回 `{"projectWrites":true}`；
3. 对话输入框下方有 **DSHPlot** 按钮；点开后「文件 → 从服务器加载项目」能看到 `projects\` 里的工程；
4. 在 WPD 里「保存到服务器」能写回 `projects\`（试的时候起新名字）。

打不开或按钮没反应时：看 DSH 日志里 `[dshplot]` 开头的警告；检查端口、`wpDir`/`projectsDir`、`node_modules` 里的 bootstrap-icons/pdfjs-dist/tarballjs。改过插件文件后在插件页重新启用或重启 DSH。

**取数时注意**：`digitize/cli.js run --project` 默认写到 `WebPlotDigitizer/projects/`。要让 DSHPlot LTS 的 18080 服务能看到，加 `--projects-dir <DSHPlot 路径>\projects`，或者看工程时起 WPD 自己的服务并指向同一目录。

## 5. 给只用 Codex 的同事

不需要安装 DSH，也不需要 `dshplot/`。真正通用的是 WPD 自带的 agent 技能：

- 技能在 `WebPlotDigitizer/.agents/skills/digitize/`（`SKILL.md` 是流程，`reference.md` 是 spec 格式）；
- Codex 会读仓库里的 `.agents/skills/` 和 `AGENTS.md`（见 [OpenAI 的说明](https://developers.openai.com/zh-Hans/blog/skills-agents-sdk)）。**在 `WebPlotDigitizer/` 目录启动 Codex**，它就能发现这个技能，直接说“用 digitize 技能把某个 PDF/PNG 的图取数”。如果从 `DSHPlot/` 根目录启动，根目录的 `AGENTS.md` 会先指到 `WebPlotDigitizer/.agents/skills/digitize/SKILL.md`，按它读技能即可；
- 其他支持 `.agents/skills/` 的 agent 同样可用；只认 `AGENTS.md` 的 agent，让它读 `SKILL.md` 即可；
- 没有 DSHPlot LTS 插件就没有自动起的 WPD 服务，评审时自己起：

```powershell
cd <DSHPlot 路径>\WebPlotDigitizer
& $node server.js --port 8080 --projects-dir <DSHPlot 路径>\projects --allow-project-writes
```

然后打开 `http://127.0.0.1:8080/?project=<name>.tar.gz`。取数时同样给 CLI 加 `--projects-dir <DSHPlot 路径>\projects`。端口和 DSHPlot 的 18080 错开即可；
- Zotero 批注导出仍用 `tools\zotero-export.py`，按 2.3 设置 `NODE`/`ZOTERO_DATA_DIR`（旧的 `DSH_NODE` 仍兼容）；
- **Codex 云端版访问不到本机 Zotero、PDF 和 Chrome**；要么用本地 Codex CLI/IDE，要么把文件和环境先放到它能访问的地方。

## 6. 环境验收（每次迁移后都跑）

1. Python：`uv run python -c "import PIL; print(PIL.__version__)"`；
2. Playwright：`Test-Path WebPlotDigitizer\node_modules\@playwright\test\package.json` 为 True；
3. 渲染：用 `node scripts/digitize/cli.js prepare <pdf> --out <dir> --pages N --scale 2` 渲一页，**打开 PNG 确认有图**，不能只看命令成功；
4. Zotero：`curl http://127.0.0.1:23119/api/users/0/collections?format=json` 能列出 `00_Inbox`；用 `tools\zotero-export.py` 导一条批注，确认 PNG 不是空白；
5. DSH：按第 4 节验证服务、按钮和工程读写。

## 7. 本机对 WPD 的改动（升级/重建 WPD 时要保留）

- **复制数据集**：`javascript/controllers/datasetManagement.js`（`duplicateDataset`）、`templates/_tree.html`，中文翻译在 `locale/zh_CN/LC_MESSAGES/messages.po`；已重建到 `wpd.min.js` 和 HTML。
- **JPX 图缺失修复（2026-12-16 实测）**：`scripts/digitize/page.js` 的 `renderPdf` 调用 `pdf.js` 时补了

```js
wasmUrl: '/node_modules/pdfjs-dist/wasm/'
```

否则含 JPEG2000 图片的 PDF（如 `朱军涛 等 - 2016.pdf` 第 5 页）会渲染成空白图区，只剩图题；Zotero 里看却正常。补上后页内图正常。升级 WPD 时要重新检查这一点。这个修的是 digitize 工具，不影响 DSHPlot LTS 按钮本身的 WPD 页面。
- **界面精简（2026-12-16）**：`templates/_base.html` 左上角的 `automeris.io` 链接换成小号 `Acknowledge` 链接，点开 About/致谢弹窗；`templates/_tree.html` 去掉侧栏 “Support WPD” 区块；`templates/_popups.html` 的 About 弹窗保留 automeris.io 链接，赞助按钮也移进该弹窗（外部 Ko-fi 图片在本地验收时加载失败，改成自带的文字按钮）。HTML 用 `uv run --project <DSHPlot> python renderHTML.py` 重新渲染（在 `WebPlotDigitizer/` 目录下执行），不需要重建 JS。
- **主题（2026-12-16）**：顶部栏蓝色 steelblue，淡灰页面/面板底（`#f7f9fb`）+ 基础字号 16px；左侧栏分隔线 3px steelblue；左侧快捷按钮放大、右侧工具按钮保持紧凑并整行内缩 14px；右侧设置面板加宽到 310px（容器 320px），缩放预览居中；主区与右侧栏之间原来的 5px 缝隙去掉（`javascript/widgets/layoutManager.js` + `#allContainer` 去掉左边距；改 JS 后需重建 WPD）；菜单、按钮、输入框、选中态和树列表都按新字号/配色调整；**主图显示区和右侧缩放预览保持白底**；浏览器标题和启动侧栏显示名称为 `DSHPlot v0.2.0`。改动在 `styles/constants.css`、`styles/styles.css`、`styles/widgets.css`、`javascript/widgets/layoutManager.js`、`templates/_base.html` 和 `templates/_sidebars.html`。

本机对 WPD 的完整改动清单也写在 `WebPlotDigitizer/LOCAL_CHANGES.md`，放到 GitHub 时保留它和 `LICENSE`。

## 8. 已知坑

- `pnpm install` 误报 “Already up to date” 但 `@playwright/test` 仍是空目录 → 用 `install --force`；
- 这份 WPD 的 `node scripts/digitize/cli.js --help` 和 `node server.js --help` 会因帮助信息正则匹配失败而报错；命令本身可用，读各自文件开头的注释或 `reference.md`；
- PowerShell 里中文路径在输出中可能显示乱码，但文件本身正常；
- `zotero-export.py` 会按 annotation key + 矩形位置 + scale 判断是否跳过：Zotero 里改了选框后重跑会自动重导并移除旧图；如果之前导出过空白图（如修 JPX 之前导出的），删掉对应 PNG 和 manifest 条目，或换 `--out` 目录重新导出；
- 本机 Playwright 的 Chromium 缓存版本与 `@playwright/test` 不匹配，digitize CLI 实际回退到 Chrome；只要装了 Chrome 就能跑。想用自带 Chromium 可在 `WebPlotDigitizer/` 里安装匹配版本（`pnpm exec playwright install chromium`，需要相应的 pnpm 环境）；
- 不要删 `WebPlotDigitizer\server.js`、`index*.html`、`wpd.min.js` 或整个 `node_modules`。

## 9. 可选：重建 WPD

只有改了 WPD 源码或要重新生成页面时才需要。需要 Git Bash、Node 和 uv；在 `DSHPlot/` 先 `uv sync`，再：

```bash
bash tools/build-wpd.sh
```

脚本优先用 `PATH` 上的 node，DSH 机器可退回自带运行时；也可用 `NODE_BIN`（兼容 `DSH_NODE_BIN`）指定 node 的 bin 目录。重建前确保 WPD 已装完整依赖（`pnpm install`）。

## 10. 可选：Zotero 批注图片导出

`tools\zotero-export.py` 把 Zotero 里带标签的图片批注导出为 PNG（默认 4× 渲染，用标签/注释命名）。它只是取数前的准备，不是启动插件的必需项。要求见 2.3；运行示例：

```powershell
$env:NODE = "<本机 node.exe>"
uv run --project <DSHPlot 路径> python tools\zotero-export.py --item-key WGAS3NQP --out <输出目录> --scale 4
```

`NODE` 在 node 已在 PATH 上或 DSH 机器可自动找到时可省；旧的 `DSH_NODE` 仍兼容。加 `--only-tagged` 可跳过没有标签的批注。`--offline` 只有在 `.venv` 已同步好时才用。

## 11. 本地用户手册

用户手册源文件是 `WebPlotDigitizer/docs/manual.md`，生成页面是 `WebPlotDigitizer/docs/index.html`，样式在 `docs/style.css`。改了 MD 后在 `DSHPlot/` 下运行：

```powershell
uv run python tools/build-manual.py
```

WPD 的帮助菜单和开始页“用户手册”按钮都指向本地 `/docs/`，不再依赖 automeris.io。生成脚本用到 Python `markdown`，已写入 `pyproject.toml`/`uv.lock`。

## 其他

- 插件使用说明和 WPD 本地改动见 `dshplot\README.md`。
- WPD 为 GNU AGPL v3，保留其 LICENSE 与源码。
