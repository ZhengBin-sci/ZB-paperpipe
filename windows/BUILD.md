# UninoPlot v1.0.0 Windows 构建与发布流程

这份文档记录 **2027-01-02 实际成功出包并发布到 GitHub Release** 的完整流程。构建对象是 UninoPlot v1.0.0（WebPlotDigitizer 5.4 + Electron 45.8.3 便携壳），对应源码提交 `3cd08ecf`（`DSHPlot` 分支，已推送到 `ZB-paperpipe` 的 `origin/DSHPlot`）。

构建和发布产物都不进 Git：`windows-dist/`、`digitized/`、`projects/` 等在 `.gitignore` 中。GitHub Release 是单独存放在 `ZhengBin-sci/ZB-Software` 仓库的发布资产。

---

## 1. 先认清楚：整个流程里有两个 ZIP

| 文件 | 是什么 | 谁产生 | 大小（字节） | 是否上传 Release |
|---|---|---|---:|---|
| `windows-dist/electron-v45.8.3-win32-x64.zip` | Electron 官方 Windows x64 运行时压缩包，是**输入** | 从 Electron 官方 release 下载 | 158,593,296 | 否 |
| `windows-dist/UninoPlot-win-x64.zip` | UninoPlot 便携版成品，是**输出** | `windows/verify.ps1` 把 `UninoPlot-win-x64/` 整个目录压缩得到 | 181,155,681 | 是 |

关系可以写成：

```text
electron-v45.8.3-win32-x64.zip   （ZIP #1，输入：纯运行时）
        │  解压
        ▼
UninoPlot-win-x64/               （运行时 + resources/app 应用层）
        │  [IO.Compression.ZipFile]::CreateFromDirectory
        ▼
UninoPlot-win-x64.zip            （ZIP #2，输出：完整便携版）
```

只有 **ZIP #2** 是给用户下载的成品。GitHub Release 页面自动生成的 “Source code (zip)” 是仓库源码快照，不是 exe 安装包。

### 两个 ZIP 的最终 SHA-256

| 对象 | SHA-256 |
|---|---|
| `electron-v45.8.3-win32-x64.zip` | `ECD177071A451C969516CC945187EA1C9DCD5C95804C852081E8D36A994C7600` |
| `UninoPlot-win-x64.zip` | `5E42D7FB9C849F174CDC7379A096A68E2746548A738940AC4BC458440B0E0C73` |
| 解压后的 `UninoPlot.exe` | `46D2EAFAC2B29FD423D87A4C63F017A90FD1B2E45CCA274FD6D8C85AF6247EC5` |

---

## 2. 环境与变量

### 2.1 本机实测环境

- 系统：Windows 11 26H2（10.0.26300.10251）
- PowerShell：Windows PowerShell 5.1
- Git for Windows（`C:\Program Files\Git\bin\bash.exe`）
- Node：24.22.3（本机从 DSH 自带运行时取，PATH 里默认没有）
- Python：项目自己的 uv 环境（`uv.lock`）
- Chrome：用于无头浏览器截图验证配色

这次具体用到两个容易踩的环境点：

1. **PowerShell 5.1 不会自动加载 ZIP 程序集**  
   直接调用 `[IO.Compression.ZipFile]` 会失败。本机是先执行：
   ```powershell
   Add-Type -AssemblyName System.IO.Compression.FileSystem
   ```
   再运行 `windows\build.ps1`。

2. **DSH 的 shell 会继承 `ELECTRON_RUN_AS_NODE=1`**  
   这个变量会让重命名后的 `UninoPlot.exe` 被当成 Node 程序运行。表现是：
   ```text
   UninoPlot.exe: bad option: --smoke-test
   ```
   进程退出码为 `9`。  
   本机在执行验证前显式清掉它：
   ```powershell
   Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
   ```
   `windows/build.ps1` 最后调用的 `verify.ps1` 及其子进程都会继承清理后的环境。

### 2.2 版本号与名称的位置

`v1.0.0` 和 UninoPlot 名称不是只改一处，构建前已经统一：

