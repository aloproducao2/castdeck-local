# castdeck-asio-bridge

Bridge **ASIO** em **Rust** do CastDeck Local para qualquer driver ASIO x64 instalado no Windows
(interfaces USB/FireWire/Thunderbolt, mesas digitais, drivers virtuais — Dante Virtual Soundcard,
Voicemeeter, Waves SoundGrid etc., todos tratados da mesma forma).

O servidor e a UI não carregam nenhuma DLL de driver: o `castdeck-asio.exe` (Windows x64) carrega o
driver ASIO por COM a partir do registro do Windows (`HKLM\SOFTWARE\ASIO`), mantém **uma sessão
full-duplex** por driver e conversa com o Node por frames binários em `stdin`/`stdout`.

> **Sem SDK proprietário:** o SDK da Steinberg **não** é incluído, copiado ou linkado. As declarações
> de ABI (`src/asio_ffi.rs`) foram escritas à mão a partir da especificação pública da interface IASIO
> 2.3 (vtable COM, estruturas e códigos de retorno) e o Cargo não tem dependências.

## Comandos

```powershell
$exe = "native/asio-bridge/target/release/castdeck-asio.exe"

& $exe version                 # {"name":"castdeck-asio","version":"0.1.0","protocol":1,"arch":"x64",...}
& $exe list --json             # todos os drivers ASIO de 64 bits registrados (ordem alfabética)
& $exe info "Realtek ASIO" --json   # sonda um driver: canais, tipos de amostra, taxas, buffer, latência, relógios
& $exe info "{A80362FF-CE76-4DD9-874A-704C57BF0D6A}" --json   # por CLSID
& $exe panel "Realtek ASIO"    # abre o "ASIO Configuration…" do driver (controlPanel + bomba de mensagens)
& $exe engine --clsid "<CLSID>" [--rate 48000|0] [--buffer N] [--inputs all|0-3|0,1|none] [--outputs all|0-3|none]
```

- `info` faz `init` → consultas → `stop/dispose/Release` e **não** inicia streaming; é assim que o
  painel descobre canais e o estado do driver sem interromper quem já está usando o driver.
- `panel` cria uma janela oculta (vira o `HWND` do `init`), chama `controlPanel()` e processa
  mensagens até a janela do painel ser fechada (modal, modeless na mesma thread ou em outra thread
  do próprio driver). É o botão **ASIO Configuration…** do estúdio quando o motor está parado.
- `engine` é o modo usado pelo servidor (`server/asio.js`). Por padrão abre **todos** os canais de
  entrada/saída do driver (até 64); `--inputs`/`--outputs` aceitam faixas (`2-7`), listas (`0,1,4`)
  ou `none`. `--rate` só pede a taxa ao driver quando > 0 (0/ausente = usa o relógio atual e
  reamostra para 48 kHz se preciso); `--buffer` pede o bloco (inválido p/ o driver → usa o preferido).
  Comandos JSON no `stdin`:
  - `{"cmd":"out-start"}` / `{"cmd":"out-stop"}` — liga/desliga a demanda de PCM de saída (`pull`);
  - `{"cmd":"open-panel"}` — abre `controlPanel()` no próprio processo que segura o driver (drivers
    de host exclusivo não aceitam um segundo processo; o áudio continua pela thread de callback
    enquanto a thread principal bombeia mensagens);
  - `{"cmd":"stop"}` — encerra com `ASIOStop` + `disposeBuffers` + `Release`;
  - `{"cmd":"ping"}` → `{"type":"pong"}`.
  - Fechar o `stdin` (servidor morreu) também encerra o motor e solta o driver.
- O engine inicializa o driver com uma janela oculta (`src/win.rs`) como `sysHandle` e processa
  mensagens pendentes no loop principal — alguns drivers usam esse `HWND` como dono de diálogos.

## Protocolo de frames (stdin e stdout do `engine`)

```
[ u8 tipo ][ u32le tamanho ][ payload ]
  tipo 1 = JSON (UTF-8)
  tipo 2 = PCM f32le 48 kHz entrelaçado
```

- **stdout (bridge → Node)**: `ready`, `stats` (a cada 500 ms), `pull` (pedido de quadros de saída),
  `notice` (`reset-request`, `sample-rate-changed`, `latencies-changed`, `panel-closed`), `error`,
  `stopped`, `pong` e frames PCM de **captura** (todos os canais de entrada abertos, 48 kHz).
- **stdin (Node → bridge)**: comandos JSON e frames PCM de **reprodução** (todos os canais de saída
  abertos, 48 kHz), enviados **sob demanda** conforme os `pull`.

### Captura

