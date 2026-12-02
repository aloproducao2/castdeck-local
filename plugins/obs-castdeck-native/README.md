# CastDeck PGM Source — plugin nativo para OBS

Plugin **nativo** para OBS Studio, feito a partir do **OBS Plugin Template** oficial.

Adiciona em **Ferramentas → CastDeck PGM Source...** um diálogo para escolher o estúdio e criar
uma Browser Source 1920×1080/60 com o Programa do CastDeck, áudio e PGM vertical opcional.

## Requisitos

- Windows 10/11;
- OBS Studio 31+ (testado com 31.1.1);
- CastDeck aberto em `http://127.0.0.1:3000` (ou ajuste o servidor no diálogo).

## Instalar

1. Feche o OBS.
2. Execute `CastDeck-OBS-PGM-1.0.0-Setup.exe`.
3. Abra o OBS.
4. **Ferramentas → CastDeck PGM Source...**
5. Escolha o estúdio e clique OK.

O plugin instala em:

```text
C:\ProgramData\obs-studio\plugins\castdeck-pgm\
```

com a estrutura atual do OBS:

```text
castdeck-pgm\
├─ castdeck-pgm.dll
└─ data\locale\en-US.ini
```

## O que o diálogo faz

- consulta `/api/studios`;
- lista os estúdios abertos no CastDeck;
- escolhe PGM 16:9 ou PGM vertical 9:16;
- configura largura, altura e FPS;
- inclui áudio do programa;
- cria ou atualiza a Browser Source;
- adiciona ao scene atual e centraliza.

## Build

O projeto usa o template oficial `obs-plugintemplate`, com:

- CMake 3.28–3.30;
- Visual Studio 2022 (C++);
- Windows SDK 10.0.26100;
- `ENABLE_FRONTEND_API=ON`;
- `ENABLE_QT=ON`;
- Qt6 Widgets/Core/Network.

```powershell
cmake --preset windows-x64
cmake --build --preset windows-x64 --config RelWithDebInfo
```

Saída:

```text
build_x64\RelWithDebInfo\castdeck-pgm.dll
```

## Diferença para o script Lua

O projeto `obs-castdeck/` continua disponível como alternativa/fallback. Este é um módulo nativo
`.dll`, carregado pelo OBS, com menu em Ferramentas e código C++/Qt.

## Instalador

O instalador Windows é gerado com **Inno Setup 6** (`installer/CastDeckOBS.iss`) e produz:

```text
dist\CastDeck-OBS-PGM-1.0.0-Setup.exe
```

Ele inclui DLL, locale, README, EGM, licença, atalhos e desinstalador.

## Remover

Use o atalho **Desinstalar CastDeck PGM Source** no Menu Iniciar ou Configurações → Aplicativos. O desinstalador remove a pasta do ProgramData.
