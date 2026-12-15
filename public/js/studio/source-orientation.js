// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Orientação de câmera: CastLink/celular pode enviar retrato (ex.: 1080x1920) em vez de 16:9.
// Em vez de recortar o retrato para preencher um palco horizontal, a fonte é exibida inteira
// (com fundo desfocado) até o operador escolher um enquadramento manual.
export const PORTRAIT_RATIO = 1.15;

export function isPortraitVideo(vw, vh) {
  const w = Number(vw);
  const h = Number(vh);
  return w > 0 && h > 0 && h > w * PORTRAIT_RATIO;
}

// Decisão de enquadramento compartilhada pelo palco, PIP e prévia.
// `adjust` (enquadramento manual) sempre manda; `baseContain` cobre tela/mídia/browser.
export function sourceContain({ source, vw, vh, vertical = false, adjust = null, baseContain = false } = {}) {
  if (adjust) return adjust.fit === 'contain';
  if (baseContain) return true;
  return !vertical && source?.kind === 'camera' && isPortraitVideo(vw, vh);
}

// Verdadeiro só quando o enquadramento automático de retrato está agindo (para usar fundo desfocado).
export function isAutoPortrait({ source, vw, vh, vertical = false, adjust = null } = {}) {
  return !adjust && !vertical && source?.kind === 'camera' && isPortraitVideo(vw, vh);
}
