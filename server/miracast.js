// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Miguel Kallemback / flue.live — CastDeck
// Gerenciador da entrada Android Miracast (Wi-Fi Direct WFD + RTSP M1-M7 -> MediaMTX).
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { TARGET } from './platform.js';
import { SRT_PORT } from './ingest.js';

const DEFAULT_RTSP_PORT = 7236;
const DEFAULT_RTP_PORT = 19000;
const DEFAULT_TS_UDP_PORT = 42000;

function findMiracastBinary(root, binDir) {
  const sfx = process.platform === 'win32' ? '.exe' : '';
  const name = `castdeck-miracast${sfx}`;
  const candidates = [
    binDir && path.join(binDir, name),
    root && path.join(root, 'build', 'vendor', TARGET, name),
    root && path.join(root, 'native', 'miracast-bridge', 'bin', 'Release', 'net8.0-windows10.0.19041.0', 'win-x64', 'publish', name),
    path.join(path.dirname(process.execPath), name),
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch {}
  }
  return null;
}

export class MiracastManager {
  constructor({ ingest, store, ffmpegInfo, root, binDir, logger = console } = {}) {
    this.ingest = ingest;
    this.store = store;
    this.ffmpegInfo = ffmpegInfo;
    this.root = root;
    this.binDir = binDir;
    this.logger = logger;
    this.binaryPath = findMiracastBinary(root, binDir);
    this.lastCheck = null;
    this.rt = null;
    this.setupStatusPath = path.join(process.env.CASTDECK_DATA || os.tmpdir(), 'castdeck-wireless-setup.json');
    this.setupScriptPath = path.join(process.env.CASTDECK_DATA || os.tmpdir(), 'castdeck-wireless-setup.ps1');
    this.setupJob = {
      running: false,
      stage: 'idle',
      ok: null,
      percent: 0,
      dismPercent: 0,
      step: 0,
      totalSteps: 2,
      startedAt: 0,
      elapsedSec: 0,
      heartbeatAgeSec: 0,
      message: '',
      updatedAt: 0,
    };
  }

  get ffmpegPath() {
    return this.ffmpegInfo?.path || 'ffmpeg';
  }

  cfg() {
    const s = this.store.getSettings();
    const mc = s.miracast && typeof s.miracast === 'object' ? s.miracast : {};
    return {
      name: typeof mc.name === 'string' && mc.name.trim() ? mc.name.trim() : 'CastDeck Android',
      pin: typeof mc.pin === 'string' ? mc.pin.trim() : '',
      enabled: !!mc.enabled,
      ingestKey: typeof mc.ingestKey === 'string' ? mc.ingestKey : '',
      studioId: typeof mc.studioId === 'string' ? mc.studioId : '',
    };
  }

  saveCfg(patch) {
    const s = this.store.getSettings();
    const cur = this.cfg();
    s.miracast = { ...cur, ...patch };
    this.store.save();
    return s.miracast;
  }

  ensureIngestEntry(cfg) {
    if (!this.ingest) return null;
    const ingCfg = this.ingest.cfg();
    const existing = cfg.ingestKey ? ingCfg.sources.find((x) => x.key === cfg.ingestKey) : null;
    if (existing) {
      if (existing.name !== cfg.name) {
        this.ingest.renameSource(existing.key, cfg.name);
      }
      return existing;
    }
    const added = this.ingest.addSource(cfg.name, { api: true, kind: 'miracast', studioId: cfg.studioId || '' });
    this.saveCfg({ ingestKey: added.key });
    return added;
  }

