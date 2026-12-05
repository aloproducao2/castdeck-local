// Fonte "Chamadas WhatsApp": ponte local entre a extensão do navegador e o
// estúdio. A extensão captura o canvas da chamada; o servidor só transporta
// sinalização. Não grava nem retransmite mídia.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export class WhatsAppCalls {
  constructor({ root, dataDir, log = console.log }) {
    this.root = root;
    this.dataDir = dataDir;
    this.log = log;
    this.extensionDir = [
      path.join(root, 'public', 'whatsapp-call-extension'),
      path.join(root, 'native', 'whatsapp-call', 'extension'),
      path.join(path.dirname(process.execPath), 'whatsapp-call-extension'),
      path.join(path.dirname(process.execPath), 'resources', 'whatsapp-call-extension'),
    ].find((p) => fs.existsSync(p)) || path.join(root, 'native', 'whatsapp-call', 'extension');
    this.profileDir = path.join(dataDir, 'whatsapp-call-profile');
    this.extension = new Set();
    this.hosts = new Set();
    this.participants = [];
  }

  edgePath() {
    const candidates = [
      process.env.CASTDECK_EDGE,
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    ];
    return candidates.find((p) => p && fs.existsSync(p)) || '';
  }

  info() {
    return {
      available: process.platform === 'win32' && !!this.edgePath(),
      extensionConnected: this.extension.size > 0,
      hostConnected: this.hosts.size > 0,
      participants: this.participants,
      extensionDir: this.extensionDir,
    };
  }

  attach(ws, { role = 'host' } = {}) {
    if (role === 'extension') this.extension.add(ws);
    else this.hosts.add(ws);
    const send = (obj) => { if (ws.readyState === 1) try { ws.send(JSON.stringify(obj)); } catch {} };
    send({ type: 'bridge-status', ...this.info() });

    ws.on('message', (buf) => {
      let msg; try { msg = JSON.parse(String(buf)); } catch { return; }
      if (msg?.type === 'participants' && Array.isArray(msg.items)) {
        this.participants = msg.items.slice(0, 16);
        this.log('[wa-call] participantes', this.participants.length);
      }
      const targets = role === 'extension' ? this.hosts : this.extension;
      const text = JSON.stringify(msg);
      for (const client of targets) if (client.readyState === 1) try { client.send(text); } catch {}
    });
    ws.on('close', () => {
      this.extension.delete(ws);
      this.hosts.delete(ws);
      if (!this.extension.size) this.participants = [];
    });
  }

  extractExtension() {
    const sourceDir = this.extensionDir;
    const targetDir = path.join(this.dataDir, 'whatsapp-call-extension');
    const files = ['manifest.json', 'background.js', 'content.js', 'inject.js', 'popup.html', 'popup.js', 'offscreen.html', 'offscreen.js'];
    // O executável pkg roda em C:\snapshot\...; o Edge não consegue carregar essa
    // pasta virtual. Extraímos arquivo por arquivo para uma pasta real em dados.
    if (!sourceDir || !fs.existsSync(sourceDir)) {
      throw Object.assign(new Error('Extensão embutida não encontrada'), { status: 500 });
    }
    if (path.resolve(sourceDir) !== path.resolve(targetDir)) {
      fs.rmSync(targetDir, { recursive: true, force: true });
      fs.mkdirSync(targetDir, { recursive: true });
      for (const name of files) {
        const src = path.join(sourceDir, name);
        if (!fs.existsSync(src)) continue;
        fs.writeFileSync(path.join(targetDir, name), fs.readFileSync(src));
      }
    }
    const manifest = path.join(targetDir, 'manifest.json');
    if (!fs.existsSync(manifest) || fs.statSync(manifest).size < 20) {
      throw Object.assign(new Error('Manifesto da extensão não foi extraído'), { status: 500 });
    }
    this.extensionDir = targetDir;
    return targetDir;
  }

  openBrowser() {
    this.extractExtension();
    const edge = this.edgePath();
    if (!edge) throw Object.assign(new Error('Microsoft Edge não encontrado'), { status: 400 });
    fs.mkdirSync(this.profileDir, { recursive: true });
    const args = [
      `--user-data-dir=${this.profileDir}`,
      `--load-extension=${this.extensionDir}`,
      `--disable-extensions-except=${this.extensionDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1280,900',
      'https://web.whatsapp.com/',
    ];
    const proc = spawn(edge, args, { detached: true, stdio: 'ignore', windowsHide: false });
    proc.unref();
    this.log('[wa-call] navegador aberto');
    return { ok: true, profile: this.profileDir, extension: this.extensionDir };
  }
}
