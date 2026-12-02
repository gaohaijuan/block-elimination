# Desktop trial shortcut for 方块消除 (run on Windows when a package carries player-visible changes).
# Points the existing shortcut 「方块消除 <Old>」 at the new build, renames it to 「方块消除 <New>」 and always uses the
# App icon C:\work\block-builds\blockspree.ico (icon A since 1.4.5, owner 2026-12-02). Touches no other shortcut and opens no window.
# Usage: powershell -File desktop-shortcut.ps1 -Old 0.8.4 -New 1.2.0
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
$link.WorkingDirectory = "C:\work\block-builds\$New"
$link.IconLocation = "$icon,0"
$link.Save()
Rename-Item $oldLink $newLink
ie4uinit.exe -show
$check = $shell.CreateShortcut($newLink)
"shortcut: $newLink"; "arguments: $($check.Arguments)"; "icon: $($check.IconLocation)"
$after = Get-ChildItem $desktop -Filter *.lnk | Where-Object { $_.FullName -ne $newLink } | ForEach-Object { "$($_.Name)|$((Get-FileHash $_.FullName).Hash)" }
"other shortcuts unchanged: " + (-not (Compare-Object @($others) @($after)))
