// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Atualização dentro do app (desktop): baixa do site oficial o build desta plataforma
// (releases.json publicado pelo "npm run release"), confere o SHA-256 e troca o executável.
//  Windows: um .cmd oculto espera o CastDeck.exe fechar, substitui o arquivo e abre o novo.
//  Linux (binário/AppImage): substitui o arquivo (permitido com ele rodando) e reabre.
//  macOS: remove quarentena e aplica assinatura local (ad-hoc) antes de trocar e reiniciar.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { once } from 'node:events';
import { spawn, spawnSync } from 'node:child_process';

const BASE = 'https://cast.flue.live';
const GH_REPO = 'aloproducao2/castdeck-local';

const cmp = (a, b) => {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
};

// Scripts Windows em PowerShell UTF-8 com BOM: preservam acentos e símbolos (&, espaços, parênteses)
// em caminhos Unicode e permitem elevação UAC quando instalado em Program Files.
const psQuote = (s) => `'${String(s ?? '').replace(/'/g, "''")}'`;

export function buildWindowsApplyScript({ src, dst, launcherPid = '', appName = '', elevated = false }) {
  return (
    `\uFEFF` +
    [
      `$src = ${psQuote(src)}`,
      `$dst = ${psQuote(dst)}`,
      `$launcherPid = ${psQuote(launcherPid)}`,
      `$appName = ${psQuote(appName)}`,
      `$elevated = ${elevated ? '$true' : '$false'}`,
      'Start-Sleep -Seconds 2',
      'if ($launcherPid -match "^\\d+$") { & taskkill /F /PID $launcherPid *> $null }',
      'if ($appName) { & taskkill /F /IM $appName *> $null }',
      '$ok = $false',
      'for ($i = 0; $i -lt 90; $i++) {',
      '  try {',
      '    Move-Item -LiteralPath $src -Destination $dst -Force -ErrorAction Stop',
      '    $ok = $true',
      '    break',
      '  } catch {',
      '    Start-Sleep -Seconds 2',
      '  }',
      '}',
      '$launch = if ($ok) { $dst } else { $src }',
      'if ($elevated) {',
      '  try {',
      '    Start-Process -FilePath "explorer.exe" -ArgumentList @("""$launch""") | Out-Null',
      '  } catch {',
      '    Start-Process -FilePath $launch -WorkingDirectory ([System.IO.Path]::GetTempPath()) | Out-Null',
      '  }',
      '} else {',
      '  Start-Process -FilePath $launch -WorkingDirectory ([System.IO.Path]::GetTempPath()) | Out-Null',
      '}',
      'Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue',
      '',
    ].join('\r\n')
  );
}

