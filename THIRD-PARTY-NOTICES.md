# Avisos de terceiros — CastDeck

Copyright © 2026 Miguel Kallemback / flue.live.

O CastDeck redistribui e/ou utiliza componentes de terceiros. Cada componente permanece sob sua própria
licença; a **AGPL-3.0-or-later do CastDeck não altera** essas licenças e a **licença comercial do CastDeck não
relicencia** componentes de terceiros.

Esta é a visão humana. Os textos completos estão em:

- [`licenses/`](licenses/) — licenças e avisos por componente;
- [`licenses/npm-dependencies.txt`](licenses/npm-dependencies.txt) — todas as dependências npm do lockfile;
- [`licenses/rust-dependencies.txt`](licenses/rust-dependencies.txt) — crates Rust do launcher;
- [`THIRD-PARTY-INVENTORY.csv`](THIRD-PARTY-INVENTORY.csv) — inventário máquina-legível (nome, versão,
  licença, relação, redistribuição).

> O build/release deve regenerar esses arquivos e **falhar** se um componente redistribuído não tiver
> licença mapeada. Não publicar com pendências.

**Inventário atual (auditoria 2026-12):** 308 pacotes npm no lock (170 de produção), 34 componentes
nativos/binários/ativos manuais, 4 dependências Android, modelos e fontes. O inventário detalhado e o
SBOM da auditoria estão em `docs/audit/components-2026-12.csv` e `docs/audit/sbom-2026-12.cdx.json`.
As licenças predominantes são MIT, Apache-2.0, BSD, ISC, MPL e Zlib; os casos de copyleft estão
destacados abaixo.

## Resumo por categoria

| Categoria | Exemplos | Licenças | Ação |
|---|---|---|---|
| **Binários embutidos** | FFmpeg, cloudflared, MediaMTX, yt-dlp, Node.js, OMT (libomt/libvmx) | GPLv3, Apache-2.0, MIT, Unlicense, MIT | Licença + fonte/oferta; ver abaixo |
| **npm (runtime)** | Express, ws, pino, Baileys, libsignal | MIT, Apache-2.0 | `libsignal` 7.0.0 atual é MIT (WhiskeySockets); sem GPL no npm do lock |
| **NDI (externo)** | NDI Tools/Runtime (Vizrt/NewTek) | Proprietária (NDI SDK License) | **Não redistribuído**; usuário instala o runtime; bridge carrega em runtime |
| **AirPlay** | `castdeck-airplay` + `rust-airplay` | GPL-3.0-or-later | Fonte em `native/airplay-bridge`; aviso em `licenses/components/AirPlay.txt` |
| **Browser CEF** | CefSharp/CEF/Chromium + .NET 8 | BSD-3-Clause / MIT | Incluir avisos BSD/Chromium/.NET no pacote |
| **OMT (runtime)** | Open Media Transport (libomt/libvmx) | MIT | Licença em build/vendor/win-x64/libomt-LICENSE.txt; redistribuir junto do bridge |
| **Rust (launcher)** | tray-icon, muda, windows-sys, serde, open | MIT/Apache-2.0/MPL-2.0/Zlib/Unicode-3.0 | Textos em `licenses/rust-dependencies.txt` |
| **Android** | NanoHTTPD WebSocket, JSch; JUnit/JSON (teste) | BSD-3-Clause / EPL-1.0 / Public Domain | Avisos no app/instalador |
| **Web vendor** | MediaPipe Tasks Vision + modelos, RNNoise WASM, Longpipe SDK + pesos | Apache-2.0/BSD-3/MIT | `licenses/components/` |
| **Modelos de fala** | Whisper ggml, Parakeet pt-BR | MIT / CC-BY-4.0 | Atribuição; ver componentes |
| **MediaPipe / RNNoise** | MediaPipe Tasks Vision, RNNoise | Apache-2.0 / BSD-3-Clause | `licenses/components/` |
| **VLibras (acessibilidade)** | Dicionário de sinais e player WebGL (`spbgovbr-vlibras` · MGI / LAViD-UFPB) | LGPL-3.0 | Baixado sob demanda pelo usuário para `data/libras-cache/`; [`licenses/components/VLibras.txt`](licenses/components/VLibras.txt) |
| **Fontes** | Inter | SIL OFL 1.1 | `licenses/OFL-1.1.txt` |
| **Marca/conteúdo** | CastDeck, logo, splash | Direitos reservados, fora da AGPL | `TRADEMARK.md` |

