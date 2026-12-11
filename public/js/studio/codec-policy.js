// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Política de codec e perfis de qualidade da chamada.
//
// Regras de produto:
// - "auto" preserva exatamente o comportamento anterior (negociação do navegador).
// - Nenhum perfil remove RTX/NACK nem força queda de resolução.
// - O PGM local não é recodificado por esta camada; ela atua apenas no WebRTC
//   convidado <-> host. O melhor sinal do convidado é preservado para o PGM.
// - Se setCodecPreferences falhar, a chamada continua como estava.
const MIME = {
  av1: 'video/AV1',
  vp9: 'video/VP9',
  h264: 'video/H264',
  vp8: 'video/VP8',
};

export const CALL_QUALITY_PROFILES = [
  ['auto', 'Automático (atual)'],
  ['quality', 'Qualidade máxima (PGM)'],
  ['balanced', 'Equilibrado'],
  ['bandwidth', 'Economia de banda'],
  ['stability', 'Estabilidade'],
];

export const CALL_QUALITY_LABELS = Object.fromEntries(CALL_QUALITY_PROFILES);

const PROFILES = {
  // null = legado: não mexe em codec, bitrate ou degradação.
  auto: null,

  // Prioriza a imagem que entra no PGM. AV1/VP9 primeiro, mas com fallback.
  // O retorno ao convidado fica em prioridade menor que o sinal de entrada.
  quality: {
    codecOrder: [MIME.av1, MIME.vp9, MIME.h264, MIME.vp8],
    guestStart: 3_200_000,
    guestMin: 1_200_000,
    guestMax: 4_000_000,
    guestDegradation: 'maintain-resolution',
    returnBase: 2_200_000,
    returnMin: 1_200_000,
    returnDegradation: 'maintain-framerate',
  },

  balanced: {
    codecOrder: [MIME.h264, MIME.vp9, MIME.av1, MIME.vp8],
    guestStart: 2_200_000,
    guestMin: 1_000_000,
    guestMax: 3_000_000,
    guestDegradation: 'balanced',
    returnBase: 1_800_000,
    returnMin: 1_000_000,
    returnDegradation: 'balanced',
  },

  // Não é "qualidade mínima": o piso é mantido para a chamada continuar usável.
  bandwidth: {
    codecOrder: [MIME.av1, MIME.vp9, MIME.h264, MIME.vp8],
    guestStart: 1_400_000,
    guestMin: 1_000_000,
    guestMax: 2_000_000,
    guestDegradation: 'maintain-resolution',
    returnBase: 1_400_000,
    returnMin: 850_000,
    returnDegradation: 'maintain-framerate',
  },

  // H.264 primeiro: compatibilidade e hardware costumam dar chamada mais estável.
  stability: {
    codecOrder: [MIME.h264, MIME.vp8, MIME.vp9, MIME.av1],
    guestStart: 1_800_000,
    guestMin: 1_100_000,
    guestMax: 2_500_000,
    guestDegradation: 'maintain-framerate',
    returnBase: 1_600_000,
    returnMin: 950_000,
    returnDegradation: 'maintain-framerate',
  },
};

export function normalizeCallQuality(value) {
  const id = String(value || '').trim().toLowerCase();
  return PROFILES[id] !== undefined ? id : 'auto';
}

export function callQualitySettings(value) {
  return PROFILES[normalizeCallQuality(value)];
}

export function callQualityLabel(value) {
  return CALL_QUALITY_LABELS[normalizeCallQuality(value)] || CALL_QUALITY_LABELS.auto;
}

export function codecLabel(mime) {
  const m = String(mime || '').toLowerCase();
  if (m.includes('av1')) return 'AV1';
  if (m.includes('vp9')) return 'VP9';
  if (m.includes('vp8')) return 'VP8';
  if (m.includes('h264') || m.includes('avc')) return 'H.264';
  if (m.includes('h265') || m.includes('hevc')) return 'HEVC';
  return m || '—';
}

function videoCapabilities(transceiver) {
  try {
    // Sender e receiver expõem a mesma família de codecs; prefira a lista do
    // sender (quem decide o encode) e caia para o receiver se necessário.
    const caps = globalThis.RTCRtpSender?.getCapabilities?.('video')
      || globalThis.RTCRtpReceiver?.getCapabilities?.('video');
    return Array.isArray(caps?.codecs) ? caps.codecs : [];
  } catch {
    return [];
  }
}

// Reordena os codecs primários. Codecs auxiliares (RTX/RED/FEC) continuam na
// lista depois dos primários; se algo falhar, a negociação anterior permanece.
export function preferCodec(transceiver, profile) {
  if (!transceiver?.setCodecPreferences) return false;
  const id = normalizeCallQuality(profile);
  const settings = PROFILES[id];
  if (!settings) return false;
  const codecs = videoCapabilities(transceiver);
  if (!codecs.length) return false;
  const rank = (mime) => {
    const i = settings.codecOrder.findIndex((m) => String(mime || '').toLowerCase() === m.toLowerCase());
    return i === -1 ? 999 : i;
  };
  const primary = codecs.filter((c) => !/^video\/(rtx|red|ulpfec|flexfec)/i.test(c.mimeType || ''));
  const rest = codecs.filter((c) => !primary.includes(c));
  const sorted = [...primary].sort((a, b) => rank(a.mimeType) - rank(b.mimeType));
  const list = [...sorted, ...rest];
  if (!list.length) return false;
  // Não mexe se a ordem efetiva já é a desejada.
  const current = codecs.map((c) => c.mimeType).join('|');
  if (list.map((c) => c.mimeType).join('|') === current) return false;
  try {
    transceiver.setCodecPreferences(list);
    return true;
  } catch (e) {
    console.warn('[codec] preferência não aplicada:', e?.message || e);
    return false;
  }
}

export function guestSendProfile(profile) {
  const s = PROFILES[normalizeCallQuality(profile)];
  if (!s) return { start: 2_000_000, min: 400_000, max: 2_500_000, degradation: 'balanced' };
  return { start: s.guestStart, min: s.guestMin, max: s.guestMax, degradation: s.guestDegradation };
}

export function hostReturnProfile(profile) {
  const s = PROFILES[normalizeCallQuality(profile)];
  if (!s) return null;
  return { base: s.returnBase, min: s.returnMin, degradation: s.returnDegradation };
}