- `pyproject.toml` → `version = "1.0.0"`
- `uv.lock` → 项目 `dshplot` 的 `version = "1.0.0"`
- `dshplot/package.json` → `version = "1.0.0"`
- `windows/package.json` → `{"name":"uninoplot","productName":"UninoPlot","version":"1.0.0","main":"main.js"}`
- `dshplot/locale/en.json`、`dshplot/locale/zh.json` → `meta.title: UninoPlot v1.0.0`、`meta.description: Collaborative Digitizer`
- `WebPlotDigitizer/templates/_base.html` → `dshplotVersion = '1.0.0'`
- `WebPlotDigitizer/dshplot-start/index.html` → `UninoPlot v1.0.0`
- `WebPlotDigitizer/docs/manual.md`、`tools/build-manual.py` → 手册标题 `UninoPlot v1.0.0`

DSH 插件通过 profile 里的 `link:D:/PaperSpace/DSHPlot/dshplot` 安装；改完元数据后在 DSH 里重新应用到 `include:dshplot` 行即可热重载。

---

## 3. 先构建网页资源（WPD + 手册）

Windows 便携包里的网页不是现成文件，而是从 `WebPlotDigitizer/` 的源码和构建产物复制过去的。

### 3.1 完整构建 WPD（从源码重建 JS/HTML）

需要 Git Bash、Node、uv 环境。本机实际执行过：

```powershell
# 在 D:\PaperSpace\DSHPlot 下
$env:Path = "$env:USERPROFILE\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin;" + $env:Path
& 'C:\Program Files\Git\bin\bash.exe' tools/build-wpd.sh
```

`tools/build-wpd.sh` 会进入 `WebPlotDigitizer/`，执行 `build.sh`，内容依次是：

1. 按固定顺序把 `javascript/**` 拼成 `combined.js`
2. `pybabel` 抽取、更新、编译六个语言的 locale
3. `renderHTML.py` 生成所有语言的 HTML 页面
4. `node server.js --write-index` 生成示例项目索引
5. 用 `uglifyjs` 把 `combined.js` 压成 `wpd.min.js`

### 3.2 生成本地用户手册

```powershell
uv run python tools/build-manual.py
```

它把 `WebPlotDigitizer/docs/manual.md` 转成 `WebPlotDigitizer/docs/index.html`。

### 3.3 只改了模板/CSS 时的增量步骤

这次加入“六套配色”的阶段只改了模板、CSS 和独立的 `dshplot-start/theme.js`，没有改动会合并进 `wpd.min.js` 的 JS 源码。所以最后一轮只执行了：

```powershell
uv run python tools/build-manual.py
Set-Location WebPlotDigitizer
uv run python renderHTML.py
```

`renderHTML.py` 重新渲染 `index/offline/cloud/dev` 的六语言页面（例如 `index.zh_CN.html`），页面会引用：

- `styles/themes.css`（默认配色海蓝 + Claude/羊皮纸/森林/暮色/蔷薇；`dshplot-start/theme.js` 负责切换和 localStorage）
- `dshplot-start/theme.js`

若要“从零重做”，建议还是先走一次 3.1 的完整 `build-wpd.sh`，再走 3.2。

---

## 4. ZIP #1：Electron 运行时压缩包

`windows/build.ps1` 开头会：

```powershell
$runtime = 'electron-v45.8.3-win32-x64.zip'
if (!(Test-Path "$base/$runtime")) {
    Invoke-WebRequest "https://github.com/electron/electron/releases/download/v45.8.3/$runtime" -OutFile "$base/$runtime"
}
if ((Get-FileHash "$base/$runtime").Hash -ne 'ecd177071a451c969516cc945187ea1c9dcd5c95804c852081e8d36a994c7600') {
    throw 'Runtime checksum mismatch'
}
```

要点：

- 来源固定为 Electron v45.8.3 官方 release 的 `win32-x64` 包。
- 本地已经存在就复用；不存在才下载。
- **SHA-256 是硬编码在脚本里的**：只有匹配 `ECD17707...C7600` 才会继续解压；不匹配直接抛错，避免误用损坏或被替换的运行时。
- 这个 ZIP 本身不包含 UninoPlot 代码，只是 Electron/Chromium 的 exe、DLL、pak、locales、资源等。

