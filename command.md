# DSHPlot 取数流程

## 简化流程（默认，先做这个）

每张图两条命令；AI 只改 `recipe.json`，不写完整 spec。

```powershell
cd D:\PaperSpace\DSHPlot

# 1. 导出或复用图片 + 生成候选线/颜色 + recipe 模板
uv run python tools\dshplot-flow.py prep `
  --item-key VADBP69S --tag 图5 `
  --out digitized\flow\simple_clear
# 也可以直接给已有图片： --image zotero-figures\...\图5.png
```

第二步由 AI 只改 `digitized\flow\simple_clear\recipe.json`：

- `chart` 填 `bar` 或 `xy`；
- 柱状图：`axis_ticks`（值轴刻度，自下而上）、`categories`（类别标签，从左到右）、`series`（每项 `{name, color}`）；
- XY 图：`x_ticks`（左→右）、`y_ticks`（下→上）、`series`（每项 `{name, color, algorithm, params?}`）；
- `hints` 里的颜色和刻度像素由脚本读取，不用改；`name` 可改。

```powershell
# 3. 自动生成 spec、取数、CSV、WPD 工程并校验
uv run python tools\dshplot-flow.py finish digitized\flow\simple_clear
```

`finish` 会自动完成：坐标轴校准（用候选线）、数据框、柱心/误差线排除带、`spec.json`、WPD 取数、`projects\<name>.tar.gz`、CSV 和 `validate-digitization.py`。PASS 即结束；FAIL 时看 `overlay-image.png`，改 recipe 后加 `--overwrite` 重跑。

- 自动流程先覆盖彩色/灰色填充柱状图和常规 XY；白色空心柱、多面板、图例压在数据上等复杂图走下面旧流程。
- 可选覆盖字段：`box`、`y_ticks_px` / `x_ticks_px`、`y_log` / `x_log`、`distance`、`exclude`；XY 系列还支持 `params`、`xvals`、`points`、`include`。
- `prep` 遇到已有 `recipe.json` 不会覆盖；要重新生成加 `--force`。

## 旧流程（复杂图/回退）

以下是完整的 Zotero 导出 → 图包 → AI 写 spec → 校验流程，复杂图或简化流程报错时使用。

### Zotero 批注图导出命令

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

### 第二步：生成图包（半 AI 试点）

图包生成本身是脚本，不调用 AI。它为每张图准备：

- `image.png`：待取数的图片
- `packet.json`：来源文献、批注、图片尺寸等元数据
- `candidates-lines.txt` / `candidates-colors.json`：WPD 自动检测的候选线条、刻度线和颜色

```powershell
uv run python tools\figure-packets.py `
  --out digitized\pilot-20261216 `
  --case 'simple_clear=zotero-figures\00_Inbox\VADBP69S\图5.png' `
  --case 'simple_blurry=zotero-figures\00_Inbox\FJCNPNY6\图2.png'
```

- `--case` 可重复，格式为 `名字=图片路径`，名字只用来创建图包子目录；
- 之后由 AI 读取图包并写 `spec.json`，再由 WPD 取数和校验；
- 图包、spec、结果和 overlay 都在 `digitized/` 下，默认不提交。

### 第三步：自动校验

```powershell
uv run python tools\validate-digitization.py `
  digitized\pilot-20261216\simple_clear\spec.json `
  digitized\pilot-20261216\simple_blurry\spec.json
```

它检查：

- 坐标轴校准误差是否超过 `--max-axis-error`（默认 0.3%）；
- 数据集点数是否和 `points` / `labels` / `xvals` 期望数量一致；
- 空数据集、缺失值、重复标签；
- 图片、`results.json` 和 overlay 是否存在。

每个图目录会写入 `checks.json`。结果为 `PASS` / `WARN` / `FAIL`；`FAIL` 时退出码为 1，并在报告里标记 `needsAiReview`。也可以传目录，递归查找其中的 `spec.json`。