## Componentes críticos e obrigações

### FFmpeg — GPLv3

- Binário redistribuído (gyan.dev “essentials” no Windows; `ffmpeg-static` nos demais).
- Obrigatório: licença GPLv3, avisos de copyright e **fonte correspondente** do FFmpeg + configuração de
  build (ou oferta escrita válida).
- Fonte oficial: <https://ffmpeg.org/>. Build/fonte correspondente deve ser publicada em
  `https://cast.flue.live/downloads/source/`.
- A licença comercial do CastDeck **não** cobre o FFmpeg.
- Detalhe: [`licenses/components/FFmpeg.txt`](licenses/components/FFmpeg.txt).

### FFmpeg-Rockchip — GPLv3 (aceleração em Linux ARM)

- Baixado **sob demanda** pelo próprio app em máquinas Rockchip (RK3588/RK3568) e gravado em `data/bin`.
- Origem: <https://github.com/nyanmisaka/ffmpeg-rockchip> (fork do FFmpeg com MPP/RGA), build estático
  aarch64 distribuído por `MarcA711/Rockchip-FFmpeg-Builds` (release 7.1-1), espelhado por nós em
  `https://cast.flue.live/downloads/runtime/ffmpeg-rockchip-arm64-7.1.1`
  (SHA-256 `6485402228ae8cf80d7993d9cfa007873222728d0a1359720e0f694a62e75ab2`).
- Licença: **GPLv3** (configuração `--enable-gpl --enable-version3 --enable-rkmpp --enable-rkrga`).
  Vale a mesma obrigação de fonte correspondente acima; quando a aceleração é instalada, o app exibe
  versão, licença e link da fonte.
