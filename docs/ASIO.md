# ASIO no CastDeck Local

O CastDeck fala **ASIO nativo** com qualquer driver ASIO x64 instalado no Windows — interfaces
USB/FireWire/Thunderbolt, mesas digitais, drivers virtuais (Dante Virtual Soundcard, Voicemeeter,
Waves SoundGrid etc.). Todos os drivers recebem o mesmo tratamento: aparecem no mesmo seletor, em
ordem alfabética, e são abertos pelo mesmo motor.

- **Entradas ASIO → CastDeck**: canais de entrada do driver viram fontes de áudio do mixer.
- **CastDeck → Saídas ASIO**: o **Programa (Master)** e os **buses A–G** podem ser enviados para
  pares de canais de saída do driver — monitoração, PA, gravador ou outro aplicativo.
- O áudio trafega em **f32le 48 kHz** entre navegador e servidor local; o bridge reamostra
  automaticamente se o relógio do driver estiver em 44,1 kHz, 96 kHz etc.

O bridge nativo é o `castdeck-asio.exe` (`native/asio-bridge`, Rust, sem SDK proprietário linkado).
Detalhes técnicos e protocolo: [`native/asio-bridge/README.md`](../native/asio-bridge/README.md).

## Pré-requisitos

1. Windows 10/11 x64 com o driver ASIO **x64** instalado (drivers de 32 bits não podem ser
   carregados pelo bridge de 64 bits).
2. O dispositivo/driver disponível e, quando for o caso, com o aplicativo do fabricante aberto
   (ex.: drivers de rede/virtuais precisam do serviço ou app do fabricante em execução).
3. **Um programa por vez**: muitos drivers ASIO não compartilham o dispositivo com DAWs, players ou
   outros apps. Se o driver estiver em uso, feche o outro programa e tente novamente.
4. O app instalado já inclui `castdeck-asio.exe`. No modo desenvolvedor, compile:
   `cargo build --release --manifest-path native/asio-bridge/Cargo.toml` (ambiente MSVC).

## Onde o ASIO aparece no app

Além da aba **ASIO**, os drivers ASIO x64 sondados aparecem em todos os pontos do estúdio onde se
escolhe uma entrada ou saída de áudio. As opções ASIO ficam agrupadas em **ASIO** nos seletores
(valor `asio:<CLSID>:<canais>`) e são limitadas à faixa habilitada em Configurações do dispositivo:

| Local | O que faz |
|---|---|
| **＋ Fontes → Áudio → Fonte ASIO** | Diálogo com o driver, status, canais de entrada e **Adicionar fonte** (tag `ASIO` no mixer). |
| **＋ Fontes → Áudio → Entrada de áudio** | O diálogo ganhou o botão **Escolher fonte ASIO…**, que abre o seletor de Fonte ASIO. |
| **Painel → Áudio → Mixer → Adicionar fonte** | O seletor de entradas lista as entradas ASIO (grupo *ASIO*) e o botão **+ ASIO** abre o seletor completo; **+ Entrada** com uma opção ASIO cria a fonte direto. |
| **Mixer → Master → Saída** | Lista os pares de saída ASIO; escolher um envia o **Programa (Master)** para esses canais. |
| **Mixer → Buses A–G → saída do bus** | Lista os pares de saída ASIO; escolher um envia o **bus** para esses canais. |
| **Mixer → Retorno / Fone → Saída de áudio** | Lista os pares de saída ASIO; escolher um envia o **retorno/fone (monitor)** para o ASIO e deixa a saída padrão do sistema muda (sem som em dobro). |
| **Painel → Áudio → Intercom → Saída de áudio** | Mesma saída de retorno/fone: aceita um par ASIO (e volta à saída padrão ao trocar). |
| **Janela destacada da mesa** (`/audio-popout.html`) | Recebe os mesmos seletores ASIO, o botão **+ ASIO** e o seletor de Fonte ASIO (aberto na janela do estúdio). |
| **Aba ASIO → Saídas (CastDeck → ASIO)** | Além de Programa e buses A–G, a fonte **Retorno / Fone (monitor)** também pode ser enviada para um par ASIO por ali; tudo fica sincronizado com os seletores do Mixer. |

