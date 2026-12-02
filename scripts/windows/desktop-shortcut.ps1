# Desktop trial shortcut for 方块消除 (run on Windows when a package carries player-visible changes).
# Points the existing shortcut 「方块消除 <Old>」 at the new build, renames it to 「方块消除 <New>」 and always uses the
# App icon C:\work\block-builds\blockspree.ico (icon A since 1.4.5, owner 2026-12-02). Touches no other shortcut and opens no window.
# Usage: powershell -File desktop-shortcut.ps1 -Old 0.8.4 -New 1.2.0
# The launcher's window size (-Width 1000 -Height 2167 in block-preview.vbs: a phone-shaped window as tall as the screen;
# game-window.ps1 sizes in physical pixels, so 430 x 932 was under half the height of the owner's 4K screen at 200%).
# Saved as UTF-8 with a BOM: Windows PowerShell 5 reads a file without one as ANSI and garbles the Chinese names.
param([Parameter(Mandatory)][string]$Old, [Parameter(Mandatory)][string]$New)
$ErrorActionPreference = 'Stop'
$icon = 'C:\work\block-builds\blockspree.ico'
if (-not (Test-Path $icon)) { throw "icon missing: $icon (make it from store/icon/icon_1024.png, sizes 16-256)" }
$desktop = [Environment]::GetFolderPath('Desktop')
$oldLink = Join-Path $desktop "方块消除 $Old.lnk"; $newLink = Join-Path $desktop "方块消除 $New.lnk"
if (-not (Test-Path $oldLink)) { throw "old shortcut missing: $oldLink" }
$others = Get-ChildItem $desktop -Filter *.lnk | Where-Object { $_.FullName -ne $oldLink } | ForEach-Object { "$($_.Name)|$((Get-FileHash $_.FullName).Hash)" }
New-Item -ItemType Directory -Force 'C:\work\block-builds\lnk-backup' | Out-Null
Copy-Item $oldLink ("C:\work\block-builds\lnk-backup\方块消除 $Old-" + (Get-Date -Format yyyyMMdd-HHmmss) + '.lnk')
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($oldLink)
$link.Arguments = $link.Arguments -replace [regex]::Escape($Old), $New -replace '\?unlock=all', ''
# Since 12-02 the shortcut may start a window launcher (wscript + C:\work\game-preview-window\block-preview.vbs, which sizes
# the Edge app window to the screen) instead of Edge itself: then the build's version is in that .vbs, not the shortcut.
if ($link.Arguments -match '"?([^"]+\.vbs)"?') {
  $vbs = $Matches[1]
  if (Test-Path $vbs) {
    Copy-Item $vbs ("C:\work\block-builds\lnk-backup\" + [IO.Path]::GetFileNameWithoutExtension($vbs) + '-' + (Get-Date -Format yyyyMMdd-HHmmss) + '.vbs')
    $text = [IO.File]::ReadAllText($vbs) -replace ('block-builds/' + [regex]::Escape($Old) + '/'), "block-builds/$New/"
    [IO.File]::WriteAllText($vbs, $text, [Text.Encoding]::ASCII)
    "launcher: $vbs -> " + ([regex]::Match($text, 'block-builds/[^/]+/index\.html').Value)
  }
}
$link.WorkingDirectory = "C:\work\block-builds\$New"
$link.IconLocation = "$icon,0"
$link.Save()
Rename-Item $oldLink $newLink
ie4uinit.exe -show
$check = $shell.CreateShortcut($newLink)
"shortcut: $newLink"; "arguments: $($check.Arguments)"; "icon: $($check.IconLocation)"
$after = Get-ChildItem $desktop -Filter *.lnk | Where-Object { $_.FullName -ne $newLink } | ForEach-Object { "$($_.Name)|$((Get-FileHash $_.FullName).Hash)" }
"other shortcuts unchanged: " + (-not (Compare-Object @($others) @($after)))