  check() {
    if (!this.binaryPath) this.binaryPath = findMiracastBinary(this.root, this.binDir);
    if (!this.binaryPath) {
      const res = {
        supported: false,
        wifiDirect: false,
        wfdIe: false,
        driverSupported: false,
        driver: '',
        miracastStatus: 'BinaryMissing',
        method: 'wfd-rtsp',
        reason: 'Binário castdeck-miracast não encontrado.',
      };
      this.lastCheck = res;
      return res;
    }
    try {
      const r = spawnSync(this.binaryPath, ['check'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
      if (r.status === 0 && r.stdout) {
        const lastLine = r.stdout.trim().split(/\r?\n/).pop() || '{}';
        const parsed = JSON.parse(lastLine);
        this.lastCheck = { binaryPath: this.binaryPath, ...parsed };
        return this.lastCheck;
      }
      const errRes = {
        supported: false,
        wifiDirect: false,
        wfdIe: false,
        driverSupported: false,
        method: 'wfd-rtsp',
        reason: (r.stderr || r.stdout || 'Falha ao verificar adaptador Miracast.').trim(),
      };
      this.lastCheck = errRes;
      return errRes;
    } catch (err) {
      const errRes = {
        supported: false,
        wifiDirect: false,
        wfdIe: false,
        driverSupported: false,
        method: 'wfd-rtsp',
        reason: err.message,
      };
      this.lastCheck = errRes;
      return errRes;
    }
  }

  info() {
    if (!this.binaryPath) this.binaryPath = findMiracastBinary(this.root, this.binDir);
    const cfg = this.cfg();
    const ingInfo = this.ingest?.info?.();
    const ing = cfg.ingestKey ? (ingInfo?.sources || []).find((s) => s.key === cfg.ingestKey) : null;
    const rt = this.rt;

    return {
      available: !!this.binaryPath && !!this.ingest?.available?.(),
      binaryPath: this.binaryPath,
      pcName: os.hostname(),
      name: cfg.name,
      hasPin: !!cfg.pin,
      pin: cfg.pin,
      ingestKey: cfg.ingestKey || null,
      rtspPort: rt?.rtspPort || DEFAULT_RTSP_PORT,
      rtpPort: rt?.rtpPort || DEFAULT_RTP_PORT,
      enabled: !!rt && !rt.stopping && rt.state !== 'error',
      state: rt ? rt.state : 'off',
      mode: rt?.mode || 'windows-wgc',
      audioMode: rt?.audioMode || null,
      wfdIe: rt?.wfdIe ?? null,
      connectedDevice: rt?.connectedDevice || null,
      p2pError: rt?.p2pError || null,
      error: rt?.error || null,
      live: !!ing?.live,
      play: ing?.play || null,
      kbps: ing?.kbps || 0,
      lastCheck: this.lastCheck,
    };
  }

  static getFreePort() {
    return new Promise((resolve, reject) => {
      const srv = net.createServer();
      srv.unref();
      srv.on('error', reject);
      srv.listen(0, '127.0.0.1', () => {
        const addr = srv.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        srv.close(() => resolve(port));
      });
    });
  }

  async start({
    name,
    pin,
    studioId,
    mode = 'windows-wgc',
    noP2p = false,
    rtspPort = DEFAULT_RTSP_PORT,
    rtpPort = DEFAULT_RTP_PORT,
    tsUdpPort = DEFAULT_TS_UDP_PORT,
    closeOnStop = true,
    hwnd = 0,
  } = {}) {
    if (!this.binaryPath) this.binaryPath = findMiracastBinary(this.root, this.binDir);
    if (!this.binaryPath) throw new Error('Bridge nativo Miracast (castdeck-miracast) não encontrado.');
    if (!this.ingest) throw new Error('Receptor interno (MediaMTX) não está disponível.');

    if (this.rt) {
      if (this.rt.state === 'error' || this.rt.stopping) {
        await this.stop();
      } else {
        return this.info();
      }
    }

    const useWgc = mode === 'windows-wgc';
    const forcedHwnd = Number(hwnd) || 0;
    if (useWgc && forcedHwnd <= 0) {
      const chk = this.check();
      if (!chk.wirelessDisplayInstalled) {
        throw new Error('Recurso Vídeo sem Fio do Windows não está instalado. Clique em "Configurar Windows automaticamente".');
      }
    }

    const cur = this.cfg();
    const cleanName = typeof name === 'string' && name.trim()
      ? name.replace(/[\r\n\t]/g, ' ').trim().slice(0, 40)
      : (useWgc ? `Android (${os.hostname()})` : cur.name);
    const cleanPin = pin !== undefined ? String(pin || '').trim().slice(0, 32) : cur.pin;
    const nextCfg = this.saveCfg({
      name: cleanName,
      pin: cleanPin,
      studioId: studioId !== undefined ? String(studioId || '') : cur.studioId,
      enabled: true,
    });

    await this.ingest.setEnabled(true);
    const ing = this.ensureIngestEntry(nextCfg);
    const ingestKey = ing?.key || nextCfg.ingestKey;

    const videoPort = useWgc ? await MiracastManager.getFreePort() : 0;
    const audioPort = useWgc ? await MiracastManager.getFreePort() : 0;

    const rt = {
      ingestKey,
      rtspPort,
      rtpPort,
      tsUdpPort,
      videoPort,
      audioPort,
      proc: null,
      ff: null,
      state: 'starting',
      mode: useWgc ? 'windows-wgc' : (noP2p ? 'rtsp-lan' : 'p2p-no-ap'),
      audioMode: null,
      wfdIe: null,
      connectedDevice: null,
      p2pError: null,
      error: null,
      stopping: false,
      spawnTimer: null,
    };
    this.rt = rt;

    const spawnFfmpeg = () => {
      if (rt.stopping || this.rt !== rt) return;
      if (rt.ff) {
        const old = rt.ff;
        rt.ff = null;
        try { old.kill('SIGKILL'); } catch {}
      }
      const srtOut = `srt://127.0.0.1:${SRT_PORT}?streamid=publish:${ingestKey}&latency=80000`;
      const args = useWgc
        ? [
            '-hide_banner', '-loglevel', 'error', '-nostats',
            '-fflags', '+nobuffer+genpts', '-flags', 'low_delay',
            '-thread_queue_size', '64', '-f', 'rawvideo', '-pix_fmt', 'bgra', '-video_size', '1920x1080', '-framerate', '30',
            '-i', `tcp://127.0.0.1:${videoPort}`,
            '-thread_queue_size', '64', '-f', 's16le', '-ar', '48000', '-ac', '2',
            '-i', `tcp://127.0.0.1:${audioPort}`,
            '-map', '0:v:0', '-map', '1:a:0',
            // 1080p + preset veryfast: o ultrafast em 720p deixava blocos e perdia detalhe.
            '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency', '-pix_fmt', 'yuv420p', '-g', '30',
            '-b:v', '8M', '-maxrate', '10M', '-bufsize', '6M',
            '-c:a', 'libopus', '-b:a', '128k', '-ar', '48000', '-ac', '2',
            '-f', 'mpegts', '-flush_packets', '1',
            srtOut,
          ]
        : [
            '-hide_banner', '-loglevel', 'error', '-nostats',
            '-fflags', '+nobuffer+genpts', '-flags', 'low_delay',
            '-f', 'mpegts',
            '-i', `udp://127.0.0.1:${tsUdpPort}?overrun_nonfatal=1&fifo_size=5000000`,
            '-map', '0:v:0?', '-map', '0:a:0?',
            '-c:v', 'copy',
            '-c:a', 'libopus', '-b:a', '128k', '-ar', '48000', '-ac', '2',
            '-f', 'mpegts', '-flush_packets', '1',
            srtOut,
          ];
      const ff = spawn(this.ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
      rt.ff = ff;
      ff.stderr?.on('data', (d) => {
        const s = String(d).trim();
        if (s) this.logger.warn?.(`[miracast-ffmpeg ${cleanName}] ` + s.slice(-240));
      });
      ff.on('exit', () => {
        if (rt.ff === ff) rt.ff = null;
      });
    };

    const bridgeArgs = useWgc
      ? [
          'capture',
          '--video-port', String(videoPort),
          '--audio-port', String(audioPort),
          '--width', '1920',
          '--height', '1080',
          '--fps', '30',
          '--parent-pid', String(process.pid),
          ...(forcedHwnd > 0
            ? ['--hwnd', String(forcedHwnd)]
            : ['--launch', '--keep-behind', ...(closeOnStop ? ['--close-on-stop'] : [])]),
        ]
      : [
          'start',
          '--name', cleanName,
          '--rtsp-port', String(rtspPort),
          '--rtp-port', String(rtpPort),
          '--ts-udp', `127.0.0.1:${tsUdpPort}`,
          '--parent-pid', String(process.pid),
          ...(cleanPin ? ['--pin', cleanPin] : []),
          ...(noP2p ? ['--no-p2p'] : []),
        ];

    const proc = spawn(this.binaryPath, bridgeArgs, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    rt.proc = proc;

    const rl = readline.createInterface({ input: proc.stdout });
    rl.on('line', (line) => {
      let ev;
      try { ev = JSON.parse(line); } catch { return; }
      if (ev.event === 'listening') {
        if (rt.state === 'starting') rt.state = 'listening';
        rt.error = null;
      } else if (ev.event === 'receiver_ready') {
        rt.audioMode = ev.audio || 'silence';
        if (rt.state !== 'streaming') rt.state = 'listening';
        if (!rt.ff && !rt.spawnTimer) {
          rt.spawnTimer = setTimeout(() => {
            rt.spawnTimer = null;
            spawnFfmpeg();
          }, 120);
        }
      } else if (ev.event === 'receiver_closed') {
        rt.state = 'error';
        rt.error = 'A janela do receptor Vídeo sem Fio do Windows foi fechada.';
      } else if (ev.event === 'p2p_started') {
        rt.mode = ev.mode || 'p2p-no-ap';
        rt.wfdIe = typeof ev.wfdIe === 'boolean' ? ev.wfdIe : null;
        rt.p2pError = null;
      } else if (ev.event === 'p2p_connected') {
        rt.connectedDevice = ev.device || 'Android';
        if (rt.state === 'listening' || rt.state === 'starting') rt.state = 'connected';
      } else if (ev.event === 'p2p_error') {
        rt.p2pError = ev.message || 'Falha no Wi-Fi Direct.';
      } else if (ev.event === 'rtsp_connected' || ev.event === 'rtsp_setup') {
        if (rt.state !== 'streaming') rt.state = 'connected';
      } else if (ev.event === 'rtsp_playing' || ev.event === 'rtsp_play' || ev.event === 'media_started') {
        rt.state = 'streaming';
        if (!rt.ff && !rt.spawnTimer) {
          rt.spawnTimer = setTimeout(() => {
            rt.spawnTimer = null;
            spawnFfmpeg();
          }, 150);
        }
      } else if (ev.event === 'streaming') {
        rt.state = 'streaming';
        if (!useWgc && !rt.ff && !rt.spawnTimer) spawnFfmpeg();
      } else if (ev.event === 'rtsp_teardown') {
        rt.state = 'listening';
        rt.connectedDevice = null;
        if (rt.spawnTimer) { clearTimeout(rt.spawnTimer); rt.spawnTimer = null; }
        if (rt.ff) {
          const old = rt.ff;
          rt.ff = null;
          try { old.kill('SIGKILL'); } catch {}
        }
      } else if (ev.event === 'error') {
        rt.state = 'error';
        rt.error = ev.message || 'Erro no bridge Miracast.';
      }
    });

    proc.stderr?.on('data', (d) => {
      const s = String(d).trim();
      if (s) this.logger.warn?.(`[miracast ${cleanName}] ` + s.slice(-240));
    });

    proc.on('exit', (code) => {
      try { rl.close(); } catch {}
      if (rt.spawnTimer) { clearTimeout(rt.spawnTimer); rt.spawnTimer = null; }
      if (rt.ff) {
        try { rt.ff.kill('SIGKILL'); } catch {}
        rt.ff = null;
      }
      if (!rt.stopping && code !== 0 && !rt.error) {
        rt.state = 'error';
        rt.error = `Bridge Miracast encerrou (${code}).`;
      }
      if (rt.stopping && this.rt === rt) this.rt = null;
    });

    const waitMax = useWgc ? 6500 : 2000;
    await new Promise((resolve) => {
      const t0 = Date.now();
      const poll = () => {
        if (useWgc) {
          if (rt.audioMode || rt.state === 'streaming' || rt.state === 'error' || Date.now() - t0 > waitMax) {
            return resolve();
          }
        } else if (rt.state === 'listening' || rt.state === 'connected' || rt.state === 'streaming' || rt.state === 'error' || Date.now() - t0 > waitMax) {
          return resolve();
        }
        setTimeout(poll, 50);
      };
      poll();
    });

    return this.info();
  }

  async updateConfig({ name, pin } = {}) {
    const cur = this.cfg();
    const cleanName = typeof name === 'string' && name.trim()
      ? name.replace(/[\r\n\t]/g, ' ').trim().slice(0, 40)
      : cur.name;
    const cleanPin = pin !== undefined ? String(pin || '').trim().slice(0, 32) : cur.pin;
    this.saveCfg({ name: cleanName, pin: cleanPin });
    if (cur.ingestKey && this.ingest) {
      this.ingest.renameSource(cur.ingestKey, cleanName);
    }
    if (this.rt && !this.rt.stopping) {
      await this.stop();
      return this.start({ name: cleanName, pin: cleanPin });
    }
    return this.info();
  }

  async stop() {
    const rt = this.rt;
    if (rt) {
      rt.stopping = true;
      if (rt.spawnTimer) { clearTimeout(rt.spawnTimer); rt.spawnTimer = null; }
      if (rt.ff) {
        try { rt.ff.kill('SIGKILL'); } catch {}
        rt.ff = null;
      }
      if (rt.proc) {
        const proc = rt.proc;
        rt.proc = null;
        await new Promise((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            resolve();
          };
          proc.once('exit', finish);
          try { proc.stdin?.write('quit\n'); } catch {}
          setTimeout(() => {
            if (!done && proc.exitCode === null) {
              try { proc.kill('SIGKILL'); } catch {}
            }
            setTimeout(finish, 80);
          }, 420);
        });
      }
      if (this.rt === rt) this.rt = null;
    }
    this.saveCfg({ enabled: false });
    return this.info();
  }

  formatSetupMessage(stage, dismPercent = 0, errorText = '') {
    const pct = Math.max(0, Math.min(100, Math.round(Number(dismPercent) || 0)));
    switch (stage) {
      case 'uac':
        return 'Aguardando confirmação de administrador do Windows (UAC)...';
      case 'installing_wfd':
        return pct > 0
          ? `Baixando e instalando Vídeo sem Fio (${pct}%) — isso costuma levar de 1 a 3 minutos.`
          : 'Baixando recurso Vídeo sem Fio pelo Windows Update — aguarde (normal levar 1 a 3 minutos)...';
      case 'firewall':
        return 'Liberando AirPlay e Miracast no Firewall do Windows (redes privadas)...';
      case 'done':
        return 'Windows configurado para AirPlay e Miracast na mesma rede Wi-Fi.';
      case 'cancelled':
        return 'Permissão de administrador cancelada.';
      case 'error':
        return errorText ? `Falha na configuração: ${errorText}` : 'Configuração não foi concluída.';
      default:
        return '';
    }
  }

  setupStatus() {
    const now = Date.now();
    try {
      if (fs.existsSync(this.setupStatusPath)) {
        const raw = fs.readFileSync(this.setupStatusPath, 'utf8').replace(/^\uFEFF/, '').trim();
        if (raw) {
          const parsed = JSON.parse(raw);
          const pUpd = Number(parsed?.updatedAt) || 0;
          const staleInitial = (this.setupJob.updatedAt || 0) === 0
            && ((!parsed.running && now - pUpd > 5 * 60_000) || (parsed.running && now - pUpd > 10 * 60_000));
          if (parsed && !staleInitial && pUpd >= (this.setupJob.updatedAt || 0)) {
            const wasRunning = this.setupJob.running;
            const stage = String(parsed.stage || 'idle');
            const dismPercent = Math.max(0, Math.min(100, Number(parsed.dismPercent) || 0));
            const errorText = String(parsed.errorText || '').trim();
            const parsedMsg = String(parsed.message || '').trim();
            const message = this.formatSetupMessage(stage, dismPercent, errorText) || parsedMsg;
            const startedAt = Number(parsed.startedAt) || this.setupJob.startedAt || pUpd || now;
            this.setupJob = {
              running: !!parsed.running,
              stage,
              ok: parsed.ok ?? null,
              percent: Math.max(0, Math.min(100, Number(parsed.percent) || 0)),
              dismPercent,
              step: Number(parsed.step) || 0,
              totalSteps: Number(parsed.totalSteps) || 2,
              startedAt,
              errorText,
              message,
              updatedAt: pUpd || now,
            };
            if (wasRunning && !this.setupJob.running && this.setupJob.stage === 'done') {
              this.check();
            }
          }
        }
      }
    } catch {}
    const elapsedSec = this.setupJob.running && this.setupJob.startedAt
      ? Math.max(0, Math.floor((now - this.setupJob.startedAt) / 1000))
      : (this.setupJob.startedAt && this.setupJob.updatedAt
        ? Math.max(0, Math.floor((this.setupJob.updatedAt - this.setupJob.startedAt) / 1000))
        : 0);
    const heartbeatAgeSec = this.setupJob.updatedAt
      ? Math.max(0, Math.floor((now - this.setupJob.updatedAt) / 1000))
      : 0;
    return {
      ...this.setupJob,
      elapsedSec,
      heartbeatAgeSec,
      check: this.lastCheck,
    };
  }

  setupWindows({ airplayBinaryPath } = {}) {
    if (process.platform !== 'win32') {
      return {
        running: false,
        stage: 'error',
        ok: false,
        percent: 0,
        dismPercent: 0,
        step: 0,
        totalSteps: 2,
        elapsedSec: 0,
        message: 'Configuração automática disponível apenas no Windows.',
      };
    }
    const cur = this.setupStatus();
    if (cur.running) return cur;

    const statusJson = this.setupStatusPath;
    const mcExe = this.binaryPath || '';
    const apExe = airplayBinaryPath || '';
    const psEscape = (v) => String(v || '').replace(/'/g, "''");
    const startedAt = Date.now();

    const psScript = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$statusFile = '${psEscape(statusJson)}'
$startedAt = ${startedAt}

function Write-Status([bool]$running, [string]$stage, $ok, [int]$percent, [int]$dismPercent, [int]$step, [int]$totalSteps, [string]$errorText) {
  $obj = @{
    running = $running
    stage = $stage
    ok = $ok
    percent = $percent
    dismPercent = $dismPercent
    step = $step
    totalSteps = $totalSteps
    errorText = $errorText
    startedAt = $startedAt
    updatedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  }
  [System.IO.File]::WriteAllText($statusFile, ($obj | ConvertTo-Json -Compress), [System.Text.UTF8Encoding]::new($false))
}

try {
  $rx = Join-Path $env:SystemRoot 'SystemApps\\Microsoft.PPIProjection_cw5n1h2txyewy\\Receiver.exe'
  if (-not (Test-Path $rx)) {
    Write-Status $true 'installing_wfd' $null 10 0 1 2 ''
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = 'DISM.exe'
    $psi.Arguments = '/Online /Add-Capability /CapabilityName:App.WirelessDisplay.Connect~~~~0.0.1.0 /NoRestart'
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $proc = [System.Diagnostics.Process]::Start($psi)
    if ($null -eq $proc) { throw 'DISM nao iniciou' }

    $errTask = $proc.StandardError.ReadToEndAsync()
    $buf = New-Object byte[] 512
    $readTask = $proc.StandardOutput.BaseStream.ReadAsync($buf, 0, $buf.Length)
    $lastPct = 0
    $lastBeat = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $chunkBuf = ''

    while ($true) {
      if ($readTask.Wait(1500)) {
        $n = $readTask.Result
        if ($n -gt 0) {
          $chunkBuf += [System.Text.Encoding]::UTF8.GetString($buf, 0, $n)
          $matches = [regex]::Matches($chunkBuf, '(\\d{1,3}(?:[.,]\\d+)?)\\s*%')
          if ($matches.Count -gt 0) {
            $rawPct = $matches[$matches.Count - 1].Groups[1].Value.Replace(',', '.')
            $dp = [double]0
            if ([double]::TryParse($rawPct, [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$dp)) {
              $dpInt = [int][Math]::Min(100, [Math]::Max(0, [Math]::Round($dp)))
              if ($dpInt -gt $lastPct) { $lastPct = $dpInt }
            }
          }
          if ($chunkBuf.Length -gt 256) { $chunkBuf = $chunkBuf.Substring($chunkBuf.Length - 256) }
          $readTask = $proc.StandardOutput.BaseStream.ReadAsync($buf, 0, $buf.Length)
        } else {
          break
        }
      } elseif ($proc.HasExited) {
        break
      }

      $nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
      if (($nowMs - $lastBeat) -ge 1500 -or $lastPct -gt 0) {
        $globalPct = [int][Math]::Min(85, [Math]::Round(10 + ($lastPct * 0.75)))
        Write-Status $true 'installing_wfd' $null $globalPct $lastPct 1 2 ''
        $lastBeat = $nowMs
      }
    }

    $proc.WaitForExit()
    $stderrTxt = ''
    try { if ($errTask.Wait(1000)) { $stderrTxt = $errTask.Result } } catch {}
    if ($proc.ExitCode -ne 0 -and $proc.ExitCode -ne 3010) {
      throw ("DISM codigo " + $proc.ExitCode + ($(if ($stderrTxt) { ": " + $stderrTxt.Trim() } else { "" })))
    }
  }

  Write-Status $true 'firewall' $null 90 100 2 2 ''
  & netsh advfirewall firewall delete rule name="CastDeck AirPlay" | Out-Null
  & netsh advfirewall firewall add rule name="CastDeck AirPlay" dir=in action=allow profile=private,domain protocol=TCP localport=7100-7160 | Out-Null
  & netsh advfirewall firewall add rule name="CastDeck AirPlay" dir=in action=allow profile=private,domain protocol=UDP localport=5353 | Out-Null
  $apBin = '${psEscape(apExe)}'
  if ($apBin -and (Test-Path $apBin)) {
    & netsh advfirewall firewall add rule name="CastDeck AirPlay" dir=in action=allow profile=private,domain program="$apBin" | Out-Null
  }

  & netsh advfirewall firewall delete rule name="CastDeck Miracast" | Out-Null
  & netsh advfirewall firewall add rule name="CastDeck Miracast" dir=in action=allow profile=private,domain protocol=TCP localport=7236,7250 | Out-Null
  & netsh advfirewall firewall add rule name="CastDeck Miracast" dir=in action=allow profile=private,domain protocol=UDP localport=19000 | Out-Null
  $mcBin = '${psEscape(mcExe)}'
  if ($mcBin -and (Test-Path $mcBin)) {
    & netsh advfirewall firewall add rule name="CastDeck Miracast" dir=in action=allow profile=private,domain program="$mcBin" | Out-Null
  }

  Write-Status $false 'done' $true 100 100 2 2 ''
} catch {
  Write-Status $false 'error' $false 0 0 0 2 $_.Exception.Message
}
`;

    // BOM UTF-8 obrigatório para que o Windows PowerShell 5.1 interprete acentos corretamente
    fs.writeFileSync(this.setupScriptPath, '\uFEFF' + psScript, 'utf8');
    this.setupJob = {
      running: true,
      stage: 'uac',
      ok: null,
      percent: 5,
      dismPercent: 0,
      step: 0,
      totalSteps: 2,
      startedAt,
      errorText: '',
      message: this.formatSetupMessage('uac'),
      updatedAt: startedAt,
    };
    fs.writeFileSync(statusJson, JSON.stringify(this.setupJob), 'utf8');

    const cmd = `Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File','${psEscape(this.setupScriptPath)}'`;
    const launcher = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', cmd], {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });

    let errText = '';
    launcher.stderr?.on('data', (d) => { errText += String(d); });
    launcher.on('exit', () => {
      const snap = this.setupStatus();
      if (snap.running) {
        const cancelled = /cancel|negad|denied/i.test(errText) || snap.stage === 'uac';
        const stage = cancelled ? 'cancelled' : 'error';
        const errClean = errText.trim().slice(-240);
        this.setupJob = {
          running: false,
          stage,
          ok: false,
          percent: 0,
          dismPercent: snap.dismPercent || 0,
          step: snap.step || 0,
          totalSteps: 2,
          startedAt,
          errorText: errClean,
          message: this.formatSetupMessage(stage, 0, errClean),
          updatedAt: Date.now(),
        };
        try { fs.writeFileSync(statusJson, JSON.stringify(this.setupJob), 'utf8'); } catch {}
      }
      this.check();
    });

    return this.setupStatus();
  }

  openWindowsReceiver() {
    if (process.platform !== 'win32') {
      throw new Error('Receptor Wireless Display disponível apenas no Windows.');
    }
    const chk = this.check();
    if (!chk.wirelessDisplayInstalled) {
      throw new Error('Recurso Vídeo sem Fio do Windows não está instalado. Clique em "Configurar Windows automaticamente".');
    }
    const child = spawn('explorer.exe', ['shell:AppsFolder\\Microsoft.PPIProjection_cw5n1h2txyewy!Microsoft.PPIProjection'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.unref();
    return { ok: true };
  }
}
