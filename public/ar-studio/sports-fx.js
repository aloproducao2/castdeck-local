// SPDX-License-Identifier: AGPL-3.0-or-later
// Motor de Rotação 3D em tempo real com mouse (inércia + mola) e Efeitos de Apresentação Broadcast
// para o Modo Esporte do Cast AR (entradas cinematográficas, holofote, brilho TV, holograma, faíscas, pulso e impacto).
'use strict';

(function () {
  const ENTRY_MODES = [
    ['rise', 'Entrada: Padrão'],
    ['slam', 'Entrada: Impacto'],
    ['spin3d', 'Entrada: Giro 3D'],
    ['swoosh', 'Entrada: Voo Épico'],
    ['glitch', 'Entrada: Glitch AR'],
    ['holo', 'Entrada: Holograma'],
  ];

  const AURA_MODES = [
    ['none', 'Visual: Limpo'],
    ['spotlight', 'Visual: Holofote'],
    ['shine', 'Visual: Brilho TV'],
    ['holo', 'Visual: Holograma'],
    ['sparks', 'Visual: Faíscas'],
    ['pulse', 'Visual: Pulso'],
  ];

  const fx = {
    mouse3d: true,
    renderMode: '3d', // '2d' | '3d' individualizado por template
    entry: 'slam',
    aura: 'shine',
    // Offset 3D interativo por template em tempo real (sincronizado com #yaw / #tilt)
    yaw: 0,
    tilt: 0,
    velYaw: 0,
    velTilt: 0,
    targetYaw: null,
    targetTilt: null,
    spinBoost: 0,
    // Explosão / Impacto ao vivo
    burstAt: -9999,
    burstSparks: [],
    // Partículas contínuas para modo Faíscas
    embers: Array.from({ length: 34 }, (_, i) => ({
      x: ((i * 73) % 100) / 100,
      y: ((i * 37) % 100) / 100,
      vy: 0.09 + ((i * 19) % 100) / 520,
      vx: (((i * 29) % 100) - 50) / 900,
      r: 1.6 + ((i * 13) % 10) * 0.34,
      ph: i * 1.13,
    })),
    dragging: false,
    dragPtr: null,
    lastStep: 0,
  };

  function persistCurrent(patch) {
    window.__castArStudio?.saveTemplateSetting?.(patch);
  }

  function syncRotationToSliders(save = false) {
    const yNorm = Math.round(((((fx.yaw + 180) % 360) + 360) % 360) - 180);
    const tNorm = Math.round(Math.max(-55, Math.min(55, fx.tilt)));
    const yr = document.getElementById('yaw');
    const tr = document.getElementById('tilt');
    if (yr) { yr.value = String(yNorm); yr.oninput?.(); }
    if (tr) { tr.value = String(tNorm); tr.oninput?.(); }
    if (save) persistCurrent({ yaw: yNorm, tilt: tNorm });
  }

  function hexRgb(hex) {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(String(hex || '#7c5cff'));
    return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [124, 92, 255];
  }

  function step(now) {
    if (!fx.lastStep) { fx.lastStep = now - 16; }
    const dt = Math.min(0.05, Math.max(0.001, (now - fx.lastStep) / 1000));
    fx.lastStep = now;

    if (!fx.dragging) {
      // Mola suave quando usuário clicou em "↺ 0°" ou duplo clique
      if (fx.targetYaw !== null) {
        const dy = fx.targetYaw - fx.yaw;
        const dtilt = (fx.targetTilt ?? 0) - fx.tilt;
        fx.yaw += dy * Math.min(1, dt * 11);
        fx.tilt += dtilt * Math.min(1, dt * 11);
        fx.velYaw *= 0.6;
        fx.velTilt *= 0.6;
        if (Math.abs(dy) < 0.08 && Math.abs(dtilt) < 0.08) {
          fx.yaw = fx.targetYaw;
          fx.tilt = fx.targetTilt ?? 0;
          fx.targetYaw = null;
          fx.targetTilt = null;
          fx.velYaw = 0;
          fx.velTilt = 0;
          syncRotationToSliders(true);
        }
      } else {
        // Inércia fluida (arremesso com o mouse ou botão "🔄 360°")
        if (Math.abs(fx.velYaw) > 0.12 || Math.abs(fx.velTilt) > 0.12) {
          fx.yaw += fx.velYaw * dt;
          fx.tilt = Math.max(-55, Math.min(55, fx.tilt + fx.velTilt * dt));
          const damp = Math.exp(-dt * 2.6);
          fx.velYaw *= damp;
          fx.velTilt *= damp;
          if (Math.abs(fx.velYaw) < 2 && (fx.yaw > 180 || fx.yaw < -180)) {
            fx.yaw = ((((fx.yaw + 180) % 360) + 360) % 360) - 180;
          }
          if (Math.abs(fx.velYaw) <= 0.12 && Math.abs(fx.velTilt) <= 0.12) {
            fx.velYaw = 0;
            fx.velTilt = 0;
            syncRotationToSliders(true);
          }
        } else {
          fx.velYaw = 0;
          fx.velTilt = 0;
        }
      }
      syncBadge();
    }
  }

  function triggerSpin360(dir = 1) {
    if (fx.renderMode !== '3d') {
      setRenderMode('3d', true);
    }
    fx.targetYaw = null;
    fx.targetTilt = null;
    fx.velYaw = dir * 760;
    fx.velTilt = -18;
    fx.lastStep = performance.now() - 16;
    window.toast?.('Giro 360° em 3D!');
  }

  function triggerImpact(now = performance.now()) {
    fx.burstAt = now;
    fx.burstSparks = Array.from({ length: 42 }, (_, i) => {
      const ang = (i / 42) * Math.PI * 2 + (Math.random() - 0.5) * 0.28;
      const spd = 210 + Math.random() * 540;
      return {
        ang,
        spd,
        size: 2.2 + Math.random() * 4.5,
        gold: i % 3 === 0,
      };
    });
    // Micro-kick de 3D + replay de impacto se quiser
    fx.velTilt = -32;
  }

  function reset3D(smooth = true) {
    if (smooth) {
      fx.yaw = ((((fx.yaw + 180) % 360) + 360) % 360) - 180;
      fx.targetYaw = 0;
      fx.targetTilt = 0;
    } else {
      fx.yaw = 0; fx.tilt = 0; fx.velYaw = 0; fx.velTilt = 0;
      fx.targetYaw = null; fx.targetTilt = null;
      syncRotationToSliders(true);
    }
    syncBadge();
  }

  function isAnimating(now = performance.now(), entrySec = 99) {
    if (fx.dragging) return true;
    if (fx.aura !== 'none') return true;
    if (fx.targetYaw !== null) return true;
    if (Math.abs(fx.velYaw) > 0.12 || Math.abs(fx.velTilt) > 0.12) return true;
    if (now - fx.burstAt < 1250) return true;
    if (entrySec < 1.15) return true;
    return false;
  }

  // Calcula a transformação cinematográfica de entrada ajustada ao tamanho e posição da arte
  function entryTransform(entrySec, kind, now = performance.now(), is3d = true, baseBox = null) {
    const mode = fx.entry || 'rise';
    const bw = baseBox?.w || 680;
    const bh = baseBox?.h || 320;
    const bx = baseBox?.x ?? 300;
    const isCorner = bw < 560 || bh < 180;
    let dx = 0, dy = 0, scale = 1, addYaw = 0, addTilt = 0, alpha = 1, clipTop = 0, glitchAmt = 0;

    if (mode === 'rise') {
      const u = Math.max(0, Math.min(1, entrySec / 0.48));
      const e = 1 - Math.pow(1 - u, 3);
      const risePx = Math.min(72, Math.max(22, bh * 0.24));
      dy = (1 - e) * risePx;
      scale = (isCorner ? 0.92 : 0.88) + (isCorner ? 0.08 : 0.12) * e;
      alpha = Math.min(1, u * 2.2);
    } else if (mode === 'slam') {
      const u = Math.max(0, Math.min(1, entrySec / 0.56));
      const maxZoom = bw > 820 ? 1.48 : (isCorner ? 1.78 : 1.92);
      if (u < 0.42) {
        const k = u / 0.42;
        const e = k * k * k;
        scale = maxZoom - (maxZoom - 1) * e;
        addTilt = (1 - e) * 26;
        alpha = Math.min(1, k * 2.6);
      } else {
        const b = (u - 0.42) / 0.58;
        const osc = Math.exp(-b * 6.5) * Math.sin(b * Math.PI * 3.5);
        scale = 1 + osc * (isCorner ? 0.08 : 0.11);
        dy = Math.abs(osc) * -Math.min(10, Math.max(4, bh * 0.035));
        dx = osc * Math.min(7, Math.max(3, bw * 0.01));
      }
    } else if (mode === 'spin3d') {
      const u = Math.max(0, Math.min(1, entrySec / 0.82));
      const e = 1 - Math.pow(1 - u, 4);
      addYaw = (1 - e) * 360;
      addTilt = Math.sin(u * Math.PI) * 18;
      scale = 0.56 + 0.44 * e;
      alpha = Math.min(1, u * 2.8);
    } else if (mode === 'swoosh') {
      const u = Math.max(0, Math.min(1, entrySec / 0.58));
      const e = 1 - Math.pow(1 - u, 3.6);
      // Entra da lateral mais próxima respeitando o tamanho e a posição da arte (evita sumir fora da tela)
      const slideX = Math.min(480, Math.max(150, bx + bw * 0.42));
      const slideY = Math.min(82, Math.max(18, bh * 0.22));
      dx = (1 - e) * -slideX;
      dy = (1 - e) * slideY;
      addYaw = (1 - e) * -34;
      scale = 0.88 + 0.12 * e;
      alpha = Math.min(1, u * 2.4);
    } else if (mode === 'glitch') {
      const u = Math.max(0, Math.min(1, entrySec / 0.62));
      glitchAmt = u < 1 ? (1 - u) : 0;
      scale = 0.95 + 0.05 * Math.min(1, u * 1.8);
      const jit = Math.min(16, Math.max(6, bw * 0.02));
      dx = glitchAmt > 0.08 ? Math.sin(now * 0.13) * jit * glitchAmt : 0;
      alpha = Math.min(1, u * 3.5);
    } else if (mode === 'holo') {
      const u = Math.max(0, Math.min(1, entrySec / 0.72));
      const e = 1 - Math.pow(1 - u, 2.4);
      clipTop = 1 - e;
      alpha = Math.min(1, 0.25 + e * 0.75);
      addTilt = (1 - e) * 14;
    }

    // Micro-shake do botão ⚡ Impacto ao vivo (proporcional à arte)
    const bAge = (now - fx.burstAt) / 1000;
    if (bAge >= 0 && bAge < 0.45) {
      const k = Math.exp(-bAge * 10);
      dx += Math.sin(bAge * 95) * Math.min(11, Math.max(4, bw * 0.015)) * k;
      dy += Math.cos(bAge * 82) * Math.min(8, Math.max(3, bh * 0.025)) * k;
      scale *= 1 + 0.07 * k;
    }

    return { dx, dy, scale, addYaw: is3d ? addYaw : 0, addTilt: is3d ? addTilt : 0, alpha, clipTop, glitchAmt };
  }

  function resolveBox(boxOrCx, cyArg) {
    if (boxOrCx && typeof boxOrCx === 'object') {
      const w = Math.max(60, Number(boxOrCx.w) || 640);
      const h = Math.max(36, Number(boxOrCx.h) || 320);
      const x = Number.isFinite(+boxOrCx.x) ? +boxOrCx.x : 640 - w / 2;
      const y = Number.isFinite(+boxOrCx.y) ? +boxOrCx.y : 360 - h / 2;
      const cx = Number.isFinite(+boxOrCx.cx) ? +boxOrCx.cx : x + w / 2;
      const cy = Number.isFinite(+boxOrCx.cy) ? +boxOrCx.cy : y + h / 2;
      return { x, y, w, h, cx, cy };
    }
    const cx = Number.isFinite(+boxOrCx) ? +boxOrCx : 640;
    const cy = Number.isFinite(+cyArg) ? +cyArg : 360;
    return { x: cx - 320, y: cy - 160, w: 640, h: 320, cx, cy };
  }

  // Efeitos de fundo (atrás do grafismo AR, encaixados na caixa real da arte [x, y, w, h])
  function drawBack(c, t, entrySec, fade, accColor, now = performance.now(), boxOrCx = 640, cyArg = 360) {
    if (fade <= 0.01) return;
    const box = resolveBox(boxOrCx, cyArg);
    const { x: bx, y: by, w: bw, h: bh, cx, cy } = box;
    const [r, g, b] = hexRgb(accColor);
    const aura = fx.aura;
    c.save();
    c.globalAlpha = fade;

    if (aura === 'spotlight') {
      // Feixes volumétricos convergindo exatamente sobre a arte
      const spreadX = Math.max(140, bw * 0.44);
      const beamTopW = Math.max(18, Math.min(48, bw * 0.06));
      const beamBotW = Math.max(70, Math.min(260, bw * 0.32));
      const beamLen = Math.max(260, Math.min(820, bh * 1.45 + Math.max(160, cy + 40)));
      for (const dir of [-1, 1]) {
        const sw = Math.sin(t * 0.65 + dir * 1.2) * 0.14;
        const ox = Math.max(20, Math.min(1260, cx + dir * spreadX));
        const oy = Math.max(-40, by - Math.max(140, bh * 0.75));
        const ang = Math.atan2(cx - ox, cy - oy) * -1 + sw;
        c.save();
        c.translate(ox, oy);
        c.rotate(ang);
        const grd = c.createLinearGradient(0, 0, 0, beamLen);
        grd.addColorStop(0, `rgba(${r},${g},${b},0.34)`);
        grd.addColorStop(0.55, `rgba(255,255,255,0.11)`);
        grd.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = grd;
        c.beginPath();
        c.moveTo(-beamTopW, 0);
        c.lineTo(beamTopW, 0);
        c.lineTo(beamBotW, beamLen);
        c.lineTo(-beamBotW, beamLen);
        c.closePath();
        c.fill();
        c.restore();
      }
    } else if (aura === 'pulse') {
      // Anéis pulsantes proporcionais às dimensões da arte
      const baseRx = Math.max(55, bw * 0.34);
      const baseRy = Math.max(28, bh * 0.34);
      for (let i = 0; i < 3; i++) {
        const p = (t * 0.55 + i / 3) % 1;
        const k = 0.55 + p * 0.85;
        c.save();
        c.translate(cx, cy + bh * 0.04);
        c.strokeStyle = `rgba(${r},${g},${b},${((1 - p) * 0.44).toFixed(3)})`;
        c.lineWidth = Math.max(1.2, (3.6 * (1 - p) + 1) * Math.min(1.25, Math.max(0.65, bw / 520)));
        c.beginPath();
        c.ellipse(0, 0, baseRx * k, baseRy * k, 0, 0, Math.PI * 2);
        c.stroke();
        c.restore();
      }
    } else if (aura === 'holo') {
      // Base holográfica posicionada logo abaixo da arte com largura proporcional
      const ringY = Math.min(706, by + bh + Math.max(14, Math.min(34, bh * 0.12)));
      const ringR = Math.max(76, Math.min(420, bw * 0.54));
      c.save();
      c.translate(cx, ringY);
      c.scale(1, 0.22);
      const rg = c.createRadialGradient(0, 0, Math.max(6, ringR * 0.04), 0, 0, ringR);
      rg.addColorStop(0, 'rgba(0,209,255,0.40)');
      rg.addColorStop(0.65, `rgba(${r},${g},${b},0.16)`);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = rg;
      c.beginPath(); c.arc(0, 0, ringR, 0, Math.PI * 2); c.fill();
      c.strokeStyle = 'rgba(0,209,255,0.68)';
      c.lineWidth = Math.max(2, Math.min(4.5, ringR * 0.016));
      c.setLineDash([Math.max(12, ringR * 0.1), Math.max(8, ringR * 0.06)]);
      c.rotate(t * 0.7);
      c.beginPath(); c.arc(0, 0, ringR * 0.82, 0, Math.PI * 2); c.stroke();
      c.restore();
    }

    // Onda de choque da entrada Impacto ajustada exatamente ao tamanho da arte
    if (fx.entry === 'slam' && entrySec >= 0.22 && entrySec < 0.85) {
      const p = (entrySec - 0.22) / 0.63;
      const rx = Math.max(55, bw * (0.36 + p * 0.44));
      const ry = Math.max(32, bh * (0.38 + p * 0.52));
      c.save();
      c.translate(cx, cy);
      c.strokeStyle = `rgba(${r},${g},${b},${((1 - p) * 0.76).toFixed(3)})`;
      c.lineWidth = Math.max(1.5, 9 * (1 - p) * Math.min(1.2, Math.max(0.65, bw / 520)));
      c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); c.stroke();
      c.restore();
    }

    c.restore();
  }

  // Efeitos de frente (brilho especular TV, scanline holograma, laser de entrada, faíscas e impacto) ajustados à caixa da arte
  function drawFront(c, t, entrySec, fade, accColor, now = performance.now(), boxOrCx = 640, cyArg = 360) {
    if (fade <= 0.01) return;
    const box = resolveBox(boxOrCx, cyArg);
    const { x: bx, y: by, w: bw, h: bh, cx, cy } = box;
    const [r, g, b] = hexRgb(accColor);
    const aura = fx.aura;
    c.save();
    c.globalAlpha = fade;

    if (aura === 'shine') {
      // Varredura diagonal metálica exatamente sobre a largura/altura da arte
      const cycle = (t * 0.42) % 1;
      if (cycle < 0.36) {
        const p = cycle / 0.36;
        const bandW = Math.max(60, Math.min(160, bw * 0.22));
        const x = (bx - bandW * 1.4) + p * (bw + bandW * 2.8);
        c.save();
        c.globalCompositeOperation = 'source-atop';
        const grd = c.createLinearGradient(x - bandW, by, x + bandW, by + Math.max(60, bh * 0.65));
        grd.addColorStop(0, 'rgba(255,255,255,0)');
        grd.addColorStop(0.5, 'rgba(255,255,255,0.44)');
        grd.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = grd;
        c.fillRect(bx - 40, by - 40, bw + 80, bh + 80);
        c.restore();
      }
    } else if (aura === 'holo') {
      // Scanlines e feixe de varredura confinados à região real da arte
      c.save();
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = 'rgba(0,209,255,0.12)';
      const off = Math.floor((t * 48) % 6);
      const yStart = Math.max(0, Math.floor(by - 20));
      const yEnd = Math.min(720, Math.ceil(by + bh + 20));
      for (let y = yStart + off; y < yEnd; y += 6) c.fillRect(Math.max(0, bx - 30), y, bw + 60, 2);
      const beamSpan = bh + 52;
      const beamY = (by - 26) + ((t * Math.max(95, bh * 0.48)) % beamSpan);
      const beamHalf = Math.max(12, Math.min(28, bh * 0.14));
      const bg = c.createLinearGradient(0, beamY - beamHalf, 0, beamY + beamHalf);
      bg.addColorStop(0, 'rgba(0,209,255,0)');
      bg.addColorStop(0.5, 'rgba(180,248,255,0.52)');
      bg.addColorStop(1, 'rgba(0,209,255,0)');
      c.fillStyle = bg;
      c.fillRect(Math.max(0, bx - 30), beamY - beamHalf, bw + 60, beamHalf * 2);
      c.restore();
    } else if (aura === 'sparks') {
      // Faíscas subindo ao redor do contorno da arte (em vez de espalhadas pela tela inteira)
      const padX = Math.max(40, bw * 0.14);
      const padY = Math.max(30, bh * 0.2);
      const areaW = bw + padX * 2;
      const areaH = bh + padY * 2;
      const rScale = Math.max(0.65, Math.min(1.15, Math.hypot(bw, bh) / 760));
      for (const em of fx.embers) {
        const py = ((em.y - t * em.vy) % 1 + 1) % 1;
        const px = ((em.x + Math.sin(t * 1.4 + em.ph) * 0.05 + t * em.vx) % 1 + 1) % 1;
        const a = Math.sin(py * Math.PI) * 0.85;
        c.fillStyle = em.r > 3.6 ? `rgba(255,220,120,${a.toFixed(2)})` : `rgba(${r},${g},${b},${a.toFixed(2)})`;
        c.beginPath();
        c.arc(bx - padX + px * areaW, by - padY + py * areaH, em.r * rScale, 0, Math.PI * 2);
        c.fill();
      }
    }

    // Feixe laser da entrada Holograma alinhado à altura e largura reais da arte
    if (fx.entry === 'holo' && entrySec >= 0 && entrySec < 0.74) {
      const u = entrySec / 0.72;
      const e = 1 - Math.pow(1 - Math.min(1, u), 2.4);
      const scanY = (by - 16) + (1 - e) * (bh + 32);
      const lx = Math.max(8, bx - 16);
      const lw = Math.min(1264, bw + 32);
      c.fillStyle = '#7de8ff';
      c.shadowColor = '#00d1ff';
      c.shadowBlur = 14;
      c.fillRect(lx, scanY - 2, lw, 4);
      c.shadowBlur = 0;
    }

    // Flash + partículas do gatilho ao vivo "⚡ Impacto" dimensionados para a arte
    const bAge = (now - fx.burstAt) / 1000;
    if (bAge >= 0 && bAge < 1.15) {
      const p = bAge / 1.15;
      if (bAge < 0.32) {
        const fp = 1 - bAge / 0.32;
        c.save();
        c.globalCompositeOperation = 'source-atop';
        c.fillStyle = `rgba(255,255,255,${(fp * 0.55).toFixed(3)})`;
        c.fillRect(bx - 40, by - 40, bw + 80, bh + 80);
        c.restore();
      }
      const rx = Math.max(55, bw * (0.34 + p * 0.52));
      const ry = Math.max(32, bh * (0.36 + p * 0.62));
      c.strokeStyle = `rgba(255,214,118,${((1 - p) * 0.85).toFixed(3)})`;
      c.lineWidth = Math.max(1, 8 * (1 - p) * Math.min(1.2, Math.max(0.65, bw / 520)));
      c.beginPath();
      c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      c.stroke();

      const spScale = Math.max(0.42, Math.min(1.2, Math.hypot(bw, bh) / 720));
      for (const sp of fx.burstSparks) {
        const dist = sp.spd * spScale * bAge * (1 - p * 0.35);
        const x = cx + Math.cos(sp.ang) * dist;
        const y = cy + Math.sin(sp.ang) * dist * 0.72 + bAge * bAge * 110 * spScale;
        const a = Math.max(0, 1 - p * 1.1);
        c.fillStyle = sp.gold ? `rgba(255,220,110,${a.toFixed(2)})` : `rgba(${r},${g},${b},${a.toFixed(2)})`;
        c.beginPath();
        c.arc(x, y, sp.size * Math.max(0.7, spScale) * (1 - p * 0.5), 0, Math.PI * 2);
        c.fill();
      }
    }

    c.restore();
  }

  let lastDegTxt = '';
  function syncBadge() {
    const b = document.getElementById('fx-3d-deg');
    if (!b) return;
    if (fx.renderMode !== '3d') {
      if (lastDegTxt !== '2D') { lastDegTxt = '2D'; b.textContent = '2D'; }
      return;
    }
    const y = Math.round(((((fx.yaw + 180) % 360) + 360) % 360) - 180);
    const ti = Math.round(fx.tilt);
    const next = `${y}° / ${ti}°`;
    if (next !== lastDegTxt) { lastDegTxt = next; b.textContent = next; }
  }

  function setRenderMode(mode, save = true) {
    const m = mode === '3d' ? '3d' : '2d';
    fx.renderMode = m;
    const is3d = m === '3d';
    const d2 = document.getElementById('fx-dim-2d');
    const d3 = document.getElementById('fx-dim-3d');
    if (d2) d2.classList.toggle('active', !is3d);
    if (d3) d3.classList.toggle('active', is3d);
    const mBtn = document.getElementById('fx-mouse3d');
    if (mBtn) mBtn.disabled = !is3d;
    const rst = document.getElementById('fx-reset3d');
    if (rst) rst.disabled = !is3d;
    document.getElementById('stage')?.classList.toggle('cd-orbit-ready', is3d && fx.mouse3d);
    if (!is3d) {
      fx.velYaw = 0; fx.velTilt = 0; fx.targetYaw = null; fx.targetTilt = null; fx.dragging = false;
    }
    syncBadge();
    if (save) {
      persistCurrent({ renderMode: m });
      if (typeof syncTurfVisibility === 'function') syncTurfVisibility();
      if (typeof rebuild === 'function') rebuild();
      window.__cdRenderSmartPanel?.();
    }
  }

  function bindMouse3D() {
    const out = document.getElementById('out');
    if (!out || window.__cdSportsFxMouseBound) return;
    window.__cdSportsFxMouseBound = true;

    let prevX = 0, prevY = 0, prevT = 0;
    const canOrbit = (e) => {
      if (!fx.mouse3d || fx.renderMode !== '3d') return false;
      if (e.button !== 0) return false;
      if (window.CastArVirtualSet?.isActive?.()) return false;
      if (document.fullscreenElement) return false;
      if (window.__castArStudio?.isEditMode?.()) return false;
      if (window.__castArStudio?.mode === 'point') return false;
      if (typeof task !== 'undefined' && task) return false;
      return true;
    };

    out.addEventListener('pointerdown', (e) => {
      if (!canOrbit(e)) return;
      e.preventDefault();
      fx.dragging = true;
      fx.dragPtr = e.pointerId;
      fx.targetYaw = null;
      fx.targetTilt = null;
      fx.velYaw = 0;
      fx.velTilt = 0;
      prevX = e.clientX;
      prevY = e.clientY;
      prevT = performance.now();
      document.getElementById('stage')?.classList.add('cd-orbiting');
      try { out.setPointerCapture(e.pointerId); } catch {}
    });

    out.addEventListener('pointermove', (e) => {
      if (!fx.dragging || e.pointerId !== fx.dragPtr) return;
      const now = performance.now();
      const dt = Math.max(0.004, (now - prevT) / 1000);
      const dx = e.clientX - prevX;
      const dy = e.clientY - prevY;
      prevX = e.clientX;
      prevY = e.clientY;
      prevT = now;

      const dYaw = dx * 0.48;
      const dTilt = -dy * 0.34;
      fx.yaw += dYaw;
      fx.tilt = Math.max(-55, Math.min(55, fx.tilt + dTilt));
      // Velocidade instantânea suavizada p/ arremesso com inércia ao soltar o mouse
      fx.velYaw = fx.velYaw * 0.45 + (dYaw / dt) * 0.55;
      fx.velTilt = fx.velTilt * 0.45 + (dTilt / dt) * 0.55;
      syncBadge();
    });

    const endDrag = (e) => {
      if (!fx.dragging || (e && e.pointerId !== fx.dragPtr)) return;
      fx.dragging = false;
      fx.dragPtr = null;
      fx.velYaw = Math.max(-1100, Math.min(1100, fx.velYaw));
      fx.velTilt = Math.max(-240, Math.min(240, fx.velTilt));
      fx.lastStep = performance.now() - 16;
      if (Math.abs(fx.velYaw) < 8 && Math.abs(fx.velTilt) < 8) {
        fx.velYaw = 0; fx.velTilt = 0;
        syncRotationToSliders(true);
      }
      document.getElementById('stage')?.classList.remove('cd-orbiting');
    };
    out.addEventListener('pointerup', endDrag);
    out.addEventListener('pointercancel', endDrag);

    out.addEventListener('dblclick', () => {
      if (!fx.mouse3d || fx.renderMode !== '3d') return;
      if (window.CastArVirtualSet?.isActive?.() || window.__castArStudio?.isEditMode?.()) return;
      if (window.__castArStudio?.mode === 'point' || (typeof task !== 'undefined' && task)) return;
      reset3D(true);
      window.toast?.('Rotação 3D centralizada.');
    });
  }

  function injectBar() {
    if (document.getElementById('sportsFxBar')) return;
    const monitor = document.querySelector('.panel.monitor');
    if (!monitor) return;
    const bar = document.createElement('div');
    bar.id = 'sportsFxBar';
    bar.className = 'sports-fx-bar';
    bar.setAttribute('aria-label', 'Rotação 3D e efeitos de apresentação');
    bar.innerHTML = `
      <div class="fx-dim" role="group" aria-label="Modo de exibição deste template">
        <button type="button" id="fx-dim-2d" class="active" title="Modo 2D: fica reto na tela, ideal para placares e GCs">2D</button>
        <button type="button" id="fx-dim-3d" title="Modo 3D: dá profundidade e permite girar com o mouse">3D</button>
      </div>
      <button type="button" id="fx-mouse3d" class="active" title="Arraste o mouse na imagem para girar em 3D · Duplo clique centraliza">3D Mouse</button>
      <span id="fx-3d-deg" class="fx-deg" title="Ângulo atual (Rotação / Inclinação)">2D</span>
      <select id="fx-entry" aria-label="Efeito de entrada" title="Como a arte entra na tela">${ENTRY_MODES.map(([v, l]) => `<option value="${v}"${v === fx.entry ? ' selected' : ''}>${l}</option>`).join('')}</select>
      <select id="fx-aura" aria-label="Efeito visual ao vivo" title="Brilho ou luz contínua na arte">${AURA_MODES.map(([v, l]) => `<option value="${v}"${v === fx.aura ? ' selected' : ''}>${l}</option>`).join('')}</select>
      <div class="spacer"></div>
      <button type="button" id="fx-spin360" title="Dar um giro completo 360° em 3D">↻ 360°</button>
      <button type="button" id="fx-impact" class="fx-impact" title="Disparar efeito de gol / impacto ao vivo">⚡ Impacto</button>
      <button type="button" id="fx-reset3d" class="quiet" title="Voltar o ângulo 3D para o centro (0°)">↺ 0°</button>
    `;
    monitor.appendChild(bar);

    bar.querySelector('#fx-dim-2d').onclick = () => setRenderMode('2d', true);
    bar.querySelector('#fx-dim-3d').onclick = () => setRenderMode('3d', true);

    const mBtn = bar.querySelector('#fx-mouse3d');
    mBtn.onclick = () => {
      fx.mouse3d = !fx.mouse3d;
      mBtn.classList.toggle('active', fx.mouse3d);
      document.getElementById('stage')?.classList.toggle('cd-orbit-ready', fx.mouse3d && fx.renderMode === '3d');
      if (fx.mouse3d && window.__castArStudio?.isEditMode?.()) window.__castArStudio.toggleEditMode(false);
    };

    bar.querySelector('#fx-entry').onchange = (e) => {
      fx.entry = e.target.value;
      persistCurrent({ fxEntry: fx.entry });
      document.getElementById('replay')?.click();
    };
    bar.querySelector('#fx-aura').onchange = (e) => {
      fx.aura = e.target.value;
      persistCurrent({ fxAura: fx.aura });
    };
    bar.querySelector('#fx-spin360').onclick = () => triggerSpin360(1);
    bar.querySelector('#fx-impact').onclick = () => triggerImpact();
    bar.querySelector('#fx-reset3d').onclick = () => reset3D(true);
  }

  // Carrega os ajustes individualizados ao trocar de template!
  function applyTemplateSettings(s, kind) {
    fx.velYaw = 0; fx.velTilt = 0; fx.targetYaw = null; fx.targetTilt = null; fx.dragging = false;
    fx.yaw = Number(s?.yaw) || 0;
    fx.tilt = Number(s?.tilt) || 0;
    fx.entry = s?.fxEntry || 'slam';
    fx.aura = s?.fxAura || 'shine';
    const m = (s?.renderMode === '2d' || s?.renderMode === '3d')
      ? s.renderMode
      : (typeof defaultDimFor === 'function' ? defaultDimFor(kind) : '2d');
    const eSel = document.getElementById('fx-entry');
    if (eSel) eSel.value = fx.entry;
    const aSel = document.getElementById('fx-aura');
    if (aSel) aSel.value = fx.aura;
    setRenderMode(m, false);
    syncBadge();
  }

  window.SportsFX = {
    state: fx,
    step,
    isAnimating,
    entryTransform,
    drawBack,
    drawFront,
    triggerSpin360,
    triggerImpact,
    reset3D,
    setRenderMode,
    applyTemplateSettings,
    syncFromProject: () => {},
    syncBadge,
    setEntry(v) { if (ENTRY_MODES.some(([k]) => k === v)) { fx.entry = v; const el = document.getElementById('fx-entry'); if (el) el.value = v; persistCurrent({ fxEntry: v }); } },
    setAura(v) { if (AURA_MODES.some(([k]) => k === v)) { fx.aura = v; const el = document.getElementById('fx-aura'); if (el) el.value = v; persistCurrent({ fxAura: v }); } },
    setMouse3D(on) { fx.mouse3d = !!on; document.getElementById('fx-mouse3d')?.classList.toggle('active', fx.mouse3d); },
  };

  window.addEventListener('DOMContentLoaded', () => {
    injectBar();
    bindMouse3D();
    syncBadge();
  });
})();
