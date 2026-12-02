# SPDX-License-Identifier: MIT
# Instalador do CastDeck PGM Bridge para OBS Studio.
param(
  [switch]$Uninstall,
  [switch]$NoPause
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$obsScripts = Join-Path $env:APPDATA 'obs-studio\scripts\CastDeck'

function Pause-IfNeeded {
  if (-not $NoPause) { Read-Host 'Pressione Enter para fechar' | Out-Null }
}

try {
  if ($Uninstall) {
    if (Test-Path $obsScripts) { Remove-Item $obsScripts -Recurse -Force }
    Write-Host 'CastDeck PGM Bridge removido de:' $obsScripts -ForegroundColor Yellow
    Write-Host 'Reinicie o OBS para retirar o script da lista.'
    Pause-IfNeeded
    exit 0
  }

  $lua = Join-Path $root 'castdeck-obs.lua'
  if (-not (Test-Path $lua)) { throw "Arquivo não encontrado: $lua" }

  New-Item -ItemType Directory -Force -Path $obsScripts | Out-Null
  Copy-Item $lua (Join-Path $obsScripts 'castdeck-obs.lua') -Force
  Copy-Item (Join-Path $root 'README.md') (Join-Path $obsScripts 'README.md') -Force
  Copy-Item (Join-Path $root 'EGM.md') (Join-Path $obsScripts 'EGM.md') -Force
  Copy-Item (Join-Path $root 'plugin.json') (Join-Path $obsScripts 'plugin.json') -Force

  Write-Host ''
  Write-Host 'CastDeck PGM Bridge instalado.' -ForegroundColor Green
  Write-Host 'Pasta:' $obsScripts
  Write-Host ''
  Write-Host 'No OBS: Ferramentas -> Scripts -> + e selecione:' -ForegroundColor Cyan
  Write-Host (Join-Path $obsScripts 'castdeck-obs.lua')
  Write-Host ''
  Write-Host 'O CastDeck deve estar aberto em http://127.0.0.1:3000 (ou ajuste o servidor no script).'
  Pause-IfNeeded
}
catch {
  Write-Host ''
  Write-Host ('Falha na instalação: ' + $_.Exception.Message) -ForegroundColor Red
  Pause-IfNeeded
  exit 1
}
