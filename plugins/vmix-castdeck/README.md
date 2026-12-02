# CastDeck vMix Bridge

Aplicativo Windows para adicionar o **Programa (PGM) do CastDeck** como **Web Browser input** no
vMix, na mesma máquina, com áudio e sem reencode.

O vMix não fornece um SDK de plugin nativo. A integração oficial é o **Web Browser input**, criado
por este bridge através da API HTTP do vMix.

## Requisitos

- Windows 10/11;
- vMix aberto;
- **Settings → Web Controller** ativo (porta padrão `8088`);
- CastDeck aberto em `http://127.0.0.1:3000`.

## Instalar

1. Feche o vMix (recomendado).
2. Execute `CastDeck-VMix-Bridge-1.0.0-Setup.exe`.
3. Abra **CastDeck vMix Bridge** pelo Menu Iniciar.
4. Confira a API do vMix (`http://127.0.0.1:8088/api/`).
5. Escolha o estúdio e clique **Adicionar ao vMix**.

O bridge envia:

```text
Function=AddInput
Value=Browser|http://127.0.0.1:3000/out/<studio>?src=pgm
```

## Recursos

- descobre estúdios do CastDeck;
- PGM 16:9 ou vertical 9:16;
- cria o Web Browser input no vMix;
- copia a URL para uso manual;
- abre prévia no navegador;
- mostra status do vMix e do CastDeck.

## Qualidade

- WebRTC local do CastDeck;
- sem RTMP, sem reencode;
- 1920×1080/60 quando configurado no CastDeck;
- áudio do programa pelo Web Browser input.

## Segurança

- somente `127.0.0.1` por padrão;
- sem upload/telemetria;
- usa a API local que o operador já habilitaria no vMix.

## Desinstalar

Menu Iniciar → **Desinstalar CastDeck vMix Bridge**, ou Configurações → Aplicativos.
