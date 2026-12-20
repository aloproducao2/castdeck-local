// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Guia animado do painel principal. Usa os mesmos componentes (.card/.btn) e
// destaca cada área com spotlight. Abre uma vez por navegador e pode ser
// reaberto pelo botão ? do topo.
import { h } from '../ui.js';

export function createStudioTour({ mount, steps, storageKey = 'castdeck.studio.tour.v1', auto = true } = {}) {
  if (!mount || !Array.isArray(steps) || !steps.length) return { start() {}, stop() {}, isOpen: () => false };
  const tour = h(`
    <div class="lb-tour" id="studio-tour" hidden>
      <div class="lb-tour-card card" role="dialog" aria-modal="true" aria-labelledby="studio-tour-title">
        <div class="lb-tour-top"><span class="lb-tour-kicker">Primeira configuração</span><button class="lb-tour-x" id="studio-tour-close" type="button" aria-label="Fechar guia">×</button></div>
        <div class="lb-tour-dots" id="studio-tour-dots" aria-hidden="true"></div>
        <h3 id="studio-tour-title"></h3>
        <p class="sub" id="studio-tour-body"></p>
        <div class="lb-tour-actions">
          <button class="btn sm ghost" id="studio-tour-skip" type="button">Pular guia</button>
          <span class="grow"></span>
          <button class="btn sm" id="studio-tour-prev" type="button">Voltar</button>
          <button class="btn sm primary" id="studio-tour-next" type="button">Próximo</button>
        </div>
      </div>
    </div>`);
  mount.append(tour);
  const card = tour.querySelector('.lb-tour-card');
  const title = tour.querySelector('#studio-tour-title');
  const body = tour.querySelector('#studio-tour-body');
  const dots = tour.querySelector('#studio-tour-dots');
  const prev = tour.querySelector('#studio-tour-prev');
  const next = tour.querySelector('#studio-tour-next');
  let index = 0;
  let open = false;
  let activeCleanup = null;
  let finishing = false;

  const targetOf = (step) => (step?.target ? mount.querySelector(step.target) : null);
  const clearTarget = () => mount.querySelectorAll('.lb-tour-target').forEach((n) => n.classList.remove('lb-tour-target'));
  const markSeen = () => { try { localStorage.setItem(storageKey, '1'); } catch {} };

  function runCleanup() {
    try { activeCleanup?.(); } catch {}
    activeCleanup = null;
  }

  // Finalização: confete + selo de concluído, sem fechar na hora.
  function finish() {
    if (finishing) return;
    finishing = true;
    runCleanup();
    clearTarget();
    tour.classList.add('finishing');
    const done = h('<div class="lb-tour-done"><div class="lb-tour-done-card card"><div class="lb-tour-check" aria-hidden="true">✓</div><h3>Tudo pronto!</h3><p class="sub">Você concluiu a primeira configuração. O botão ? fica no topo para voltar aqui quando quiser.</p></div></div>');
    tour.appendChild(done);
    const colors = ['#8b5cf6', '#c4b5fd', '#3ddc97', '#f9ce1f', '#f472b6', '#60a5fa'];
    for (let i = 0; i < 44; i++) {
      const bit = document.createElement('i');
      bit.className = 'lb-confetti';
      bit.style.left = (46 + Math.random() * 8) + '%';
      bit.style.top = (34 + Math.random() * 10) + '%';
      bit.style.background = colors[i % colors.length];
      tour.appendChild(bit);
      // Web Animations API: anima mesmo quando o CSS de reduced-motion está ativo.
      const dx = Math.random() * 300 - 150;
      const dy = Math.random() * 280 - 140;
      const rot = Math.random() * 720;
      const dur = 1100 + Math.random() * 800;
      const delay = Math.random() * 180;
      try {
        bit.animate([
          { opacity: 0, transform: 'translate(-50%,-50%) scale(.35) rotate(0deg)' },
          { opacity: 1, offset: 0.18 },
          { opacity: 0, transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(1) rotate(${rot}deg)` },
        ], { duration: dur, delay, easing: 'cubic-bezier(.15,.65,.35,1)', fill: 'both' });
      } catch {}
    }
    setTimeout(() => {
      finishing = false;
      markSeen();
      open = false;
      tour.hidden = true;
      tour.classList.remove('finishing');
      done.remove();
      tour.querySelectorAll('.lb-confetti').forEach((n) => n.remove());
      setTimeout(() => mount.querySelector('#btn-tour-help')?.focus({ preventScroll: true }), 40);
    }, 2200);
  }

  function render() {
    runCleanup();
    const step = steps[index];
    if (!step) return;
    clearTarget();
    const target = targetOf(step);
    if (target) {
      target.classList.add('lb-tour-target');
      const r = target.getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight) target.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      // Card em cima quando o destaque está na metade de baixo, para não cobrir o alvo.
      card.classList.toggle('at-top', r.top > innerHeight * 0.52 || r.bottom > innerHeight * 0.78);
    } else {
      card.classList.remove('at-top');
    }
    tour.classList.toggle('has-target', !!target);
    title.textContent = step.title;
    body.textContent = step.body;
    dots.innerHTML = steps.map((_, i) => `<i class="${i === index ? 'on' : ''}"></i>`).join('');
    prev.disabled = index === 0;
    next.textContent = index === steps.length - 1 ? 'Concluir' : 'Próximo';
    card.classList.remove('lb-tour-anim');
    void card.offsetWidth;
    card.classList.add('lb-tour-anim');
    activeCleanup = typeof step.enter === 'function' ? step.enter() || null : null;
    const afterTarget = targetOf(step);
    if (afterTarget && afterTarget !== target) {
      clearTarget();
      afterTarget.classList.add('lb-tour-target');
    }
    if (afterTarget) {
      const r2 = afterTarget.getBoundingClientRect();
      if (r2.height > 0 && (r2.top < 0 || r2.bottom > innerHeight)) afterTarget.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      card.classList.toggle('at-top', r2.height > 0 && (r2.top > innerHeight * 0.52 || r2.bottom > innerHeight * 0.78));
      tour.classList.add('has-target');
    }
  }

  function start() {
    if (open) return;
    open = true;
    index = 0;
    tour.hidden = false;
    render();
    setTimeout(() => next.focus({ preventScroll: true }), 60);
  }

  function stop(seen = true) {
    runCleanup();
    tour.classList.remove('finishing');
    tour.querySelectorAll('.lb-confetti, .lb-tour-done').forEach((n) => n.remove());
    finishing = false;
    open = false;
    tour.hidden = true;
    clearTarget();
    if (seen) markSeen();
    setTimeout(() => mount.querySelector('#btn-tour-help')?.focus({ preventScroll: true }), 40);
  }

  prev.onclick = () => {
    index = Math.max(0, index - 1);
    render();
  };
  next.onclick = () => {
    if (index >= steps.length - 1) return finish();
    index += 1;
    render();
  };
  tour.querySelector('#studio-tour-skip').onclick = () => stop(true);
  tour.querySelector('#studio-tour-close').onclick = () => stop(true);
  document.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); stop(true); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); next.click(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); prev.click(); }
  });
  if (auto) {
    try {
      if (!localStorage.getItem(storageKey)) setTimeout(() => { if (!open) start(); }, 1400);
    } catch {}
  }
  return { start, stop, isOpen: () => open };
}