- Componentes das bibliotecas ligadas: Rockchip MPP e RGA (Apache-2.0, origem
  <https://github.com/rockchip-linux/mpp> e `rk-mirrors`), embutidas de forma estática no binário.
- A licença comercial do CastDeck **não** cobre esse FFmpeg.

### libsignal — MIT (cadeia do Baileys)

- No lock atual, `libsignal 7.0.0` (WhiskeySockets/Baileys) é **MIT**, não GPL-3.0.
- A documentação anterior citava `libsignal 6.0.0` GPL-3.0; isso está **desatualizado**.
- Baileys e `libsignal` são MIT; manter os avisos de copyright. O WhatsApp é serviço de terceiro
  e seu uso está sujeito aos termos do WhatsApp/Meta.

### sharp / libvips — não usado no lock atual

- `sharp`/`libvips` **não** estão nas dependências atuais do CastDeck; a menção anterior era de
  uma versão antiga. Se voltarem a ser usados, revisar Apache-2.0/LGPL-3.0 e avisos.

### NDI — runtime externo (Vizrt/NewTek)

- O CastDeck **não redistribui** o NDI SDK (headers, `libndi`, `Processing.NDI.Lib.x64.dll`).
- A função NDI usa `castdeck-ndi.exe`, que carrega o runtime instalado pelo usuário
  (NDI Tools/Runtime 6.3+). O uso do NDI está sujeito à licença e às marcas da Vizrt/NewTek.
- A licença comercial do CastDeck não sublicencia NDI; empresas que distribuírem NDI precisam
  da licença Vizrt/NewTek delas.
- Ver [`licenses/components/NDI.txt`](licenses/components/NDI.txt).

### AirPlay — GPL-3.0-or-later (bridge separado)

- `castdeck-airplay` (`native/airplay-bridge`) e `rust-airplay 0.3.2` são **GPL-3.0-or-later**.
- A fonte correspondente está em `native/airplay-bridge` e no pacote de fonte; o texto GPL está
  em `licenses/GPL-3.0-or-later.txt`.
- O bridge é processo separado e compatível com a AGPL do app; a licença comercial **não**
  cobre o bridge.
- AirPlay é marca da Apple; o CastDeck não é certificado pela Apple.
- Ver [`licenses/components/AirPlay.txt`](licenses/components/AirPlay.txt).

### CEF / CefSharp / .NET — BSD-3-Clause / MIT

- `browser-host-cef` distribui CefSharp 156, CEF/Chromium e runtime .NET 8.
- CefSharp e CEF/Chromium são BSD-3-Clause; .NET é MIT. Incluir os textos/avisos no pacote e no
  instalador; a licença comercial do CastDeck não cobre esses componentes.

### Modelos de fala

| Modelo | Licença | Obrigação |
|---|---|---|
| Whisper ggml (`ggerganov/whisper.cpp`) | MIT | Incluir copyright/licença; baixado em runtime |
| Parakeet pt-BR ONNX (`calneymgp/...`) | **CC-BY-4.0** | **Atribuição visível** ao autor/modelo e link; permitido uso comercial com atribuição |

Detalhes em [`licenses/components/Whisper-models.txt`](licenses/components/Whisper-models.txt) e
[`licenses/components/Parakeet-model.txt`](licenses/components/Parakeet-model.txt).

### MediaPipe / RNNoise

- MediaPipe Tasks Vision e modelos `.tflite`: Apache-2.0 (Google).
- RNNoise/@jitsi/rnnoise-wasm: BSD-3-Clause/Apache-2.0 (Xiph.Org/Jean-Marc Valin).
- Textos em `licenses/components/`.

### Longpipe

- Longpipe SDK (0.0.23) e pesos `model_small`/`model_landmark_mesh` (f16+f32): MIT (Sam Bhattacharyya),
  incluindo os pesos dos modelos. Vendorizado em `public/vendor/longpipe/` — nada é baixado da CDN do
  Longpipe em tempo de execução (o app continua 100% local).
- Proveniência dos dados de treino: <https://longpipe.dev/docs/licensing>.
- Textos em `licenses/components/Longpipe.txt` e `public/vendor/longpipe/LICENSE`.

### Node.js

- MIT; o launcher embute o runtime via pkg. Incluir licença do Node e avisos das dependências.
- Texto: [`licenses/Node-MIT.txt`](licenses/Node-MIT.txt).

## O que o instalador/app devem exibir

- Licença AGPL do CastDeck + link para o fonte.
- `THIRD-PARTY-NOTICES.md` e `licenses/` acessíveis offline.
- Atribuição do Parakeet (CC-BY-4.0) visível na tela de legendas/Sobre.
- Link para a fonte do FFmpeg e oferta de fonte.
- Aviso de que a licença comercial não cobre terceiros nem marcas.

## Arquivos de licença (índice)

- `licenses/AGPL-3.0.txt`, `GPL-3.0.txt`, `GPL-3.0-or-later.txt`, `LGPL-3.0.txt`
- `licenses/Apache-2.0.txt`, `MIT.txt`, `BSD-3-Clause.txt`, `ISC.txt`, `MPL-2.0.txt`
- `licenses/Unlicense.txt`, `CC-BY-4.0.txt`, `OFL-1.1.txt`, `Zlib.txt`, `0BSD.txt`, `Unicode-3.0.txt`
- `licenses/BlueOak-1.0.0.txt`, `CDLA-Permissive-2.0.txt`
- `licenses/npm-dependencies.txt`, `licenses/rust-dependencies.txt`
- `licenses/components/` (FFmpeg, cloudflared, MediaMTX, yt-dlp, Node, MediaPipe, RNNoise, Whisper,
  Parakeet, NDI, AirPlay, CEF, OMT, Inter, web vendor)

## Contato

Correções de atribuição ou licença: **https://cast.flue.live**.
