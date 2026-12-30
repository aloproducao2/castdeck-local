<div align="center">

<img src="https://cast.flue.live/assets/img/icon.png" width="92" alt="CastDeck Local">

# CastDeck Local

**Tu estudio de directo en tu propia computadora — con la videollamada en el centro.**

Una alternativa a StreamYard para quien quiere invitados por enlace, escenas profesionales, grabación local
y multistream sin depender de una suscripción en la nube.

[![Licencia: AGPL-3.0-or-later](https://img.shields.io/badge/licencia-AGPL--3.0--or--later-7c5cff)](LICENSE)
[![Plataformas](https://img.shields.io/badge/plataformas-Windows%20%C2%B7%20Linux%20%C2%B7%20macOS%20%C2%B7%20Android-6f42c1)](#descargas)
[![Node](https://img.shields.io/badge/Node-%E2%89%A520-339933)](package.json)
[![CI](https://github.com/aloproducao2/castdeck-local/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/aloproducao2/castdeck-local/actions/workflows/ci.yml)
[![PRs](https://img.shields.io/badge/PRs-bienvenidos-22c55e)](CONTRIBUTING.md)

[**Descargar**](https://cast.flue.live/downloads.html) ·
[**Alternativa a StreamYard**](docs/streamyard-alternative.es.md) ·
[**Documentación**](docs/DOCUMENTACAO.md) ·
[**Português**](README.pt.md) · [**Apoya el proyecto**](https://apoia.se/casdecklocal) · [**English**](README.md)

<a href="https://www.producthunt.com/products/castdeck-local?embed=true&amp;utm_source=badge-featured&amp;utm_medium=badge&amp;utm_campaign=badge-castdeck-local" target="_blank" rel="noopener noreferrer"><img alt="CastDeck Local - Your free, open-source alternative to StreamYard | Product Hunt" width="250" height="54" src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1301120&amp;theme=light&amp;t=1793684308962"></a>

<a href="https://cast.flue.live"><img src="docs/assets/castdeck-cover.png" alt="CastDeck Local — estudio profesional de live streaming local" width="100%"></a>

</div>

![CastDeck Local — estudio con invitados y mesa de corte](https://cast.flue.live/assets/img/estudio-grade.png)

## Míralo en acción

<video src="https://github.com/user-attachments/assets/ff745103-c1c8-4771-8d13-c46e40b909d1" controls preload="metadata" playsinline width="100%"></video>

> Si el reproductor no inicia, pulsa play o abre el MP4 abajo.

[![▶ Ver la demostración](https://cast.flue.live/assets/img/video-comercial-es.jpg)](https://cast.flue.live/assets/video/castdeck-comercial-es.mp4)

*Un recorrido rápido por el estudio, invitados en el navegador, layouts y multistream.*

[Descargar/abrir el video en MP4](https://cast.flue.live/assets/video/castdeck-comercial-es.mp4)

## Por qué CastDeck

CastDeck parte de una idea simple: **la videollamada es el corazón del directo**, pero el estudio no tiene
que estar en la nube. Abre CastDeck en tu PC, invita a las personas con un enlace y opera todo —cámaras,
audio, escenas, gráficos, replay y transmisión— desde un solo lugar.

| | Estudios en la nube | **CastDeck Local** |
|---|---|---|
| Dónde se compone el vídeo | servidores del proveedor | **tu computadora** |
| Invitados | cuenta/app del servicio | **navegador, sin instalar** |
| Grabación | según el plan | **MP4 local** |
| Salidas | plataformas del plan | **RTMP/RTMPS/SRT donde quieras** |
| Vertical 9:16 | extra/plan | **simultáneo e independiente** |
| Coste | suscripción | **gratis y abierto (AGPL-3.0-or-later)** |
| Código | propietario | **auditable y modificable** |

> StreamYard es una marca de sus respectivos propietarios. Esta es una comparación independiente, sin
> afiliación.

## La videollamada primero

- **Invita por enlace.** El invitado entra desde Chrome/Edge en el móvil o PC, sin crear cuenta ni instalar.
- **Mix-minus real.** Cada persona escucha el programa sin oír su propia voz; la conversación fluye.
- **El invitado ve el programa.** Sigue la escena en vivo, no solo su propia cámara.
- **Anfitrión + invitados en el escenario**, con layouts de 1 a 4+ y cambio con un clic.
- **Compartir pantalla, pestaña y medios** para entrevistas, clases, podcasts y coberturas.
- **Modo vertical 9:16** con layout propio y grabación separada para TikTok/Reels/Shorts.

## En el aire en un minuto

1. **Descarga y abre** CastDeck (Windows, Linux, macOS o Android).
2. Crea un estudio y pulsa **Invitar** — copia el enlace y envíalo.
3. Añade tus destinos (YouTube, Twitch, Facebook, RTMP/SRT) y pulsa **Transmitir**.

Sin login, sin tarjeta y sin mensualidad. FFmpeg y cloudflared vienen incluidos en el ejecutable.

## Funciones que marcan la diferencia

| 🎥 **Producción** | 🎙️ **Audio** | 📺 **Entrega** |
|---|---|---|
| Escenas, layouts y transiciones | Mezclador con faders y VU en dBFS | Multistream RTMP/RTMPS/SRT |
| Preview y PGM independientes | Mix-minus y reducción de ruido | Grabación MP4 local ilimitada |
| GC de telediario y banners | Buses A–G y monitorización | 16:9 y 9:16 al mismo tiempo |
| Replay & VAR con IN/OUT | Música, medios y jingles | Replay, stinger y cámara lenta |
| Overlays y galería de imágenes | Talkback e invitados | Control remoto desde el móvil |
| Subtítulos en vivo y Libras 3D (Whisper/Parakeet + VLibras) | Audio inteligente (personas primero) | Android como cámara/control |

## Comparación honesta

**StreamYard** es una gran opción cuando quieres una sala totalmente gestionada en la nube, sin instalación y
con soporte del proveedor. **CastDeck** propone otro equilibrio:

| Pregunta | StreamYard (SaaS) | CastDeck Local |
|---|---|---|
| Quiero procesar y grabar en mi PC | no | **sí** |
| Quiero invitados sin cuenta/app | sí | **sí** |
| Quiero multistream sin límites de plan | plan | **sí** |
| Quiero código abierto y auditable | no | **sí** |
| Quiero soporte oficial 24/7 | sí | **comunidad** |
| Quiero usarlo sin instalar nada | sí | **app local (o Android)** |

**Elige CastDeck si** te importan privacidad, coste previsible, grabación local, vertical simultáneo y
control del código. **Elige StreamYard si** necesitas una operación totalmente gestionada, soporte
contractual y no quieres administrar una computadora.

Lee el análisis completo: [**CastDeck como alternativa a StreamYard**](docs/streamyard-alternative.es.md)
(también en [Português](docs/streamyard-alternative.pt-BR.md) e [English](docs/streamyard-alternative.en.md)).

## Descargas

| Sistema | Cómo obtenerlo |
|---|---|
| **Windows 10/11 x64** | [cast.flue.live/downloads.html](https://cast.flue.live/downloads.html) |
| **Android 8+** | APK oficial en el sitio |
| **Linux x64/arm64** | binario/AppImage en el sitio |
| **macOS Intel/Apple Silicon** | binario en el sitio |

> macOS sin firmar: en el primer inicio usa **clic derecho → Abrir**.
> Requisitos: Windows 10/11, Linux o macOS; Chrome/Edge para la interfaz; 8 GB de RAM recomendados.

## Cómo funciona

```text
Navegador del anfitrión ──HTTP/WS──► Servidor local (Node) ──► FFmpeg ──► YouTube/Twitch/RTMP
          │                                  │
          │ WebRTC                           ├─ invitados (navegador, mix-minus)
          ▼                                  ├─ MediaMTX (RTMP/SRT de drones/cámaras)
   Canvas/Compositor ◄── escenas, gráficos, overlays, replay
```

- **Servidor local** Express/WebSocket en `127.0.0.1`/LAN.
- **WebRTC** para invitados, con TURN opcional para NAT difícil.
- **FFmpeg** para composición/grabación/RTMP; **MediaMTX** para ingesta.
- **Interfaz web sin framework**, servida por la propia app.

## Privacidad y seguridad

El vídeo y el audio del estudio permanecen en tu dispositivo. La app consulta el sitio solo para verificar
actualizaciones; no envía el contenido del directo a CastDeck. Lee [`SECURITY.md`](SECURITY.md) y
[`PRIVACY.md`](PRIVACY.md). Para vulnerabilidades, usa el canal privado — no abras un issue público.

## Apoya el proyecto

CastDeck es gratuito e independiente. Si te ayuda en tu producción, puedes apoyar el proyecto en
[Apoia.se](https://apoia.se/casdecklocal) — ayuda a cubrir servidores, dispositivos y tiempo de desarrollo.

## Accesibilidad y Libras (VLibras)

CastDeck incluye **Libras Automática** — traducción en tiempo real de voz y subtítulos en portugués a Lengua de Señas Brasileña (Libras) mediante intérpretes 3D (**Ícaro, Hosana y Guga**) en Programa 16:9 y Vertical 9:16 con recorte transparente.

Esta función se apoya en el proyecto abierto [**VLibras**](https://vlibras.gov.br) (**LGPL-3.0**):
- Repositorios oficiales en GitHub: [**github.com/spbgovbr-vlibras**](https://github.com/spbgovbr-vlibras)
- Agradecimiento especial a los creadores y mantenedores de VLibras: **LAViD (UFPB)**, **Secretaria de Governo Digital / MGI**, **MDHC** y **RNP** por hacer accesible la lengua de señas en software libre.

## Agradecimientos y tecnologías utilizadas

CastDeck Local es posible gracias a una gran comunidad open-source. Gracias a todos los creadores y mantenedores de las herramientas, bibliotecas y modelos utilizados en el estudio:

- **Accesibilidad:** [**VLibras**](https://github.com/spbgovbr-vlibras) (MGI / LAViD-UFPB, LGPL-3.0)
- **Multimedia, streaming e ingesta:** [**FFmpeg**](https://ffmpeg.org) (GPLv3), [**ffmpeg-rockchip**](https://github.com/nyanmisaka/ffmpeg-rockchip) / Rockchip MPP & RGA, [**MediaMTX**](https://github.com/bluenviron/mediamtx) (MIT), [**cloudflared**](https://github.com/cloudflare/cloudflared) (Apache-2.0), [**yt-dlp**](https://github.com/yt-dlp/yt-dlp) (Unlicense), [**Open Media Transport / libomt**](https://github.com/openmediatransport) (MIT), [**rust-airplay**](https://github.com/h2337/rust-airplay) (GPL-3.0-or-later) y [**NDI Tools / Runtime**](https://ndi.video) (runtime externo)
- **Voz, visión por IA y audio:** [**whisper.cpp / ggml**](https://github.com/ggerganov/whisper.cpp) (MIT), **Nvidia Nemotron & Parakeet pt-BR** (CC-BY-4.0), [**ONNX Runtime**](https://onnxruntime.ai) (MIT), [**MediaPipe Tasks Vision**](https://developers.google.com/mediapipe) (Apache-2.0), [**RNNoise / Jitsi WASM**](https://gitlab.xiph.org/xiph/rnnoise) (BSD-3-Clause) y [**Longpipe SDK**](https://longpipe.dev) (MIT)
- **Runtime, escritorio y móvil:** [**Node.js**](https://nodejs.org) (MIT), **Express** y **ws**, [**Baileys**](https://github.com/WhiskeySockets/Baileys) y **libsignal** (MIT), [**CefSharp / Chromium / CEF**](https://cefsharp.github.io) (BSD-3-Clause), **.NET 8** (MIT), **Tauri / Rust**, **NanoHTTPD / JSch** (Android), fuente **Inter** (SIL OFL 1.1) y firma de código gratuita de [**SignPath.io / SignPath Foundation**](https://signpath.io)

## Licencia y comunidad

CastDeck es **software libre bajo AGPL-3.0-or-later**, con una **licencia comercial opcional** para incorporar
el código en productos propietarios. Los componentes de terceros mantienen sus licencias; consulta
[`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md) y [`licenses/`](licenses/).

- [`CONTRIBUTING.md`](CONTRIBUTING.md) — CLA y reglas de contribución
- [`CLA.md`](CLA.md) — acuerdo de contribución
- [`TRADEMARK.md`](TRADEMARK.md) — uso de la marca
- [`SOURCE-OFFER.md`](SOURCE-OFFER.md) — código fuente correspondiente
- [`COMMERCIAL-LICENSE.md`](COMMERCIAL-LICENSE.md) — licencia comercial

## Estado

**Versión 2.2.3** — transmisión local-first con invitados en el navegador, escenas configurables, API/Companion, subtítulos en vivo, **Libras Automática en 3D (basada en [VLibras](https://github.com/spbgovbr-vlibras))**, **Cast AR (Estudio Virtual 3D a 60 fps con modo deportivo unificado y edición libre en 2D/3D)**, RTMP avanzado por destino y Vertical 9:16 simultáneo. Incluye fallback automático de subtítulos en Windows, audio por bus multiidioma y DMG universal para macOS. Binarios en la página de [releases](https://github.com/aloproducao2/castdeck-local/releases).
