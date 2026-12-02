# SPDX-License-Identifier: MIT
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$obsScripts = Join-Path $env:APPDATA 'obs-studio\scripts\CastDeck'
if (Test-Path $obsScripts) { Remove-Item $obsScripts -Recurse -Force }
Write-Host 'CastDeck PGM Bridge removido de:' $obsScripts -ForegroundColor Yellow
Read-Host 'Pressione Enter para fechar' | Out-Null
