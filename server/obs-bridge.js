// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Ponte OBS ↔ CastDeck (integração via plugin): lista cenas/fontes do OBS e
// permite escolher vídeo + áudio para o PGM. Usa o obs-websocket do OBS 28+.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import WebSocket from 'ws';

const PGM_SCENE = 'CastDeck PGM';
let pgmPrev = null; // { scene, mutes: { inputName: muted }, video, audio }

function cfgPath() {
  return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'obs-studio', 'plugin_config', 'obs-websocket', 'config.json');
}
function readCfg() {
  try { return JSON.parse(fs.readFileSync(cfgPath(), 'utf8')); } catch { return null; }
}

function rpc(url, password, requestType, requestData = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => { try { ws.terminate(); } catch {} reject(new Error('OBS não respondeu em 4 s. O OBS está aberto?')); }, 4000);
    let id = 0;
    const done = (fn, v) => { clearTimeout(timer); try { ws.close(); } catch {} fn(v); };
    ws.on('error', (e) => done(reject, new Error('OBS WebSocket: ' + e.message)));
    ws.on('message', (raw) => {
      let m;
      try { m = JSON.parse(String(raw)); } catch { return; }
      if (m.op === 0) {
        const d = m.d || {};
        const auth = d.authentication ? (() => {
          const secret = crypto.createHash('sha256').update(String(password || '') + String(d.authentication.salt || '')).digest('base64');
          return crypto.createHash('sha256').update(secret + String(d.authentication.challenge || '')).digest('base64');
        })() : undefined;
        ws.send(JSON.stringify({ op: 1, d: { rpcVersion: 1, ...(auth ? { authentication: auth } : {}) } }));
        return;
      }
      if (m.op === 2) {
        ws.send(JSON.stringify({ op: 6, d: { requestType, requestId: String(++id), requestData } }));
        return;
      }
      if (m.op === 7 && m.d?.requestId) {
        if (m.d.requestStatus?.result) done(resolve, m.d.responseData || {});
        else done(reject, new Error(m.d.requestStatus?.comment || `OBS recusou ${requestType}`));
      }
    });
  });
}

async function call(requestType, requestData = {}) {
  const c = readCfg();
  if (!c) throw new Error('OBS WebSocket não configurado; abra o OBS uma vez.');
  return rpc(`ws://127.0.0.1:${c.server_port || 4455}`, c.server_password, requestType, requestData);
}