Locais com áudio que **não** usam o motor ASIO do estúdio (continuam com o dispositivo padrão/WebRTC):
microfone do host em **Ajustes → Dispositivos** e no **Intercom** (usado na chamada WebRTC, com
cancelamento de eco), "Áudio desta câmera" das câmeras extras, e as janelas/páginas separadas
(Projetor, console de Replay, página do Receptor CastLink e página do Intercom). Para levar qualquer
um desses sinais a um driver ASIO, use as entradas/saídas ASIO do mixer (Programa, buses ou monitor).

## Usando no estúdio

Para adicionar uma entrada ASIO como fonte rapidamente, use **＋ Fontes → Áudio → Fonte ASIO** (ou o
botão **+ ASIO** no topo do Mixer): escolha o driver, o par de canais dentro da faixa habilitada e
clique em **Adicionar fonte**. A fonte entra no mixer como as demais; o botão **Abrir configurações
ASIO** leva ao painel completo descrito abaixo.

Abra **Painel → Áudio → ASIO** para o painel completo.

1. **Configurações do dispositivo de áudio** (no estilo da tela *Audio device settings* do REAPER):
   - **Sistema de áudio**: `ASIO`.
   - **Driver ASIO**: seletor com **todos os drivers ASIO x64 instalados** no Windows. Ao escolher,
     o driver é sondado e o status aparece logo abaixo (canais, clock atual, buffer preferido,
     latência — ou a mensagem de erro do driver com dicas). O último driver escolhido é lembrado.
   - **Habilitar entradas** + **Primeiro / Último**: faixa de canais de entrada que o motor ASIO
     abre. As entradas disponíveis em “Entradas” ficam limitadas a essa faixa.
   - **Faixa de saída** + **Primeiro / Último**: mesma ideia para os canais de saída.
   - **Solicitar taxa de amostragem** e **Solicitar tamanho de bloco**: quando marcados, pedem ao
     driver a taxa (ex.: 44100/48000/96000 Hz) e o bloco (ex.: 128/256/512 quadros) ao abrir. Sem
     marcar, o CastDeck usa o relógio e o buffer preferidos do driver (e converte para 48 kHz se o
     relógio for diferente — uma taxa pedida que o driver não aceita também cai para a atual).
   - **ASIO Configuration…**: abre o painel de configuração do próprio driver (o mesmo
     `controlPanel()` que o REAPER usa; com o motor rodando, abre no processo que segura o driver).
   - As alterações são **aplicadas automaticamente**: o servidor salva a configuração por driver em
     `data/db.json` (`settings.asio.devices`) e, se o motor estiver rodando, reinicia-o com a nova
     configuração. Conexões que ficaram fora da faixa habilitada são removidas com aviso.
   - O botão ↻ refaz a lista de drivers e a sonda.
2. **Entradas (ASIO → CastDeck)**: escolha o par de canais dentro da faixa habilitada e clique em
   **+ Adicionar entrada**. Ela entra no mixer como um canal `ASIO` (e aparece em **Áudio → Mixer**,
   com fader, mute, PGM, envio para buses etc.). Remover pelo painel ou pelo “×” do mixer desliga o
   WebSocket e libera o canal.
3. **Saídas (CastDeck → ASIO)**: escolha o barramento (**Programa (Master)**, **Bus A–G** ou
   **Retorno / Fone (monitor)**), o par de canais dentro da faixa de saída e clique em **+ Adicionar
   saída**. Cada barramento pode ir para um par diferente; dois destinos não podem usar os mesmos
   canais. As mesmas saídas aparecem nos seletores de dispositivo do Mixer e do Intercom.
4. **Tom 440 Hz**: envia um tom curto nos canais daquela saída para conferir o sinal no destino
   (medidor do driver, equipamento conectado ou aplicativo receptor).
5. As conexões são **salvas no navegador** (por estúdio) e restauradas ao abrir o estúdio.

> Se o driver for um driver de áudio em rede (por exemplo, o Dante Virtual Soundcard), o roteamento
> entre dispositivos é feito na ferramenta do fabricante (no caso do DVS, o Dante Controller); para
> o CastDeck ele é apenas mais um driver ASIO.

## API local (para automação/diagnóstico)

Tudo é exclusivo de `localhost` (`isLocalReq`), como NDI/OMT:

- `GET /api/asio/status` — bridge, nome do PC, motores ativos, estatísticas, sessões.
- `GET /api/asio/drivers[?refresh=1]` — todos os drivers ASIO x64 registrados (ordem alfabética).
- `GET /api/asio/driver?driver=<CLSID|nome>[&refresh=1]` — sonda um driver (canais, taxas, buffer,
  taxa/bloco solicitados) + `config` do dispositivo. Sem `driver`, usa o primeiro da lista.
- `GET /api/asio/config[?driver=<CLSID|nome>]` — configuração do dispositivo (faixas, taxa/bloco).
- `PUT /api/asio/config` — `{ driver, config: { inputs:{enabled,first,last}, outputs:{first,last},
  requestRate:{enabled,value}, requestBuffer:{enabled,value} } }` (parcial; valida e reinicia o
  motor em uso; canais em índice 0-based, `last >= first`, taxa 8000–384000, bloco 16–16384).
- `POST /api/asio/control-panel` — `{ driver }` — abre o `controlPanel()` do driver (motor em uso ou
  processo `castdeck-asio panel`).
- `POST /api/asio/test-tone` — `{ driver, channels:[0,1], hz:440, seconds:2.5, level:0.2 }`.
- `POST /api/asio/engine/stop` — `{ driver? }` (sem driver: para todos os motores).
- WebSocket `ws://localhost:3000/asio/capture?driver=<CLSID>&channels=0,1` — envia JSON `hello`
  e depois frames binários PCM f32le 48 kHz entrelaçados.
- WebSocket `ws://localhost:3000/asio/playback?driver=<CLSID>&channels=0,1` — recebe frames
  binários PCM f32le 48 kHz; o servidor pede quadros (`pull`) no ritmo do relógio ASIO.

## Solução de problemas

| Sintoma | Causa provável / solução |
|---|---|
| “Driver ASIO não encontrado” | Driver não instalado/registrado na visão x64 do registro. Reinstale o driver. |
| Driver listado como “indisponível” | DLL do driver ausente ou de 32 bits. Use a versão x64 do driver. |
| Mensagem de erro do driver no cartão de status | O driver não inicializou: dispositivo desconectado, app/serviço do fabricante fechado, licença/ativação pendente ou driver em uso por outro programa. Feche o outro app, confira o dispositivo e use **ASIO Configuration…** para abrir o painel do driver. |
| Falha ao criar buffers / driver em uso | Outro app está com o driver aberto. Feche-o e clique em ↻. |
| Entrada sem som | Confira o roteamento/canais no driver ou no app do fabricante; veja o medidor da fonte no Mixer. |
| Saída muda | O barramento escolhido precisa ter áudio; use **Tom 440 Hz** e confira o destino. |
| Som “picotando” | Buffer muito baixo ou CPU sobrecarregada; aumente o bloco/latência no painel do driver (ASIO Configuration…) ou deixe “Solicitar tamanho de bloco” desmarcado. |
| Painel diz “Indisponível” no Windows | `castdeck-asio.exe` ausente ao lado do executável (build de desenvolvimento sem compilar o bridge). |

## Arquitetura (resumo)

```
Mixer (WebAudio 48 kHz)                       Servidor Node (localhost)                   castdeck-asio.exe (Rust)
──────────────────────                        ─────────────────────────                   ───────────────────────
asio-capture-worklet ◄─ PCM f32le ── /asio/capture WS ──┐
                                                        ├─ AsioService ── stdout JSON+PCM ── engine ASIO full-duplex (driver)
asio-playback-worklet ─ PCM f32le ──► /asio/playback WS ─┘                 ◄─ stdin JSON+PCM ── (uma sessão por driver)
(busca Programa/bus A–G no mixer)              (pull no ritmo do relógio ASIO)
```

- **Um motor por driver**: um único `castdeck-asio engine` abre os canais do driver (conforme as
  faixas habilitadas) e atende todas as entradas/saídas do estúdio para aquele driver.
- **Motor sob demanda**: inicia ao conectar a primeira entrada/saída e para após 15 s sem sessões.
- **Reset do driver** (mudança de canais/taxa no painel do driver): o bridge sai com código 3, o
  servidor reinicia o motor e revalida as sessões abertas.
