// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Templates prontos de Estúdio (Pacote C).
//  - Os Templates preenchem cenas, GCs iniciais, cor e orientação em 1 clique.

const T = (s) => window.CDi18n?.t(s) ?? s;

export const STUDIO_TEMPLATES = [
  {
    id: 'podcast',
    icon: '🎙',
    name: 'Podcast 2 pessoas',
    desc: 'Cenas de abertura, plano aberto lado a lado, câmera individual e intervalo.',
    color: '#7c5cff',
    scenes: [
      { name: 'Abertura', layout: 'solo' },
      { name: 'Mesa (2 pessoas)', layout: 'grid' },
      { name: 'Host solo', layout: 'solo' },
      { name: 'Convidado solo', layout: 'solo' },
      { name: 'Intervalo', layout: 'solo' },
    ],
    banners: [
      { title: 'Bem-vindos ao Podcast', subtitle: 'Inscreva-se e mande sua pergunta no chat', style: 'modern' },
      { title: 'Nome do Convidado', subtitle: 'Especialista / Participação especial', style: 'modern' },
    ],
  },
  {
    id: 'news',
    icon: '📰',
    name: 'Jornal / Noticiário',
    desc: 'Âncora, bancada com repórter, tela dividida e GCs de manchete.',
    color: '#ef4444',
    scenes: [
      { name: 'Escaleta / Abertura', layout: 'solo' },
      { name: 'Âncora', layout: 'solo' },
      { name: 'Âncora + Repórter', layout: 'side' },
      { name: 'Tela cheia / VT', layout: 'solo' },
      { name: 'Plantão', layout: 'solo' },
    ],
    banners: [
      { title: 'URGENTE', subtitle: 'Acompanhe os detalhes ao vivo', style: 'modern' },
      { title: 'Âncora Principal', subtitle: 'Estúdio ao vivo', style: 'modern' },
      { title: 'Repórter de Rua', subtitle: 'Direto do local', style: 'modern' },
    ],
  },
  {
    id: 'church',
    icon: '⛪',
    name: 'Igreja / Culto',
    desc: 'Câmera principal, púlpito + projeção de letra, banda e aviso final.',
    color: '#d9a036',
    scenes: [
      { name: 'Boas-vindas', layout: 'solo' },
      { name: 'Louvor / Banda', layout: 'grid' },
      { name: 'Palavra / Púlpito', layout: 'solo' },
      { name: 'Projeção + Câmera', layout: 'pip' },
      { name: 'Encerramento', layout: 'solo' },
    ],
    banners: [
      { title: 'Culto Ao Vivo', subtitle: 'Seja bem-vindo! Compartilhe esta transmissão', style: 'modern' },
      { title: 'Avisos da Semana', subtitle: 'Confira nossa programação', style: 'modern' },
    ],
  },
  {
    id: 'gaming',
    icon: '🎮',
    name: 'Live Solo / Game',
    desc: 'Tela do jogo com câmera em canto (PiP), conversa em tela cheia e já volto.',
    color: '#10b981',
    scenes: [
      { name: 'Começando em breve', layout: 'solo' },
      { name: 'Jogo + Webcam', layout: 'pip' },
      { name: 'Just Chatting', layout: 'solo' },
      { name: 'Já volto', layout: 'solo' },
    ],
    banners: [
      { title: 'LIVE ON!', subtitle: 'Deixe o like e participe no chat', style: 'modern' },
    ],
  },
  {
    id: 'sports',
    icon: '⚽',
    name: 'Esporte + VAR',
    desc: 'Câmera principal, cabine de narração, câmera tática e replay.',
    color: '#0ea5e9',
    scenes: [
      { name: 'Pré-jogo', layout: 'grid' },
      { name: 'Câmera Principal', layout: 'solo' },
      { name: 'Narração + Campo', layout: 'pip' },
      { name: 'Replay / VAR', layout: 'solo' },
      { name: 'Intervalo / Placar', layout: 'solo' },
    ],
    banners: [
      { title: 'AO VIVO', subtitle: 'Cobertura completa da partida', style: 'modern' },
    ],
  },
  {
    id: 'vertical',
    icon: '📱',
    name: 'Entrevista Vertical 9:16',
    desc: 'Ideal para Reels, TikTok e YouTube Shorts com apresentador e convidado.',
    color: '#ec4899',
    vertical: true,
    scenes: [
      { name: 'Abertura 9:16', layout: 'solo' },
      { name: 'Entrevista dividida', layout: 'grid' },
      { name: 'Close apresentador', layout: 'solo' },
      { name: 'Close convidado', layout: 'solo' },
    ],
    banners: [
      { title: 'Ao Vivo no Vertical', subtitle: 'Comente aqui embaixo!', style: 'modern' },
    ],
  },
];

