// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Dicionário i18n completo do CastLink Receiver (PT-BR, EN, ES, FR, DE) — zero rede, troca instantânea.

export const LANGS = [
  { id: 'pt-BR', label: 'PT' },
  { id: 'en', label: 'EN' },
  { id: 'es', label: 'ES' },
  { id: 'fr', label: 'FR' },
  { id: 'de', label: 'DE' },
];

// Mapa: chave -> [en, es, fr, de] (PT-BR usa a própria chave como fallback imediato)
const DICT = {
  'Aguardando estúdio': ['Waiting for studio', 'Esperando al estudio', 'En attente du studio', 'Warte auf Studio'],
  'CONECTANDO': ['CONNECTING', 'CONECTANDO', 'CONNEXION', 'VERBINDEN'],
  'ESTÚDIO OFFLINE': ['STUDIO OFFLINE', 'ESTUDIO OFFLINE', 'STUDIO HORS LIGNE', 'STUDIO OFFLINE'],
  'Multiview': ['Multiview', 'Multivista', 'Multivue', 'Multiview'],
  'Roteamento': ['Routing', 'Enrutamiento', 'Routage', 'Routing'],
  'IFB': ['IFB', 'IFB', 'IFB', 'IFB'],
  'Áudio': ['Audio', 'Audio', 'Audio', 'Audio'],
  'Gráficos': ['Graphs', 'Gráficos', 'Graphiques', 'Graphen'],
  'Ativar áudio': ['Enable audio', 'Activar audio', 'Activer l’audio', 'Audio aktivieren'],
  'NO AR': ['ON AIR', 'AL AIRE', 'À L’ANTENNE', 'ON AIR'],
  'ATENÇÃO': ['ALERT', 'ALERTA', 'ALERTE', 'WARNUNG'],
  'ESTÚDIO': ['STUDIO', 'ESTUDIO', 'STUDIO', 'STUDIO'],
  'Tela cheia': ['Fullscreen', 'Pantalla completa', 'Plein écran', 'Vollbild'],
  'Safe': ['Safe', 'Safe', 'Safe', 'Safe'],
  '3×3': ['3×3', '3×3', '3×3', '3×3'],
  'UMD': ['UMD', 'UMD', 'UMD', 'UMD'],
  'Fit': ['Fit', 'Ajustar', 'Ajuster', 'Einpassen'],
  'Fill': ['Fill', 'Llenar', 'Remplir', 'Füllen'],
  'Reconectar': ['Reconnect', 'Reconectar', 'Reconnecter', 'Neu verbinden'],
  'AGUARDANDO SINAL': ['AWAITING SIGNAL', 'ESPERANDO SEÑAL', 'SIGNAL EN ATTENTE', 'WARTE AUF SIGNAL'],
  'Aguardando…': ['Waiting…', 'Esperando…', 'En attente…', 'Warte…'],
  'Solo': ['Solo', 'Solo', 'Solo', 'Solo'],
  'HDMI': ['HDMI', 'HDMI', 'HDMI', 'HDMI'],
  'TELEMETRIA AO VIVO · 60s': ['LIVE TELEMETRY · 60s', 'TELEMETRÍA EN VIVO · 60s', 'TÉLÉMÉTRIE DIRECT · 60s', 'LIVE-TELEMETRIE · 60s'],
  'Bitrate': ['Bitrate', 'Tasa de bits', 'Débit', 'Bitrate'],
  'FPS': ['FPS', 'FPS', 'FPS', 'FPS'],
  'Roteamento de Saídas': ['Output Routing', 'Enrutamiento de Salidas', 'Routage des Sorties', 'Ausgangs-Routing'],
  'Envie qualquer sinal limpo para HDMI/TV ou placa Blackmagic DeckLink / SDI.': [
    'Route any clean feed to HDMI/TV or a Blackmagic DeckLink / SDI card.',
    'Envía cualquier señal limpia a HDMI/TV o tarjeta Blackmagic DeckLink / SDI.',
    'Envoyez tout signal propre vers HDMI/TV ou carte Blackmagic DeckLink / SDI.',
    'Sende jedes saubere Signal an HDMI/TV oder Blackmagic DeckLink / SDI.',
  ],
  'HDMI / Telas (Saída Limpa)': ['HDMI / Displays (Clean Feed)', 'HDMI / Pantallas (Salida Limpia)', 'HDMI / Écrans (Sortie Propre)', 'HDMI / Monitore (Clean Feed)'],
  'Janela sem moldura, sem tally, sem HUD e sem áudio IFB.': [
    'Borderless window, no tally, no HUD and no IFB audio.',
    'Ventana sin bordes, sin tally, sin HUD y sin audio IFB.',
    'Fenêtre sans bordure, sans tally, sans HUD ni audio IFB.',
    'Rahmenloses Fenster, ohne Tally, ohne HUD und ohne IFB-Audio.',
  ],
  'Abrir limpa': ['Open clean', 'Abrir limpia', 'Ouvrir propre', 'Sauber öffnen'],
  'Atualizar': ['Refresh', 'Actualizar', 'Actualiser', 'Aktualisieren'],
  'Nenhuma placa Blackmagic DeckLink detectada neste PC. Execute o CastLink Receiver na máquina com a placa instalada.': [
    'No Blackmagic DeckLink card detected on this PC. Run CastLink Receiver on the machine with the card installed.',
    'No se detectó ninguna tarjeta Blackmagic DeckLink en este PC. Ejecuta CastLink Receiver en la máquina con la tarjeta.',
    'Aucune carte Blackmagic DeckLink détectée sur ce PC. Lancez CastLink Receiver sur la machine équipée.',
    'Keine Blackmagic DeckLink-Karte auf diesem PC erkannt. Starte CastLink Receiver auf dem Rechner mit der Karte.',
  ],
  'IFB & Comunicação': ['IFB & Comms', 'IFB y Comunicación', 'IFB & Comms', 'IFB & Kommunikation'],
  'Canal isolado do programa. Nunca vaza para HDMI limpo ou SDI.': [
    'Isolated from program audio. Never leaks to clean HDMI or SDI.',
    'Canal aislado del programa. Nunca se filtra a HDMI limpio ni SDI.',
    'Isolé du programme. Ne fuit jamais vers HDMI propre ou SDI.',
    'Vom Programmsignal isoliert. Nie auf sauberem HDMI oder SDI.',
  ],
  'Estúdio em silêncio': ['Studio idle', 'Estudio en silencio', 'Studio silencieux', 'Studio stumm'],
  'ESTÚDIO FALANDO NO IFB': ['STUDIO TALKING ON IFB', 'ESTUDIO HABLANDO EN IFB', 'STUDIO PARLE SUR IFB', 'STUDIO SPRICHT AUF IFB'],
  'Saída do fone IFB (isolada do PGM)': ['IFB headset output (isolated from PGM)', 'Salida de auricular IFB (aislada del PGM)', 'Sortie casque IFB (isolée du PGM)', 'IFB-Kopfhörerausgang (isoliert vom PGM)'],
  'Volume do retorno IFB': ['IFB return volume', 'Volumen de retorno IFB', 'Volume retour IFB', 'IFB-Rückhörlautstärke'],
  'Microfone Talkback': ['Talkback microphone', 'Micrófono Talkback', 'Micro Talkback', 'Talkback-Mikrofon'],
  'FALAR COM O ESTÚDIO': ['TALK TO STUDIO', 'HABLAR CON EL ESTUDIO', 'PARLER AU STUDIO', 'MIT STUDIO SPRECHEN'],
  'Segure Espaço ou clique para travar': ['Hold Space or click to latch', 'Mantén Espacio o haz clic para fijar', 'Maintenir Espace ou cliquer pour verrouiller', 'Leertaste halten oder klicken zum Einrasten'],
  'Histórico de Deixas': ['Cue History', 'Historial de Señales', 'Historique des Cues', 'Cue-Verlauf'],
  'Nenhuma deixa recebida ainda.': ['No cues received yet.', 'Aún no se recibieron señales.', 'Aucun cue reçu pour le moment.', 'Noch keine Cues empfangen.'],
  'Monitoração de Áudio': ['Audio Monitoring', 'Monitoreo de Audio', 'Écoute Audio', 'Audio-Monitoring'],
  'Separe fisicamente a saída do programa (PGM) da saída do fone IFB.': [
    'Physically separate program output (PGM) from the IFB headset.',
    'Separa físicamente la salida del programa (PGM) del auricular IFB.',
    'Séparez physiquement la sortie programme (PGM) du casque IFB.',
    'Programmausgang (PGM) physisch vom IFB-Kopfhörer trennen.',
  ],
  'IFB e PGM estão na mesma saída de áudio. Escolha dispositivos distintos para isolamento total.': [
    'IFB and PGM share the same audio output. Select distinct devices for full isolation.',
    'IFB y PGM usan la misma salida de audio. Elige dispositivos distintos para aislamiento total.',
    'IFB et PGM utilisent la même sortie audio. Choisissez des périphériques distincts.',
    'IFB und PGM nutzen denselben Audioausgang. Wähle getrennte Geräte für volle Isolation.',
  ],
  'Saída de áudio do Programa (PGM)': ['Program audio output (PGM)', 'Salida de audio del Programa (PGM)', 'Sortie audio Programme (PGM)', 'Programm-Audioausgang (PGM)'],
  'Volume mestre (PGM)': ['Master volume (PGM)', 'Volumen maestro (PGM)', 'Volume master (PGM)', 'Master-Lautstärke (PGM)'],
  'Silenciar monitor local (PGM)': ['Mute local monitor (PGM)', 'Silenciar monitor local (PGM)', 'Couper le moniteur local (PGM)', 'Lokalen Monitor stummschalten (PGM)'],
  'Tom de calibração 1 kHz (-18 dBFS)': ['1 kHz calibration tone (-18 dBFS)', 'Tono de calibración 1 kHz (-18 dBFS)', 'Tonalité de calibration 1 kHz (-18 dBFS)', '1-kHz-Kalibrierton (-18 dBFS)'],
  'Escuta ativa no monitor': ['Active monitor listening', 'Escucha activa en monitor', 'Écoute active au moniteur', 'Aktive Monitor-Wiedergabe'],
  'Volume por sinal': ['Per-signal volume', 'Volumen por señal', 'Volume par signal', 'Lautstärke pro Signal'],
  'Saída de áudio': ['Audio output', 'Salida de audio', 'Sortie audio', 'Audioausgang'],
  'Saída padrão do sistema': ['System default output', 'Salida predeterminada', 'Sortie par défaut', 'Systemstandard'],
  'Fixar barra': ['Pin bar', 'Fijar barra', 'Épingler la barre', 'Leiste anheften'],
  'Desafixar barra': ['Unpin bar', 'Desfijar barra', 'Détacher la barre', 'Leiste lösen'],
  '24/7 Ativo': ['24/7 Active', '24/7 Activo', '24/7 Actif', '24/7 Aktiv'],
  'Trocar sinal': ['Switch signal', 'Cambiar señal', 'Changer de signal', 'Signal wechseln'],
  'Voltar ao console': ['Back to console', 'Volver a consola', 'Retour console', 'Zur Konsole'],
  'Sem áudio / Mudo': ['Muted', 'Silenciado', 'Muet', 'Stumm'],
  'Limpar cache e reconectar': ['Clear cache & reconnect', 'Limpiar caché y reconectar', 'Vider cache & reconnecter', 'Cache leeren & verbinden'],
  'Ouvindo': ['Listening', 'Escuchando', 'En écoute', 'Aktiv'],
  'Ouvir': ['Listen', 'Escuchar', 'Écouter', 'Hören'],
  'Gráficos & Telemetria': ['Graphs & Telemetry', 'Gráficos y Telemetría', 'Graphiques & Télémétrie', 'Graphen & Telemetrie'],
  'Histórico leve dos últimos 60 s (Canvas 2D a 1 Hz, zero impacto no vídeo).': [
    'Lightweight 60 s history (Canvas 2D @ 1 Hz, zero video impact).',
    'Historial ligero de 60 s (Canvas 2D a 1 Hz, cero impacto en video).',
    'Historique léger 60 s (Canvas 2D à 1 Hz, zéro impact vidéo).',
    'Leichter 60-s-Verlauf (Canvas 2D @ 1 Hz, null Video-Overhead).',
  ],
  'Bitrate (Mbps)': ['Bitrate (Mbps)', 'Tasa de bits (Mbps)', 'Débit (Mbps)', 'Bitrate (Mbps)'],
  'Cadência (FPS)': ['Frame rate (FPS)', 'Cadencia (FPS)', 'Cadence (FPS)', 'Bildrate (FPS)'],
  'Latência / Jitter (ms)': ['Latency / Jitter (ms)', 'Latencia / Jitter (ms)', 'Latence / Gigue (ms)', 'Latenz / Jitter (ms)'],
  'Cadeia de Transporte': ['Transport Chain', 'Cadena de Transporte', 'Chaîne de Transport', 'Transportkette'],
  'Copiar JSON': ['Copy JSON', 'Copiar JSON', 'Copier JSON', 'JSON kopieren'],
  'Reconectar ICE': ['Reconnect ICE', 'Reconectar ICE', 'Reconnecter ICE', 'ICE neu verbinden'],
  'Snapshot QC': ['QC Snapshot', 'Captura QC', 'Capture QC', 'QC-Schnappschuss'],
  'Ocultar interface': ['Hide UI', 'Ocultar interfaz', 'Masquer l’interface', 'UI ausblenden'],
  'Mostrar interface': ['Show UI', 'Mostrar interfaz', 'Afficher l’interface', 'UI einblenden'],
  'Transporte': ['Transport', 'Transporte', 'Transport', 'Transport'],
  'Codec': ['Codec', 'Códec', 'Codec', 'Codec'],
  'Decoder': ['Decoder', 'Decodificador', 'Décodeur', 'Decoder'],
  'Resolução': ['Resolution', 'Resolución', 'Résolution', 'Auflösung'],
  'Drops': ['Drops', 'Descartes', 'Pertes images', 'Drops'],
  'Jitter': ['Jitter', 'Jitter', 'Gigue', 'Jitter'],
  'Modo': ['Mode', 'Modo', 'Mode', 'Modus'],
  'Direto (P2P)': ['Direct (P2P)', 'Directo (P2P)', 'Direct (P2P)', 'Direkt (P2P)'],
  'App Desktop': ['Desktop App', 'App de Escritorio', 'App Bureau', 'Desktop-App'],
  'Navegador': ['Browser', 'Navegador', 'Navigateur', 'Browser'],
  'Tela cheia (F)': ['Fullscreen (F)', 'Pantalla completa (F)', 'Plein écran (F)', 'Vollbild (F)'],
  'Saída padrão (Fone IFB)': ['Default output (IFB Headset)', 'Salida predeterminada (IFB)', 'Sortie par défaut (Casque IFB)', 'Standardausgang (IFB-Headset)'],
  'Saída padrão (Monitor PGM)': ['Default output (PGM Monitor)', 'Salida predeterminada (PGM)', 'Sortie par défaut (Moniteur PGM)', 'Standardausgang (PGM-Monitor)'],
  'Microfone padrão': ['Default microphone', 'Micrófono predeterminado', 'Microphone par défaut', 'Standardmikrofon'],
  'Monitor de referência multi-sinal, saída HDMI/SDI limpa e IFB isolado.': [
    'Multi-signal reference monitor, clean HDMI/SDI output and isolated IFB.',
    'Monitor de referencia multiseñal, salida HDMI/SDI limpia e IFB aislado.',
    'Moniteur de référence multi-signaux, sortie HDMI/SDI propre et IFB isolé.',
    'Multi-Signal-Referenzmonitor, sauberes HDMI/SDI und isoliertes IFB.',
  ],
  'Link ou código do receptor': ['Receiver link or token', 'Enlace o código del receptor', 'Lien ou code du récepteur', 'Empfänger-Link oder Token'],
  'Conectar ao Estúdio': ['Connect to Studio', 'Conectar al Estudio', 'Connecter au Studio', 'Mit Studio verbinden'],
  'Recentes': ['Recent', 'Recientes', 'Récents', 'Zuletzt'],
  'Acesso protegido': ['Protected access', 'Acceso protegido', 'Accès protégé', 'Geschützter Zugriff'],
  'Digite o PIN fornecido pelo estúdio para liberar o sinal.': [
    'Enter the PIN provided by the studio to unlock the feed.',
    'Introduce el PIN del estudio para desbloquear la señal.',
    'Entrez le PIN fourni par le studio pour déverrouiller le signal.',
    'Gib die Studio-PIN ein, um das Signal freizuschalten.',
  ],
  'Desbloquear receptor': ['Unlock receiver', 'Desbloquear receptor', 'Déverrouiller le récepteur', 'Empfänger entsperren'],
  'Receptor desconectado': ['Receiver disconnected', 'Receptor desconectado', 'Récepteur déconnecté', 'Empfänger getrennt'],
  'Acesso revogado': ['Access revoked', 'Acceso revocado', 'Accès révoqué', 'Zugriff widerrufen'],
  'Este link do CastLink Receiver foi revogado pelo estúdio.': [
    'This CastLink Receiver link was revoked by the studio.',
    'Este enlace de CastLink Receiver fue revocado por el estudio.',
    'Ce lien CastLink Receiver a été révoqué par le studio.',
    'Dieser CastLink Receiver-Link wurde vom Studio widerrufen.',
  ],
  'Link inválido': ['Invalid link', 'Enlace inválido', 'Lien invalide', 'Ungültiger Link'],
  'Tentar novamente': ['Try again', 'Reintentar', 'Réessayer', 'Erneut versuchen'],
  'Abrir outro link': ['Open another link', 'Abrir otro enlace', 'Ouvrir un autre lien', 'Anderen Link öffnen'],
  'BITRATE': ['BITRATE', 'BITRATE', 'DÉBIT', 'BITRATE'],
  'PERDA': ['LOSS', 'PÉRDIDA', 'PERTE', 'VERLUST'],
  'quadros/s': ['frames/s', 'cuadros/s', 'images/s', 'Bilder/s'],
};

