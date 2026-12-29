<div align="center">

<img src="https://cast.flue.live/assets/img/icon.png" width="92" alt="CastDeck Local">

# CastDeck Local

**Seu estúdio de live no seu computador — com a videochamada no centro.**

Uma alternativa ao StreamYard para quem quer convidados por link, cenas profissionais, gravação local e
multistream sem depender de uma assinatura na nuvem.

[![Licença: AGPL-3.0-or-later](https://img.shields.io/badge/licen%C3%A7a-AGPL--3.0--or--later-7c5cff)](LICENSE)
[![Plataformas](https://img.shields.io/badge/plataformas-Windows%20%C2%B7%20Linux%20%C2%B7%20macOS%20%C2%B7%20Android-6f42c1)](#downloads)
[![Node](https://img.shields.io/badge/Node-%E2%89%A520-339933)](package.json)
[![CI](https://github.com/aloproducao2/castdeck-local/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/aloproducao2/castdeck-local/actions/workflows/ci.yml)
[![PRs](https://img.shields.io/badge/PRs-bem--vindos-22c55e)](CONTRIBUTING.md)

[**Baixar**](https://cast.flue.live/downloads.html) ·
[**Alternativa ao StreamYard**](docs/streamyard-alternative.pt-BR.md) ·
[**Documentação**](docs/DOCUMENTACAO.md) ·
[**English**](README.md) · [**Apoie o projeto**](https://apoia.se/casdecklocal) · [**Español**](README.es.md)

<a href="https://www.producthunt.com/products/castdeck-local?embed=true&amp;utm_source=badge-featured&amp;utm_medium=badge&amp;utm_campaign=badge-castdeck-local" target="_blank" rel="noopener noreferrer"><img alt="CastDeck Local - Your free, open-source alternative to StreamYard | Product Hunt" width="250" height="54" src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1301120&amp;theme=light&amp;t=1793684308962"></a>

<a href="https://cast.flue.live"><img src="docs/assets/castdeck-cover.png" alt="CastDeck Local — estúdio profissional de live streaming local" width="100%"></a>

</div>

![CastDeck Local — estúdio com convidados e mesa de corte](https://cast.flue.live/assets/img/estudio-grade.png)

## Veja em ação

<video src="https://github.com/user-attachments/assets/7455ce9a-0296-40bb-a820-5017151b8f1f" controls preload="metadata" playsinline width="100%"></video>

> Se o player não iniciar, aperte play ou abra o MP4 abaixo.

[![▶ Assistir à demonstração](https://cast.flue.live/assets/img/video-comercial-pt.jpg)](https://cast.flue.live/assets/video/castdeck-comercial-pt.mp4)

*Um tour rápido pelo estúdio, convidados no navegador, layouts e multistream.*

[Baixar/abrir o vídeo em MP4](https://cast.flue.live/assets/video/castdeck-comercial-pt.mp4)

## Por que o CastDeck

O CastDeck nasceu de uma ideia simples: **a videochamada é o coração da live**, mas o estúdio não precisa
estar na nuvem. Você abre o CastDeck no seu PC, convida as pessoas por um link e opera tudo — câmeras,
áudio, cenas, GC, replay e transmissão — no mesmo lugar.

| | Estúdios na nuvem | **CastDeck Local** |
|---|---|---|
| Onde o vídeo é composto | servidor do fornecedor | **no seu computador** |
| Convidados | conta/app do serviço | **navegador, sem instalar** |
| Gravação | conforme o plano | **local, em MP4** |
| Saídas | plataformas do plano | **RTMP/RTMPS/SRT para onde quiser** |
| Vertical 9:16 | add-on/plano | **simultâneo e independente** |
| Custo | assinatura | **gratuito e aberto (AGPL-3.0-or-later)** |
| Código | fechado | **auditável e modificável** |

> StreamYard é uma marca de seus respectivos donos. Esta é uma comparação independente, sem afiliação.

## Videochamada em primeiro lugar

- **Convide por link.** O convidado entra pelo Chrome/Edge no celular ou PC, sem criar conta e sem instalar.
- **Mix-minus de verdade.** Cada pessoa ouve o programa sem ouvir a própria voz; o host conversa naturalmente.
- **O convidado vê o programa.** Ele acompanha a cena no ar, não só a própria câmera.
- **Host e convidados no palco**, com layouts de 1 a 4+ e troca por clique, prévia/PGM e mesa de corte com T-bar.
- **Compartilhamento de tela, aba e mídia** para entrevistas, aulas, podcasts e coberturas.
- **Modo vertical 9:16** com layout próprio e gravação separada, para TikTok/Reels/Shorts.

## No ar em 1 minuto

1. **Baixe e abra** o CastDeck (Windows, Linux, macOS ou Android).
2. Crie um estúdio e clique em **Convidar** — copie o link e envie.
3. Cadastre seus destinos (YouTube, Twitch, Facebook, RTMP/SRT) e clique em **Transmitir**.

Sem login, sem cartão e sem mensalidade. FFmpeg e cloudflared já vêm embutidos no executável.

## Recursos que fazem diferença

| 🎥 **Produção** | 🎙️ **Áudio** | 📺 **Entrega** |
|---|---|---|
| Cenas, layouts e transições | Mixer com faders e VU em dBFS | Multistream RTMP/RTMPS/SRT |
| Prévia e PGM independentes | Mix-minus e redução de ruído | Gravação MP4 local ilimitada |
| GC de telejornal e banners | Buses A–G e monitoramento | 16:9 e 9:16 ao mesmo tempo |
| Replay & VAR com IN/OUT | Música, mídia e jingles | Replay, stinger e câmera lenta |
| Overlays e galeria de imagens | Talkback e convidados | Controle remoto pelo celular |
| Legendas ao vivo e Libras 3D (Whisper/Parakeet + VLibras) | Áudio inteligente (pessoas primeiro) | Android como câmera/controle |

## Comparativo honesto

**StreamYard** é uma ótima escolha quando você quer uma sala na nuvem, com zero instalação e suporte do
fornecedor. O **CastDeck** é para quem quer outra coisa:

| Pergunta | StreamYard (SaaS) | CastDeck Local |
|---|---|---|
| Quero processar e gravar no meu PC | não | **sim** |
| Quero convidados sem conta/app | sim | **sim** |
| Quero multistream sem depender de plano | plano | **sim** |
| Quero código aberto e auditável | não | **sim** |
| Quero suporte oficial 24/7 | sim | **comunidade** |
| Quero abrir e usar sem instalar nada | sim | **app local (ou Android)** |

**Escolha o CastDeck se** privacidade, custo previsível, gravação local, vertical simultâneo e controle do
código importam. **Escolha o StreamYard se** você precisa de uma operação 100% gerenciada, suporte
contratual e não quer administrar um computador.

Leia o estudo completo: [**CastDeck como alternativa ao StreamYard**](docs/streamyard-alternative.pt-BR.md)
(também em [English](docs/streamyard-alternative.en.md) e [Español](docs/streamyard-alternative.es.md)).

## Downloads

| Sistema | Como obter |
|---|---|
| **Windows 10/11 x64** | [cast.flue.live/downloads.html](https://cast.flue.live/downloads.html) |
| **Android 8+** | APK oficial no site |
| **Linux x64/arm64** | binário/AppImage no site |
| **macOS Intel/Apple Silicon** | binário no site |

> macOS não assinado: na primeira abertura use **clique direito → Abrir**.
> Requisitos: Windows 10/11, Linux ou macOS; Chrome/Edge para a interface; 8 GB de RAM recomendados.

## Como funciona

```text
Navegador do host ──HTTP/WS──► Servidor local (Node) ──► FFmpeg ──► YouTube/Twitch/RTMP
        │                               │
        │ WebRTC                        ├─ convidados (navegador, mix-minus)
        ▼                               ├─ MediaMTX (RTMP/SRT de drones/câmeras)
   Canvas/Compositor ◄── cenas, GC, overlays, replay
```

- **Servidor local** Express/WebSocket em `127.0.0.1`/LAN.
- **WebRTC** para convidados, com TURN opcional para NAT difícil.
- **FFmpeg** para composição/gravação/RTMP; **MediaMTX** para ingestão.
- **Interface web sem framework**, servida pelo próprio app.

## Privacidade e segurança

O vídeo e o áudio do estúdio ficam no seu dispositivo. O app consulta o site apenas para verificar
atualizações; não envia o conteúdo da live para o CastDeck. Leia [`SECURITY.md`](SECURITY.md) e
[`PRIVACY.md`](PRIVACY.md). Para vulnerabilidades, use o canal privado — não abra issue pública.

## Apoie o projeto

O CastDeck é gratuito e independente. Se ele ajuda sua produção, você pode apoiar pelo
[Apoia.se](https://apoia.se/casdecklocal) — isso ajuda a cobrir servidores, aparelhos e tempo de desenvolvimento.

## Acessibilidade & Libras Automática (VLibras)

O CastDeck conta com **Libras Automática** — tradução em tempo real da fala/legenda em Português para Língua Brasileira de Sinais (Libras), com intérpretes 3D (**Ícaro, Hosana e Guga**) no Programa 16:9 e no Vertical 9:16 com modo cartão ou recorte transparente.

Este recurso é construído sobre o projeto aberto [**VLibras**](https://vlibras.gov.br) (**LGPL-3.0**):
- Repositórios oficiais no GitHub: [**github.com/spbgovbr-vlibras**](https://github.com/spbgovbr-vlibras)
- Agradecimento especial aos criadores e mantenedores do VLibras: **LAViD — Laboratório de Aplicações de Vídeo Digital (UFPB)**, **Secretaria de Governo Digital / Ministério da Gestão e da Inovação em Serviços Públicos (MGI)**, **MDHC** e **RNP**, por disponibilizarem essa tecnologia aberta e gratuita de acessibilidade para todo o Brasil.

## Agradecimentos e tecnologias utilizadas

O CastDeck Local só existe graças ao trabalho de toda a comunidade open-source. Nosso agradecimento a todos os criadores e mantenedores dos projetos, bibliotecas e modelos usados no estúdio:

- **Acessibilidade em Libras:** [**VLibras**](https://github.com/spbgovbr-vlibras) (MGI / LAViD-UFPB, LGPL-3.0)
- **Mídia, transmissão e ingestão:** [**FFmpeg**](https://ffmpeg.org) (GPLv3), [**ffmpeg-rockchip**](https://github.com/nyanmisaka/ffmpeg-rockchip) / Rockchip MPP & RGA, [**MediaMTX**](https://github.com/bluenviron/mediamtx) (MIT), [**cloudflared**](https://github.com/cloudflare/cloudflared) (Apache-2.0), [**yt-dlp**](https://github.com/yt-dlp/yt-dlp) (Unlicense), [**Open Media Transport / libomt**](https://github.com/openmediatransport) (MIT), [**rust-airplay**](https://github.com/h2337/rust-airplay) (GPL-3.0-or-later) e [**NDI Tools / Runtime**](https://ndi.video) (runtime externo do usuário)
- **Reconhecimento de fala, IA visual e áudio:** [**whisper.cpp / ggml**](https://github.com/ggerganov/whisper.cpp) (MIT), **Nvidia Nemotron & Parakeet pt-BR** (CC-BY-4.0), [**ONNX Runtime**](https://onnxruntime.ai) (MIT), [**MediaPipe Tasks Vision**](https://developers.google.com/mediapipe) (Apache-2.0), [**RNNoise / Jitsi WASM**](https://gitlab.xiph.org/xiph/rnnoise) (BSD-3-Clause) e [**Longpipe SDK**](https://longpipe.dev) (MIT)
- **Runtime, desktop e mobile:** [**Node.js**](https://nodejs.org) (MIT), **Express** e **ws**, [**Baileys**](https://github.com/WhiskeySockets/Baileys) e **libsignal** (MIT), [**CefSharp / Chromium / CEF**](https://cefsharp.github.io) (BSD-3-Clause), **.NET 8** (MIT), **ecossistema Tauri / Rust**, **NanoHTTPD / JSch** (Android), fonte **Inter** (SIL OFL 1.1) e assinatura gratuita de código via [**SignPath.io / SignPath Foundation**](https://signpath.io)

## Licença e comunidade

O CastDeck é **software livre sob AGPL-3.0-or-later**, com **licença comercial opcional** para quem precisa
incorporar o código em produto fechado. Componentes de terceiros mantêm suas licenças; consulte
[`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md) e [`licenses/`](licenses/).

- [`CONTRIBUTING.md`](CONTRIBUTING.md) — CLA e regras de contribuição
- [`CLA.md`](CLA.md) — acordo de contribuição
- [`TRADEMARK.md`](TRADEMARK.md) — uso da marca
- [`SOURCE-OFFER.md`](SOURCE-OFFER.md) — código-fonte correspondente
- [`COMMERCIAL-LICENSE.md`](COMMERCIAL-LICENSE.md) — licença comercial

> **Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org).** Veja [SIGNING.md](SIGNING.md).

## Status

**Versão 2.2.2** — transmissão local-first com convidados no navegador, cenas personalizáveis, atalhos OBS/vMix, API/Companion, legendas ao vivo, **Libras Automática em 3D (integrada ao [VLibras](https://github.com/spbgovbr-vlibras))**, **Cast AR (Estúdio Virtual 3D a 60 fps com modo esportivo unificado e edição livre em 2D/3D)**, RTMP avançado por destino e Vertical 9:16 simultâneo. Inclui fallback automático das legendas no Windows, áudio por bus multi-idioma e DMG universal para macOS. Binários na página de [releases](https://github.com/aloproducao2/castdeck-local/releases).
