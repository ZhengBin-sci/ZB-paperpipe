# UninoPlot 取数流程

## 简化流程（默认，先做这个）

每张图两条命令；AI 只改 `recipe.json`，不写完整 spec。默认把工作目录放在图片所在的导出文件夹里的 `digitized\` 下，不再放到仓库根目录。

```powershell
cd D:\PaperSpace\DSHPlot

# 1a. 直接用已经导出的图片文件夹；不带 --tag 时处理里面全部图片
uv run python tools\dshplot-flow.py prep `
  --image zotero-figures\00_Inbox\HLX2IAF7

# 只处理文件夹里的某一张
uv run python tools\dshplot-flow.py prep `
  --image zotero-figures\00_Inbox\HLX2IAF7 --tag 图4

# 也可以直接给单张图片：
# --image zotero-figures\00_Inbox\HLX2IAF7\图4.png

# 1b. 或按父条目 key 导出/复用 Zotero 批注图 + 生成候选线/颜色 + recipe 模板
uv run python tools\dshplot-flow.py prep `
  --item-key VADBP69S --tag 图5
```

上面的文件夹输入会在 `zotero-figures\00_Inbox\HLX2IAF7\digitized\图3` 和 `...\图4` 下各生成一套工作目录；`--item-key` 输入则生成在该条目的导出目录里，例如 `zotero-figures\VADBP69S\digitized\图5`。`--out` 仍可手动指定：只选一张图时它是工作目录本身，选了多张时它作为根目录。不写 `--name` 时，工程/CSV 名称会按作者、年份和图名生成，例如 `Nam2020_fig4`。

第二步由 AI 只改对应工作目录的 `recipe.json`，例如 `zotero-figures\00_Inbox\HLX2IAF7\digitized\图4\recipe.json`：

- `chart` 填 `bar` 或 `xy`；
- 柱状图：`axis_ticks`（值轴刻度，自下而上）、`categories`（类别标签，从左到右）、`series`（每项 `{name, color}`）；
- XY 图：`x_ticks`（左→右）、`y_ticks`（下→上）、`series`（每项 `{name, color, algorithm, params?}`）；
- `hints` 里的颜色和刻度像素由脚本读取，不用改；`name` 可改。

```powershell
# 3. 自动生成 spec、取数、CSV、WPD 工程并校验
uv run python tools\dshplot-flow.py finish "zotero-figures\00_Inbox\HLX2IAF7\digitized\图4"
```

`finish` 会自动完成：坐标轴校准（用候选线）、数据框、柱心/误差线排除带、`spec.json`、WPD 取数、`projects\<导出文件夹>\<文献>\<图名>.tar.gz`、CSV 和 `validate-digitization.py`。PASS 即结束；WARN 时看提示和 `overlay-image.png`，确认是否只是 auto 模式下某侧本来就没画；FAIL 时看 `overlay-image.png`，改 recipe 后加 `--overwrite` 重跑。

- 自动流程先覆盖彩色/灰色填充柱状图和常规 XY；白色空心柱、多面板、图例压在数据上等复杂图走下面完整流程。
- 可选覆盖字段：`box`、`y_ticks_px` / `x_ticks_px`、`y_log` / `x_log`、`distance`、`exclude`、`error_bars`；XY 系列还支持 `params`、`xvals`、`points`、`include`。
- `prep` 遇到已有 `recipe.json` 不会覆盖；要重新生成加 `--force`。
- `--tag` 只选一张图；不写 `--tag` 的 `--image` 文件夹会准备全部图，`--name` 只能用于单张图。

### 误差棒（两条流程通用）

需要读误差棒时，在 `recipe.json` 的顶层或某个系列里加 `error_bars`；完整流程写在 `spec.json` 某个数据集的 `errorBars`，两边配置含义相同：

```json
"error_bars": {
  "y": {"color": "#000000", "distance": 210, "directions": "auto"}
}
```