本机最终使用的文件也是官方 zip 的校验通过版本。

---

## 5. 组装 `windows-dist/UninoPlot-win-x64/`

### 5.1 先清掉上一轮的成品输出

`build.ps1` 在目标目录已经存在时会抛错：

```text
Move previous UninoPlot-win-x64 directory before rebuilding
```

本机最终构建前清掉的是自己生成的旧输出（保留 Electron 运行时 zip）：

```powershell
$base = (Resolve-Path 'D:\PaperSpace\DSHPlot\windows-dist').Path
foreach ($name in @('UninoPlot-win-x64','UninoPlot-win-x64.zip','UninoPlot-win-x64.zip.SHA1','UninoPlot-win-x64.zip.SHA256')) {
  $target = Join-Path $base $name
  if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
}
```

### 5.2 真正执行构建

```powershell
Set-Location D:\PaperSpace\DSHPlot
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
Add-Type -AssemblyName System.IO.Compression.FileSystem
& .\windows\build.ps1
```

`build.ps1` 的步骤：

1. 校验/下载 ZIP #1（见第 4 节）。
2. 把 ZIP #1 解压到 `windows-dist/UninoPlot-win-x64/`。
3. 把解压出来的 `electron.exe` 重命名为 `UninoPlot.exe`。  
   注意：只是改名，二进制内容仍是 Electron 45.8.3；没有代码签名。
4. 创建应用层 `resources/app/`，复制：
   - `windows/main.js`
   - `windows/exit-dialog.js`
   - `windows/package.json`（productName 为 `UninoPlot`、version 为 `1.0.0`）
   - 仓库的 `LICENSE`、`NOTICE.md`
5. 创建 `resources/app/web/`，从 `WebPlotDigitizer/` 复制运行所需网页和依赖：
   - `index*.html`、`server.js`、`LICENSE`、`LOCAL_CHANGES.md`、`wpd.min.js`、`favicon.ico`、`start.png`
   - `images/`、`styles/`（含 `themes.css`）、`docs/`（含生成的用户手册）、`dshplot-start/`（启动页、`theme.js`、`preferences.js`、启动图片）
   - `javascript/workspaceShortcuts.js`、`javascript/core/point_detection/templateMatcherWorker.js`
   - `node_modules/bootstrap-icons/font`、`node_modules/tarballjs/tarball.js`、`node_modules/pdfjs-dist/build/pdf.min.mjs`、`pdf.worker.min.mjs`
   - 以及 bootstrap-icons、tarballjs、pdfjs-dist 各自的 LICENSE
6. 调用 `windows/verify.ps1` 做启动验证、压缩和生成校验文件。

最终目录的关键结构大致是：

```text
windows-dist/
├─ electron-v45.8.3-win32-x64.zip          # ZIP #1（输入）
├─ UninoPlot-win-x64/                      # 解压后的成品目录
│  ├─ UninoPlot.exe                        # 原 electron.exe 改名
│  ├─ *.dll / *.pak / icudtl.dat / locales / resources / 运行时文件
│  ├─ LICENSE
│  ├─ UninoPlot.exe.SHA1                   # verify.ps1 在压完 ZIP 后写在这里
│  ├─ UninoPlot.exe.SHA256
│  └─ resources/
│     └─ app/
│        ├─ main.js
│        ├─ exit-dialog.js
│        ├─ package.json
│        ├─ LICENSE / NOTICE.md
│        └─ web/                            # 上面第 5 步复制的内容
├─ UninoPlot-win-x64.zip                    # ZIP #2（成品）
├─ UninoPlot-win-x64.zip.SHA1
├─ UninoPlot-win-x64.zip.SHA256
├─ exit-preview.png                         # smoke test 的退出确认框截图
├─ theme-preview.png                        # 手工合成的六套配色预览
└─ SHA256SUMS.txt                           # 手工为 Release 准备的合并校验清单
```