export function mountObsBridge(api) {
  api.get('/obs/status', async (req, res) => {
    const c = readCfg();
    if (!c) return res.json({ available: false, error: 'OBS WebSocket não configurado; abra o OBS uma vez.' });
    if (!c.server_enabled) return res.json({ available: false, error: 'Ligue o WebSocket no OBS: Ferramentas → Configurações do WebSocket → Ativar.' });
    try {
      await rpc(`ws://127.0.0.1:${c.server_port || 4455}`, c.server_password, 'GetVersion');
      res.json({ available: true, port: c.server_port || 4455 });
    } catch (e) { res.json({ available: false, error: e.message }); }
  });

  api.get('/obs/scenes', async (req, res) => {
    try {
      const r = await call('GetSceneList');
      res.json({ scenes: (r.scenes || []).map((s) => s.sceneName).filter(Boolean), current: r.currentProgramSceneName || '' });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  api.get('/obs/inputs', async (req, res) => {
    try {
      const r = await call('GetInputList');
      res.json({ inputs: (r.inputs || []).map((i) => ({ name: i.inputName, kind: i.inputKind })).filter((i) => i.name) });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  api.get('/obs/pgm', async (req, res) => {
    res.json({ on: !!pgmPrev, video: pgmPrev?.video || '', audio: pgmPrev?.audio || '' });
  });

  api.post('/obs/pgm', async (req, res) => {
    const on = !!req.body?.on;
    const video = String(req.body?.video || '').trim().slice(0, 120);
    const audio = String(req.body?.audio || '').trim().slice(0, 120);
    try {
      if (!on) {
        if (pgmPrev) {
          for (const [inputName, muted] of Object.entries(pgmPrev.mutes || {})) {
            await call('SetInputMute', { inputName, inputMuted: !!muted }).catch(() => {});
          }
          if (pgmPrev.scene) await call('SetCurrentProgramScene', { sceneName: pgmPrev.scene }).catch(() => {});
        }
        await call('StopVirtualCam').catch(() => {});
        pgmPrev = null;
        return res.json({ ok: true, on: false });
      }
      if (!video) return res.status(400).json({ error: 'Escolha uma fonte de vídeo.' });
      const scenes = await call('GetSceneList');
      const prev = scenes.currentProgramSceneName || '';
      if (!(scenes.scenes || []).some((s) => s.sceneName === PGM_SCENE)) {
        await call('CreateScene', { sceneName: PGM_SCENE });
      }
      const items = await call('GetSceneItemList', { sceneName: PGM_SCENE }).catch(() => ({ sceneItems: [] }));
      for (const it of items.sceneItems || []) {
        await call('RemoveSceneItem', { sceneName: PGM_SCENE, sceneItemId: it.sceneItemId }).catch(() => {});
      }
      const created = await call('CreateSceneItem', { sceneName: PGM_SCENE, sourceName: video, sceneItemEnabled: true });
      if (created.sceneItemId != null) {
        await call('SetSceneItemTransform', {
          sceneName: PGM_SCENE, sceneItemId: created.sceneItemId,
          sceneItemTransform: { boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsWidth: 1280, boundsHeight: 720, boundsAlignment: 0, positionX: 0, positionY: 0 },
        }).catch(() => {});
      }
      await call('SetCurrentProgramScene', { sceneName: PGM_SCENE });
      const inputs = await call('GetInputList').catch(() => ({ inputs: [] }));
      const mutes = {};
      for (const i of inputs.inputs || []) {
        try {
          const cur = await call('GetInputMute', { inputName: i.inputName });
          mutes[i.inputName] = !!cur.inputMuted;
          await call('SetInputMute', { inputName: i.inputName, inputMuted: !!audio && i.inputName !== audio });
        } catch {}
      }
      await call('StartVirtualCam').catch(() => {});
      pgmPrev = { scene: prev, mutes, video, audio };
      res.json({ ok: true, on: true, scene: PGM_SCENE, video, audio });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  api.post('/obs/send', async (req, res) => {
    const studio = String(req.body?.studio || '').trim().slice(0, 40);
    const src = String(req.body?.src || 'pgm').slice(0, 40);
    if (!studio) return res.status(400).json({ error: 'Estúdio ausente.' });
    try {
      const port = process.env.PORT || 3000;
      const url = `http://127.0.0.1:${port}/out/${encodeURIComponent(studio)}?src=${encodeURIComponent(src)}`;
      const inputName = 'CastDeck';
      const width = Math.min(3840, Math.max(320, Number(req.body?.width) || 1920));
      const height = Math.min(2160, Math.max(240, Number(req.body?.height) || 1080));
      const fps = Math.min(60, Math.max(24, Number(req.body?.fps) || 30));
      const inputs = await call('GetInputList').catch(() => ({ inputs: [] }));
      const exists = (inputs.inputs || []).some((i) => i.inputName === inputName);
      const settings = { url, width, height, fps_custom: true, fps, shutdown: false, restart_when_active: false, reroute_audio: true, css: 'body{margin:0;overflow:hidden;background:#000}' };
      if (exists) {
        await call('SetInputSettings', { inputName, inputSettings: settings, overlay: true });
        return res.json({ ok: true, updated: true, inputName, url });
      }
      const scene = await call('GetCurrentProgramScene');
      const sceneName = scene.currentProgramSceneName || scene.sceneName;
      await call('CreateInput', { sceneName, inputName, inputKind: 'browser_source', inputSettings: settings, sceneItemEnabled: true });
      res.json({ ok: true, created: true, inputName, url });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
}