- `y` 是竖直误差棒；XY 图还可以加 `x` 读水平误差棒。`bar` 柱状图只有 `y`。快捷写法：`true`/`"y"` 只读 y，`"both"` 或 `["x","y"]` 读两个轴；某个系列写 `"error_bars": false` 可关闭从顶层继承的配置。系列里的同轴配置会覆盖顶层配置。
- `directions` 默认 `auto`，读出图上实际可见的上/下须；`both` 要求两端都有；`upper`/`lower` 只读单侧（`plus`/`minus` 同义）。这里 upper 是数据数值较大的端点，lower 是较小的端点，不随屏幕上下翻转。
- 读出后不再计算误差幅值，而是把识别到的端点做成普通 WPD 数据集：纵向误差棒生成 `<系列>_upper`、`<系列>_lower`，横向生成 `<系列>_x_upper`、`<系列>_x_lower`。这些数据集就是 WPD 工程树里的原生数据集，里面是位于误差棒端点的普通点（柱状图保留原类别标签），在 WPD 里点选即可对照原图检查、查看数据表、编辑或删除，也会照常进入结果表、CSV/XLSX 和 overlay。端点数值就是该点在坐标轴上的读数，不减均值、不做额外换算。
- `results.json` 中每个误差棒数据集带有 `generated`（来源系列、轴、upper/lower）和 `sourceRows`（对应的主数据集行号）；缺失的端点不造点。我们导出的 CSV/XLSX 会按主数据集行号对齐，缺失端点的位置留空；WPD 界面里单独导出某个 `<系列>_lower` 时只包含实际识别到的点。
- `validate-digitization.py` 会检查生成的 upper/lower 数据集和方向要求：`both`/`upper`/`lower` 缺任何要求的端点判 FAIL；`auto` 只有全部须都缺失才 FAIL，某侧局部缺失给 WARN 并附行号；加 `optional: true` 可把缺失降为警告。`checks.json` 的每个数据集有 `errorBars` 明细（生成的数据集名、缺失行、状态）。
- 常用调参：`color`（默认 `#000000`）、`distance`（颜色容差，默认 `210`）、`window`（垂线搜索半宽 px，默认 `5`）、`bridge`（跳过点周围被 marker 遮住的像素，柱默认 `2`、XY 默认 `12`）、`gap`（线内允许断点，默认 `1`）、`minRun`（有效须最短 px，默认 `2`）、`maxLength`（最远搜索 px，默认 `300`）、`capMinWidth` / `capWindow` / `capSearch`（端帽判定）、`minInner`（柱内方向有效须最短 px，默认 `5`）。配方选项同时接受 camelCase 和 snake_case（如 `min_run`）。
- 限制：只识别从已提取点出发的水平/垂直直线误差棒（端帽可有可无）；斜线、弯曲、显著性星号与端帽粘连、误差线与柱子同色而被遮住时可能读不到或读偏。填充柱把下半段误差棒完全遮住时，那半段无法恢复，auto 下不会生成该侧的点并给 WARN；请以 WPD 工程里生成的 upper/lower 点为准逐点核对。图上的误差棒是 SD、SE 还是 CI 工具不判断，读到的只是图上画出的端点。

默认输出保持精简：每张图只有取数所需的一套文件（`image.png`、候选线/颜色、`packet.json`、`recipe.json`、`spec.json`、`results.json`、overlay、`checks.json`、一份含误差棒数据集的 CSV、WPD 工程），不生成逐图 `README.md`/`SUMMARY.md`，不保留临时浏览器目录、裁剪图或一次性分析脚本；批量时最多写一份总表。

### 项目保存位置与命名

工程按来源目录保存到 `projects` 下，不再平铺在根目录。默认路径镜像图片在 `zotero-figures` 里的层级，并去掉中间的 `digitized`：

```text
zotero-figures\00_Inbox\VADBP69S\digitized\图5\        -> projects\00_Inbox\VADBP69S\图5.tar.gz
zotero-figures\00_Inbox\FJCNPNY6\digitized\图2\        -> projects\00_Inbox\FJCNPNY6\图2.tar.gz
```