### 5.3 运行配置（写进 exe 资源里的部分）

- 启动时加载 `/dshplot-start/` 启动页；点击 Access WPD 进入 `index.zh_CN.html`。
- 内置服务器只监听本机回环，桌面版端口 `127.0.0.1:18082`。
- 默认工程目录：`文档\UninoPlot\projects`；可在“工程 → 选择工程目录”改。
- 退出确认框由 `windows/exit-dialog.js` 注入 WPD 页面，所以会跟随所选配色。
- 默认主题 `ocean`（“默认配色”，海蓝），另五套为 Claude、羊皮纸、森林、暮色、蔷薇，选择存在浏览器/Electron 的 `localStorage` 键 `uninoplot.theme.v1`。

---

## 6. 启动验证（smoke test）做了什么

`windows/verify.ps1` 用隐藏窗口启动：

```powershell
$p = Start-Process $exe -ArgumentList '--smoke-test' -WindowStyle Hidden -PassThru
if (!$p.WaitForExit(30000)) { $p.Kill(); throw 'Timeout' }
if ($p.ExitCode -ne 0) { throw "Smoke test failed: $($p.ExitCode)" }
```

当前仓库里的等待上限是 **30 秒**。本机这次实际通过（没有走到失败分支）。

`main.js` 收到 `--smoke-test` 后会：

1. 把 `userData` 临时指到系统临时目录下的 `UninoPlot-test-*`，不碰用户配置。
2. 打开启动页，点击页面里的 `Access WPD` 链接。
3. 在 `index.zh_CN.html` 里检查 `window.wpd`、`window.tarball`、`window.pdfjsLib` 是否存在。
4. 调本地 API 写入、读取 `/api/projects/test/demo.json`，再检查 `/projects/index.json` 包含它。
5. 自动关闭窗口走退出确认流程（取消/确认等共 3 次提示）。
6. 失败时把异常写到 **`windows-dist/test.log`**（`main.js` 写的是 exe 目录的上一级），成功不写。
7. 退出确认框截图写到 **`windows-dist/exit-preview.png`**。

这一步实际确认了：解压后的 exe 能启动、内嵌 WPD 页面能加载、项目读写接口正常、退出确认流程正常。最终 `exit-preview.png` 是默认海蓝配色的 868×540 截图。

### 已知的环境坑（台式机复现时）

