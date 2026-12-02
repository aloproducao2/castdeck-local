# CastDeck Plugins

## OBS Studio — CastDeck PGM Source (nativo)

- Pasta: [`obs-castdeck-native/`](obs-castdeck-native/)
- Status: **plugin nativo .dll** compilado com o OBS Plugin Template.
- Instalador: [`obs-castdeck-native/dist/CastDeck-OBS-PGM-1.0.0-Setup.exe`](obs-castdeck-native/dist/CastDeck-OBS-PGM-1.0.0-Setup.exe) (Inno Setup)
- EGM: [`obs-castdeck-native/EGM.md`](obs-castdeck-native/EGM.md)
- Menu no OBS: **Ferramentas → CastDeck PGM Source...**

O plugin nativo consulta os estúdios do CastDeck e cria/atualiza uma Browser Source 1920×1080/60
com áudio do programa e suporte a PGM vertical.

### Alternativa Lua

- Pasta: [`obs-castdeck/`](obs-castdeck/)
- Status: fallback em script Lua, já instalado.
- Não substitui o plugin nativo; serve para testes/ambientes sem o módulo.

## vMix — CastDeck vMix Bridge

- Pasta: [`vmix-castdeck/`](vmix-castdeck/)
- Status: **implementado**; app nativo + instalador Inno Setup.
- Instalador: [`vmix-castdeck/dist/CastDeck-VMix-Bridge-1.0.0-Setup.exe`](vmix-castdeck/dist/CastDeck-VMix-Bridge-1.0.0-Setup.exe)
- EGM: [`vmix-castdeck/EGM.md`](vmix-castdeck/EGM.md)
