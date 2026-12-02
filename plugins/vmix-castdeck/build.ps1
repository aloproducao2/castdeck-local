# SPDX-License-Identifier: GPL-2.0-or-later
# Build do CastDeck vMix Bridge. O instalador é gerado pelo Inno Setup 6.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$csc = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { throw 'csc.exe do .NET Framework não encontrado.' }
New-Item -ItemType Directory -Force -Path (Join-Path $root 'dist') | Out-Null
$out = Join-Path $root 'dist\CastDeckVMixBridge.exe'
$icon = Join-Path $root 'installer\assets\castdeck.ico'
$src1 = Join-Path $root 'src\AssemblyInfo.cs'
$src2 = Join-Path $root 'src\Program.cs'
& $csc /nologo /target:winexe /platform:anycpu /optimize+ `
  "/out:$out" "/win32icon:$icon" `
  /reference:System.Windows.Forms.dll /reference:System.Drawing.dll `
  /reference:System.Web.Extensions.dll /reference:System.Web.dll /reference:System.Xml.Linq.dll `
  $src1 $src2
if ($LASTEXITCODE -ne 0) { throw "csc falhou: $LASTEXITCODE" }

$iscc = Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 6\ISCC.exe'
if (Test-Path $iscc) {
  & $iscc (Join-Path $root 'installer\CastDeckVMix.iss')
  if ($LASTEXITCODE -ne 0) { throw "ISCC falhou: $LASTEXITCODE" }
  Write-Host 'Setup gerado em dist\CastDeck-VMix-Bridge-1.0.0-Setup.exe'
} else {
  Write-Host 'Exe gerado. Inno Setup 6 não encontrado; instale para gerar o Setup.'
}
