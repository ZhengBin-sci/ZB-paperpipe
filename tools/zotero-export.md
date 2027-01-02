# Zotero 图片批注导出脚本 (`tools/zotero-export.py`)

## 一句话本质

这不是 Zotero 自带的“导出图片”，也不是从 Zotero 数据库里直接提取截图。它的实际流程是：

**读取 Zotero 本地 API 里的图片批注坐标 → 找到对应的 PDF → 用 WebPlotDigitizer 的 digitize 工具重新渲染 PDF 页面 → 用 Pillow 按批注矩形裁切 → 保存成 PNG。**

批注本身只提供“在第几页、哪个矩形、标签/评论是什么”；图像内容来自对本地 PDF 的重新渲染。

## 它不做什么

- 不修改 Zotero 条目、批注或 PDF。
- 不调用 Zotero 的批量导出功能。
- 不需要 OCR，也不识别图里的数据点。
- 不会自动清理 PDF 里没有批注的区域；只导 PNG。
- 不会把图片上传到网络。

## 优点：只导图片批注

只处理 PDF 附件中的 **image** 批注，高亮、文本、笔记批注不会进入 PNG。这是有意设计：工具只负责把论文里的图导出，不会把文字高亮或笔记混进图片，也减少无关内容。

## 输入和前提

- Zotero 正在运行，并且本地 API 已开启，默认地址 `http://127.0.0.1:23119`。
- 目标文献的 PDF 附件已经存在本机：
  `Zotero 数据目录/storage/<附件Key>/<文件名>`。
- 该 PDF 上至少有图片类型的批注（`annotationType = image`）。
- 本机有 Node、WPD 依赖和 Chrome/Playwright（渲染 PDF 用）。
- Python 环境里有 Pillow（当前 `DSHPlot LTS` 的 uv 环境已包含）。

运行示例：

```powershell
uv run python tools\zotero-export.py `
  --item-key GPA226EM `
  --out zotero-figures\GPA226EM `
  --scale 4
```

按分类批量导出（可以用 key，也可以用精确且唯一的集合名）：

```powershell
uv run python tools\zotero-export.py `
  --collection-key 00_Inbox `
  --out zotero-figures\00_Inbox `
  --scale 4
```

列出所有集合的名称和 key（不需要 `--out`）：

```powershell
uv run python tools\zotero-export.py --list-collections
```

参数：

| 参数 | 含义 |
| --- | --- |
| `--item-key` / `--collection-key` | 二选一：一篇文献的父条目 key，或一个分类的 key / 精确唯一名称 |
| `--list-collections` | 只列出集合名称和 key，然后退出；不需要 `--out` |
| `--out` | 单条目的输出目录；分类模式下是根目录，每个条目在其下的 `<itemKey>/` 子目录里 |
| `--scale` | PDF 渲染倍率，默认 4（帮助文本里称约 288 dpi） |
| `--only-tagged` | 跳过没有标签的图片批注 |
| `--rename-key-folders` | 验收完成后，把 `--out` 下以条目 key 命名的子目录批量改成可读名称（不改图，不访问 Zotero） |
| `--rename-source {title,attachment}` | 改名时的名称来源，默认 `title`（文献条目标题）；`attachment` 用第一个导出 PDF 的文件名（去掉 `.pdf`） |
| `--dry-run` | 配合 `--rename-key-folders` 使用，只打印将要改的名，不改文件 |

## 环境变量

| 变量 | 作用 |
| --- | --- |
| `NODE` / `DSH_NODE` | 指定 Node 可执行文件；不设时按 PATH、DSH 自带运行时查找 |
| `WPD_ROOT` | WPD 目录；默认是脚本上一级的 `WebPlotDigitizer/` |
| `ZOTERO_DATA_DIR` | Zotero 数据目录；不设时从 Zotero 配置里自动推断 |

## PDF 是怎么选的

脚本不会弹窗让你选文件，也不依赖 Zotero 当前打开的是哪一页 PDF。你给的 `--item-key` 是 Zotero 里的**父条目**（文献条目）的 key；如果用 `--collection-key`，脚本会先列出该分类直属的顶层条目，再对每个条目执行同样的流程。单个父条目的数据层级是：

```text
父条目（文献）
  └─ 子附件（只取 itemType = attachment 且 contentType = application/pdf）
       └─ 子批注（只取 annotationType = image）
```

也就是说：

- 脚本先列出该文献下的所有 PDF 附件，再从每个 PDF 附件下找图片批注；
- PDF 路径由**附件自己的 key 和文件名**拼出来：
  `<Zotero 数据目录>/storage/<附件Key>/<文件名>`；