图片直接位于导出目录、没有 `digitized` 时同样保留 `集合\文献` 两层；工作目录放在 `zotero-figures` 之外时回退到 `packet.json` 里的图片来源，再不行才用 spec 的 `name` 平铺保存。可用 `--project-relpath`（别名 `--project-path`）显式指定，例如：

```powershell
uv run python tools\dshplot-flow.py finish "zotero-figures\00_Inbox\VADBP69S\digitized\图5" `
  --project-relpath "\00_Inbox\VADBP69S\图5.tar.gz" --overwrite
```

`--project-relpath` 相对 `--projects-dir`，反斜杠或斜杠均可，末尾不写 `.tar.gz` 会自动补上；不允许 `..` 或绝对路径。覆盖保护按最终嵌套路径判断。WPD 的「从服务器加载项目」把 `projects` 下的目录显示成可折叠的文件夹树（默认折叠，文件夹名后显示工程数，点开后按层显示子文件夹和图名）；「保存到服务器」的项目名输入框也支持 `00_Inbox\VADBP69S\图5` 这样的文件夹路径（加载已有工程后会自动保留其相对路径），服务器会创建所需子目录。现有平铺工程仍会显示在根层并照常打开、保存。界面顶部工具栏下方有一条项目栏，始终显示当前项目名和 `projects/...` 相对路径；加载或保存服务器工程、加载本地磁盘工程或保存到新位置后都会立即更新，保存失败时会保留保存对话框并显示具体错误。

## 完整流程（复杂图与精细控制）

完整流程用完整的 `spec.json` 描述每个面板、轴、数据集和取点方式，能处理多面板、不同面板不同刻度、区间端点、显式点等简化流程覆盖不了的情况。代价是 AI 要写和反复修改的 spec 更大，调用更贵，所以能走简化流程时先走简化流程。

两条流程共用 Zotero 导出、候选线/颜色检测、WPD 取数引擎和自动校验；工作目录现在也统一放在导出文件夹的 `digitized\<图名>` 里。

### 第一步：Zotero 批注图导出

在 `DSHPlot` 目录下执行。全部是本地命令，不需要 AI。

```powershell
cd D:\PaperSpace\DSHPlot
```

## 查看分类名称和 key

```powershell
uv run python tools\zotero-export.py --list-collections
```

输出形如：

```text
00_Inbox          ->  9UWX2SWG
01_间作meta       ->  V5CI9LUR
```

## 按分类批量导出

```powershell
uv run python tools\zotero-export.py `
  --collection-key 00_Inbox `
  --out zotero-figures\00_Inbox `
  --scale 4
```

也可以用 key：

```powershell
uv run python tools\zotero-export.py `
  --collection-key 9UWX2SWG `
  --out zotero-figures\00_Inbox `
  --scale 4
```

说明：

- `--collection-key` 接受 collection key，或者精确且唯一的集合名；
- 只导出该分类的直属条目，不递归子分类；
- 每个条目输出到 `zotero-figures\00_Inbox\<itemKey>\`；
- 输出根目录有 `collection.json` 汇总。

## 只导一篇文献

```powershell
uv run python tools\zotero-export.py `
  --item-key 62ATYJ7R `
  --out zotero-figures\62ATYJ7R `
  --scale 4
```

`--item-key` 要的是**文献的父条目 key**，不是 collection key。

## 验收后：批量把 Key 目录改成文献标题

按分类导出的目录默认是条目 key。检查完图片后再单独运行改名，不会重新导出：

```powershell
# 先看会怎么改
uv run python tools\zotero-export.py --rename-key-folders --out zotero-figures\00_Inbox --dry-run

# 确认后改名
uv run python tools\zotero-export.py --rename-key-folders --out zotero-figures\00_Inbox
```

新目录名取每篇 `manifest.json` 里的文献标题；要改用 PDF 附件文件名（去掉 `.pdf`），加 `--rename-source attachment`。只改 key 命名的文献子目录，图号文件名保持不变；映射记在 `rename-map.json`（含题名、作者、年份），`collection.json` 中的 `out_dir` 也会同步。以后再对同一分类导出，会复用已经改名的目录继续增量更新。