O callback `bufferSwitch` lê cada canal de entrada no tipo nativo (`ASIOSTInt32LSB`, `Int24LSB`,
`Int16LSB`, `Float32LSB` etc.), converte para f32 e reamostra (interpolação linear com estado por
canal) quando o relógio do driver não está em 48 kHz (44,1 / 96 kHz). Os quadros vão para uma fila
limitada (1 s) e uma thread escritora monta os frames; o callback nunca escreve em pipe.

### Reprodução

O motor mantém um anel de PCM 48 kHz (alvo de 4 blocos ASIO, capacidade ≥ 1 s). Uma thread monitora
o anel a cada 5 ms e emite `{"type":"pull","frames":N}` até o alvo; o servidor responde com um frame
PCM. O callback consome o anel no ritmo do relógio ASIO (reamostrando 48 kHz → taxa do dispositivo
quando necessário, ex.: 96 kHz) e grava nos buffers de saída no formato nativo de cada canal.
Sem dados, o canal toca silêncio (`playbackUnderrunFrames` nas estatísticas).

### Robustez

- `kAsioResetRequest` (ex.: mudança de canais/taxa no painel do driver, ou na interface do
  fabricante) → `notice` + saída com código **3**; o servidor reinicia o motor automaticamente e
  revalida as sessões.
- `sampleRateDidChange` com taxa diferente da aberta → mesmo fluxo de reinício.
- `kAsioOverload` e `kAsioResyncRequest` são contados e aparecem em `stats`.
- `outputReady()` só é chamado se o driver disser que suporta (`ASE_OK`).

## O que o bridge espera de um driver

- **Driver x64**: apenas entradas de 64 bits de `HKLM\SOFTWARE\ASIO` são listadas; um driver de
  32 bits (em `WOW6432Node`) não pode ser carregado por um processo de 64 bits.
- **Um host por vez (típico)**: muitos drivers (ex.: Dante Virtual Soundcard, interfaces de um modo
  geral) aceitam um único aplicativo por vez; se outro app (DAW, player, OBS) segurar o driver, o
  `init()` falha e a mensagem do próprio driver é repassada ao usuário.
- **Inicialização**: o driver pode recusar `init()` por dispositivo desconectado, app/serviço do
  fabricante fechado, licença/ativação pendente ou driver em uso. O texto retornado por
  `getErrorMessage()` é o que aparece no painel.
- **Canais, buffer e relógio**: vêm da configuração do driver (painel próprio via `controlPanel()`
  ou app do fabricante). O `engine` abre os canais pedidos (ou todos, até 64), usa o buffer
  preferido do driver (ou `--buffer` quando suportado) e usa o relógio atual (ou `--rate` quando
  suportado), reamostrando para 48 kHz se necessário.
- **Nomes**: a lista de drivers vem direto do registro, em ordem alfabética; nenhum driver tem
  prioridade ou tratamento especial.

## Build (Windows)

Requisitos: Rust 1.80+ e o linker do MSVC (Visual Studio Build Tools com "Desktop development with
C++"). Em um shell comum do PowerShell, rode o cargo a partir do ambiente do MSVC (`vcvars64.bat`) ou
use o "x64 Native Tools Command Prompt":

```powershell
cargo build --release --manifest-path native/asio-bridge/Cargo.toml
```

O `target/` é ignorado pelo git. O `build/build-exe.mjs` compila/copia o `castdeck-asio.exe` para
`build/vendor/win-x64/` e `dist/` (ao lado do `CastDeck.exe`); o instalador Inno Setup o inclui como
`{app}\castdeck-asio.exe`.

Teste rápido:

```powershell
& $exe list --json
& $exe info "Realtek ASIO" --json
$env:CASTDECK_ASIO_TEST_DRIVER = "Realtek ASIO"   # opcional: driver para o teste ao vivo
node test/asio-unit.mjs
```

## Estrutura

| Arquivo | Papel |
|---|---|
| `src/asio_ffi.rs` | Declarações ABI COM/IASIO, wrapper `AsioDriver` (init, canais, buffers, callbacks, release). |
| `src/registry.rs` | Enumeração de `HKLM\SOFTWARE\ASIO` e `InprocServer32`; detecção de arquitetura PE; resolução por nome/CLSID. |
| `src/probe.rs` | Sonda (`info`): canais, tipos, taxas suportadas, buffer, latências, relógios. |
| `src/convert.rs` | Conversão de/para todos os tipos PCM ASIO (Int16/24/32 LSB/MSB, Float32/64). |
| `src/engine.rs` | Motor full-duplex: callbacks, reamostragem, fila de captura, anel de reprodução, pull, estatísticas. |
| `src/win.rs` | Janela oculta + bomba de mensagens Win32 (`panel` / `open-panel` → `controlPanel()`). |
| `src/json.rs` | JSON mínimo sem dependências. |