- 一个父条目下如果有多个 PDF 附件，脚本会处理**全部**这些 PDF；目前没有只选某个附件的参数；
- 如果只想导出某一个 PDF 的批注，可以给那篇 PDF 单独建一个条目，或者给脚本新增一个按附件 key 筛选的参数（目前未实现）；
- 批注和数据都不需要由你在 Zotero 里打开对应页面；但 Zotero 必须运行、本地 API 可用、PDF 文件必须在本地。

## 输出 PNG 的文件名怎么来

这里的“重命名”只是**导出 PNG 的文件名**，不会改 Zotero 里的条目名或 PDF 文件名：

1. 有标签时：所有标签用 `_` 连接，例如 `图2` → `图2.png`；
2. 没有标签但有评论时：用评论作为文件名；
3. 都没有时：使用 `附件Key_p页码_批注Key`；
4. 文件名中的非法字符会被替换为 `_`；
5. 同名文件已存在时，依次追加 `_2`、`_3`……

## 按分类（collection）批量导出

支持。`--collection-key` 可以传分类的 key，也可以传**精确且唯一**的集合名称（例如 `00_Inbox`）。它会读取该分类下的**直属顶层条目**，逐个导出；它不读取你在 Zotero 界面里当前选中的条目，也不会递归子分类。

不记得 collection key 时，先运行：

```powershell
uv run python tools\zotero-export.py --list-collections
```

输出形如：

```text
00_Inbox       ->  9UWX2SWG
01_间作meta    ->  V5CI9LUR
```

如果多个集合同名，按名称查找会报错并列出候选 key；这种情况请改用 key。名称必须是完整、精确的集合名（命令行里有空格时要加引号）。

- 每个条目输出到 `<out>/<itemKey>/`，各自有独立的 `manifest.json`；
- 输出根目录并生成一个 `collection.json`，记录分类名、条目 Key、标题、状态、新文件数和错误信息；
- 条目状态可能是 `exported`、`up-to-date`、`no-image-annotations`、`no-exported-images` 或 `error`；
- 某个条目失败不会中止整批，其他条目继续处理，最后在摘要里汇总；
- `--item-key` 和 `--collection-key` 只能二选一。

`00_Inbox` 的 collection key 是 `9UWX2SWG`。测试时它的直属顶层条目数会随你在 Zotero 中添加文献而变化（当前看到的 4 篇 + 后来新增的条目）；脚本会按本地 API 实际返回的列表导出。

子分类目前不递归；如果需要递归，需要另外加参数。

## 内部流程

```text
Zotero 本地 API
    │
    ├─ 父条目：标题、作者、日期
    ├─ 子附件：只取 application/pdf
    └─ 附件下的 annotation：只取 image 类型
              │
              ▼
    得到 pageIndex、rect、tags、comment
              │
              ▼
    PDF 路径 = 数据目录/storage/附件Key/文件名
              │
              ▼
    node cli.js prepare <pdf> --pages ... --scale 4
    （WPD 的 PDF.js + 无头浏览器渲染）
              │
              ▼
    Pillow 按 rect 裁切，保存 PNG
              │
              ▼
    写 manifest.json
```

### 1. 读取 Zotero 批注

脚本调用 Zotero 本地 API：

- `/api/users/0/items/<item-key>` 取父条目元数据；
- `/api/users/0/items/<item-key>/children` 取 PDF 附件；
- `/api/users/0/items/<attachment-key>/children?itemType=annotation` 取该 PDF 的批注。

批注只保留 `annotationType == image` 的记录，解析：

```json
{
  "pageIndex": 4,
  "rects": [[47.32, 144.892, 547.498, 359.542]]
}
```

其中 `pageIndex` 是从 0 开始的页索引；`rect` 是 Zotero 使用的 PDF 坐标。

### 2. 找到本地 PDF

脚本先找 Zotero 数据目录：优先 `ZOTERO_DATA_DIR`，否则读 Zotero profile 的 `prefs.js`，再退回当前用户目录下的 `Zotero` 文件夹。PDF 路径固定为：

```text
<数据目录>/storage/<附件Key>/<文件名>
```

如果 PDF 不在本机，这个批注会被跳过。

### 3. 渲染整页

每个附件涉及的页面会被合并成一次 `prepare` 调用。它调用的是 WPD 的：

```text
scripts/digitize/cli.js prepare <pdf> --pages <页码> --scale 4
```

渲染由 WPD 的 PDF.js + Playwright/Chrome 完成，结果临时写入系统临时目录。渲染时会用到 WPD 对 JPEG2000 图片的 `wasmUrl` 修复，否则部分图会只剩空白图区。

### 4. 从整页裁切批注矩形

这是脚本的关键步骤。Zotero 的矩形以 PDF 页面的左下角为原点，而渲染出来的 PNG 以左上角为原点，所以 Y 坐标需要翻转：

```text
page_h = 渲染图高度 / scale

top    = (page_h - y1) * scale
bottom = (page_h - y0) * scale
left   = x0 * scale
right  = x1 * scale
```

