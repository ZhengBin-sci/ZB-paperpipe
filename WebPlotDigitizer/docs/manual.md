# UninoPlot v1.0.0 用户手册

UninoPlot 是 DeepSeek Harness（DSH）中的本地图表取数入口，底层使用 **WebPlotDigitizer（WPD）5.4**。它把 WPD 运行在本机，图表、PDF 和提取结果都留在本机浏览器与项目目录中。

> 本手册对应当前这台机器上的 UninoPlot 安装。不同机器上的路径以 `dshplot/cordis.patch.yml` 和实际配置为准。

## 1. 打开 UninoPlot

1. 在 DSH 对话输入区下方点击 **UninoPlot** 按钮。
2. 浏览器会在新标签页打开启动页 `http://127.0.0.1:<端口>/dshplot-start/`（端口以插件配置为准，默认 18080，本机为 18081），点击页面上的「Access WPD →」进入 WebPlotDigitizer 中文界面。
3. 页面左上角的 **Acknowledge** 可以查看 WebPlotDigitizer 的署名、许可证和赞助入口。

UninoPlot 服务只监听本机回环地址，局域网和互联网上的其他电脑不能访问它。

## 2. 快速上手

### 2.1 载入图像或 PDF

- 点击顶部的“加载图像/PDF”按钮，或选择“文件 → 加载图像”。
- 在弹出的窗口里选择图片或 PDF，然后点击“加载”。
- 也可以把图片拖放到页面上，或粘贴剪贴板里的图像。
- 如果载入的是多页 PDF，用页面底部的导航切换页码。

### 2.2 标定坐标轴

1. 点击顶部的“添加坐标轴标定”。
2. 按界面提示在图上选择 X 轴和 Y 轴上的点，并填写对应的数值。
3. 选择坐标轴类型（常用的柱状图、XY 图等）；对数轴记得开启对数选项。
4. 确认后把标定添加到工程。
5. 建议用其他已知刻度检查一下读出的数值；如果偏差明显，重新检查点是否落在轴的刻度上。

<a id="input-format-for-calibration-values"></a>
#### 标定值输入格式

- 普通数字：`12.5`、`-0.03`
- 科学计数法：`1e-3`
- 日期：`2024/01/15`（按界面提示填写）
- 更多格式细节可以参考 WebPlotDigitizer 官方文档。

### 2.3 采集数据

- 左侧的“数据集”面板可以添加多个数据集。先完成坐标轴标定，再添加数据集。
- **自动提取**：在数据集里选择要提取的颜色，设置算法和掩膜，排除图例、文字和其他数据集，然后运行自动提取。常用算法是 Averaging Window。
- **手动取点**：直接在图上点击目标点；之后可以在数据表里增加、删除或移动点。
- **复制数据集**：在左侧“数据集”面板的“重命名数据集”下方有“复制数据集”按钮。它会复制当前数据集的全部点、颜色、坐标轴、点元数据、点编组和自动提取设置，副本名形如“原名 copy”。需要做误差棒或从均值派生其他点时，可以复制后手动调整副本中的点。
- 自动提取的结果要回到图上核对：确认没有把图例、文字或其他颜色误当成数据，也没有漏掉目标点。

### 2.4 查看和导出数据

- 在“数据集”面板点击“查看数据”，可以查看并编辑当前数据集。
- 点击“导出所有数据”，可以把数据集导出为 CSV、MATLAB（.mat）、Excel（.xlsx）或 Python（.py）。
- 导出文件由浏览器下载到本机。
- 工程 JSON 或 `.tar.gz` 文件通过“文件 → 保存项目”导出；它们包含标定、数据和图像，便于以后继续编辑。

### 2.5 保存和加载工程

- “文件 → 保存项目”会打开项目保存窗口，可以下载 JSON 或 `.tar.gz` 工程文件。
- 如果 UninoPlot 服务允许写入，窗口里还会有“保存到服务器”按钮，工程会写入 UninoPlot 的 `projects` 目录。
- “文件 → 从服务器加载项目”会列出 `projects` 目录里的工程，选择后即可继续编辑。
- 工程里保存了原图、坐标轴标定、数据集和自动提取设置。重要工程建议另存新名字，不要覆盖原始文件。

## 3. UninoPlot 本地功能

- **界面配色**：启动页下方或 WPD 顶部工具条的调色板图标里可以切换 **默认配色（海蓝）、Claude、羊皮纸、森林、暮色、蔷薇** 6 套配色；选择保存在当前浏览器，下次打开继续使用。
- **Acknowledge**：顶部左侧的小链接，里面保留 WebPlotDigitizer 的作者、许可证、automeris.io 链接和赞助入口。
- **复制数据集**：用于快速派生误差棒或派生数据集。
- **本地用户手册**：也就是本页；“帮助 → 用户手册”和开始页面的“用户手册”按钮都会打开它，不依赖外部网络。
- **启动图片设置**：在“帮助 → 启动图片设置”里可以选内置启动图、上传本地图片或恢复默认启动图；设置保存在当前浏览器，下次打开空白工作区时生效。
- **保存目录**：默认是仓库的 `projects` 目录；具体路径以 `dshplot/cordis.patch.yml` 的 `projectsDir` 为准。

## 4. 常见问题

- **页面打不开**：确认 DSH 中的 UninoPlot 插件已经启用，并且插件配置的端口（`cordis.patch.yml` 的 `port`，默认 18080，本机为 18081）没有被其他程序占用。
- **点“保存到服务器”没有按钮**：说明 WPD 当前以只读方式运行，或服务启动时没有允许写入。检查 UninoPlot 插件配置里的 `allowProjectWrites` 和 `projectsDir`。
- **“从服务器加载项目”是空的**：确认工程文件放在 UninoPlot 配置的 `projects` 目录里，文件名以 `.tar.gz` 结尾。
- **自动提取选中了文字/图例**：用掩膜或排除区域把它们去掉，并适当调整颜色阈值后再试。
- **导出文件在哪里**：普通数据导出和工程下载都会进入浏览器的下载目录；写到服务器的工程在 UninoPlot 的 `projects` 目录里。
- **想换端口**：只需改 `dshplot/cordis.patch.yml` 里的 `port`（或在本机 profile 里覆盖）；按钮会自动跳转到实际配置的端口，不用改 `dshplot/client.js`。

## 5. 致谢与许可

UninoPlot 的取数能力来自 **[WebPlotDigitizer](https://automeris.io)**。特别感谢原作者 **Ankit Rohatgi**、**Automeris LLC** 以及所有为 WebPlotDigitizer 贡献代码、测试、文档和反馈的人。WebPlotDigitizer 采用 **GNU Affero General Public License v3.0**，原始源码与许可证保存在 `WebPlotDigitizer/` 目录中；本机对 WPD 的修改记录在 `WebPlotDigitizer/LOCAL_CHANGES.md`。

UninoPlot 是一个独立的本地包装和界面定制，与 WebPlotDigitizer 项目没有隶属或官方背书关系。本手册由 UninoPlot 维护，部分操作沿用 WebPlotDigitizer 的界面和文档；更深入的功能说明请参考 [WebPlotDigitizer 官方文档](https://automeris.io/docs/) 和 [WPD 源码仓库](https://github.com/automeris-io/WebPlotDigitizer)。

再次感谢 WPD 团队让科研图表取数变得更容易。
