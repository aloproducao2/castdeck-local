// Controle PTZ VISCA sobre IP (TCP 52381) para câmeras da rede local.
import net from 'node:net';

export const VISCA_PORT = 52381;

function validHost(host = '') {
  const h = String(host || '').trim();
  if (!/^[a-zA-Z0-9._:-]+$/.test(h)) throw new Error('IP/host VISCA inválido.');
  if (/^(localhost|127\.|0\.0\.0\.0|::1)/i.test(h)) throw new Error('Host VISCA inválido.');
  if (!/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) throw new Error('Use o IP da câmera na rede local.');
  return h;
}

function hexBytes(...parts) {
  return Buffer.from(parts.map((p) => (typeof p === 'number' ? p & 0xff : parseInt(String(p), 16))));
}

function viscaBytes(cmd) {
  return Buffer.from(cmd.replace(/\s+/g, ''), 'hex');
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function sendRaw(host, payload, timeout = 900) {
  return new Promise((resolve) => {
    const out = [];
    const sock = net.connect({ host, port: VISCA_PORT });
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      try { sock.destroy(); } catch {}
      resolve(Buffer.concat(out));
    };
    const timer = setTimeout(finish, timeout);
    sock.on('connect', () => { try { sock.write(payload); } catch { finish(); } });
    sock.on('data', (d) => out.push(d));
    sock.on('error', finish);
    sock.on('close', () => { clearTimeout(timer); finish(); });
  });
}

function speedByte(v) {
  const n = clamp(Number(v) || 0.5, 0.04, 1);
  return Math.max(1, Math.min(24, Math.round(n * 24)));
}

function panTiltDir(pan, tilt) {
  const p = Number(pan) || 0;
  const t = Number(tilt) || 0;
  const pDir = p < -0.05 ? 0x01 : p > 0.05 ? 0x02 : 0x03;
  const tDir = t < -0.05 ? 0x02 : t > 0.05 ? 0x01 : 0x03;
  return { pDir, tDir };
}

async function command({ host, port = VISCA_PORT, action, pan = 0, tilt = 0, speed = 0.5, zoom = 0, preset = 1, direction = 0, duration = 0 } = {}) {
  const h = validHost(host);
  let cmd = '';
  if (action === 'stop') cmd = '8101060101010303FF';
  else if (action === 'pan_tilt') {
    const { pDir, tDir } = panTiltDir(pan, tilt);
    const s = speedByte(speed);
    cmd = `81010601${s.toString(16).padStart(2, '0')}${s.toString(16).padStart(2, '0')}${pDir.toString(16).padStart(2, '0')}${tDir.toString(16).padStart(2, '0')}FF`;
  } else if (action === 'home') cmd = '81010604FF';
  else if (action === 'zoom') {
    const z = clamp(Number(zoom) || 0, 0, 1);
    const val = Math.round(z * 0x4000);
    cmd = `81010447${[(val >> 12) & 0xf, (val >> 8) & 0xf, (val >> 4) & 0xf, val & 0xf].map((n) => n.toString(16)).join('')}FF`;
  } else if (action === 'zoom_move') {
    const dir = Number(direction) < 0 ? 0x03 : 0x02;
    cmd = `81010407${dir.toString(16).padStart(2, '0')}FF`;
  } else if (action === 'zoom_stop') cmd = '8101040700FF';
  else if (action === 'focus') {
    const dir = Number(direction) < 0 ? 0x03 : 0x02;
    cmd = `81010408${dir.toString(16).padStart(2, '0')}FF`;
  } else if (action === 'focus_stop') cmd = '8101040800FF';
  else if (action === 'autofocus') cmd = '8101043802FF';
  else if (action === 'preset_set') cmd = `8101043F01${clamp(Number(preset) || 1, 1, 8).toString(16).padStart(2, '0')}FF`;
  else if (action === 'preset_goto') cmd = `8101043F02${clamp(Number(preset) || 1, 1, 8).toString(16).padStart(2, '0')}FF`;
  else if (action === 'preset_clear') cmd = `8101043F00${clamp(Number(preset) || 1, 1, 8).toString(16).padStart(2, '0')}FF`;
  else throw new Error('Ação VISCA inválida.');

  const payload = viscaBytes(cmd);
  await sendRaw(h, payload, 700);
  if (duration > 0 && action === 'pan_tilt') {
    await new Promise((r) => setTimeout(r, clamp(duration, 30, 2000)));
    await sendRaw(h, viscaBytes('8101060101010303FF'), 500);
  }
  if (duration > 0 && action === 'zoom_move') {
    await new Promise((r) => setTimeout(r, clamp(duration, 30, 2000)));
    await sendRaw(h, viscaBytes('8101040700FF'), 500);
  }
  if (duration > 0 && action === 'focus') {
    await new Promise((r) => setTimeout(r, clamp(duration, 30, 2000)));
    await sendRaw(h, viscaBytes('8101040800FF'), 500);
  }
  return { ok: true, host: h, port: VISCA_PORT, action, sent: cmd };
}

export async function viscaProbe({ host } = {}) {
  const h = validHost(host);
  const version = await sendRaw(h, viscaBytes('81090002FF'), 1000);
  const zoom = await sendRaw(h, viscaBytes('81090447FF'), 1000);
  const panTilt = await sendRaw(h, viscaBytes('81090612FF'), 1000);
  return {
    ok: true,
    host: h,
    port: VISCA_PORT,
    version: version.toString('hex'),
    zoom: zoom.toString('hex'),
    panTilt: panTilt.toString('hex'),
  };
}

export async function viscaCommand(opts = {}) {
  return command(opts);
}
