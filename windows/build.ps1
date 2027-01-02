$ErrorActionPreference = 'Stop'
Set-Location "$PSScriptRoot/.."
$base = "$PWD/windows-dist"
$runtime = 'electron-v45.8.3-win32-x64.zip'
New-Item -ItemType Directory -Force $base | Out-Null
if (!(Test-Path "$base/$runtime")) {
    Invoke-WebRequest "https://github.com/electron/electron/releases/download/v45.8.3/$runtime" -OutFile "$base/$runtime"
}
if ((Get-FileHash "$base/$runtime").Hash -ne 'ecd177071a451c969516cc945187ea1c9dcd5c95804c852081e8d36a994c7600') { throw 'Runtime checksum mismatch' }
$out = "$base/UninoPlot-win-x64"
if (Test-Path $out) { throw 'Move previous UninoPlot-win-x64 directory before rebuilding' }
[IO.Compression.ZipFile]::ExtractToDirectory("$base/$runtime", $out)
Rename-Item "$out/electron.exe" UninoPlot.exe
$app = "$out/resources/app"
$web = "$app/web"
New-Item -ItemType Directory $web -Force | Out-Null
Copy-Item windows/main.js,windows/exit-dialog.js,windows/package.json,LICENSE,NOTICE.md $app
$files = @('index*.html','server.js','LICENSE','LOCAL_CHANGES.md','wpd.min.js','favicon.ico','start.png','images','styles','docs','dshplot-start',
'javascript/workspaceShortcuts.js','javascript/core/point_detection/templateMatcherWorker.js',
'node_modules/bootstrap-icons/font','node_modules/tarballjs/tarball.js','node_modules/pdfjs-dist/build/pdf.min.mjs','node_modules/pdfjs-dist/build/pdf.worker.min.mjs')
foreach ($dep in 'bootstrap-icons','tarballjs','pdfjs-dist') { $files += "node_modules/$dep/LICENSE" }
foreach ($file in $files) {
    $dir = Split-Path "$web/$file"
    New-Item -ItemType Directory -Force $dir | Out-Null
    Copy-Item "WebPlotDigitizer/$file" $dir -Recurse
}
& "$PSScriptRoot/verify.ps1"
