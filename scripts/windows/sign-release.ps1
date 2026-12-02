# Sign a Block Spree release AAB on Windows with the upload key in place (docs/MOBILE.md「签名」).
# Signing is heavy work on win-orca: it holds the studio build lock C:\work\_tools\buildlock.ps1 (one project at a time,
# 大总管 2026-11-30) and runs at BelowNormal priority; the lock is released in finally, also on failure.
# The password never prints and is removed at the end. Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File sign-release.ps1 -Version 1.1.8 -Code 10108 -Expect <first 16 hex of the unsigned AAB SHA-256>
param([Parameter(Mandatory)][string]$Version, [Parameter(Mandatory)][string]$Code, [Parameter(Mandatory)][string]$Expect)
$ErrorActionPreference = 'Stop'
$lock = 'C:\work\_tools\buildlock.ps1'
(Get-Process -Id $PID).PriorityClass = 'BelowNormal'
powershell -NoProfile -ExecutionPolicy Bypass -File $lock acquire block-spree
if ($LASTEXITCODE -ne 0) { throw 'build lock not acquired' }
try {
  $out = "C:\work\block-signed\$Version"; New-Item -ItemType Directory -Force $out | Out-Null
  $name = "BlockSpree-$Version-$Code-release"
  $src = Join-Path $out "$name-unsigned.aab"
  scp -i C:/Users/Administrator/.ssh/orca_claude_251 -P 2222 -o BatchMode=yes "dev@192.168.1.252:/tmp/block-spree-$Version/$name-unsigned.aab" $src
  if ((Get-FileHash $src).Hash.Substring(0,16) -ne $Expect.ToUpper()) { throw 'unsigned AAB hash mismatch' }
  $dst = Join-Path $out "$name-signed.aab"
  Copy-Item $src $dst -Force
  # The upload key lives on C: (E: is being emptied, 大总管 2026-12-01; C:\Vault is an exact copy of E:\Vault).
  $v = 'C:\Vault\TengdaGames-PlayUpload\com.tengdagames.blockspree'
  $ks = Join-Path $v 'blockspree-upload.p12'
  $j = 'C:\work\android\jdk\jdk-17.0.21+9\bin'
  Add-Type -AssemblyName System.Security
  try {
    $b = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes((Join-Path $v 'passphrase.dpapi')), $null, 'CurrentUser')
    $env:BS_PW = [Convert]::ToBase64String($b); $b = $null
    $line = & "$j\keytool.exe" -list -keystore $ks -storetype PKCS12 -storepass:env BS_PW | Select-String 'PrivateKeyEntry' | Select-Object -First 1
    if (-not $line) { throw 'no private key entry' }
    $alias = $line.ToString().Split(',')[0].Trim()
    & "$j\jarsigner.exe" -keystore $ks -storetype PKCS12 -storepass:env BS_PW $dst $alias | Select-Object -Last 2
    if ($LASTEXITCODE -ne 0) { throw "jarsigner exit $LASTEXITCODE" }
  } finally { Remove-Item Env:BS_PW -ErrorAction SilentlyContinue }
  'pw env gone: ' + (-not (Test-Path Env:BS_PW))
  'verify: ' + (& "$j\jarsigner.exe" '-J-Duser.language=en' -verify $dst 2>&1 | Select-Object -Last 1)
  $fpJar  = (& "$j\keytool.exe" '-J-Duser.language=en' -printcert -jarfile $dst | Select-String 'SHA256:' | Select-Object -First 1).ToString().Trim()
  $fpCert = (& "$j\keytool.exe" '-J-Duser.language=en' -printcert -file (Join-Path $v 'blockspree-upload-cert.der') | Select-String 'SHA256:' | Select-Object -First 1).ToString().Trim()
  'match: ' + ($fpJar -eq $fpCert)
  $h = (Get-FileHash $dst).Hash; 'signed ' + (Get-Item $dst).Length + ' ' + $h
  Set-Content -Path (Join-Path $out 'SHA256SUMS') -Value ($h.ToLower() + '  ' + (Split-Path $dst -Leaf)) -Encoding ascii
} finally {
  powershell -NoProfile -ExecutionPolicy Bypass -File $lock release block-spree
}
