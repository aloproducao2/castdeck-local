# EGM — CastDeck vMix Bridge

> **Status:** implementado em `plugins/vmix-castdeck/`.
> **Objetivo:** receber o PGM do CastDeck no vMix, na mesma máquina, com alta qualidade e
> instalação simples.

## 1. Realidade do vMix

O vMix **não oferece SDK de plugins nativos** como o OBS. A integração oficial para fontes web é:

- **Web Browser input**;
- **API HTTP** em `http://127.0.0.1:8088/api/`;
- função `AddInput` com `Value=Browser|<url>`.

Uma DLL não teria uma API pública estável para se registrar como fonte no vMix. A escolha correta
é um **bridge** instalável que usa a API local.

## 2. Arquitetura

```text
CastDeck (mesmo PC)
  PGM → WebRTC → /out/<studio>?src=pgm
                              │
                              ▼
                    CastDeck vMix Bridge
                              │ AddInput Browser|URL
                              ▼
                    vMix Web Browser input
```

O bridge é um app WinForms nativo (.NET Framework 4.8), sem runtime extra.

## 3. Funcionalidades

- descoberta de estúdios via `/api/studios`;
- PGM 16:9 e 9:16;
- status do vMix;
- adicionar input;
- copiar URL;
- abrir prévia;
- modo headless `--send` para testes.

## 4. Qualidade

- WebRTC local;
- sem RTMP/reencode;
- resolução e FPS definidos no CastDeck;
- áudio do programa no Web Browser input.

## 5. Segurança

- localhost por padrão;
- sem telemetria;
- nenhuma credencial;
- depende do Web Controller habilitado no vMix.

## 6. Instalador

- **Inno Setup 6**;
- instalação por usuário em `%LOCALAPPDATA%\Programs\CastDeck VMix Bridge`;
- atalhos no Menu Iniciar;
- desinstalador;
- sem `.bat`.

## 7. Critérios de aceite

- [x] Exe compilado.
- [x] API `AddInput` testada com servidor mock.
- [x] Instalador Windows gerado.
- [ ] Teste em vMix real (máquina de produção).
- [ ] Ajuste fino de resolução/áudio no input.

## 8. Próximo

- testar em vMix real;
- opcional: presets com o input já criado;
- evoluir para instalador com assinatura digital.