然后用 Pillow 的 `crop(box)` 裁切。最终得到的就是文献里批注框住的那一块高清图片，而不是从屏幕上截图的低分辨率版本。

### 5. 文件命名

- 有标签：标签用 `_` 连接，例如 `图2.png`；
- 没有标签但有评论：使用评论文字；
- 都没有：使用附件 Key、页码和批注 Key 组成的名字；
- 名字会做文件名清洗；同名时自动加 `_2`、`_3`。

### 6. 增量重导与 manifest

输出目录下有 `manifest.json`，记录每个 PNG 对应的：

- `annotation_key`
- `attachment_key` / PDF 文件名
- `page_index`
- Zotero 的原始 `rect`
- 裁切框 `crop_box_px`
- 图片尺寸
- 标签和评论

再次运行时：

- 如果同一批注的文件存在，并且 `scale`、矩形位置、页码、附件都没有变化，脚本跳过它；
- 如果矩形、页码、附件或 scale 变化，脚本删除旧 PNG 并重新导出；
- 新文件会更新 `manifest.json`。

这意味着在 Zotero 里改批注框后直接重跑脚本即可，不需要手动删除旧图。只改标签/评论时，manifest 中的文本会更新，但已有文件名不会自动重命名。

## 验收后的批量改名

导出和验收是两步。按分类导出时，每个文献的目录仍先按条目 key 命名，方便稳定地增量导出；等你检查完图，需要整理最终目录时，再单独运行改名：

```powershell
# 先预览，不改文件
uv run python tools\zotero-export.py --rename-key-folders --out out --dry-run

# 确认后执行
uv run python tools\zotero-export.py --rename-key-folders --out out
```

它不重新导出，也不读取 Zotero 或启动浏览器；只扫描 `out` 下带 `manifest.json` 的直接子目录，并且只处理目录名等于 `manifest.item.key` 的条目，例如 `9U6M4N4V` 改成 `manifest.item.title`（这篇就是 Fine root growth and vertical distribution…）。目录里的 `图5.png` 等文件名保持不变，仍用来区分同一篇文献的不同图。

默认按文献标题改名；要改成 PDF 附件文件名（去掉 `.pdf`），加 `--rename-source attachment`。标题中 Windows 不允许的字符替换为 `_`，超过 160 个字符会截断；重名时自动加 `_2`、`_3`。改名过程会在 `out\rename-map.json` 留下 `item_key`、`title`、`creators`、`date`、`from`、`to` 的映射，汇总 Excel 可以用题名/作者/年份直接认文章，同时保留 `item_key` 回溯 Zotero；如果 `out\collection.json` 存在，里面的 `out_dir` 也会同步更新。已经改过名的目录再次运行会跳过，所以重复执行是安全的。

后续如果又给同一篇文献补了批注，再按同一分类导出，脚本会通过各目录的 `manifest.json` 找到已经改名的目录并继续增量更新，不会重新生成一个 key 目录。没有改名的条目仍按新的 key 目录导出。

## 代码位置

| 功能 | 位置 |
| --- | --- |
| 入口、参数、主流程 | `tools/zotero-export.py` 的 `main()` |
| 单个条目导出（含渲染、裁切、manifest） | `export_item()` |
| 找 Node | `find_node()` |
| 找 Zotero 数据目录 | `find_zotero_data_dir()` |
| 读取文献和图片批注 | `collect_annotations()` |
| 读取分类的直属顶层条目 | `collect_collection_item_keys()` |
| 按 key 或精确名称解析分类 | `resolve_collection()` |
| 判断批注是否变化 | `same_annotation_crop()` |
| 验收后批量改目录名 | `--rename-key-folders`、`rename_key_folders()` |

## 局限和注意

- 一个图片批注只使用第一个矩形（`rects[0]`）。
- 需要 Zotero 正在运行；不依赖 Zotero 是否打开对应 PDF 阅读器。
- 依赖 PDF 文件在本地；只存了元数据、PDF 没下载的条目无法导出。
- 如果批注后来从 Zotero 删除，之前导出的 PNG 不会自动被清理（manifest 里仍保留旧记录）。
- 分类导出只包含直属顶层条目，不递归子分类；笔记、独立附件和批注类型条目会被跳过。
- 分类导出目录的 `collection.json` 是整批汇总；单个条目自己的详细信息仍看各自目录下的 `manifest.json`。
- 导出的是出版社论文中的图片，属于版权内容；适合本机取数使用，不要把导出的 PNG 当公开素材传播。
- 脚本本身只读 Zotero；渲染和裁切不会修改原 PDF。

## 一句话总结

`zotero-export.py` 是“用 Zotero 批注的坐标，把本地 PDF 重新渲染成高清整页，再精确裁出每张图”的批注图导出器。