const LANG_KEY = 'castlink.rx.lang.v1';

export function detectLang() {
  try {
    const saved = localStorage.getItem(LANG_KEY) || localStorage.getItem('castdeck.lang') || '';
    if (LANGS.some((l) => l.id === saved)) return saved;
  } catch {}
  const nav = (navigator.language || 'pt-BR').toLowerCase();
  if (nav.startsWith('pt')) return 'pt-BR';
  if (nav.startsWith('es')) return 'es';
  if (nav.startsWith('fr')) return 'fr';
  if (nav.startsWith('de')) return 'de';
  return 'en';
}

let currentLang = detectLang();

export function getLang() { return currentLang; }

export function setLang(lang) {
  if (!LANGS.some((l) => l.id === lang)) return currentLang;
  currentLang = lang;
  try { localStorage.setItem(LANG_KEY, lang); } catch {}
  applyDomI18n();
  return currentLang;
}

export function t(key) {
  if (currentLang === 'pt-BR') return key;
  const row = DICT[key];
  if (!row) return key;
  const idx = currentLang === 'en' ? 0 : currentLang === 'es' ? 1 : currentLang === 'fr' ? 2 : 3;
  return row[idx] || key;
}

export function applyDomI18n(root = document) {
  document.documentElement.lang = currentLang;
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key) el.textContent = t(key);
  });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const key = el.getAttribute('data-i18n-title');
    if (key) el.title = t(key);
  });
  root.querySelectorAll('[data-i18n-ph]').forEach((el) => {
    const key = el.getAttribute('data-i18n-ph');
    if (key) el.placeholder = t(key);
  });
}
