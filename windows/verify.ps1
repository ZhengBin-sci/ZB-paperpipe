$ErrorActionPreference = 'Stop'
$base = (Resolve-Path "$PSScriptRoot/../windows-dist").Path
$out = "$base/UninoPlot-win-x64"
$exe = "$out/UninoPlot.exe"
$p = Start-Process $exe -ArgumentList '--smoke-test' -WindowStyle Hidden -PassThru
if (!$p.WaitForExit(30000)) { $p.Kill(); throw 'Timeout' }
if ($p.ExitCode -ne 0) { throw "Smoke test failed: $($p.ExitCode)" }
if (Test-Path "$out/test.log") { throw 'Move old test.log before packaging' }
$zip = "$out.zip"
[IO.Compression.ZipFile]::CreateFromDirectory($out,$zip,[IO.Compression.CompressionLevel]::Fastest,$true)
foreach ($algo in 'SHA256','SHA1') {
    foreach ($file in $zip,$exe) {
        $hash = (Get-FileHash $file -Algorithm $algo).Hash
        "$hash  $([IO.Path]::GetFileName($file))" | Set-Content "$file.$algo" -Encoding ascii
    }
}