- PowerShell 5.1 必须先 `Add-Type -AssemblyName System.IO.Compression.FileSystem`，否则解压 ZIP 那步可能直接失败。
- DSH shell 继承了 `ELECTRON_RUN_AS_NODE=1`，不清掉会让 exe 走 Node 模式，`--smoke-test` 报 `bad option` 并退出 9。
- 仓库当前 `verify.ps1` 检查 `$out\test.log`，而 `main.js` 写的是 `windows-dist\test.log`；失败时找错位置会掩盖真实错误。
- 另一台机器当时已把验证脚本改为 90 秒超时、检查正确日志路径、失败保留上一版产物；这些加固目前在台式机的副本里，当前 Git 提交未包含它们。
- 另一台机器清掉 `ELECTRON_RUN_AS_NODE` 后出现大约 0.2–0.3 秒就退出 `-2147483645`（`0x80000003`）、无 stderr、没有 `test.log`/`exit-preview.png`。这发生在应用自己的错误处理之前，原因指向 Electron/Chromium 启动阶段的沙箱子进程，而不是 WPD 内容；DSH 按钮走 Node 版 WPD 服务，能正常不代表 Electron exe 能启动。可参考 [electron/electron#54614](https://github.com/electron/electron/issues/54614) 和 [dsh-desktop PR #1520](https://github.com/anywhere-labs/dsh-desktop/pull/1520)（另一项目的故障说明）：Windows 11 26H2 或受限 ACL/低完整性目录可能触发 GPU 沙箱 `STATUS_BREAKPOINT`，可脱离开 DSH 的工作目录/终端，在普通目录测试，或试 `--disable-gpu-sandbox`。本机最终包是在正常目录、清理环境变量后通过验证的。
- 另一台机器当前只有 `electron-v45.8.3-win32-x64.zip` 与 `.staging`，没有成品 ZIP/SHA；本次成功产物是在本机 `D:\PaperSpace\DSHPlot\windows-dist\` 生成的，已验证的成品 ZIP 也已上传到 Release。

---

## 7. ZIP #2：成品压缩包怎么产生

`windows/verify.ps1` 在 smoke test 通过后执行：

```powershell
if (Test-Path "$out/test.log") { throw 'Move old test.log before packaging' }
$zip = "$out.zip"
[IO.Compression.ZipFile]::CreateFromDirectory($out, $zip, [IO.Compression.CompressionLevel]::Fastest, $true)
foreach ($algo in 'SHA256','SHA1') {
    foreach ($file in $zip, $exe) {
        $hash = (Get-FileHash $file -Algorithm $algo).Hash
        "$hash  $([IO.Path]::GetFileName($file))" | Set-Content "$file.$algo" -Encoding ascii
    }
}
```

具体含义：

- 源目录：`windows-dist/UninoPlot-win-x64/`
- 输出：`windows-dist/UninoPlot-win-x64.zip`
- `$true` 是 **includeBaseDirectory**，所以 ZIP 里最外层有 `UninoPlot-win-x64/` 这一层，文件名路径是 `UninoPlot-win-x64/UninoPlot.exe` 等，而不是把 exe 平铺在 ZIP 根。
- `CompressionLevel.Fastest` 只是压得快，仍然生成标准 ZIP。
- 本机最终 ZIP 有 **169 个条目**，大小 **181,155,681 字节**，SHA-256 为 `5E42D7...0C73`。
- **重要顺序**：先 `CreateFromDirectory` 生成 ZIP，再计算 ZIP 和 exe 的 SHA 并写边车文件。因此 `UninoPlot.exe.SHA1/.SHA256` 不在 ZIP 内（它们在解压出来的 `windows-dist/UninoPlot-win-x64/` 里，且是 ZIP 压缩完成后才写的）；`exit-preview.png` 和 `theme-preview.png` 也在 ZIP 外。
- `UninoPlot-win-x64.zip.SHA1` / `.SHA256` 是 ZIP 的校验文件；另有一份 `UninoPlot.exe.SHA1/.SHA256` 是给解压后的 exe 用的本地校验文件，不属于 ZIP 内内容。

### 7.1 `SHA256SUMS.txt`（这次发布用手工生成的合并清单）

`verify.ps1` 生成的是两个独立边车文件；为了像 `ZB-Software` 已有 Release 那样提供一个“ZIP + EXE”合并清单，本次发布前在本机又手工写了 `windows-dist/SHA256SUMS.txt`（UTF-8 无 BOM，LF，168 字节）：

```text
5E42D7FB9C849F174CDC7379A096A68E2746548A738940AC4BC458440B0E0C73  UninoPlot-win-x64.zip
46D2EAFAC2B29FD423D87A4C63F017A90FD1B2E45CCA274FD6D8C85AF6247EC5  UninoPlot.exe
```

每行格式是 `SHA256<两个空格>文件名`。它目前**不是**构建脚本自动生成的文件，是发布前按下面方式手工算的：

```powershell
$zipHash = (Get-FileHash .\UninoPlot-win-x64.zip -Algorithm SHA256).Hash
$exeHash = (Get-FileHash .\UninoPlot-win-x64\UninoPlot.exe -Algorithm SHA256).Hash
@("$zipHash  UninoPlot-win-x64.zip", "$exeHash  UninoPlot.exe") |
    Set-Content .\SHA256SUMS.txt -Encoding utf8NoBOM
```

（在 Windows PowerShell 5.1 没有 `utf8NoBOM` 时，可用 .NET 的 `[Text.UTF8Encoding]::new($false)` 写；本次实际就是用 .NET UTF-8 无 BOM 写的。）

---

## 8. SHA 在这里起什么作用

### 8.1 它是“文件内容指纹”，不是签名

SHA-256/SHA1 对字节流计算摘要。哪怕只改一个字节，摘要也会变。本流程中：

- **Electron 运行时 ZIP 的 SHA-256**（硬编码在 `build.ps1`）：在解压前确认下载到的运行时包与预期字节一致，版本固定为 v45.8.3；不匹配就不让继续打包。这解决的是“输入原料是否完整/正确”。
- **成品 ZIP 的 SHA-256/SHA1**：下载后、解压前校验压缩包是否完整，有没有被网络/传输损坏或替换。
- **解压后 EXE 的 SHA-256/SHA1**：解压后校验 exe 是否和清单一致；防止解压出错、只拷错文件、或事后被替换。
- **HTML 中的 SHA 值/校验文件本身**：只是数据，不是证书。

**SHA 不负责的事情：**

- 它**不是数字签名**。本版 `UninoPlot.exe` 是未签名的（`Get-AuthenticodeSignature` 为 `NotSigned`），Windows/杀毒软件仍可能显示“未知发布者”或拦截；SHA 不能改变发布者信誉，也不能让安全软件放行。
- 若攻击者能同时改动 ZIP 和 `SHA256SUMS.txt`（例如拿到 GitHub 账号、绕过仓库权限），两边可以一起改成一致，校验照样通过。因此 SHA 的可信度依赖 **清单本身的来源和传输渠道**；这里依赖的是私有 `ZB-Software` 仓库的 GitHub 登录权限。
- **SHA1** 只为兼容老工具保留，安全性显著弱于 SHA-256，校验时应优先用 SHA-256。
- 相同版本号在不同机器重新打包，不保证 SHA 相同（时间戳、文件元数据等都可能变）。请使用同一次 Release 的 ZIP 与 SHA，不要混用本地重打包或 GitHub 自动生成的 “Source code” ZIP。

### 8.2 用户实际校验方式

下载 ZIP、SHA256SUMS.txt 放到同一目录后：

```powershell
Get-FileHash .\UninoPlot-win-x64.zip -Algorithm SHA256
# 结果第一列的哈希要与 SHA256SUMS.txt 第一行一致

Expand-Archive .\UninoPlot-win-x64.zip -DestinationPath .\UninoPlot-Verified
Get-FileHash .\UninoPlot-Verified\UninoPlot-win-x64\UninoPlot.exe -Algorithm SHA256
# 结果第一列的哈希要与 SHA256SUMS.txt 第二行一致
```

本机最终值：

- ZIP：`5E42D7FB9C849F174CDC7379A096A68E2746548A738940AC4BC458440B0E0C73`
- 解压后的 `UninoPlot.exe`：`46D2EAFAC2B29FD423D87A4C63F017A90FD1B2E45CCA274FD6D8C85AF6247EC5`
- ZIP SHA1（旧工具兼容）：`61619261BBFC4AEBF4DDBC80D60384EA441B0932`

---

## 9. `theme-preview.png` 是怎么来的（不是构建脚本产物）

`theme-preview.png` 是手工生成的，不在 exe 里、不在成品 ZIP 里。本次做法：

1. 本地启动 WPD 服务器：
   ```powershell
   Set-Location D:\PaperSpace\DSHPlot\WebPlotDigitizer
   node server.js --port 18190
   ```
   （本机 Node 不在 PATH 时，先把 DSH 运行时的 node 目录加进 PATH。）
2. 用 `WebPlotDigitizer/node_modules/@playwright/test` 驱动本机 Chrome 无头模式，视口 1360×900。
3. 对六套主题 id（`ocean`、`claude`、`parchment`、`forest`、`dusk`、`rose`）：打开 `http://127.0.0.1:18190/dshplot-start/`，点击对应配色按钮，再点 `Access WPD`，等待加载后截图到 `%TEMP%\uninoplot-theme-final\<id>.png`；默认主题另外截了一张启动页。
4. 用项目 Python（`uv run python`，Pillow）把 6 张 1360×900 截图按 2 列 × 3 行缩放成 680×450 贴成一张联系表，加上标题和配色名，输出 **1420×1628** 的 `windows-dist/theme-preview.png`。

GitHub Release 上传时把它作为独立资产一并上传，仅供预览，不参与 SHA 清单。

---

## 10. GitHub Release 发布

发布仓库不是源码仓库 `ZB-paperpipe`，而是软件发布仓库：

- 远端：`git@github.com:ZhengBin-sci/ZB-Software.git`（私有仓库，本机有管理员权限）
- Release 标签：`uninoplot-v1.0.0`
- 标题：`UninoPlot v1.0.0 · Windows x64`
- 页面：<https://github.com/ZhengBin-sci/ZB-Software/releases/tag/uninoplot-v1.0.0>
- Release id：`507601135`
- 发布时间：`2027-01-02T12:39:04Z`（UTC）
- 标签在 `ZB-Software` 中指向 `main` 的 `363eac0b`；UninoPlot 的源码提交是 `ZB-paperpipe` 的 `DSHPlot` 分支 `3cd08ecf`。

最终资产（全部 HTTP 201 uploaded）：

| 资产 | 大小（字节） |
|---|---:|
| `UninoPlot-win-x64.zip` | 181,155,681 |
| `SHA256SUMS.txt` | 168 |
| `UninoPlot-win-x64.zip.SHA256` | 89 |
| `UninoPlot-win-x64.zip.SHA1` | 65 |
| `theme-preview.png` | 325,132 |

发布方式：用本机 Git 凭据管理器中已有的 GitHub 登录权限（没有另写 token 到仓库或文档），通过 GitHub Releases REST API 创建 Release，再向 `uploads.github.com` 上传资产。ZIP 上传花了约 22 分钟（本机经代理，WLAN 上行大约 0.17 MB/s，上传接口完成后才返回）；其他小文件很快。

Release 说明里已经写明：

- UninoPlot v1.0.0 的内容与六套配色
- 如何解压运行
- `SHA256SUMS.txt` 和 ZIP 校验文件的作用
- 本版未做代码签名，Windows/安全软件可能提示未知发布者

---

## 11. 一台机器从零复现的最短命令顺序

```powershell
Set-Location D:\PaperSpace\DSHPlot

# 1) 网页资源与手册（若没改 JS，只重渲染 HTML 即可；改过 JS 先完整构建）
#    完整构建：bash tools/build-wpd.sh（Git Bash；需要 Node 在 PATH）
uv run python tools/build-manual.py
Push-Location WebPlotDigitizer
uv run python renderHTML.py
Pop-Location

# 2) 只清理自己生成的旧成品（保留 electron 运行时 zip）
$base = (Resolve-Path 'windows-dist').Path
foreach ($name in @('UninoPlot-win-x64','UninoPlot-win-x64.zip','UninoPlot-win-x64.zip.SHA1','UninoPlot-win-x64.zip.SHA256')) {
  $target = Join-Path $base $name
  if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
}

# 3) 清环境变量，加载 ZIP 程序集，打包 + smoke test + 生成 ZIP #2 和 SHA
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
Add-Type -AssemblyName System.IO.Compression.FileSystem
& .\windows\build.ps1

# 4) 自查
Get-FileHash .\windows-dist\electron-v45.8.3-win32-x64.zip -Algorithm SHA256
Get-FileHash .\windows-dist\UninoPlot-win-x64.zip -Algorithm SHA256
Get-FileHash .\windows-dist\UninoPlot-win-x64\UninoPlot.exe -Algorithm SHA256
Get-Content .\windows-dist\UninoPlot-win-x64.zip.SHA256
Get-Content .\windows-dist\UninoPlot-win-x64.zip.SHA1
```

需要发布时，再手工生成 `windows-dist/SHA256SUMS.txt`，把 ZIP 与 EXE 的 SHA-256 以及 ZIP 的两个边车文件、配色预览图一起上传到 GitHub Release。发布资产在 Releases 里，不在 Git 工作树中；不要用 GitHub 自动生成的 Source code ZIP 替代成品 ZIP。
