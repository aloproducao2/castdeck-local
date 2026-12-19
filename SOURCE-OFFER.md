# CÃ³digo-fonte correspondente (AGPL-3.0-or-later)

O CastDeck Ã© software livre sob a **GNU Affero General Public License, versÃ£o 3 ou posterior**
(`AGPL-3.0-or-later`). Quem recebe um binÃ¡rio tem direito ao **cÃ³digo-fonte correspondente**
Ã quela versÃ£o; quem usa uma versÃ£o modificada oferecida como serviÃ§o pela rede tambÃ©m tem
direito ao cÃ³digo dessa versÃ£o (seÃ§Ã£o 13). Uso interno, sem distribuir e sem oferecer o serviÃ§o
pela rede a terceiros, nÃ£o obriga a publicar modificaÃ§Ãµes.

## Onde obter

- RepositÃ³rio: **https://github.com/aloproducao2/castdeck-local**
- PÃ¡gina oficial: **https://cast.flue.live/downloads/source/**
- VersÃ£o desta Ã¡rvore: `2.1.84`
- Pacote de fonte: `castdeck-2.1.84-source.zip` (gerado por `git archive` do mesmo commit/tag)

Cada pacote inclui, no mÃ­nimo:

- cÃ³digo do servidor, interface web, launcher desktop e app Android;
- scripts de build necessÃ¡rios para gerar os binÃ¡rios correspondentes;
- `LICENSE`, `NOTICE`, `COMMERCIAL-LICENSE.md`, `CONTRIBUTING.md`, `TRADEMARK.md`;
- `THIRD-PARTY-NOTICES.md` e a pasta `licenses/` dos componentes redistribuÃ­dos;
- instruÃ§Ãµes de build no `README.md`/`BUILDING.md`;
- versÃ£o, commit/tag e SHA-256 do pacote publicado.

## Oferta por escrito

Enquanto a pÃ¡gina oficial nÃ£o estiver no ar, esta Ã© a oferta por escrito, vÃ¡lida por **trÃªs anos** a partir
da data da distribuiÃ§Ã£o do binÃ¡rio:

> Miguel Kallemback / flue.live oferece, pelo mesmo preÃ§o do download (gratuito), o cÃ³digo-fonte
> correspondente Ã  versÃ£o distribuÃ­da do CastDeck. A fonte pode ser obtida em
> https://cast.flue.live/downloads/source/ ou solicitada pelo contato do site.

VersÃ£o desta Ã¡rvore: `2.1.84`. Tag `v2.1.84`, pacote de fonte `castdeck-2.1.84-source.zip` (gerado por
`git archive` deste commit). O SHA-256, o tamanho e a data do pacote publicado sÃ£o registrados na release do
GitHub (`https://github.com/aloproducao2/castdeck-local/releases`) e na pÃ¡gina de fonte no momento da publicaÃ§Ã£o.

## Componentes de terceiros

O pacote de fonte do CastDeck cobre o **cÃ³digo original** e os scripts de build. Componentes redistribuÃ­dos
mantÃªm suas prÃ³prias licenÃ§as e fontes:

- **FFmpeg** (GPLv3, conforme a build usada): fonte correspondente e configuraÃ§Ã£o de build devem ser
  disponibilizadas junto ou por oferta especÃ­fica;
- **libsignal** (GPLv3, via Baileys): fonte correspondente/anÃ¡lise GPL; a licenÃ§a comercial nÃ£o cobre;
- **sharp/libvips** (Apache-2.0/LGPLv3): avisos e possibilidade de relink/uso da biblioteca;
- **cloudflared** (Apache-2.0): fonte no projeto oficial;
- **MediaMTX** (MIT): fonte no projeto oficial;
- **yt-dlp** (Unlicense): fonte no projeto oficial;
- **MediaPipe/RNNoise** (Apache-2.0/BSD-3): fonte nos projetos oficiais;
- **Whisper ggml** (MIT) e **Parakeet pt-BR** (CC-BY-4.0): modelos e atribuiÃ§Ã£o em `licenses/components/`;
- **Node.js** (MIT) e dependÃªncias npm/Rust: avisos em `THIRD-PARTY-NOTICES.md` e `licenses/`.

A AGPL do CastDeck nÃ£o relicencia esses componentes. O NDI SDK/runtime nÃ£o Ã© redistribuÃ­do (o usuÃ¡rio instala o NDI Tools); o bridge AirPlay Ã© GPL-3.0-or-later e sua fonte estÃ¡ em native/airplay-bridge.

## ModificaÃ§Ãµes

Se o binÃ¡rio distribuÃ­do contiver patches locais, o cÃ³digo-fonte publicado deve incluir esses patches e os
scripts para reproduzir o binÃ¡rio. NÃ£o remova avisos de copyright.

## Contato

DÃºvidas sobre fonte, licenÃ§a comercial ou marca: **https://cast.flue.live**.

