# UninoPlot Windows x64 预览版

完整解压 UninoPlot-win-x64.zip，双击 UninoPlot.exe。保留同目录下的运行库和 resources。无需 DSH、Node 或 Python。起始页点击 Access WPD。

默认工程库为系统文档目录下的 UninoPlot/projects。在“工程 → 选择工程目录”中选择原 DSHPlot LTS 的 projects 文件夹，保存工作并重启即可共用原工程。不自动迁移数据，避免同时在两个界面覆盖同一工程。桌面版独占本机 127.0.0.1:18082，端口被占用时请先检查冲突。

桌面版包含交互取数和本地工程服务。Zotero 批注导出、AI 配方及批处理仍使用仓库原有工具。

## 构建

使用已按仓库说明准备好 WebPlotDigitizer 前端构建产物和依赖的 Windows x64 工作区。在仓库根目录使用 PowerShell 7 运行 ./windows/build.ps1。脚本下载并核验固定版本 Electron，复制运行所需资源，执行隐藏窗口测试，再生成 ZIP 和校验文件。再次构建前移走 windows-dist 下的旧输出目录与 ZIP。

优先用 Get-FileHash .\UninoPlot-win-x64.zip 对照可信来源的 SHA256。EXE 是 Electron 启动程序，单独校验它不覆盖 resources。SHA1 仅用于旧工具兼容。没有为此版本添加发布者签名。对外发布时请随版本提供匹配的 AGPL 源码、构建说明和许可。

完整的构建、验证、两个 ZIP 与 SHA 校验说明见 [BUILD.md](BUILD.md)。