export function openTemplatesModal({ S, $, esc, toast, modal, confirmDialog, saveStudio, onApplied, openVertical }) {
  modal(`<div class="tpl-modal">
    <div class="row" style="justify-content:space-between;align-items:center;gap:12px;margin-bottom:8px;flex-wrap:wrap">
      <h3 style="margin:0;white-space:nowrap">✨ ${T('Templates de Estúdio')}</h3>
    </div>
    <p class="hint" style="margin:0 0 12px">${T('Aplique um modelo pronto com cenas, cor e GCs iniciais em 1 clique. Suas câmeras e fontes continuam intactas.')}</p>
    <div class="tpl-grid">
      ${STUDIO_TEMPLATES.map((tpl) => `
        <button type="button" class="tpl-card" data-tpl="${esc(tpl.id)}">
          <div class="tpl-ico" style="background:${esc(tpl.color)}22;color:${esc(tpl.color)}">${tpl.icon}</div>
          <strong>${esc(T(tpl.name))}</strong>
          <small>${esc(T(tpl.desc))}</small>
          <span class="tpl-meta">${tpl.scenes.length} ${tpl.scenes.length === 1 ? T('cena') : T('cenas')} · ${tpl.banners.length} ${tpl.banners.length === 1 ? 'GC' : T('GCs')}</span>
        </button>`).join('')}
    </div>
  </div>`, {
    onMount(m, close) {
      m.querySelectorAll('[data-tpl]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const tpl = STUDIO_TEMPLATES.find((x) => x.id === btn.dataset.tpl);
          if (!tpl) return;
          if (!(await confirmDialog(`${T('Aplicar template')} "${T(tpl.name)}"?\n${T('As cenas e GCs iniciais do modelo serão adicionados ao estúdio.')}`, { ok: T('Aplicar') }))) return;
          S.brand.color = tpl.color;
          document.documentElement.style.setProperty('--accent', tpl.color);
          S.brand.scenes ||= [];
          const now = Date.now();
          for (let i = 0; i < tpl.scenes.length; i++) {
            const sc = tpl.scenes[i];
            if (S.brand.scenes.some((x) => x.name === T(sc.name))) continue;
            S.brand.scenes.push({
              id: `sc_${now.toString(36)}_${i}`,
              name: T(sc.name),
              layout: sc.layout || 'solo',
              stage: [],
              slots: [],
              solo: null,
              banner: null,
              bannerMode: 'keep',
              trans: null,
            });
          }
          S.banners ||= [];
          for (let i = 0; i < tpl.banners.length; i++) {
            const b = tpl.banners[i];
            if (S.banners.some((x) => x.title === T(b.title))) continue;
            S.banners.push({
              id: `bn_${now.toString(36)}_${i}`,
              title: T(b.title),
              subtitle: T(b.subtitle),
              color: tpl.color,
              style: b.style || 'modern',
              showLogo: true,
            });
          }
          if (tpl.vertical) openVertical?.();
          saveStudio?.();
          onApplied?.(tpl);
          close();
          toast?.(`${T('Template aplicado')}: ${T(tpl.name)}`, 'ok');
        });
      });
    },
  });
}
