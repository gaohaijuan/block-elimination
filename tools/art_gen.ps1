# art_gen.ps1 — 用 Codex 画一张图(game-studio-pipeline 03 第 2 节)
# 用法(在项目根目录,Windows PowerShell 5 也能跑):
#   powershell -ExecutionPolicy Bypass -File tools\art_gen.ps1 -Name flowers_sheet -Ref art\style\anchor.png
#   -Name   提示词文件名(不带后缀):art\prompts\<Name>.prompt.txt,英文,按 03 第 1 节六块写
#   -Ref    参考图,可多张,逗号分隔(风格锚图、它派生自的定稿图);只附自己游戏的图
#   -Force  已有 art\raw\<Name>.png 也重画
# 结果:art\raw\<Name>.png(原图,不进仓库)和 art\raw\<Name>.log。一次只画一张;要几张就开几个终端各跑一条(同时最多 2 条)。
param(
  [Parameter(Mandatory = $true)][string]$Name,
  [string[]]$Ref = @(),
  [string]$PromptDir = 'art\prompts',
  [string]$OutDir = 'art\raw',
  [switch]$Force
)
$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
$promptFile = Join-Path $root (Join-Path $PromptDir "$Name.prompt.txt")
$outDirFull = Join-Path $root $OutDir
$outPng = Join-Path $outDirFull "$Name.png"
$logFile = Join-Path $outDirFull "$Name.log"
$lastFile = Join-Path $outDirFull "$Name.last.txt"
if (-not (Test-Path $promptFile)) { Write-Output "ART_GEN FAIL no prompt file: $promptFile"; exit 2 }
if (-not (Test-Path $outDirFull)) { New-Item -ItemType Directory -Force $outDirFull | Out-Null }
if ((Test-Path $outPng) -and (-not $Force)) { Write-Output "ART_GEN SKIP exists: $outPng"; exit 0 }

$utf8 = New-Object System.Text.UTF8Encoding($false)
$prompt = [System.IO.File]::ReadAllText($promptFile, $utf8).Trim()
# 固定结尾:只画一张、不自查不后处理(否则 Codex 会为“纯白是不是 #FFFFFF”这类事反复重画)
$prompt = $prompt + "`n`nGenerate exactly one image (no drafts, no variations). Use your image generation tool. Do not inspect, verify, re-generate or post-process the image afterwards. Reply with only the saved file path."

# 提示词写进临时文件,从标准输入喂给 codex;用 cmd 做重定向(PowerShell 5 会把 codex 写到 stderr 的进度当成错误中断)
$tmpPrompt = Join-Path $outDirFull "$Name.prompt.tmp"
[System.IO.File]::WriteAllText($tmpPrompt, $prompt, $utf8)
$cmdLine = 'codex exec --skip-git-repo-check --sandbox workspace-write -o "' + $lastFile + '"'
foreach ($r in $Ref) {
  foreach ($one in ($r -split ',')) {
    $one = $one.Trim(); if (-not $one) { continue }
    $full = if ([System.IO.Path]::IsPathRooted($one)) { $one } else { Join-Path $root $one }
    if (-not (Test-Path $full)) { Write-Output "ART_GEN FAIL no reference image: $full"; exit 2 }
    $cmdLine += ' --image "' + $full + '"'
  }
}
$cmdLine += ' - < "' + $tmpPrompt + '" > "' + $logFile + '" 2>&1'
if (Test-Path $lastFile) { Remove-Item $lastFile -Force }
$started = Get-Date
$ErrorActionPreference = 'Continue'
cmd /c $cmdLine
$code = $LASTEXITCODE
Remove-Item $tmpPrompt -Force -ErrorAction SilentlyContinue

# 找图:先看最后一条回复里的路径,再按会话号找这次会话出的图(取最后一张)
$png = $null
$rx = '[A-Za-z]:[\\/][^\s"''`\]\)<>|]*generated_images[\\/][^\s"''`\]\)<>|]*\.png'
if (Test-Path $lastFile) {
  $m = [regex]::Matches([System.IO.File]::ReadAllText($lastFile), $rx)
  if ($m.Count -gt 0) { $cand = $m[$m.Count - 1].Value; if (Test-Path $cand) { $png = $cand } }
}
if (-not $png) {
  $sidLine = Select-String -Path $logFile -Pattern 'session id:\s*([0-9a-f-]{20,})' | Select-Object -First 1
  if ($sidLine) {
    $sid = $sidLine.Matches[0].Groups[1].Value
    $dir = Join-Path $env:USERPROFILE ".codex\generated_images\$sid"
    if (Test-Path $dir) {
      $f = Get-ChildItem $dir -Filter *.png | Sort-Object LastWriteTime | Select-Object -Last 1
      if ($f) { $png = $f.FullName }
    }
  }
}
if (-not $png) { Write-Output "ART_GEN FAIL no image (codex exit $code), see $logFile"; exit 1 }
Copy-Item $png $outPng -Force
Add-Type -AssemblyName System.Drawing
$img = [System.Drawing.Image]::FromFile($outPng); $w = $img.Width; $h = $img.Height; $img.Dispose()
$secs = [int]((Get-Date) - $started).TotalSeconds
Write-Output "ART_GEN OK $outPng ${w}x${h} ${secs}s"
