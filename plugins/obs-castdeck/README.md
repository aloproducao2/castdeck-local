# CastDeck PGM Bridge — OBS Studio

Plugin OBS (Lua) que cria uma **Browser Source** de alta qualidade com o **Programa (PGM)** do
CastDeck, na mesma máquina, com áudio do programa e 1920×1080/60 fps por padrão.

## Requisitos

- Windows 10/11;
- OBS Studio **30+** (o OBS já inclui Chromium/WebRTC);
- CastDeck aberto no mesmo PC;
- porta padrão do CastDeck: `http://127.0.0.1:3000`.

## Instalar

1. Feche o OBS.
2. Execute `install.bat`.
3. Abra o OBS.
4. **Ferramentas → Scripts → +**.
5. Selecione:
   `%APPDATA%\obs-studio\scripts\CastDeck\castdeck-obs.lua`
6. Escolha o estúdio (ou cole o ID).
7. Clique **Criar / atualizar fonte no OBS**.

O script adiciona a fonte ao scene atual. Se já existir, atualiza em vez de duplicar.

## Configuração

| Campo | Padrão |
|---|---|
| Servidor | `http://127.0.0.1:3000` |
| Sinal | PGM 16:9 |
| Largura | 1920 |
| Altura | 1080 |
| FPS | 60 |
| Áudio | ligado |

Para vertical, selecione **Programa vertical (9:16)** e use 1080×1920.

## Por que Browser Source?

O OBS já tem Chromium/WebRTC. O CastDeck publica o PGM em `/out/<studio>?src=pgm` por WebRTC.
O plugin configura essa fonte sem RTMP, sem reencode e sem driver externo.

## Solução de problemas

- **Nenhum estúdio encontrado**
  - Abra o CastDeck;
  - confirme a porta em `Servidor CastDeck`;
  - recarregue o script em OBS → Scripts.
- **Fonte preta**
  - clique em **Abrir prévia no navegador**;
  - confirme que o estúdio existe e o PGM está renderizando.
- **Sem áudio**
  - marque **Incluir áudio do programa**;
  - verifique o mixer de áudio da Browser Source no OBS.
- **Remover fonte**
  - use **Remover fonte do scene atual**; o script não mexe em fontes de terceiros.

## Estrutura

- `castdeck-obs.lua` — plugin;
- `install.ps1` / `install.bat` — instalador;
- `uninstall.ps1` — remove os arquivos do OBS;
- `EGM.md` — decisão de arquitetura e fases.