async function canWriteDir(dir) {
  const probe = path.join(dir, `.cd-write-${process.pid}-${Date.now()}.tmp`);
  try {
    await fsp.writeFile(probe, 'ok');
    await fsp.rm(probe, { force: true }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

async function findGithubDmgRelease() {
  const headers = { 'User-Agent': 'CastDeck-Updater', Accept: 'application/vnd.github+json' };
  const findAsset = (rel) => {
    const version = String(rel?.tag_name || '').replace(/^v/, '');
    if (!version) return null;
    const name = `CastDeck-${version}-macos-universal.dmg`;
    const asset = (Array.isArray(rel?.assets) ? rel.assets : []).find((a) => a.name === name);
    return asset?.browser_download_url ? { rel, version, name, asset } : null;
  };
  const r = await fetch(`https://api.github.com/repos/${GH_REPO}/releases/latest`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
    headers,
  });
  if (!r.ok) throw new Error('GitHub indisponível (HTTP ' + r.status + ')');
  const latestRel = await r.json();
  const latestVersion = String(latestRel?.tag_name || '').replace(/^v/, '');
  if (!latestVersion) throw new Error('O release do GitHub não tem versão.');
  const direct = findAsset(latestRel);
  if (direct) return direct;
  // Se o release recém-publicado ainda estiver compilando o DMG no GitHub Actions, busca o último com DMG pronto.
  const listRes = await fetch(`https://api.github.com/repos/${GH_REPO}/releases?per_page=5`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
    headers,
  });
  if (listRes.ok) {
    const list = await listRes.json();
    if (Array.isArray(list)) {
      for (const rel of list) {
        if (rel?.draft || rel?.prerelease) continue;
        const hit = findAsset(rel);
        if (hit) return hit;
      }
    }
  }
  throw new Error('O release do GitHub não tem o DMG universal para macOS.');
}

export class Updater {
  constructor({ dataDir, target, version, packaged }) {
    this.dir = path.join(dataDir, 'update');
    this.target = target;
    this.version = version;
    this.packaged = packaged;
    this.st = { state: 'idle', version: null, got: 0, total: 0, error: null };
    this.file = null;
  }

  // como esta instalação pode se atualizar sozinha (null = só pelo navegador)
  mode() {
    if (!this.packaged) return null;
    if (process.platform === 'win32') return process.env.CASTDECK_EXE ? 'windows' : null;
    if (process.platform === 'linux') return 'linux';
    if (process.platform === 'darwin') return this.target === 'macos-dmg' ? 'macdmg' : 'macos';
    return null;
  }

  status() {
    return { ...this.st, canInstall: !!this.mode() };
  }

  download() {
    if (this.st.state === 'downloading' || this.st.state === 'ready') return this.status();
    this.st = { state: 'downloading', version: null, got: 0, total: 0, error: null };
    this.run().catch((e) => {
      this.st.state = 'error';
      this.st.error = e.message;
      console.warn('[update] ' + e.message);
    });
    return this.status();
  }

  async run() {
    // O app macOS instalado via DMG atualiza pelo GitHub: baixa o DMG universal do
    // release mais recente, confere o SHA-256 e depois troca o próprio CastDeck.app.
    // Os binários brutos (macos-arm64 / macos-x64) continuam no fluxo antigo do site.
    if (this.target === 'macos-dmg') return this.runGithubDmg();

    const r = await fetch(`${BASE}/releases.json?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('Site indisponível (HTTP ' + r.status + ')');
    const rels = ((await r.json()).releases || []).slice().sort((a, b) => cmp(b.version, a.version));
    let rel = null, art = null;
    for (const x of rels) {
      const a = (x.artifacts || []).find((y) => y.platform === this.target && y.available);
      if (a) { rel = x; art = a; break; }
    }
    if (!art) throw new Error('Não há atualização automática para este sistema.');
    if (this.version !== 'dev' && cmp(rel.version, this.version) <= 0) throw new Error('Você já está na versão mais recente.');
    if (!/^downloads\/[\w.\-/]+$/.test(art.file)) throw new Error('Arquivo de atualização inválido.');

    // Nunca apaga this.dir com rmdir: no Windows o antivírus, o Explorer ou o CWD herdado
    // pode segurar a pasta (EBUSY) e abortar o download mesmo sem precisar removê-la.
    await fsp.mkdir(this.dir, { recursive: true });
    for (const name of await fsp.readdir(this.dir).catch(() => [])) {
      await fsp.rm(path.join(this.dir, name), { recursive: true, force: true, maxRetries: 4, retryDelay: 150 }).catch(() => {});
    }
    const base = path.basename(art.file);
    let out = path.join(this.dir, base);
    if (fs.existsSync(out)) {
      const ext = path.extname(base);
      out = path.join(this.dir, `${path.basename(base, ext)}-${Date.now()}${ext}`);
    }
    const part = `${out}.${Date.now()}.part`;
    Object.assign(this.st, { version: rel.version, total: art.size || 0 });
    console.log(`[update] baixando v${rel.version} (${art.file})`);

    // /dl/ conta o download no site e redireciona para o arquivo
    const res = await fetch(`${BASE}/${art.file.replace(/^downloads\//, 'dl/')}`, { redirect: 'follow' });
    if (!res.ok || !res.body) throw new Error('Falha no download (HTTP ' + res.status + ')');
    if (!this.st.total) this.st.total = Number(res.headers.get('content-length')) || 0;
    const hash = crypto.createHash('sha256');
    const ws = fs.createWriteStream(part);
    try {
      for await (const chunk of res.body) {
        hash.update(chunk);
        this.st.got += chunk.length;
        if (!ws.write(chunk)) await once(ws, 'drain');
      }
      await new Promise((ok, ko) => ws.end((e) => (e ? ko(e) : ok())));
    } catch (e) {
      await new Promise((ok) => {
        if (ws.closed || ws.destroyed) return ok();
        ws.once('close', ok);
        ws.destroy();
      });
      await fsp.rm(part, { force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {});
      throw new Error('Download interrompido: ' + e.message);
    }
    if (art.sha256 && hash.digest('hex') !== art.sha256) {
      await fsp.rm(part, { force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {});
      throw new Error('O arquivo baixado está corrompido (SHA-256 não confere). Tente de novo.');
    }
    await fsp.rename(part, out);
    if (process.platform !== 'win32') await fsp.chmod(out, 0o755);
    this.file = out;
    this.st.state = 'ready';
    console.log(`[update] v${rel.version} pronta para instalar`);
  }

  async runGithubDmg() {
    const { version, name, asset } = await findGithubDmgRelease();
    if (this.version !== 'dev' && cmp(version, this.version) <= 0) throw new Error('Você já está na versão mais recente.');

    // O GitHub informa o digest SHA-256 do asset; se não vier, usa o SHA256SUMS.txt do release.
    let expected = '';
    const digest = String(asset.digest || '');
    if (/^sha256:[0-9a-f]{64}$/i.test(digest)) expected = digest.slice(7).toLowerCase();
    if (!expected) {
      try {
        const sr = await fetch(`https://github.com/${GH_REPO}/releases/download/v${version}/SHA256SUMS.txt`, {
          cache: 'no-store', signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'CastDeck-Updater' },
        });
        if (sr.ok) {
          const line = (await sr.text()).split(/\r?\n/).find((l) => l.includes(name));
          const m = line?.match(/^([0-9a-f]{64})\s/i);
          if (m) expected = m[1].toLowerCase();
        }
      } catch {}
    }
    if (!expected) throw new Error('Não foi possível obter o SHA-256 do DMG no GitHub.');

    await fsp.mkdir(this.dir, { recursive: true });
    for (const old of await fsp.readdir(this.dir).catch(() => [])) {
      await fsp.rm(path.join(this.dir, old), { recursive: true, force: true, maxRetries: 4, retryDelay: 150 }).catch(() => {});
    }
    const out = path.join(this.dir, name);
    const part = `${out}.${Date.now()}.part`;
    Object.assign(this.st, { version, total: Number(asset.size) || 0, got: 0, error: null });
    console.log(`[update] baixando v${version} do GitHub (${name})`);
    const res = await fetch(asset.browser_download_url, {
      redirect: 'follow', signal: AbortSignal.timeout(30 * 60 * 1000), headers: { 'User-Agent': 'CastDeck-Updater' },
    });
    if (!res.ok || !res.body) throw new Error('Falha no download do GitHub (HTTP ' + res.status + ')');
    if (!this.st.total) this.st.total = Number(res.headers.get('content-length')) || 0;
    const hash = crypto.createHash('sha256');
    const ws = fs.createWriteStream(part);
    try {
      for await (const chunk of res.body) {
        hash.update(chunk);
        this.st.got += chunk.length;
        if (!ws.write(chunk)) await once(ws, 'drain');
      }
      await new Promise((ok, ko) => ws.end((e) => (e ? ko(e) : ok())));
    } catch (e) {
      await new Promise((ok) => {
        if (ws.closed || ws.destroyed) return ok();
        ws.once('close', ok);
        ws.destroy();
      });
      await fsp.rm(part, { force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {});
      throw new Error('Download interrompido: ' + e.message);
    }
    if (hash.digest('hex') !== expected) {
      await fsp.rm(part, { force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {});
      throw new Error('O DMG baixado está corrompido (SHA-256 não confere). Tente de novo.');
    }
    await fsp.rename(part, out);
    this.file = out;
    this.st.state = 'ready';
    console.log(`[update] v${version} pronta para instalar (DMG do GitHub)`);
  }

  // troca o executável e agenda a reabertura; quem chama encerra o servidor em seguida
  async install() {
    const mode = this.mode();
    if (!mode) throw new Error('Esta instalação não se atualiza sozinha: baixe pelo site.');
    if (this.st.state !== 'ready' || !this.file) throw new Error('A atualização ainda não foi baixada.');

    if (mode === 'macdmg') return this.installMacDmg();

    if (mode === 'windows') {
      const dst = process.env.CASTDECK_EXE;
      const writable = await canWriteDir(path.dirname(dst));
      const script = path.join(this.dir, 'aplicar.ps1');
      const body = buildWindowsApplyScript({
        src: this.file,
        dst,
        launcherPid: process.env.CASTDECK_LAUNCHER === '1' ? String(process.ppid) : '',
        appName: path.basename(dst || ''),
        elevated: !writable,
      });
      await fsp.writeFile(script, body, 'utf8');
      const safeCwd = os.tmpdir();
      const q = (s) => String(s).replace(/'/g, "''");
      const runPs = (ps, timeoutMs = 15000) =>
        new Promise((res) => {
          const k = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, stdio: 'ignore' });
          const t = setTimeout(() => (k.kill(), res(false)), timeoutMs);
          k.on('exit', (code) => (clearTimeout(t), res(code === 0)));
          k.on('error', () => (clearTimeout(t), res(false)));
        });

      if (!writable) {
        // Instalado em pasta protegida (ex.: Program Files via Setup): pede UAC antes de encerrar o app.
        const psUac = `Start-Process -FilePath 'powershell.exe' -Verb RunAs -WindowStyle Hidden -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File','${q(script)}')`;
        const elevatedOk = await runPs(psUac, 60000);
        if (!elevatedOk) throw new Error('Permissão de administrador recusada (UAC).');
      } else {
        // O lançador põe o servidor num Job que encerra a árvore inteira quando ele fecha; um filho comum
        // morreria junto. Criado pelo WMI, o script fica fora do Job.
        const ps =
          `$si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ShowWindow=[uint16]0}; ` +
          `$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{CommandLine='powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "${q(script)}"'; CurrentDirectory='${q(safeCwd)}'; ProcessStartupInformation=$si}; ` +
          `exit [int]$r.ReturnValue`;
        const viaWmi = await runPs(ps, 15000);
        if (!viaWmi) {
          const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', script], {
            detached: true,
            stdio: 'ignore',
            windowsHide: true,
            cwd: safeCwd,
          });
          p.unref();
        }
      }
    } else {
      const dst = process.env.APPIMAGE || process.env.CASTDECK_EXE || process.execPath;
      const tmp = dst + '.novo';
      try {
        await fsp.copyFile(this.file, tmp);
        await fsp.chmod(tmp, 0o755);
        await fsp.rename(tmp, dst); // o processo em execução continua com o arquivo antigo (inode)
      } catch (e) {
        await fsp.rm(tmp, { force: true }).catch(() => {});
        throw new Error('Sem permissão para substituir ' + dst + ': ' + e.message);
      }
      if (mode === 'macos') {
        // Remove quarentena e re-assina (ad-hoc) no caminho final para o Apple Silicon abrir sem bloqueio.
        try { spawnSync('xattr', ['-cr', dst], { stdio: 'ignore', timeout: 15000 }); } catch {}
        try { spawnSync('codesign', ['--force', '--sign', '-', dst], { stdio: 'ignore', timeout: 15000 }); } catch {}
      }
      // reabre depois que este processo liberar as portas; a janela aberta recarrega sozinha
      const p = spawn('/bin/sh', ['-c', 'sleep 3; exec "$CD_DST"'], {
        detached: true,
        stdio: 'ignore',
        cwd: os.homedir(),
        env: { ...process.env, CD_DST: dst, NO_OPEN: '1' },
      });
      p.unref();
      fsp.rm(this.dir, { recursive: true, force: true }).catch(() => {});
    }
    this.st.state = 'installing';
    console.log(`[update] instalando v${this.st.version} e reiniciando`);
  }

  // macOS .app: o DMG já baixado é montado, o novo CastDeck.app é copiado para o
  // mesmo volume e um script troca o bundle e reabre o servidor sem abrir outra janela.
  async installMacDmg() {
    const m = String(process.execPath || '').match(/^(.*?\.app)\/Contents\//);
    const app = m?.[1];
    if (!app) throw new Error('Não foi possível localizar o CastDeck.app em execução.');
    const dir = path.dirname(app);
    const run = (cmd, args) => new Promise((resolve, reject) => {
      const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
      let err = '';
      p.stderr?.on('data', (d) => (err += d));
      p.on('error', reject);
      p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${path.basename(cmd)} falhou (${code}): ${err.trim().split('\n').pop() || ''}`))));
    });
    const mnt = path.join(this.dir, 'dmg-mnt');
    await fsp.rm(mnt, { recursive: true, force: true }).catch(() => {});
    await fsp.mkdir(mnt, { recursive: true });
    let staged = '';
    try {
      await run('/usr/bin/hdiutil', ['attach', '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', mnt, this.file]);
      const bundle = (await fsp.readdir(mnt)).find((n) => n.endsWith('.app'));
      if (!bundle) throw new Error('O DMG não contém o CastDeck.app.');
      staged = path.join(dir, `.CastDeck-update-${Date.now()}.app`);
      await run('/usr/bin/ditto', [path.join(mnt, bundle), staged]);
    } catch (e) {
      await fsp.rm(mnt, { recursive: true, force: true }).catch(() => {});
      throw e;
    }
    try { await run('/usr/bin/hdiutil', ['detach', mnt, '-quiet', '-force']); } catch {}

    // O script roda fora do processo: espera o servidor atual encerrar, faz a troca
    // atômica do bundle, limpa quarentena, assina ad-hoc e inicia o app novo.
    const script = path.join(this.dir, 'aplicar-mac.sh');
    const body = [
      '#!/bin/bash',
      'sleep 2',
      'for i in $(seq 1 80); do kill -0 "$CD_PID" 2>/dev/null || break; sleep 0.25; done',
      'rm -rf "$CD_APP.old"',
      'mv "$CD_APP" "$CD_APP.old" 2>/dev/null || true',
      'if mv "$CD_STAGED" "$CD_APP"; then',
      '  xattr -cr "$CD_APP" 2>/dev/null || true',
      '  codesign --force --deep --sign - "$CD_APP" >/dev/null 2>&1 || true',
      '  rm -rf "$CD_APP.old"',
      '  cd "$HOME"',
      '  NO_OPEN=1 "$CD_APP/Contents/MacOS/CastDeck" >/dev/null 2>&1 &',
      '  sleep 1',
      '  rm -rf "$CD_DIR"',
      'else',
      '  echo "falha ao substituir $CD_APP" >&2',
      'fi',
      '',
    ].join('\n');
    await fsp.writeFile(script, body, { mode: 0o755 });
    const p = spawn('/bin/bash', [script], {
      detached: true,
      stdio: 'ignore',
      cwd: os.homedir(),
      env: { ...process.env, CD_APP: app, CD_STAGED: staged, CD_PID: String(process.pid), CD_DIR: this.dir },
    });
    p.unref();
    this.st.state = 'installing';
    console.log(`[update] instalando v${this.st.version} no CastDeck.app e reiniciando`);
  }
}