## 只导带标签的批注

在任意导出命令末尾加：

```powershell
--only-tagged
```

## 修改渲染倍率

默认 `--scale 4`。想更快或文件更小可用 `2` 或 `3`；想更精细可用 `5` 或 `6`。同一 `--out` 下改 scale 会重新渲染并替换旧图。

## 重复运行

同一个 `--out` 和 `--scale` 再运行，已有批注会跳过，不会重复生成。要查看整体状态看：

```text
zotero-figures\00_Inbox\collection.json
```

每个条目自己的图片清单看：

```text
zotero-figures\00_Inbox\<itemKey>\manifest.json
```

## 环境变量（可选）

```powershell
$env:ZOTERO_DATA_DIR = "C:\Users\james\Documents\Zotero"  # 自动找数据目录失败时
$env:NODE = "C:\path\to\node.exe"                        # 找不到 Node 时
```

详细原理和限制见 [tools/zotero-export.md](tools/zotero-export.md)。

### 第二步：准备取数目录和候选线（复用 prep）

如果上面的简化流程已经对同一张图跑过 `prep`，直接用那个目录，不需要重建。否则：

```powershell
uv run python tools\dshplot-flow.py prep --image zotero-figures\00_Inbox\HLX2IAF7 --tag 图4
```

它会在 `zotero-figures\00_Inbox\HLX2IAF7\digitized\图4\` 里生成 `image.png`、`packet.json`、`candidates-lines.txt` 和 `candidates-colors.json`。`packet.json` 记录来源文献、批注和图片尺寸，`candidates-lines.txt` / `candidates-colors.json` 是 WPD 自动检测的候选线条、刻度线和颜色。完整流程不自动用 `recipe.json` 生成 spec，也不要直接相信它的 `hints`（多面板时可能混入其他面板的刻度）。

接下来由 AI 读图，按 [WebPlotDigitizer 的 digitize 流程](WebPlotDigitizer/.agents/skills/digitize/SKILL.md) 和同目录的 `reference.md` 写**同一个目录**下的 `spec.json`。完整 spec 可以为每个面板单独设轴、数据集、取点方式和显式点，也可按上面「误差棒（两条流程通用）」在每个数据集加 `errorBars`（多面板、每个面板独立轴时同样适用）。旧的 `figure-packets.py --case ...` 仍可用，但日常准备直接复用 `prep`，不用再跳到单独的 `digitized\pilot-*` 目录。

### 第三步：取数、生成工程并校验（finish --from-spec）

自己写好 `spec.json` 后，用 `finish --from-spec` 直接取它，不再从 recipe 生成 spec：

```powershell
uv run python tools\dshplot-flow.py finish "zotero-figures\00_Inbox\HLX2IAF7\digitized\图4" --from-spec
```

它会调用 WPD 取数，按上面的命名规则把工程保存到 `projects\<导出文件夹>\<文献>\<图名>.tar.gz`（也可用 `--project-relpath` 指定），导出 CSV，写 `overlay-*.png`，并调用 `validate-digitization.py` 写出 `checks.json`。`PASS` 即完成；`FAIL` 或 `WARN` 时看 overlay 和 `checks.json`，改 `spec.json` 后加 `--overwrite` 重跑。这个命令适用于简化流程和完整流程生成的所有 spec，包括多面板、多轴和显式点。

也可以只检查已有的 spec，而不重新取数：

```powershell
uv run python tools\validate-digitization.py `
  "zotero-figures\00_Inbox\HLX2IAF7\digitized\图4\spec.json"
```

它检查：

- 坐标轴校准误差是否超过 `--max-axis-error`（默认 0.3%）；
- 数据集点数是否和 `points` / `labels` / `xvals` 期望数量一致；
- 空数据集、缺失值、重复标签；
- 图片、`results.json` 和 overlay 是否存在。

每个图目录会写入 `checks.json`。结果为 `PASS` / `WARN` / `FAIL`；`FAIL` 时退出码为 1，并在报告里标记 `needsAiReview`。也可以传目录，递归查找其中的 `spec.json`。
