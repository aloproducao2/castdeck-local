// CatÃ¡logo de comandos da API v1 (usado na descoberta, OpenAPI e roteamento).
// Mantido no servidor; a UI executa os comandos e publica o estado.
export const COMANDOS = [
  // ---- palco / PGM / mesa ----
  { tipo: 'mode.set', categoria: 'PGM', descricao: 'Troca entre modo EstÃºdio e Mesa de corte (PGM).', campos: [{ nome: 'mode', tipo: 'pgm|studio|mesa', obrigatorio: true }], exemplo: { tipo: 'mode.set', mode: 'pgm' } },
  { tipo: 'pgm.cut', categoria: 'PGM', descricao: 'CORTE seco: manda a prÃ©via para o PGM.', exemplo: { tipo: 'pgm.cut' } },
  { tipo: 'pgm.auto', categoria: 'PGM', descricao: 'AUTO: transiÃ§Ã£o suave da prÃ©via para o PGM.', exemplo: { tipo: 'pgm.auto' } },
  { tipo: 'cut', categoria: 'PGM', descricao: 'Corta uma fonte direto para o palco/PGM.', campos: [{ nome: 'fonte', tipo: 'string', obrigatorio: true }], exemplo: { tipo: 'cut', fonte: 'host:cam' } },
  { tipo: 'switcher.cut', categoria: 'Mesa', descricao: 'CORTE na mesa (alias de pgm.cut).', exemplo: { tipo: 'switcher.cut' } },
  { tipo: 'switcher.auto', categoria: 'Mesa', descricao: 'AUTO na mesa (alias de pgm.auto).', exemplo: { tipo: 'switcher.auto' } },
  { tipo: 'switcher.preview', categoria: 'Mesa', descricao: 'Coloca uma fonte na prÃ©via.', campos: [{ nome: 'fonte', tipo: 'string', obrigatorio: true }], exemplo: { tipo: 'switcher.preview', fonte: 'host:cam' } },
  { tipo: 'switcher.ftb', categoria: 'Mesa', descricao: 'FTB (fade to black).', campos: [{ nome: 'on', tipo: 'boolean', obrigatorio: false }], exemplo: { tipo: 'switcher.ftb', on: true } },
  { tipo: 'ftb.toggle', categoria: 'Mesa', descricao: 'Alterna FTB.', exemplo: { tipo: 'ftb.toggle' } },

  // ---- cenas / layout ----
  { tipo: 'scene.apply', categoria: 'Cenas', descricao: 'Aplica uma cena rÃ¡pida 1..6 (ou Ã­ndice 0..5).', campos: [{ nome: 'index', tipo: '0..5' }, { nome: 'numero', tipo: '1..6' }], exemplo: { tipo: 'scene.apply', numero: 1 } },
  { tipo: 'scene.cut', categoria: 'Cenas', descricao: 'Corta uma cena rÃ¡pida direto no PGM.', campos: [{ nome: 'index', tipo: '0..5' }, { nome: 'numero', tipo: '1..6' }], exemplo: { tipo: 'scene.cut', numero: 1 } },
  { tipo: 'scene.preview', categoria: 'Cenas', descricao: 'Monta uma cena rÃ¡pida na prÃ©via.', campos: [{ nome: 'index', tipo: '0..5' }, { nome: 'numero', tipo: '1..6' }], exemplo: { tipo: 'scene.preview', numero: 1 } },
  { tipo: 'layout.set', categoria: 'Cenas', descricao: 'Troca o layout do programa.', campos: [{ nome: 'layout', tipo: 'grid|solo|leader|sidebar|pip|split|c-*', obrigatorio: true }], exemplo: { tipo: 'layout.set', layout: 'grid' } },
  { tipo: 'scene.set', categoria: 'Cenas', descricao: 'Alias legado de layout.set.', campos: [{ nome: 'layout', tipo: 'string', obrigatorio: true }], exemplo: { tipo: 'scene.set', layout: 'grid' } },

  // ---- fontes / palco ----
  { tipo: 'stage.add', categoria: 'Fontes', descricao: 'Coloca uma fonte no palco.', campos: [{ nome: 'fonte', tipo: 'string', obrigatorio: true }], exemplo: { tipo: 'stage.add', fonte: 'host:cam' } },
  { tipo: 'stage.remove', categoria: 'Fontes', descricao: 'Tira uma fonte do palco.', campos: [{ nome: 'fonte', tipo: 'string', obrigatorio: true }], exemplo: { tipo: 'stage.remove', fonte: 'host:cam' } },
  { tipo: 'stage.set', categoria: 'Fontes', descricao: 'Define exatamente as fontes do palco.', campos: [{ nome: 'fontes', tipo: 'string[]', obrigatorio: true }], exemplo: { tipo: 'stage.set', fontes: ['host:cam'] } },
  { tipo: 'source.cut', categoria: 'Fontes', descricao: 'Corta uma fonte direto para o PGM (ativa a mesa se preciso).', campos: [{ nome: 'fonte', tipo: 'string', obrigatorio: true }], exemplo: { tipo: 'source.cut', fonte: 'host:cam' } },
  { tipo: 'source.preview', categoria: 'Fontes', descricao: 'Coloca uma fonte na prÃ©via.', campos: [{ nome: 'fonte', tipo: 'string', obrigatorio: true }], exemplo: { tipo: 'source.preview', fonte: 'host:cam' } },

  // ---- GC / overlay / chat ----
  { tipo: 'gc.toggle', categoria: 'Grafismo', descricao: 'Liga/desliga um GC pelo id.', campos: [{ nome: 'id', tipo: 'string', obrigatorio: true }, { nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'gc.toggle', id: 'gc1', on: true } },
  { tipo: 'gc.hide', categoria: 'Grafismo', descricao: 'Esconde o GC ativo.', exemplo: { tipo: 'gc.hide' } },
  { tipo: 'overlay.show', categoria: 'Overlay', descricao: 'Mostra um aviso no programa.', campos: [{ nome: 'titulo' }, { nome: 'texto' }, { nome: 'cor' }, { nome: 'segundos', tipo: '1..60' }], exemplo: { tipo: 'overlay.show', titulo: 'Ao vivo', texto: 'Voltamos jÃ¡', segundos: 6 } },
  { tipo: 'overlay.hide', categoria: 'Overlay', descricao: 'Esconde o aviso.', exemplo: { tipo: 'overlay.hide' } },
  { tipo: 'chat.send', categoria: 'Chat', descricao: 'Publica uma mensagem no chat do estÃºdio.', campos: [{ nome: 'texto', tipo: 'string', obrigatorio: true }], exemplo: { tipo: 'chat.send', texto: 'Mensagem da automaÃ§Ã£o' } },

  // ---- Pad de efeitos sonoros (samples/vinhetas/overlays) ----
  { tipo: 'pad.play', categoria: 'Pad', descricao: 'Toca um sample do Pad (Ã¡udio, vinheta ou overlay de vÃ­deo).', campos: [{ nome: 'amostra', tipo: 'string', obrigatorio: true }, { nome: 'offset', tipo: 'number' }], exemplo: { tipo: 'pad.play', amostra: 'aplausos' } },
  { tipo: 'pad.replay', categoria: 'Pad', descricao: 'Toca novamente o Ãºltimo sample usado.', exemplo: { tipo: 'pad.replay' } },
  { tipo: 'pad.stop', categoria: 'Pad', descricao: 'Para um sample especÃ­fico (ou todos, se amostra for omitida).', campos: [{ nome: 'amostra', tipo: 'string' }], exemplo: { tipo: 'pad.stop', amostra: 'aplausos' } },
  { tipo: 'pad.stopAll', categoria: 'Pad', descricao: 'Para todos os samples e overlays de vÃ­deo do Pad.', exemplo: { tipo: 'pad.stopAll' } },
  { tipo: 'pad.pause', categoria: 'Pad', descricao: 'Pausa/retoma um sample do Pad.', campos: [{ nome: 'amostra', tipo: 'string', obrigatorio: true }], exemplo: { tipo: 'pad.pause', amostra: 'aplausos' } },
  { tipo: 'pad.seek', categoria: 'Pad', descricao: 'Move a posiÃ§Ã£o de um sample do Pad (segundos).', campos: [{ nome: 'amostra', tipo: 'string', obrigatorio: true }, { nome: 'segundos', tipo: 'number', obrigatorio: true }], exemplo: { tipo: 'pad.seek', amostra: 'aplausos', segundos: 3 } },
  { tipo: 'pad.volume', categoria: 'Pad', descricao: 'Volume do Pad (0..1).', campos: [{ nome: 'volume', tipo: '0..1', obrigatorio: true }], exemplo: { tipo: 'pad.volume', volume: 0.7 } },
  { tipo: 'pad.mute', categoria: 'Pad', descricao: 'Muta/desmuta o Pad.', campos: [{ nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'pad.mute', on: true } },
  { tipo: 'pad.monitor', categoria: 'Pad', descricao: 'Liga/desliga o monitor do Pad no fone.', campos: [{ nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'pad.monitor', on: true } },
  { tipo: 'pad.overlap', categoria: 'Pad', descricao: 'Permite vÃ¡rios samples do Pad tocando ao mesmo tempo.', campos: [{ nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'pad.overlap', on: true } },
  { tipo: 'pad.ducking', categoria: 'Pad', descricao: 'Abaixa a trilha ambiente quando o Pad toca.', campos: [{ nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'pad.ducking', on: true } },
  { tipo: 'pad.category', categoria: 'Pad', descricao: 'Filtra o Pad por categoria/grupo.', campos: [{ nome: 'categoria', tipo: 'string', obrigatorio: true }], exemplo: { tipo: 'pad.category', categoria: 'efeitos' } },
  { tipo: 'pad.search', categoria: 'Pad', descricao: 'Busca samples do Pad (texto vazio limpa).', campos: [{ nome: 'termo', tipo: 'string' }], exemplo: { tipo: 'pad.search', termo: 'aplausos' } },
  { tipo: 'pad.open', categoria: 'Pad', descricao: 'Abre o Pad no painel lateral (Trilha & Pad).', exemplo: { tipo: 'pad.open' } },
  { tipo: 'pad.openWindow', categoria: 'Pad', descricao: 'Abre o Pad em janela separada (/pad.html).', exemplo: { tipo: 'pad.openWindow' } },
  { tipo: 'pad.close', categoria: 'Pad', descricao: 'Fecha a janela separada do Pad.', exemplo: { tipo: 'pad.close' } },

  // ---- mÃ­dia / playout ----
  { tipo: 'media.play', categoria: 'MÃ­dia', descricao: 'Toca uma mÃ­dia (e coloca no palco/PGM).', campos: [{ nome: 'fonte', tipo: 'string', obrigatorio: true }], exemplo: { tipo: 'media.play', fonte: 'media:1' } },
  { tipo: 'media.stop', categoria: 'MÃ­dia', descricao: 'Pausa uma mÃ­dia.', campos: [{ nome: 'fonte', tipo: 'string' }], exemplo: { tipo: 'media.stop', fonte: 'media:1' } },
  { tipo: 'media.pause', categoria: 'MÃ­dia', descricao: 'Pausa/retoma uma mÃ­dia.', campos: [{ nome: 'fonte', tipo: 'string', obrigatorio: true }, { nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'media.pause', fonte: 'media:1', on: true } },
  { tipo: 'media.seek', categoria: 'MÃ­dia', descricao: 'Move a posiÃ§Ã£o da mÃ­dia (segundos).', campos: [{ nome: 'fonte', tipo: 'string', obrigatorio: true }, { nome: 'segundos', tipo: 'number', obrigatorio: true }], exemplo: { tipo: 'media.seek', fonte: 'media:1', segundos: 10 } },
  { tipo: 'media.next', categoria: 'MÃ­dia', descricao: 'PrÃ³ximo item do playout.', exemplo: { tipo: 'media.next' } },
  { tipo: 'media.prev', categoria: 'MÃ­dia', descricao: 'Item anterior do playout.', exemplo: { tipo: 'media.prev' } },

  // ---- Ã¡udio / mixer ----
  { tipo: 'mixer.setVolume', categoria: 'Ãudio', descricao: 'Volume do canal (0..1).', campos: [{ nome: 'fonte', tipo: 'string', obrigatorio: true }, { nome: 'volume', tipo: '0..1', obrigatorio: true }], exemplo: { tipo: 'mixer.setVolume', fonte: 'host:mic', volume: 0.8 } },
  { tipo: 'mixer.mute', categoria: 'Ãudio', descricao: 'Muta/desmuta um canal.', campos: [{ nome: 'fonte', tipo: 'string', obrigatorio: true }, { nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'mixer.mute', fonte: 'host:mic', on: true } },
  { tipo: 'mixer.setProgram', categoria: 'Ãudio', descricao: 'Liga/desliga o canal no PGM.', campos: [{ nome: 'fonte', tipo: 'string', obrigatorio: true }, { nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'mixer.setProgram', fonte: 'host:mic', on: true } },
  { tipo: 'mixer.setMonitor', categoria: 'Ãudio', descricao: 'Liga/desliga o monitor do canal.', campos: [{ nome: 'fonte', tipo: 'string', obrigatorio: true }, { nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'mixer.setMonitor', fonte: 'host:mic', on: true } },
  { tipo: 'mixer.setSolo', categoria: 'Ãudio', descricao: 'Solo (fone) de um canal.', campos: [{ nome: 'fonte', tipo: 'string', obrigatorio: true }, { nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'mixer.setSolo', fonte: 'host:mic', on: true } },
  { tipo: 'mixer.setCc', categoria: 'Ãudio', descricao: 'Liga/desliga o CC (legenda) do canal.', campos: [{ nome: 'fonte', tipo: 'string', obrigatorio: true }, { nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'mixer.setCc', fonte: 'host:mic', on: true } },
  { tipo: 'mixer.setMaster', categoria: 'Ãudio', descricao: 'Volume master (0..1.5).', campos: [{ nome: 'volume', tipo: '0..1.5', obrigatorio: true }], exemplo: { tipo: 'mixer.setMaster', volume: 1 } },
  { tipo: 'mixer.setMasterMuted', categoria: 'Ãudio', descricao: 'Muta/desmuta o master.', campos: [{ nome: 'on', tipo: 'boolean', obrigatorio: true }], exemplo: { tipo: 'mixer.setMasterMuted', on: false } },
  { tipo: 'mixer.setDim', categoria: 'Ãudio', descricao: 'Liga/desliga DIM.', campos: [{ nome: 'on', tipo: 'boolean', obrigatorio: true }], exemplo: { tipo: 'mixer.setDim', on: true } },
  { tipo: 'mixer.setSend', categoria: 'Ãudio', descricao: 'Envia o canal para um bus Aâ€“G.', campos: [{ nome: 'fonte', tipo: 'string', obrigatorio: true }, { nome: 'bus', tipo: 'A..G', obrigatorio: true }, { nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'mixer.setSend', fonte: 'host:mic', bus: 'A', on: true } },
  { tipo: 'mixer.setIfbSend', categoria: 'IFB', descricao: 'Envia o canal para o IFB da comunicaÃ§Ã£o.', campos: [{ nome: 'fonte', tipo: 'string', obrigatorio: true }, { nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'mixer.setIfbSend', fonte: 'host:mic', on: true } },
  { tipo: 'mixer.setIfbMute', categoria: 'IFB', descricao: 'Bloqueia/libera o canal no IFB.', campos: [{ nome: 'fonte', tipo: 'string', obrigatorio: true }, { nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'mixer.setIfbMute', fonte: 'host:mic', on: true } },
  { tipo: 'mixer.setIfbLevel', categoria: 'IFB', descricao: 'NÃ­vel do programa no IFB (0..1).', campos: [{ nome: 'level', tipo: '0..1', obrigatorio: true }], exemplo: { tipo: 'mixer.setIfbLevel', level: 0.2 } },
  { tipo: 'mixer.setIfbTalk', categoria: 'IFB', descricao: 'Abre/fecha o PTT de uma cÃ¢mera IFB.', campos: [{ nome: 'camKey', tipo: 'string', obrigatorio: true }, { nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'mixer.setIfbTalk', camKey: 'cam1', on: true } },
  { tipo: 'ifb.talk', categoria: 'IFB', descricao: 'Alias REST para o PTT IFB (camKey, on).', campos: [{ nome: 'camKey', tipo: 'string', obrigatorio: true }, { nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'ifb.talk', camKey: 'cam1', on: true } },
  { tipo: 'ifb.level', categoria: 'IFB', descricao: 'NÃ­vel do programa no IFB (alias).', campos: [{ nome: 'level', tipo: '0..1', obrigatorio: true }], exemplo: { tipo: 'ifb.level', level: 0.2 } },
  { tipo: 'mixer.setIntercomTalk', categoria: 'Intercom', descricao: 'Abre/fecha o talk de um participante.', campos: [{ nome: 'participantId', tipo: 'string', obrigatorio: true }, { nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'mixer.setIntercomTalk', participantId: 'g1', on: true } },
  { tipo: 'mixer.setIntercomProgram', categoria: 'Intercom', descricao: 'Liga/desliga o programa no intercom.', campos: [{ nome: 'participantId', tipo: 'string', obrigatorio: true }, { nome: 'on', tipo: 'boolean' }, { nome: 'level', tipo: '0..1' }], exemplo: { tipo: 'mixer.setIntercomProgram', participantId: 'g1', on: true } },
  { tipo: 'mixer.setIntercomListen', categoria: 'Intercom', descricao: 'Liga/desliga a escuta de uma fonte.', campos: [{ nome: 'sourceId', tipo: 'string', obrigatorio: true }, { nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'mixer.setIntercomListen', sourceId: 'host:mic', on: true } },
  { tipo: 'intercom.talk', categoria: 'Intercom', descricao: 'Alias REST para o talk de um participante.', campos: [{ nome: 'participantId', tipo: 'string', obrigatorio: true }, { nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'intercom.talk', participantId: 'g1', on: true } },
  { tipo: 'intercom.listen', categoria: 'Intercom', descricao: 'Alias REST para a escuta de uma fonte.', campos: [{ nome: 'sourceId', tipo: 'string', obrigatorio: true }, { nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'intercom.listen', sourceId: 'host:mic', on: true } },

  // ---- legenda ----
  { tipo: 'captions.engine', categoria: 'Legenda', descricao: 'Liga/desliga o motor de legenda.', campos: [{ nome: 'on', tipo: 'boolean', obrigatorio: true }], exemplo: { tipo: 'captions.engine', on: true } },
  { tipo: 'captions.show', categoria: 'Legenda', descricao: 'Mostra/esconde a legenda na tela.', campos: [{ nome: 'on', tipo: 'boolean', obrigatorio: true }], exemplo: { tipo: 'captions.show', on: true } },
  { tipo: 'captions.toggle', categoria: 'Legenda', descricao: 'Alterna mostrar/esconder a legenda.', exemplo: { tipo: 'captions.toggle' } },
  { tipo: 'captions.cc', categoria: 'Legenda', descricao: 'Liga/desliga o CC de um canal.', campos: [{ nome: 'fonte', tipo: 'string', obrigatorio: true }, { nome: 'on', tipo: 'boolean' }], exemplo: { tipo: 'captions.cc', fonte: 'host:mic', on: true } },

  // ---- microfone / gravaÃ§Ã£o / live ----
  { tipo: 'mic.toggle', categoria: 'Ao vivo', descricao: 'Alterna o microfone do host.', exemplo: { tipo: 'mic.toggle' } },
  { tipo: 'record.start', categoria: 'Ao vivo', descricao: 'ComeÃ§a a gravar localmente (sem modal).', campos: [{ nome: 'vertical', tipo: 'boolean' }], exemplo: { tipo: 'record.start' } },
  { tipo: 'record.stop', categoria: 'Ao vivo', descricao: 'Para a gravaÃ§Ã£o local.', exemplo: { tipo: 'record.stop' } },
  { tipo: 'record.toggle', categoria: 'Ao vivo', descricao: 'Alterna gravaÃ§Ã£o local (direto, sem modal).', exemplo: { tipo: 'record.toggle' } },
  { tipo: 'live.start', categoria: 'Ao vivo', descricao: 'Inicia a transmissÃ£o para os destinos informados (sem modal).', campos: [{ nome: 'destinos', tipo: 'string[]', obrigatorio: true }, { nome: 'destinationIds', tipo: 'string[]' }, { nome: 'record', tipo: 'boolean' }, { nome: 'vertical', tipo: 'boolean' }], exemplo: { tipo: 'live.start', destinos: ['destino1'] } },
  { tipo: 'live.stop', categoria: 'Ao vivo', descricao: 'Encerra a transmissÃ£o ao vivo.', exemplo: { tipo: 'live.stop' } },
  { tipo: 'live.toggle', categoria: 'Ao vivo', descricao: 'Alterna transmissÃ£o (se offline abre o seletor).', exemplo: { tipo: 'live.toggle' } },

  // ---- replay / vertical / atalhos ----
  { tipo: 'replay.open', categoria: 'Replay', descricao: 'Abre o console de Replay & VAR.', exemplo: { tipo: 'replay.open' } },
  { tipo: 'vertical.toggle', categoria: 'Vertical', descricao: 'Abre/fecha o painel 9:16 vertical.', exemplo: { tipo: 'vertical.toggle' } },
  { tipo: 'shortcut.run', categoria: 'Atalhos', descricao: 'Executa qualquer aÃ§Ã£o do Painel de Atalhos pelo id (inclusive painÃ©is, fullscreen e PGM).', campos: [{ nome: 'id', tipo: 'string', obrigatorio: true }], exemplo: { tipo: 'shortcut.run', id: 'layout.grid' } },
];

// Rotas de plataforma (hardware/serviÃ§os globais do PC do estÃºdio) expostas em /api/v1/platform.
// O proxy sÃ³ aceita estes alvos exatos; nÃ£o Ã© um passthrough genÃ©rico para /api.
export const PLATAFORMA = [
  { metodo: 'GET', rota: '/platform/ndi/status', alvo: '/ndi/status', descricao: 'Status do NDI (saÃ­da, entrada e runtime)' },
  { metodo: 'POST', rota: '/platform/ndi/enabled', alvo: '/ndi/enabled', descricao: '{ on } liga/desliga o subsistema NDI' },
  { metodo: 'GET', rota: '/platform/ndi/sources', alvo: '/ndi/sources', descricao: 'Lista fontes NDI visÃ­veis' },
  { metodo: 'POST', rota: '/platform/ndi/sources', alvo: '/ndi/sources', descricao: '{ name, url, profile } adiciona fonte NDI' },
  { metodo: 'DELETE', rota: '/platform/ndi/sources/:key', alvo: '/ndi/sources/:key', descricao: 'Remove fonte NDI' },
  { metodo: 'GET', rota: '/platform/ndi/ptz/:key', alvo: '/ndi/ptz/:key', descricao: 'Estado PTZ da fonte NDI' },
  { metodo: 'POST', rota: '/platform/ndi/ptz/:key', alvo: '/ndi/ptz/:key', descricao: 'Comando PTZ (pan/tilt/zoom/focoâ€¦)' },
  { metodo: 'GET', rota: '/platform/airplay', alvo: '/airplay', descricao: 'Estado das entradas AirPlay' },
  { metodo: 'POST', rota: '/platform/airplay/sources', alvo: '/airplay/sources', descricao: 'Cria entrada AirPlay' },
  { metodo: 'POST', rota: '/platform/airplay/sources/:key/enable', alvo: '/airplay/sources/:key/enable', descricao: '{ on } inicia/para entrada AirPlay' },
  { metodo: 'GET', rota: '/platform/miracast', alvo: '/miracast', descricao: 'Estado do Miracast/Wireless Display' },
  { metodo: 'POST', rota: '/platform/miracast/start', alvo: '/miracast/start', descricao: 'Inicia receptor Miracast' },
  { metodo: 'POST', rota: '/platform/miracast/stop', alvo: '/miracast/stop', descricao: 'Para receptor Miracast' },
  { metodo: 'GET', rota: '/platform/omt/status', alvo: '/omt/status', descricao: 'Status das fontes OMT' },
  { metodo: 'GET', rota: '/platform/omt/sources', alvo: '/omt/sources', descricao: 'Lista fontes OMT' },
  { metodo: 'POST', rota: '/platform/omt/sources', alvo: '/omt/sources', descricao: '{ address/name, profile } adiciona fonte OMT' },
  { metodo: 'DELETE', rota: '/platform/omt/sources/:key', alvo: '/omt/sources/:key', descricao: 'Remove fonte OMT' },
  { metodo: 'GET', rota: '/platform/dsk', alvo: '/dsk', descricao: 'Estado do DSK/overlays' },
  { metodo: 'POST', rota: '/platform/dsk/:key/reload', alvo: '/dsk/:key/reload', descricao: 'Recarrega asset do DSK' },
  { metodo: 'GET', rota: '/platform/ingest', alvo: '/ingest', descricao: 'Estado das entradas RTMP/SRT/WHIP' },
  { metodo: 'POST', rota: '/platform/ingest/enable', alvo: '/ingest/enable', descricao: '{ on } liga/desliga entradas' },
  { metodo: 'POST', rota: '/platform/ingest/sources', alvo: '/ingest/sources', descricao: 'Configura fontes de ingest' },
  { metodo: 'POST', rota: '/platform/ingest/sources/:key/studio', alvo: '/ingest/sources/:key/studio', descricao: 'Atribui a fonte ao estÃºdio' },
];

export const TIPOS = new Set(COMANDOS.map((c) => c.tipo));
export const CATEGORIAS = [...new Set(COMANDOS.map((c) => c.categoria))];

